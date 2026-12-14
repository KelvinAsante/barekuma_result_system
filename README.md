# Barekuma D/A JHS Examinations

The backend is Supabase-native: Supabase Auth manages users and sessions, and Supabase PostgreSQL stores school data. There is no custom Express login or password table. Database access is protected by PostgreSQL Row Level Security (RLS).

## Set up the Supabase backend

1. Create a Supabase project.
2. In the Supabase Dashboard, open **SQL Editor** and run the SQL files in this order, each in its own query: `supabase/migrations/20261210212000_initial_schema.sql`, `supabase/migrations/20261211013000_student_registration.sql`, `supabase/migrations/20261211020000_academic_management.sql`, `supabase/migrations/20261211030000_exam_workflow.sql`, `supabase/migrations/20261211040000_default_subjects_and_student_ids.sql`, `supabase/migrations/20261211050000_student_registration_form.sql`, `supabase/migrations/20261211060000_student_delete.sql`, `supabase/migrations/20261212010000_teacher_self_registration.sql`, `supabase/migrations/20261213010000_sba_competition_positions.sql`, `supabase/migrations/20261213020000_sba_live_positions.sql`, `supabase/migrations/20261213030000_teacher_publish_results.sql`, `supabase/migrations/20261213040000_staff_ids_and_gender_choices.sql`, `supabase/migrations/20261213050000_term_report_cards.sql`, then `supabase/seed.sql`.
3. In **Authentication → Providers → Email**, configure email sign-in. Disable public sign-ups for a school-managed system.
4. The database creates a `profiles` row when an Auth user is created. New profiles default to the `teacher` role. To designate the initial administrator, find their Auth user UUID in **Authentication → Users**, then run this in SQL Editor:

   ```sql
   update public.profiles
   set role = 'admin', is_active = true
   where id = 'AUTH_USER_UUID';
   ```

5. To connect the frontend, copy `frontend/.env.example` to `frontend/.env.local` and fill in the **Project URL** and **publishable key** from **Project Settings → API Keys**. Make sure `.env.local` is in the `frontend` folder (not the repository root):

   ```dotenv
   VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
   VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
   ```

   [`frontend/src/lib/supabase.ts`](frontend/src/lib/supabase.ts) initializes `@supabase/supabase-js`; [`frontend/src/lib/auth.ts`](frontend/src/lib/auth.ts) calls Supabase Auth for sign-in, sign-out, and password reset. Supabase Auth handles session persistence and refresh.

   Install dependencies and start the interface with:

   ```powershell
   Set-Location frontend
   npm install
   npm run dev
   ```

   Open the local URL Vite prints (usually `http://localhost:5173`). In PowerShell from the project root, copy the example config with:

   ```powershell
   Copy-Item frontend\.env.example frontend\.env.local
   ```

   Restart Vite after changing environment variables.    The frontend includes sign-in and password recovery, a Supabase-backed dashboard, student/class/year setup, teacher and report pages, and the examination workflow. Administrators create one SBA examination for each class, subject, academic year, and term; class and subject selections are optional and default to all active classes and subjects. Each subject register lists all enrolled students in that class. Assigned teachers' five raw marks autosave, can be imported from and exported to the system-generated Excel workbook, and can be submitted as complete class registers. Submission publishes results immediately; teachers may correct published marks while both the examination and term remain open. The database calculates the SBA conversion, examination conversion, and overall total; complete results are ranked immediately within their class, subject, academic year, and term, while incomplete results have no position. Configured grades are displayed from the overall total. Admin reports include school and class leaderboards, printable class rankings, and editable per-student terminal report cards. Admins can permanently delete a student and their enrolments only if no examination results exist; student result history is preserved.

## Deploy the frontend to Vercel

Set the Vercel project's **Root Directory** to `frontend`, with build command `npm run build` and output directory `dist`. The `frontend/vercel.json` rewrite sends direct route requests back to the React app, so refreshing or opening paths such as `/teachers` does not return Vercel's 404 page.

The publishable key is intended for client applications; RLS is what protects school data. Never put a `service_role` or secret key in frontend code, source control, or a public environment variable. This project does not need a Supabase service-role key in the browser.

## Teacher accounts and first sign-in

Teachers use **Teacher? Create an account** on the sign-in page to register their name, email, gender, password, and requested class-subject assignments. Staff IDs are generated sequentially by the database. Email verification is not required for this form. A registration stays inactive until an administrator reviews and approves it in **Teachers**. The teacher can sign in and enter examination results only after approval. Gender choices for new student and teacher records are Female or Male; legacy records are preserved.

The database shows only currently unassigned class-subject combinations for the active year and also enforces one teacher per class-subject combination. If another registration claims a combination first, the later registration is rejected and the teacher must reload and choose different combinations. This migration stops on duplicate existing assignments; resolve duplicates before applying it.

First, apply `supabase/migrations/20261212010000_teacher_self_registration.sql` in the Supabase **SQL Editor**. Run the contents of the `.sql` file only; do not enter any CLI commands in the SQL Editor.

Then open PowerShell or the VS Code terminal in the project folder. These deployment commands are for the terminal, not SQL. If the CLI is not installed globally, run it through `npx` (requires Node.js 20 or later):

```powershell
npx --yes supabase@latest login
npx --yes supabase@latest link --project-ref YOUR_PROJECT_REF
npx --yes supabase@latest functions deploy teacher-signup
npx --yes supabase@latest functions deploy create-teacher
npx --yes supabase@latest functions deploy complete-password-change
```

Replace `YOUR_PROJECT_REF` with only the project reference from the Supabase dashboard URL (not the full URL). The CLI may ask for a personal access token; create one in your Supabase account settings, not from the project API keys. Run `link` once per local project; after that, run the function deploy commands whenever you update these functions.

The functions use Supabase’s server-side `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` environment secrets. Confirm those are available in the project’s **Edge Functions → Secrets** settings before deployment. Never copy the service-role key into `frontend/.env.local`, browser code, or a SQL query. Function changes are not active until deployed.

Selecting a class on the dashboard opens the student directory filtered to that class. The class tabs and class selector on the Students page provide the same filter.

## Initial schema

The migrations create school roles/profiles, classes, subjects, school years and terms, students and historical enrollments, teacher details and assignments, examinations, marks, result workflow history, grading scales, school settings, and audit logs. They add database-side SBA calculation and competition ranking, role/assignment-aware RLS policies, secure student registration, atomic year/term management, and secure exam opening and marks submission. Results are published by teacher submission; the follow-up migration allows corrections while the examination and term remain open. The catalog migration inserts Mathematics, English Language, Science (Integrated Science), Social Studies, Computing (formerly ICT), Career Technology, Creative Arts and Design, Religious and Moral Education, and Ghanaian Language into the shared subject catalog. These subjects can be selected for each class; actual teacher assignments still need to be set separately. Student IDs are generated as `BDJ-000001`, `BDJ-000002`, and so on. The registration form collects student name, gender, and class only; existing date, address, and guardian columns are retained in the database for historical records. `seed.sql` inserts JHS 1–3 and the known school name.

If the initial schema is already installed in your project, run only the follow-up migrations you have not run yet: `20261211013000_student_registration.sql`, `20261211020000_academic_management.sql`, `20261211030000_exam_workflow.sql`, `20261211040000_default_subjects_and_student_ids.sql`, `20261211050000_student_registration_form.sql`, `20261211060000_student_delete.sql`, `20261212010000_teacher_self_registration.sql`, `20261213010000_sba_competition_positions.sql`, `20261213020000_sba_live_positions.sql`, `20261213030000_teacher_publish_results.sql`, `20261213040000_staff_ids_and_gender_choices.sql`, and `20261213050000_term_report_cards.sql` (then run `seed.sql` if you have not seeded the school yet). Do not rerun the initial schema migration.

The staff-ID migration sets the next ID after the largest existing numeric ID and preserves older non-numeric IDs. Existing legacy gender values are not rewritten; new records and gender changes are restricted to Female or Male. The report-card migration adds admin-managed, student/year/term-specific attendance, conduct, remarks, promotion, and term-date fields. Run each migration once, in order, and keep the SQL contents in the Supabase SQL Editor (CLI commands belong in PowerShell).

The SBA migration enforces one examination record for each class, subject, academic year, and term. If it reports duplicate examinations, review the records and their marks in Supabase before applying the migration; do not delete exam/result history blindly. The live-positions migration ranks complete results immediately and recalculates positions when marks change. After the migrations, an administrator configures the school's approved grade ranges under **School settings → Grade boundaries**. No grade boundaries are prefilled because the school's approved scale was not supplied.

The schema deliberately does not invent contact details, student/teacher accounts, or grading boundaries. A live Supabase project is required to apply the SQL and verify Auth/RLS behavior end-to-end.
#   b a r e k u m a _ r e s u l t _ s y s t e m  
 