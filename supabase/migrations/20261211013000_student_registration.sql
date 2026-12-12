create or replace function public.register_student(
  p_student_id text,
  p_first_name text,
  p_middle_name text,
  p_surname text,
  p_gender public.gender,
  p_class_id uuid,
  p_date_of_birth date default null,
  p_date_of_admission date default null,
  p_guardian_name text default null,
  p_guardian_phone text default null,
  p_address text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_year_id uuid;
  new_student_id uuid;
begin
  if not public.is_current_user_role('admin'::public.app_role) then
    raise exception 'Only an active administrator can register students'
      using errcode = '42501';
  end if;

  if nullif(btrim(p_student_id), '') is null
     or nullif(btrim(p_first_name), '') is null
     or nullif(btrim(p_surname), '') is null then
    raise exception 'Student ID, first name, and surname are required'
      using errcode = '22023';
  end if;

  select id
  into current_year_id
  from public.academic_years
  where is_active
  for share;

  if current_year_id is null then
    raise exception 'Create and activate an academic year before registering students'
      using errcode = '22023';
  end if;

  if not exists (
    select 1 from public.classes
    where id = p_class_id and is_active
  ) then
    raise exception 'Select an active class'
      using errcode = '22023';
  end if;

  insert into public.students (
    student_id,
    first_name,
    middle_name,
    surname,
    gender,
    date_of_birth,
    date_of_admission,
    guardian_name,
    guardian_phone,
    address
  )
  values (
    btrim(p_student_id),
    btrim(p_first_name),
    nullif(btrim(p_middle_name), ''),
    btrim(p_surname),
    p_gender,
    p_date_of_birth,
    p_date_of_admission,
    nullif(btrim(p_guardian_name), ''),
    nullif(btrim(p_guardian_phone), ''),
    nullif(btrim(p_address), '')
  )
  returning id into new_student_id;

  insert into public.student_enrollments (student_id, class_id, academic_year_id)
  values (new_student_id, p_class_id, current_year_id);

  insert into public.audit_logs (user_id, action, entity_type, entity_id, details)
  values (
    (select auth.uid()),
    'STUDENT_REGISTERED',
    'Student',
    new_student_id::text,
    jsonb_build_object('student_id', btrim(p_student_id), 'academic_year_id', current_year_id)
  );

  return new_student_id;
end;
$$;

revoke all on function public.register_student(
  text, text, text, text, public.gender, uuid, date, date, text, text, text
) from public, anon;
grant execute on function public.register_student(
  text, text, text, text, public.gender, uuid, date, date, text, text, text
) to authenticated;
