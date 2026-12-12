create or replace function public.create_academic_year(
  p_name text,
  p_starts_on date default null,
  p_ends_on date default null,
  p_set_active boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_year_id uuid;
begin
  if not public.is_current_user_role('admin'::public.app_role) then
    raise exception 'Only an active administrator can create academic years'
      using errcode = '42501';
  end if;
  if nullif(btrim(p_name), '') is null then
    raise exception 'Academic year name is required' using errcode = '22023';
  end if;
  if p_starts_on is not null and p_ends_on is not null and p_ends_on < p_starts_on then
    raise exception 'End date cannot be before start date' using errcode = '22023';
  end if;

  if p_set_active then
    update public.academic_years set is_active = false where is_active;
  end if;

  insert into public.academic_years (name, starts_on, ends_on, is_active)
  values (btrim(p_name), p_starts_on, p_ends_on, p_set_active)
  returning id into new_year_id;

  insert into public.terms (academic_year_id, number)
  values
    (new_year_id, 'first'::public.term_number),
    (new_year_id, 'second'::public.term_number),
    (new_year_id, 'third'::public.term_number);

  insert into public.audit_logs (user_id, action, entity_type, entity_id, details)
  values (
    (select auth.uid()),
    'ACADEMIC_YEAR_CREATED',
    'AcademicYear',
    new_year_id::text,
    jsonb_build_object('name', btrim(p_name), 'set_active', p_set_active)
  );
  return new_year_id;
end;
$$;

create or replace function public.set_active_academic_year(p_year_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_name text;
begin
  if not public.is_current_user_role('admin'::public.app_role) then
    raise exception 'Only an active administrator can activate an academic year'
      using errcode = '42501';
  end if;

  select name into target_name from public.academic_years where id = p_year_id;
  if target_name is null then
    raise exception 'Academic year not found' using errcode = '22023';
  end if;

  update public.academic_years set is_active = false where is_active;
  update public.academic_years set is_active = true where id = p_year_id;

  insert into public.audit_logs (user_id, action, entity_type, entity_id, details)
  values (
    (select auth.uid()),
    'ACTIVE_ACADEMIC_YEAR_CHANGED',
    'AcademicYear',
    p_year_id::text,
    jsonb_build_object('name', target_name)
  );
end;
$$;

create or replace function public.set_term_open(p_term_id uuid, p_is_open boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_year_id uuid;
  target_number public.term_number;
  target_year_active boolean;
begin
  if not public.is_current_user_role('admin'::public.app_role) then
    raise exception 'Only an active administrator can change term status'
      using errcode = '42501';
  end if;

  select term.academic_year_id, term.number, year.is_active
  into target_year_id, target_number, target_year_active
  from public.terms term
  join public.academic_years year on year.id = term.academic_year_id
  where term.id = p_term_id
  for update of term;

  if target_year_id is null then
    raise exception 'Academic term not found' using errcode = '22023';
  end if;
  if p_is_open and not target_year_active then
    raise exception 'Activate the academic year before opening one of its terms'
      using errcode = '22023';
  end if;

  if p_is_open then
    update public.terms set is_open = false
    where academic_year_id = target_year_id and is_open;
  end if;
  update public.terms set is_open = p_is_open where id = p_term_id;

  insert into public.audit_logs (user_id, action, entity_type, entity_id, details)
  values (
    (select auth.uid()),
    case when p_is_open then 'TERM_OPENED' else 'TERM_CLOSED' end,
    'Term',
    p_term_id::text,
    jsonb_build_object('academic_year_id', target_year_id, 'term', target_number)
  );
end;
$$;

revoke all on function public.create_academic_year(text, date, date, boolean) from public, anon;
revoke all on function public.set_active_academic_year(uuid) from public, anon;
revoke all on function public.set_term_open(uuid, boolean) from public, anon;
grant execute on function public.create_academic_year(text, date, date, boolean) to authenticated;
grant execute on function public.set_active_academic_year(uuid) to authenticated;
grant execute on function public.set_term_open(uuid, boolean) to authenticated;

create or replace function public.log_school_catalog_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid;
  record_data jsonb;
  record_id text;
  record_action text;
begin
  actor_id := (select auth.uid());
  if actor_id is null then
    return new;
  end if;

  record_data := to_jsonb(new);
  record_id := record_data ->> 'id';
  record_action := upper(tg_table_name) || case when tg_op = 'INSERT' then '_CREATED' else '_UPDATED' end;

  insert into public.audit_logs (user_id, action, entity_type, entity_id, details)
  values (actor_id, record_action, initcap(tg_table_name), record_id, record_data);
  return new;
end;
$$;

revoke all on function public.log_school_catalog_change() from public, anon, authenticated;

create trigger classes_audit_changes
  after insert or update on public.classes
  for each row execute function public.log_school_catalog_change();

create trigger subjects_audit_changes
  after insert or update on public.subjects
  for each row execute function public.log_school_catalog_change();
