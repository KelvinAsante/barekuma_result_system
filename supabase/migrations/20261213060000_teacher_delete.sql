create or replace function public.delete_teacher_records(
  p_teacher_id uuid,
  p_actor_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.profiles%rowtype;
  target_staff_id text;
  workflow_events_removed bigint := 0;
  reviewed_results_updated bigint := 0;
  results_removed bigint := 0;
  assignments_removed bigint := 0;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Teacher deletion must be requested through the teacher deletion service'
      using errcode = '42501';
  end if;

  if not exists (
    select 1
    from public.profiles
    where id = p_actor_id
      and role = 'admin'::public.app_role
      and is_active
  ) then
    raise exception 'Only an active administrator can delete a teacher'
      using errcode = '42501';
  end if;

  select * into target
  from public.profiles
  where id = p_teacher_id
    and role = 'teacher'::public.app_role
  for update;

  if not found then
    raise exception 'Teacher not found'
      using errcode = '22023';
  end if;

  select staff_id into target_staff_id
  from public.teacher_details
  where profile_id = p_teacher_id;

  update public.profiles
  set is_active = false
  where id = p_teacher_id;

  delete from public.result_workflow_events
  where actor_id = p_teacher_id
     or result_id in (
       select id
       from public.examination_results
       where teacher_id = p_teacher_id
     );
  get diagnostics workflow_events_removed = row_count;

  update public.examination_results
  set reviewed_by = null
  where reviewed_by = p_teacher_id
    and teacher_id <> p_teacher_id;
  get diagnostics reviewed_results_updated = row_count;

  delete from public.examination_results
  where teacher_id = p_teacher_id;
  get diagnostics results_removed = row_count;

  delete from public.teacher_assignments
  where teacher_id = p_teacher_id;
  get diagnostics assignments_removed = row_count;

  delete from public.teacher_details
  where profile_id = p_teacher_id;

  insert into public.audit_logs (user_id, action, entity_type, entity_id, details)
  values (
    p_actor_id,
    'TEACHER_DELETED',
    'Teacher',
    p_teacher_id::text,
    jsonb_build_object(
      'email', target.email,
      'full_name', target.full_name,
      'staff_id', target_staff_id,
      'assignments_removed', assignments_removed,
      'results_removed', results_removed,
      'workflow_events_removed', workflow_events_removed,
      'reviewed_results_updated', reviewed_results_updated
    )
  );

  return jsonb_build_object(
    'full_name', target.full_name,
    'email', target.email,
    'staff_id', target_staff_id,
    'assignments_removed', assignments_removed,
    'results_removed', results_removed,
    'workflow_events_removed', workflow_events_removed,
    'reviewed_results_updated', reviewed_results_updated
  );
end;
$$;

revoke all on function public.delete_teacher_records(uuid, uuid) from public, anon, authenticated;
grant execute on function public.delete_teacher_records(uuid, uuid) to service_role;

notify pgrst, 'reload schema';
