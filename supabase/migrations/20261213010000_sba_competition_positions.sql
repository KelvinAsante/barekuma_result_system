create or replace function public.recalculate_examination_result_positions(p_examination_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1
  from public.examinations
  where id = p_examination_id
  for update;

  with ranked_results as (
    select
      result.id,
      rank() over (order by result.overall_total desc)::integer as competition_position
    from public.examination_results result
    where result.examination_id = p_examination_id
      and result.status in ('approved', 'locked')
      and result.individual_test is not null
      and result.group_work is not null
      and result.class_test is not null
      and result.project is not null
      and result.examination_mark is not null
      and result.overall_total is not null
  )
  update public.examination_results result
  set position = ranked_results.competition_position
  from ranked_results
  where result.id = ranked_results.id
    and result.position is distinct from ranked_results.competition_position;

  update public.examination_results result
  set position = null
  where result.examination_id = p_examination_id
    and result.position is not null
    and (
      result.status not in ('approved', 'locked')
      or result.individual_test is null
      or result.group_work is null
      or result.class_test is null
      or result.project is null
      or result.examination_mark is null
      or result.overall_total is null
    );
end;
$$;

revoke all on function public.recalculate_examination_result_positions(uuid) from public, anon, authenticated;

create or replace function public.refresh_examination_result_positions()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    perform public.recalculate_examination_result_positions(old.examination_id);
    return old;
  end if;

  if tg_op = 'INSERT' then
    perform public.recalculate_examination_result_positions(new.examination_id);
    return new;
  end if;

  if tg_op = 'UPDATE' and old.examination_id is distinct from new.examination_id then
    perform public.recalculate_examination_result_positions(old.examination_id);
  end if;

  if old.status is distinct from new.status
     or old.overall_total is distinct from new.overall_total
     or old.individual_test is distinct from new.individual_test
     or old.group_work is distinct from new.group_work
     or old.class_test is distinct from new.class_test
     or old.project is distinct from new.project
     or old.examination_mark is distinct from new.examination_mark
     or old.examination_id is distinct from new.examination_id then
    perform public.recalculate_examination_result_positions(new.examination_id);
  end if;

  return new;
end;
$$;

revoke all on function public.refresh_examination_result_positions() from public, anon, authenticated;

create trigger examination_results_refresh_positions
  after insert or update or delete
  on public.examination_results
  for each row execute function public.refresh_examination_result_positions();

create or replace function public.prevent_overlapping_active_grades()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(6012026, 1);

  if new.is_active and exists (
    select 1
    from public.grading_scales scale
    where scale.is_active
      and scale.id is distinct from new.id
      and new.min_mark <= scale.max_mark
      and scale.min_mark <= new.max_mark
  ) then
    raise exception 'Active grade ranges cannot overlap'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger grading_scales_prevent_overlap
  before insert or update of min_mark, max_mark, is_active
  on public.grading_scales
  for each row execute function public.prevent_overlapping_active_grades();

do $$
begin
  if exists (
    select 1
    from public.examinations
    group by academic_year_id, term_id, class_id, subject_id
    having count(*) > 1
  ) then
    raise exception 'Multiple examinations exist for a class, subject, and term. Resolve duplicate examination records before enabling one SBA register per class-subject-term.';
  end if;
end;
$$;

create unique index examinations_one_sba_register_per_term_idx
  on public.examinations (academic_year_id, term_id, class_id, subject_id);

create or replace function public.review_result(
  target_result_id uuid,
  decision text,
  reviewer_comment text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_result public.examination_results%rowtype;
  target_examination_id uuid;
  next_status public.result_status;
begin
  if not (
    public.is_current_user_role('headteacher'::public.app_role)
    or public.is_current_user_role('admin'::public.app_role)
  ) then
    raise exception 'Only an active administrator or headteacher can review results' using errcode = '42501';
  end if;
  if decision not in ('approve', 'return') then
    raise exception 'Decision must be approve or return' using errcode = '22023';
  end if;
  if decision = 'return' and nullif(btrim(reviewer_comment), '') is null then
    raise exception 'A comment is required when returning results' using errcode = '22023';
  end if;

  select examination_id into target_examination_id
  from public.examination_results
  where id = target_result_id;

  if not found then
    raise exception 'Examination result not found' using errcode = '22023';
  end if;

  perform 1
  from public.examinations
  where id = target_examination_id
  for update;

  select * into current_result
  from public.examination_results
  where id = target_result_id
  for update;

  if not found or current_result.status <> 'submitted' then
    raise exception 'Only submitted results can be reviewed' using errcode = '22023';
  end if;

  next_status := case when decision = 'approve' then 'approved'::public.result_status
                      else 'returned'::public.result_status end;

  update public.examination_results
  set status = next_status,
      review_comment = case when decision = 'return' then btrim(reviewer_comment) else null end,
      reviewed_by = (select auth.uid()),
      updated_at = now()
  where id = target_result_id;

  insert into public.result_workflow_events (result_id, actor_id, action, comment)
  values (
    target_result_id,
    (select auth.uid()),
    case when decision = 'approve' then 'APPROVED' else 'RETURNED' end,
    case when decision = 'return' then btrim(reviewer_comment) else null end
  );

  insert into public.audit_logs (user_id, action, entity_type, entity_id, details)
  values (
    (select auth.uid()),
    case when decision = 'approve' then 'RESULT_APPROVED' else 'RESULT_RETURNED' end,
    'ExaminationResult',
    target_result_id::text,
    jsonb_build_object('comment', case when decision = 'return' then btrim(reviewer_comment) else null end)
  );
end;
$$;

revoke all on function public.review_result(uuid, text, text) from public, anon;
grant execute on function public.review_result(uuid, text, text) to authenticated;

do $$
declare
  target_examination_id uuid;
begin
  for target_examination_id in
    select distinct examination_id from public.examination_results
  loop
    perform public.recalculate_examination_result_positions(target_examination_id);
  end loop;
end;
$$;
