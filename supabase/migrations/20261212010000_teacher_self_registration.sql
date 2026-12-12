create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name, is_active)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''), coalesce(new.email, 'School user')),
    false
  );
  return new;
end;
$$;

revoke all on function public.handle_new_auth_user() from public, anon, authenticated;
grant usage on schema public to anon;

do $$
begin
  if exists (
    select 1
    from public.teacher_assignments
    group by class_id, subject_id, academic_year_id
    having count(*) > 1
  ) then
    raise exception 'Resolve duplicate teacher assignments for the same class, subject, and academic year before applying this migration';
  end if;
end;
$$;

create unique index if not exists teacher_assignments_one_teacher_per_class_subject_year_idx
  on public.teacher_assignments (class_id, subject_id, academic_year_id);

create or replace function public.get_teacher_registration_options()
returns table (
  academic_year_id uuid,
  academic_year_name text,
  class_id uuid,
  class_name text,
  subject_id uuid,
  subject_name text,
  subject_code text
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    school_year.id,
    school_year.name,
    school_class.id,
    school_class.name,
    school_subject.id,
    school_subject.name,
    school_subject.code
  from public.academic_years school_year
  cross join public.classes school_class
  cross join public.subjects school_subject
  where school_year.is_active
    and school_class.is_active
    and school_subject.is_active
    and not exists (
      select 1
      from public.teacher_assignments assignment
      where assignment.academic_year_id = school_year.id
        and assignment.class_id = school_class.id
        and assignment.subject_id = school_subject.id
    )
  order by school_class.display_order, school_subject.name;
$$;

revoke all on function public.get_teacher_registration_options() from public, anon, authenticated;
grant execute on function public.get_teacher_registration_options() to anon, authenticated;
