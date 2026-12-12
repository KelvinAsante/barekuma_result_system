create or replace function public.delete_student(p_student_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.students%rowtype;
  enrollment_count integer;
begin
  if not public.is_current_user_role('admin'::public.app_role) then
    raise exception 'Only an active administrator can delete a student'
      using errcode = '42501';
  end if;

  select * into target
  from public.students
  where id = p_student_id
  for update;

  if not found then
    raise exception 'Student not found'
      using errcode = '22023';
  end if;

  if exists (
    select 1 from public.examination_results
    where student_id = p_student_id
  ) then
    raise exception 'This student has examination results and cannot be deleted without removing academic history.'
      using errcode = '23503';
  end if;

  select count(*) into enrollment_count
  from public.student_enrollments
  where student_id = p_student_id;

  delete from public.student_enrollments
  where student_id = p_student_id;

  delete from public.students where id = p_student_id;

  insert into public.audit_logs (user_id, action, entity_type, entity_id, details)
  values (
    (select auth.uid()),
    'STUDENT_DELETED',
    'Student',
    p_student_id::text,
    jsonb_build_object(
      'student_id', target.student_id,
      'first_name', target.first_name,
      'surname', target.surname,
      'enrollments_removed', enrollment_count
    )
  );
end;
$$;

revoke all on function public.delete_student(uuid) from public, anon, authenticated;
grant execute on function public.delete_student(uuid) to authenticated;
