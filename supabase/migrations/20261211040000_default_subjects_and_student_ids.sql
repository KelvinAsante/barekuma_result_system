create sequence if not exists public.student_id_sequence;

do $$
declare
  last_student_number bigint;
begin
  select max(substring(student_id from 5)::bigint)
  into last_student_number
  from public.students
  where student_id ~ '^BDJ-[0-9]{1,18}$';

  if last_student_number is null then
    perform setval('public.student_id_sequence', 1, false);
  else
    perform setval('public.student_id_sequence', last_student_number, true);
  end if;
end;
$$;

revoke all on sequence public.student_id_sequence from public, anon, authenticated;

insert into public.subjects (code, name, is_active)
values
  ('MAT', 'Mathematics', true),
  ('ENG', 'English Language', true),
  ('SCI', 'Science (Integrated Science)', true),
  ('SST', 'Social Studies', true),
  ('COM', 'Computing (formerly ICT)', true),
  ('CAT', 'Career Technology', true),
  ('CAD', 'Creative Arts and Design', true),
  ('RME', 'Religious and Moral Education', true),
  ('GHL', 'Ghanaian Language', true)
on conflict (code) do update
set name = excluded.name,
    is_active = true;

drop function if exists public.register_student(
  text, text, text, text, public.gender, uuid, date, date, text, text, text
);

drop function if exists public.register_student(
  text, text, text, public.gender, uuid, date, text
);

create function public.register_student(
  p_first_name text,
  p_middle_name text,
  p_surname text,
  p_gender public.gender,
  p_class_id uuid,
  p_date_of_admission date default null,
  p_address text default null
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_year_id uuid;
  new_student_id uuid;
  generated_student_code text;
  next_student_number bigint;
begin
  if not public.is_current_user_role('admin'::public.app_role) then
    raise exception 'Only an active administrator can register students'
      using errcode = '42501';
  end if;

  if nullif(btrim(p_first_name), '') is null
     or nullif(btrim(p_surname), '') is null then
    raise exception 'First name and surname are required'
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

  loop
    next_student_number := nextval('public.student_id_sequence'::regclass);
    generated_student_code := 'BDJ-' || lpad(
      next_student_number::text,
      greatest(6, length(next_student_number::text)),
      '0'
    );
    exit when not exists (
      select 1 from public.students where student_id = generated_student_code
    );
  end loop;

  insert into public.students (
    student_id,
    first_name,
    middle_name,
    surname,
    gender,
    date_of_admission,
    address
  )
  values (
    generated_student_code,
    btrim(p_first_name),
    nullif(btrim(p_middle_name), ''),
    btrim(p_surname),
    p_gender,
    p_date_of_admission,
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
    jsonb_build_object('student_id', generated_student_code, 'academic_year_id', current_year_id)
  );

  return generated_student_code;
end;
$$;

revoke all on function public.register_student(
  text, text, text, public.gender, uuid, date, text
) from public, anon, authenticated;
grant execute on function public.register_student(
  text, text, text, public.gender, uuid, date, text
) to authenticated;
