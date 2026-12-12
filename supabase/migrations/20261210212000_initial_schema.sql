create extension if not exists pgcrypto;

create type public.app_role as enum ('admin', 'teacher', 'headteacher');
create type public.gender as enum ('female', 'male', 'other');
create type public.student_status as enum ('active', 'withdrawn', 'transferred', 'inactive', 'completed');
create type public.term_number as enum ('first', 'second', 'third');
create type public.examination_status as enum ('draft', 'open', 'closed', 'completed', 'archived');
create type public.result_status as enum ('draft', 'submitted', 'returned', 'approved', 'locked');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text not null,
  role public.app_role not null default 'teacher',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index profiles_role_active_idx on public.profiles (role, is_active);

create table public.teacher_details (
  profile_id uuid primary key references public.profiles(id) on delete restrict,
  staff_id text not null unique,
  gender public.gender,
  phone text,
  created_at timestamptz not null default now()
);

create table public.classes (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  display_order smallint not null unique,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.subjects (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null unique,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.academic_years (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  starts_on date,
  ends_on date,
  is_active boolean not null default false,
  created_at timestamptz not null default now(),
  constraint academic_year_dates_valid check (starts_on is null or ends_on is null or ends_on >= starts_on)
);

create unique index academic_year_one_active_idx
  on public.academic_years (is_active) where is_active;

create table public.terms (
  id uuid primary key default gen_random_uuid(),
  academic_year_id uuid not null references public.academic_years(id) on delete restrict,
  number public.term_number not null,
  starts_on date,
  ends_on date,
  is_open boolean not null default false,
  created_at timestamptz not null default now(),
  unique (academic_year_id, number),
  unique (id, academic_year_id),
  constraint term_dates_valid check (starts_on is null or ends_on is null or ends_on >= starts_on)
);

create unique index term_one_open_per_year_idx
  on public.terms (academic_year_id) where is_open;

create table public.students (
  id uuid primary key default gen_random_uuid(),
  student_id text not null unique,
  first_name text not null,
  middle_name text,
  surname text not null,
  gender public.gender not null,
  date_of_birth date,
  date_of_admission date,
  guardian_name text,
  guardian_phone text,
  address text,
  photo_path text,
  status public.student_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index students_name_idx on public.students (surname, first_name);
create index students_status_idx on public.students (status);

create table public.student_enrollments (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete restrict,
  class_id uuid not null references public.classes(id) on delete restrict,
  academic_year_id uuid not null references public.academic_years(id) on delete restrict,
  started_on date not null default current_date,
  ended_on date,
  created_at timestamptz not null default now(),
  unique (student_id, class_id, academic_year_id),
  constraint enrollment_dates_valid check (ended_on is null or ended_on >= started_on)
);

create index student_enrollments_class_year_idx
  on public.student_enrollments (class_id, academic_year_id);
create index student_enrollments_student_year_idx
  on public.student_enrollments (student_id, academic_year_id);
create unique index student_one_active_enrollment_per_year_idx
  on public.student_enrollments (student_id, academic_year_id) where ended_on is null;

create table public.teacher_assignments (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.teacher_details(profile_id) on delete restrict,
  class_id uuid not null references public.classes(id) on delete restrict,
  subject_id uuid not null references public.subjects(id) on delete restrict,
  academic_year_id uuid not null references public.academic_years(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (teacher_id, class_id, subject_id, academic_year_id)
);

create index teacher_assignments_class_subject_year_idx
  on public.teacher_assignments (class_id, subject_id, academic_year_id);

create table public.examinations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  academic_year_id uuid not null references public.academic_years(id) on delete restrict,
  term_id uuid not null,
  class_id uuid not null references public.classes(id) on delete restrict,
  subject_id uuid not null references public.subjects(id) on delete restrict,
  starts_on date,
  ends_on date,
  status public.examination_status not null default 'draft',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (term_id, academic_year_id)
    references public.terms(id, academic_year_id) on delete restrict,
  unique (name, term_id, class_id, subject_id),
  constraint examination_dates_valid check (starts_on is null or ends_on is null or ends_on >= starts_on)
);

create index examinations_year_term_class_status_idx
  on public.examinations (academic_year_id, term_id, class_id, status);

create table public.examination_results (
  id uuid primary key default gen_random_uuid(),
  examination_id uuid not null references public.examinations(id) on delete restrict,
  student_id uuid not null references public.students(id) on delete restrict,
  teacher_id uuid not null references public.teacher_details(profile_id) on delete restrict,
  individual_test numeric(5,2),
  group_work numeric(5,2),
  class_test numeric(5,2),
  project numeric(5,2),
  raw_sba numeric(5,2),
  scaled_sba smallint,
  examination_mark numeric(5,2),
  scaled_examination numeric(5,2),
  overall_total numeric(6,2),
  position integer,
  status public.result_status not null default 'draft',
  review_comment text,
  reviewed_by uuid references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (examination_id, student_id),
  constraint individual_test_range check (individual_test is null or individual_test between 0 and 15),
  constraint group_work_range check (group_work is null or group_work between 0 and 15),
  constraint class_test_range check (class_test is null or class_test between 0 and 15),
  constraint project_range check (project is null or project between 0 and 15),
  constraint examination_mark_range check (examination_mark is null or examination_mark between 0 and 100),
  constraint result_totals_range check (
    (raw_sba is null or raw_sba between 0 and 60)
    and (scaled_sba is null or scaled_sba between 0 and 50)
    and (scaled_examination is null or scaled_examination between 0 and 50)
    and (overall_total is null or overall_total between 0 and 100)
  ),
  constraint returned_result_requires_comment check (
    status <> 'returned' or nullif(btrim(review_comment), '') is not null
  ),
  constraint submitted_result_requires_marks check (
    status <> 'submitted'
    or (
      individual_test is not null and group_work is not null
      and class_test is not null and project is not null
      and examination_mark is not null
    )
  )
);

create index examination_results_status_exam_idx
  on public.examination_results (status, examination_id);
create index examination_results_student_status_idx
  on public.examination_results (student_id, status);

create table public.result_workflow_events (
  id uuid primary key default gen_random_uuid(),
  result_id uuid not null references public.examination_results(id) on delete restrict,
  actor_id uuid not null references public.profiles(id) on delete restrict,
  action text not null,
  comment text,
  created_at timestamptz not null default now()
);

create index result_workflow_events_result_created_idx
  on public.result_workflow_events (result_id, created_at);

create table public.grading_scales (
  id uuid primary key default gen_random_uuid(),
  grade text not null unique,
  min_mark numeric(5,2) not null,
  max_mark numeric(5,2) not null,
  remark text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint grading_scale_range_valid check (min_mark >= 0 and max_mark <= 100 and max_mark >= min_mark)
);

create table public.school_settings (
  id text primary key default 'school' check (id = 'school'),
  school_name text not null default 'Barekuma D/A JHS',
  address text,
  location text,
  telephone text,
  email text,
  headteacher_name text,
  logo_path text,
  next_term_reopening_date date,
  sba_rounding_convention text not null default 'HALF_UP'
    check (sba_rounding_convention in ('HALF_UP')),
  updated_at timestamptz not null default now()
);

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id text,
  details jsonb,
  created_at timestamptz not null default now()
);

create index audit_logs_created_idx on public.audit_logs (created_at);
create index audit_logs_user_created_idx on public.audit_logs (user_id, created_at);
create index audit_logs_entity_idx on public.audit_logs (entity_type, entity_id);

create function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''), coalesce(new.email, 'School user'))
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_auth_user();

revoke all on function public.handle_new_auth_user() from public, anon, authenticated;

create function public.is_current_user_role(required_role public.app_role)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles
    where id = (select auth.uid())
      and role = required_role
      and is_active
  );
$$;

revoke all on function public.is_current_user_role(public.app_role) from public, anon;
grant execute on function public.is_current_user_role(public.app_role) to authenticated;

create function public.calculate_result_totals()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.individual_test is not null
     and new.group_work is not null
     and new.class_test is not null
     and new.project is not null then
    new.raw_sba := new.individual_test + new.group_work + new.class_test + new.project;
    new.scaled_sba := round((new.raw_sba / 60) * 50)::smallint;
  else
    new.raw_sba := null;
    new.scaled_sba := null;
  end if;

  if new.examination_mark is null then
    new.scaled_examination := null;
  else
    new.scaled_examination := new.examination_mark / 2;
  end if;

  if new.scaled_sba is null or new.scaled_examination is null then
    new.overall_total := null;
  else
    new.overall_total := new.scaled_sba + new.scaled_examination;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

create trigger examination_results_calculate_totals
  before insert or update
  on public.examination_results
  for each row execute function public.calculate_result_totals();

revoke all on function public.calculate_result_totals() from public, anon, authenticated;

create function public.prevent_teacher_review_edits()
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
    if new.status not in ('draft', 'submitted') then
      raise exception 'Teachers cannot approve or return results';
    end if;
    new.position := old.position;
    new.review_comment := old.review_comment;
    new.reviewed_by := old.reviewed_by;
  end if;
  return new;
end;
$$;

revoke all on function public.prevent_teacher_review_edits() from public, anon, authenticated;

create trigger examination_results_prevent_teacher_review_edits
  before update on public.examination_results
  for each row execute function public.prevent_teacher_review_edits();

create function public.log_result_workflow()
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
  elsif new.status is distinct from old.status and new.status = 'submitted' then
    event_action := 'SUBMITTED';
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

revoke all on function public.log_result_workflow() from public, anon, authenticated;

create trigger examination_results_log_workflow
  after insert or update on public.examination_results
  for each row execute function public.log_result_workflow();

create function public.review_result(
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
  next_status public.result_status;
begin
  if not public.is_current_user_role('headteacher'::public.app_role) then
    raise exception 'Only an active headteacher can review results' using errcode = '42501';
  end if;
  if decision not in ('approve', 'return') then
    raise exception 'Decision must be approve or return' using errcode = '22023';
  end if;
  if decision = 'return' and nullif(btrim(reviewer_comment), '') is null then
    raise exception 'A comment is required when returning results' using errcode = '22023';
  end if;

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

alter table public.profiles enable row level security;
alter table public.teacher_details enable row level security;
alter table public.classes enable row level security;
alter table public.subjects enable row level security;
alter table public.academic_years enable row level security;
alter table public.terms enable row level security;
alter table public.students enable row level security;
alter table public.student_enrollments enable row level security;
alter table public.teacher_assignments enable row level security;
alter table public.examinations enable row level security;
alter table public.examination_results enable row level security;
alter table public.result_workflow_events enable row level security;
alter table public.grading_scales enable row level security;
alter table public.school_settings enable row level security;
alter table public.audit_logs enable row level security;

create policy "Profiles are visible to their owner and school leaders"
  on public.profiles for select to authenticated
  using (
    id = (select auth.uid())
    or public.is_current_user_role('admin'::public.app_role)
    or public.is_current_user_role('headteacher'::public.app_role)
  );
create policy "Admins update profiles"
  on public.profiles for update to authenticated
  using (public.is_current_user_role('admin'::public.app_role))
  with check (public.is_current_user_role('admin'::public.app_role));

create policy "Teachers and school leaders read teacher details"
  on public.teacher_details for select to authenticated
  using (
    profile_id = (select auth.uid())
    or public.is_current_user_role('admin'::public.app_role)
    or public.is_current_user_role('headteacher'::public.app_role)
  );
create policy "Admins create teacher details"
  on public.teacher_details for insert to authenticated
  with check (public.is_current_user_role('admin'::public.app_role));
create policy "Admins update teacher details"
  on public.teacher_details for update to authenticated
  using (public.is_current_user_role('admin'::public.app_role))
  with check (public.is_current_user_role('admin'::public.app_role));

create policy "Authenticated users read active classes"
  on public.classes for select to authenticated using (
    is_active
    or public.is_current_user_role('admin'::public.app_role)
    or public.is_current_user_role('headteacher'::public.app_role)
  );
create policy "Admins create classes"
  on public.classes for insert to authenticated
  with check (public.is_current_user_role('admin'::public.app_role));
create policy "Admins update classes"
  on public.classes for update to authenticated
  using (public.is_current_user_role('admin'::public.app_role))
  with check (public.is_current_user_role('admin'::public.app_role));

create policy "Authenticated users read active subjects"
  on public.subjects for select to authenticated using (
    is_active
    or public.is_current_user_role('admin'::public.app_role)
    or public.is_current_user_role('headteacher'::public.app_role)
  );
create policy "Admins create subjects"
  on public.subjects for insert to authenticated
  with check (public.is_current_user_role('admin'::public.app_role));
create policy "Admins update subjects"
  on public.subjects for update to authenticated
  using (public.is_current_user_role('admin'::public.app_role))
  with check (public.is_current_user_role('admin'::public.app_role));

create policy "Authenticated users read academic years"
  on public.academic_years for select to authenticated using (true);
create policy "Admins create academic years"
  on public.academic_years for insert to authenticated
  with check (public.is_current_user_role('admin'::public.app_role));
create policy "Admins update academic years"
  on public.academic_years for update to authenticated
  using (public.is_current_user_role('admin'::public.app_role))
  with check (public.is_current_user_role('admin'::public.app_role));

create policy "Authenticated users read terms"
  on public.terms for select to authenticated using (true);
create policy "Admins create terms"
  on public.terms for insert to authenticated
  with check (public.is_current_user_role('admin'::public.app_role));
create policy "Admins update terms"
  on public.terms for update to authenticated
  using (public.is_current_user_role('admin'::public.app_role))
  with check (public.is_current_user_role('admin'::public.app_role));

create policy "School leaders and assigned teachers read students"
  on public.students for select to authenticated
  using (
    public.is_current_user_role('admin'::public.app_role)
    or public.is_current_user_role('headteacher'::public.app_role)
    or exists (
      select 1
      from public.student_enrollments enrollment
      join public.teacher_assignments assignment
        on assignment.class_id = enrollment.class_id
       and assignment.academic_year_id = enrollment.academic_year_id
      where enrollment.student_id = students.id
        and assignment.teacher_id = (select auth.uid())
    )
  );
create policy "Admins create students"
  on public.students for insert to authenticated
  with check (public.is_current_user_role('admin'::public.app_role));
create policy "Admins update students"
  on public.students for update to authenticated
  using (public.is_current_user_role('admin'::public.app_role))
  with check (public.is_current_user_role('admin'::public.app_role));

create policy "School leaders and assigned teachers read enrollments"
  on public.student_enrollments for select to authenticated
  using (
    public.is_current_user_role('admin'::public.app_role)
    or public.is_current_user_role('headteacher'::public.app_role)
    or exists (
      select 1 from public.teacher_assignments assignment
      where assignment.teacher_id = (select auth.uid())
        and assignment.class_id = student_enrollments.class_id
        and assignment.academic_year_id = student_enrollments.academic_year_id
    )
  );
create policy "Admins create enrollments"
  on public.student_enrollments for insert to authenticated
  with check (public.is_current_user_role('admin'::public.app_role));
create policy "Admins update enrollments"
  on public.student_enrollments for update to authenticated
  using (public.is_current_user_role('admin'::public.app_role))
  with check (public.is_current_user_role('admin'::public.app_role));

create policy "Teachers read their assignments and leaders read all"
  on public.teacher_assignments for select to authenticated
  using (
    teacher_id = (select auth.uid())
    or public.is_current_user_role('admin'::public.app_role)
    or public.is_current_user_role('headteacher'::public.app_role)
  );
create policy "Admins create assignments"
  on public.teacher_assignments for insert to authenticated
  with check (public.is_current_user_role('admin'::public.app_role));
create policy "Admins update assignments"
  on public.teacher_assignments for update to authenticated
  using (public.is_current_user_role('admin'::public.app_role))
  with check (public.is_current_user_role('admin'::public.app_role));

create policy "Teachers read assigned examinations and leaders read all"
  on public.examinations for select to authenticated
  using (
    public.is_current_user_role('admin'::public.app_role)
    or public.is_current_user_role('headteacher'::public.app_role)
    or exists (
      select 1 from public.teacher_assignments assignment
      where assignment.teacher_id = (select auth.uid())
        and assignment.class_id = examinations.class_id
        and assignment.subject_id = examinations.subject_id
        and assignment.academic_year_id = examinations.academic_year_id
    )
  );
create policy "Admins create examinations"
  on public.examinations for insert to authenticated
  with check (public.is_current_user_role('admin'::public.app_role));
create policy "Admins update examinations"
  on public.examinations for update to authenticated
  using (public.is_current_user_role('admin'::public.app_role))
  with check (public.is_current_user_role('admin'::public.app_role));

create policy "Teachers read assigned results and leaders read all"
  on public.examination_results for select to authenticated
  using (
    public.is_current_user_role('admin'::public.app_role)
    or public.is_current_user_role('headteacher'::public.app_role)
    or teacher_id = (select auth.uid())
  );

create policy "Assigned teachers save draft results"
  on public.examination_results for insert to authenticated
  with check (
    teacher_id = (select auth.uid())
    and status = 'draft'
    and exists (
      select 1
      from public.examinations examination
      join public.terms term
        on term.id = examination.term_id
       and term.academic_year_id = examination.academic_year_id
      join public.teacher_assignments assignment
        on assignment.class_id = examination.class_id
       and assignment.subject_id = examination.subject_id
       and assignment.academic_year_id = examination.academic_year_id
       and assignment.teacher_id = (select auth.uid())
      join public.student_enrollments enrollment
        on enrollment.class_id = examination.class_id
       and enrollment.academic_year_id = examination.academic_year_id
       and enrollment.student_id = examination_results.student_id
      where examination.id = examination_results.examination_id
        and examination.status = 'open'
        and term.is_open
    )
  );

create policy "Assigned teachers edit drafts and returned results"
  on public.examination_results for update to authenticated
  using (
    teacher_id = (select auth.uid())
    and status in ('draft', 'returned')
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
    and status in ('draft', 'submitted')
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
      where examination.id = examination_results.examination_id
        and examination.status = 'open'
        and term.is_open
    )
  );

create policy "Users read workflow events for accessible results"
  on public.result_workflow_events for select to authenticated
  using (
    public.is_current_user_role('admin'::public.app_role)
    or public.is_current_user_role('headteacher'::public.app_role)
    or exists (
      select 1 from public.examination_results result
      where result.id = result_workflow_events.result_id
        and result.teacher_id = (select auth.uid())
    )
  );

create policy "Authenticated users read grading scales"
  on public.grading_scales for select to authenticated using (
    is_active
    or public.is_current_user_role('admin'::public.app_role)
    or public.is_current_user_role('headteacher'::public.app_role)
  );
create policy "Admins create grading scales"
  on public.grading_scales for insert to authenticated
  with check (public.is_current_user_role('admin'::public.app_role));
create policy "Admins update grading scales"
  on public.grading_scales for update to authenticated
  using (public.is_current_user_role('admin'::public.app_role))
  with check (public.is_current_user_role('admin'::public.app_role));

create policy "Authenticated users read school settings"
  on public.school_settings for select to authenticated using (true);
create policy "Admins create school settings"
  on public.school_settings for insert to authenticated
  with check (public.is_current_user_role('admin'::public.app_role));
create policy "Admins update school settings"
  on public.school_settings for update to authenticated
  using (public.is_current_user_role('admin'::public.app_role))
  with check (public.is_current_user_role('admin'::public.app_role));

create policy "Admins read audit logs"
  on public.audit_logs for select to authenticated
  using (public.is_current_user_role('admin'::public.app_role));

grant usage on schema public to authenticated;
grant select, update on table public.profiles to authenticated;
grant select, insert, update on table
  public.teacher_details,
  public.classes,
  public.subjects,
  public.academic_years,
  public.terms,
  public.students,
  public.student_enrollments,
  public.teacher_assignments,
  public.examinations,
  public.examination_results,
  public.grading_scales,
  public.school_settings
to authenticated;
grant select on table public.result_workflow_events, public.audit_logs to authenticated;
