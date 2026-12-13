create or replace function public.prevent_teacher_review_edits()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select auth.uid()) = old.teacher_id then
    if new.id is distinct from old.id
       or new.examination_id is distinct from old.examination_id
       or new.student_id is distinct from old.student_id
       or new.teacher_id is distinct from old.teacher_id then
      raise exception 'Result identity fields cannot be changed';
    end if;
    if current_user = 'authenticated' and new.status is distinct from old.status then
      raise exception 'Teachers cannot change result publication status directly';
    end if;
    if current_user = 'authenticated' then
      new.position := old.position;
      new.review_comment := old.review_comment;
      new.reviewed_by := old.reviewed_by;
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.log_result_workflow()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  event_action text;
begin
  if (select auth.uid()) is null then
    return new;
  end if;

  if tg_op = 'INSERT' then
    event_action := 'DRAFT_SAVED';
  elsif new.status is distinct from old.status and new.status = 'approved' then
    event_action := 'RESULT_PUBLISHED';
  elsif new.individual_test is distinct from old.individual_test
     or new.group_work is distinct from old.group_work
     or new.class_test is distinct from old.class_test
     or new.project is distinct from old.project
     or new.examination_mark is distinct from old.examination_mark then
    event_action := 'MARKS_CORRECTED';
  else
    return new;
  end if;

  insert into public.result_workflow_events (result_id, actor_id, action)
  values (new.id, (select auth.uid()), event_action);

  insert into public.audit_logs (user_id, action, entity_type, entity_id)
  values ((select auth.uid()), event_action, 'ExaminationResult', new.id::text);
  return new;
end;
$$;

create or replace function public.submit_exam_results(p_examination_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.examinations%rowtype;
  enrolled_count bigint;
  complete_count bigint;
  published_count integer;
begin
  if not public.is_current_user_role('teacher'::public.app_role) then
    raise exception 'Only an active teacher can submit examination marks'
      using errcode = '42501';
  end if;

  select * into target
  from public.examinations
  where id = p_examination_id
  for share;

  if not found or target.status <> 'open' then
    raise exception 'This examination is not open for mark submission'
      using errcode = '22023';
  end if;
  if not exists (
    select 1
    from public.terms term
    join public.teacher_assignments assignment
      on assignment.class_id = target.class_id
     and assignment.subject_id = target.subject_id
     and assignment.academic_year_id = target.academic_year_id
     and assignment.teacher_id = (select auth.uid())
    where term.id = target.term_id
      and term.academic_year_id = target.academic_year_id
      and term.is_open
  ) then
    raise exception 'You are not assigned to this open examination'
      using errcode = '42501';
  end if;

  select count(*) into enrolled_count
  from public.student_enrollments enrollment
  where enrollment.class_id = target.class_id
    and enrollment.academic_year_id = target.academic_year_id
    and enrollment.ended_on is null;

  if enrolled_count = 0 then
    raise exception 'There are no enrolled students for this examination'
      using errcode = '22023';
  end if;

  select count(*) into complete_count
  from public.examination_results result
  join public.student_enrollments enrollment
    on enrollment.student_id = result.student_id
   and enrollment.class_id = target.class_id
   and enrollment.academic_year_id = target.academic_year_id
   and enrollment.ended_on is null
  where result.examination_id = p_examination_id
    and result.teacher_id = (select auth.uid())
    and result.status in ('draft', 'returned', 'submitted', 'approved', 'locked')
    and result.individual_test is not null
    and result.group_work is not null
    and result.class_test is not null
    and result.project is not null
    and result.examination_mark is not null;

  if complete_count <> enrolled_count then
    raise exception 'Complete all five marks for every enrolled student before publishing'
      using errcode = '22023',
        detail = format('%s of %s enrolled students have complete marks', complete_count, enrolled_count);
  end if;

  update public.examination_results
  set status = 'approved',
      review_comment = null,
      reviewed_by = null
  where examination_id = p_examination_id
    and teacher_id = (select auth.uid())
    and status in ('draft', 'returned', 'submitted');
  get diagnostics published_count = row_count;

  if published_count = 0 then
    raise exception 'There are no draft or returned marks to publish'
      using errcode = '22023';
  end if;

  insert into public.audit_logs (user_id, action, entity_type, entity_id, details)
  values (
    (select auth.uid()),
    'RESULTS_PUBLISHED',
    'Examination',
    p_examination_id::text,
    jsonb_build_object('published_count', published_count)
  );
  return published_count;
end;
$$;

revoke all on function public.submit_exam_results(uuid) from public, anon;
grant execute on function public.submit_exam_results(uuid) to authenticated;

drop function if exists public.review_result(uuid, text, text);

drop policy if exists "Assigned teachers edit drafts and returned results"
  on public.examination_results;

create policy "Assigned teachers edit draft and published results"
  on public.examination_results for update to authenticated
  using (
    teacher_id = (select auth.uid())
    and status in ('draft', 'returned', 'approved')
    and exists (
      select 1 from public.examinations examination
      join public.teacher_assignments assignment
        on assignment.class_id = examination.class_id
       and assignment.subject_id = examination.subject_id
       and assignment.academic_year_id = examination.academic_year_id
       and assignment.teacher_id = (select auth.uid())
      join public.terms term
        on term.id = examination.term_id
       and term.academic_year_id = examination.academic_year_id
      where examination.id = examination_results.examination_id
        and examination.status = 'open'
        and term.is_open
    )
  )
  with check (
    teacher_id = (select auth.uid())
    and status in ('draft', 'returned', 'approved')
    and exists (
      select 1 from public.examinations examination
      join public.teacher_assignments assignment
        on assignment.class_id = examination.class_id
       and assignment.subject_id = examination.subject_id
       and assignment.academic_year_id = examination.academic_year_id
       and assignment.teacher_id = (select auth.uid())
      join public.terms term
        on term.id = examination.term_id
       and term.academic_year_id = examination.academic_year_id
      join public.student_enrollments enrollment
        on enrollment.class_id = examination.class_id
       and enrollment.academic_year_id = examination.academic_year_id
       and enrollment.student_id = examination_results.student_id
       and enrollment.ended_on is null
      where examination.id = examination_results.examination_id
        and examination.status = 'open'
        and term.is_open
    )
  );

update public.examination_results
set status = 'approved'
where status = 'submitted';
