create or replace function public.set_examination_status(
  p_examination_id uuid,
  p_status public.examination_status
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.examinations%rowtype;
  term_is_open boolean;
  year_is_active boolean;
begin
  if not public.is_current_user_role('admin'::public.app_role) then
    raise exception 'Only an active administrator can change examination status'
      using errcode = '42501';
  end if;

  select * into target
  from public.examinations
  where id = p_examination_id
  for update;
  if not found then
    raise exception 'Examination not found' using errcode = '22023';
  end if;

  if p_status = 'open' then
    select term.is_open, year.is_active
    into term_is_open, year_is_active
    from public.terms term
    join public.academic_years year on year.id = term.academic_year_id
    where term.id = target.term_id and year.id = target.academic_year_id;

    if not coalesce(term_is_open, false) or not coalesce(year_is_active, false) then
      raise exception 'Open the examination term and activate its academic year first'
        using errcode = '22023';
    end if;
  end if;

  update public.examinations set status = p_status where id = p_examination_id;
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
  submitted_count integer;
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
    raise exception 'Complete all five marks for every enrolled student before submitting'
      using errcode = '22023',
        detail = format('%s of %s enrolled students have complete marks', complete_count, enrolled_count);
  end if;

  update public.examination_results
  set status = 'submitted'
  where examination_id = p_examination_id
    and teacher_id = (select auth.uid())
    and status in ('draft', 'returned');
  get diagnostics submitted_count = row_count;

  if submitted_count = 0 then
    raise exception 'There are no draft or returned marks to submit'
      using errcode = '22023';
  end if;

  insert into public.audit_logs (user_id, action, entity_type, entity_id, details)
  values (
    (select auth.uid()),
    'RESULTS_SUBMITTED',
    'Examination',
    p_examination_id::text,
    jsonb_build_object('submitted_count', submitted_count)
  );
  return submitted_count;
end;
$$;

revoke all on function public.set_examination_status(uuid, public.examination_status) from public, anon;
revoke all on function public.submit_exam_results(uuid) from public, anon;
grant execute on function public.set_examination_status(uuid, public.examination_status) to authenticated;
grant execute on function public.submit_exam_results(uuid) to authenticated;

create trigger examinations_audit_changes
  after insert or update on public.examinations
  for each row execute function public.log_school_catalog_change();
