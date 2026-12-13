create sequence if not exists public.teacher_staff_id_seq;

select setval(
  'public.teacher_staff_id_seq',
  least(
    coalesce(max(staff_id::numeric), 0) + 1,
    9223372036854775807
  )::bigint,
  false
)
from public.teacher_details
where staff_id ~ '^[0-9]+$';

create or replace function public.generate_teacher_staff_id()
returns text
language plpgsql
set search_path = ''
as $$
declare
  next_id bigint;
  digits text;
begin
  next_id := nextval('public.teacher_staff_id_seq'::regclass);
  digits := next_id::text;
  return lpad(digits, greatest(3, length(digits)), '0');
end;
$$;

alter table public.teacher_details
  alter column staff_id set default public.generate_teacher_staff_id();

grant usage, select on sequence public.teacher_staff_id_seq to authenticated, service_role;
grant execute on function public.generate_teacher_staff_id() to authenticated, service_role;

create or replace function public.enforce_gender_choices()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.gender is null or new.gender not in ('female', 'male') then
      raise exception 'Choose Female or Male for gender';
    end if;
  elsif new.gender is distinct from old.gender
     and (new.gender is null or new.gender not in ('female', 'male')) then
    raise exception 'Choose Female or Male for gender';
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_gender_choices() from public, anon, authenticated;

create trigger students_restrict_gender_choices
  before insert or update of gender on public.students
  for each row execute function public.enforce_gender_choices();

create trigger teacher_details_restrict_gender_choices
  before insert or update of gender on public.teacher_details
  for each row execute function public.enforce_gender_choices();
