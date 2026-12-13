create table public.student_term_reports (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null,
  class_id uuid not null,
  academic_year_id uuid not null,
  term_id uuid not null,
  attendance_open_days integer,
  attendance_present_days integer,
  attitude text not null default '',
  conduct text not null default '',
  interest text not null default '',
  class_teacher_remarks text not null default '',
  headteacher_remarks text not null default '',
  promoted_to text not null default '',
  next_term_begins date,
  vacation_begins date,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  updated_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (student_id, academic_year_id, term_id),
  foreign key (student_id, class_id, academic_year_id)
    references public.student_enrollments(student_id, class_id, academic_year_id)
    on delete restrict,
  foreign key (term_id, academic_year_id)
    references public.terms(id, academic_year_id)
    on delete restrict,
  constraint report_attendance_nonnegative check (
    (attendance_open_days is null or attendance_open_days >= 0)
    and (attendance_present_days is null or attendance_present_days >= 0)
  ),
  constraint report_attendance_within_open_days check (
    attendance_open_days is null
    or attendance_present_days is null
    or attendance_present_days <= attendance_open_days
  ),
  constraint report_card_text_limits check (
    length(attitude) <= 1000
    and length(conduct) <= 1000
    and length(interest) <= 1000
    and length(class_teacher_remarks) <= 2000
    and length(headteacher_remarks) <= 2000
    and length(promoted_to) <= 120
  )
);

create index student_term_reports_class_period_idx
  on public.student_term_reports(class_id, academic_year_id, term_id);

create or replace function public.update_student_term_report_metadata()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  new.updated_by := (select auth.uid());
  return new;
end;
$$;

revoke all on function public.update_student_term_report_metadata() from public, anon, authenticated;

create trigger student_term_reports_update_metadata
  before update on public.student_term_reports
  for each row execute function public.update_student_term_report_metadata();

alter table public.student_term_reports enable row level security;

create policy "School leaders read terminal reports"
  on public.student_term_reports for select to authenticated
  using (
    public.is_current_user_role('admin'::public.app_role)
    or public.is_current_user_role('headteacher'::public.app_role)
  );

create policy "Admins create terminal reports"
  on public.student_term_reports for insert to authenticated
  with check (public.is_current_user_role('admin'::public.app_role));

create policy "Admins update terminal reports"
  on public.student_term_reports for update to authenticated
  using (public.is_current_user_role('admin'::public.app_role))
  with check (public.is_current_user_role('admin'::public.app_role));

grant select, insert, update on table public.student_term_reports to authenticated;
