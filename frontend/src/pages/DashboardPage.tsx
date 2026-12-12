import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  BookOpen,
  ClipboardCheck,
  Clock3,
  GraduationCap,
  Layers3,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import { Link } from "react-router-dom";
import { useAuth, type Profile, type UserRole } from "../auth/AuthProvider";
import { supabase } from "../lib/supabase";

type Stat = {
  label: string;
  value: number;
  note: string;
  icon: LucideIcon;
  tone: "green" | "gold" | "lavender" | "blue";
};

type ClassCount = { id: string; name: string; total: number; subjects?: string[] };
type RecentStudent = { id: string; student_id: string; first_name: string; surname: string; status: string; created_at: string };
type Activity = { id: string; action: string; entity_type: string; created_at: string };

type DashboardData = {
  stats: Stat[];
  classes: ClassCount[];
  recentStudents: RecentStudent[];
  activities: Activity[];
  yearLabel: string;
  termLabel: string;
};

function assertNoErrors(responses: Array<{ error: { message: string } | null }>) {
  const failed = responses.find((response) => response.error);
  if (failed?.error) throw new Error(failed.error.message);
}

function teacherClassLabel(name: string) {
  const formMatch = name.match(/^(?:JHS|Form)\s*([123])$/i);
  return formMatch ? `Form ${formMatch[1]}` : name;
}

function relatedAcademicYearId(value: unknown): string | undefined {
  const relation = Array.isArray(value) ? value[0] : value;
  if (typeof relation !== "object" || relation === null || !("academic_year_id" in relation)) {
    return undefined;
  }
  const yearId = relation.academic_year_id;
  return typeof yearId === "string" ? yearId : undefined;
}

async function loadAdminDashboard(role: "admin" | "headteacher"): Promise<DashboardData> {
  const [
    studentCount,
    teacherCount,
    classCount,
    subjectCount,
    openExamCount,
    submittedCount,
    classResponse,
    enrollmentResponse,
    yearResponse,
  ] = await Promise.all([
    supabase.from("students").select("id", { count: "exact", head: true }).eq("status", "active"),
    supabase.from("profiles").select("id", { count: "exact", head: true }).eq("role", "teacher").eq("is_active", true),
    supabase.from("classes").select("id", { count: "exact", head: true }).eq("is_active", true),
    supabase.from("subjects").select("id", { count: "exact", head: true }).eq("is_active", true),
    supabase.from("examinations").select("id, academic_year_id").eq("status", "open"),
    supabase.from("examination_results").select("id, examinations!inner(academic_year_id)").eq("status", "submitted"),
    supabase.from("classes").select("id, name").eq("is_active", true).order("display_order"),
    supabase.from("student_enrollments").select("class_id, academic_year_id").is("ended_on", null),
    supabase.from("academic_years").select("id, name").eq("is_active", true).maybeSingle(),
  ]);
  assertNoErrors([
    studentCount, teacherCount, classCount, subjectCount, openExamCount, submittedCount,
    classResponse, enrollmentResponse, yearResponse,
  ]);

  let termLabel = "No term open";
  if (yearResponse.data) {
    const termResponse = await supabase
      .from("terms")
      .select("number")
      .eq("academic_year_id", yearResponse.data.id)
      .eq("is_open", true)
      .maybeSingle();
    if (termResponse.error) throw new Error(termResponse.error.message);
    if (termResponse.data) termLabel = `${titleCase(termResponse.data.number)} Term`;
  }

  const countsByClass = new Map<string, number>();
  for (const enrollment of enrollmentResponse.data ?? []) {
    if (yearResponse.data && enrollment.academic_year_id !== yearResponse.data.id) continue;
    countsByClass.set(enrollment.class_id, (countsByClass.get(enrollment.class_id) ?? 0) + 1);
  }
  const classes = (classResponse.data ?? []).map((schoolClass) => ({
    ...schoolClass,
    total: countsByClass.get(schoolClass.id) ?? 0,
  }));

  let recentStudents: RecentStudent[] = [];
  let activities: Activity[] = [];
  if (role === "admin") {
    const [studentsResponse, activityResponse] = await Promise.all([
      supabase
        .from("students")
        .select("id, student_id, first_name, surname, status, created_at")
        .order("created_at", { ascending: false })
        .limit(5),
      supabase
        .from("audit_logs")
        .select("id, action, entity_type, created_at")
        .order("created_at", { ascending: false })
        .limit(5),
    ]);
    assertNoErrors([studentsResponse, activityResponse]);
    recentStudents = studentsResponse.data ?? [];
    activities = activityResponse.data ?? [];
  } else {
    const resultResponse = await supabase
      .from("examination_results")
      .select("id, status, updated_at")
      .order("updated_at", { ascending: false })
      .limit(5);
    if (resultResponse.error) throw new Error(resultResponse.error.message);
    activities = (resultResponse.data ?? []).map((result) => ({
      id: result.id,
      action: result.status.toUpperCase(),
      entity_type: "Examination result",
      created_at: result.updated_at,
    }));
  }

  return {
    stats: [
      { label: "Active students", value: studentCount.count ?? 0, note: "Currently enrolled", icon: UsersRound, tone: "green" },
      { label: "Teachers", value: teacherCount.count ?? 0, note: "School teaching staff", icon: GraduationCap, tone: "lavender" },
      { label: "Classes", value: classCount.count ?? 0, note: "Active class groups", icon: Layers3, tone: "gold" },
      { label: "Subjects", value: subjectCount.count ?? 0, note: "Active subjects", icon: BookOpen, tone: "blue" },
      {
        label: "Open examinations",
        value: (openExamCount.data ?? []).filter((item) => !yearResponse.data || item.academic_year_id === yearResponse.data.id).length,
        note: "Available for mark entry",
        icon: ClipboardCheck,
        tone: "green",
      },
      {
        label: "Awaiting review",
        value: (submittedCount.data ?? []).filter((item) => {
          const yearId = relatedAcademicYearId(item.examinations);
          return !yearResponse.data || yearId === yearResponse.data.id;
        }).length,
        note: "Submitted for approval",
        icon: Clock3,
        tone: "gold",
      },
    ],
    classes,
    recentStudents,
    activities,
    yearLabel: yearResponse.data?.name ?? "Academic year not set",
    termLabel,
  };
}

async function loadTeacherDashboard(userId: string): Promise<DashboardData> {
  const [
    assignmentResponse,
    openExamResponse,
    resultResponse,
    yearResponse,
  ] = await Promise.all([
    supabase.from("teacher_assignments").select("class_id, subject_id, academic_year_id"),
    supabase.from("examinations").select("id, academic_year_id").eq("status", "open"),
    supabase
      .from("examination_results")
      .select("id, status, updated_at, examinations!inner(academic_year_id)")
      .eq("teacher_id", userId),
    supabase.from("academic_years").select("id, name").eq("is_active", true).maybeSingle(),
  ]);
  assertNoErrors([assignmentResponse, openExamResponse, resultResponse, yearResponse]);

  let termLabel = "No term open";
  if (yearResponse.data) {
    const termResponse = await supabase
      .from("terms")
      .select("number")
      .eq("academic_year_id", yearResponse.data.id)
      .eq("is_open", true)
      .maybeSingle();
    if (termResponse.error) throw new Error(termResponse.error.message);
    if (termResponse.data) termLabel = `${titleCase(termResponse.data.number)} Term`;
  }

  const assignments = (assignmentResponse.data ?? []).filter((assignment) =>
    yearResponse.data ? assignment.academic_year_id === yearResponse.data.id : false,
  );
  const classesAssigned = new Set(assignments.map((assignment) => assignment.class_id)).size;
  const subjectsAssigned = new Set(assignments.map((assignment) => assignment.subject_id)).size;
  const examinations = (openExamResponse.data ?? []).filter((examination) =>
    yearResponse.data ? examination.academic_year_id === yearResponse.data.id : false,
  );
  const teacherResults = (resultResponse.data ?? []).filter((result) => {
    const yearId = relatedAcademicYearId(result.examinations);
    return !yearResponse.data || yearId === yearResponse.data.id;
  });
  const countStatus = (target: string) => teacherResults.filter((result) => result.status === target).length;
  const classIds = [...new Set(assignments.map((assignment) => assignment.class_id))];
  const subjectIds = [...new Set(assignments.map((assignment) => assignment.subject_id))];
  let classes: ClassCount[] = [];
  if (classIds.length && yearResponse.data) {
    const [classResponse, enrollmentResponse, subjectResponse] = await Promise.all([
      supabase.from("classes").select("id, name").in("id", classIds).eq("is_active", true).order("display_order"),
      supabase
        .from("student_enrollments")
        .select("class_id, academic_year_id")
        .in("class_id", classIds)
        .eq("academic_year_id", yearResponse.data.id)
        .is("ended_on", null),
      supabase.from("subjects").select("id, name").in("id", subjectIds).order("name"),
    ]);
    assertNoErrors([classResponse, enrollmentResponse, subjectResponse]);
    const enrollmentCounts = new Map<string, number>();
    for (const enrollment of enrollmentResponse.data ?? []) {
      enrollmentCounts.set(enrollment.class_id, (enrollmentCounts.get(enrollment.class_id) ?? 0) + 1);
    }
    const subjectNames = new Map((subjectResponse.data ?? []).map((subject) => [subject.id, subject.name]));
    classes = (classResponse.data ?? []).map((schoolClass) => ({
      ...schoolClass,
      total: enrollmentCounts.get(schoolClass.id) ?? 0,
      subjects: [...new Set(assignments.filter((assignment) => assignment.class_id === schoolClass.id)
        .map((assignment) => subjectNames.get(assignment.subject_id)).filter((name): name is string => Boolean(name)))],
    }));
  }
  const activities = teacherResults
    .sort((left, right) => right.updated_at.localeCompare(left.updated_at))
    .slice(0, 5)
    .map((result) => ({
      id: result.id,
      action: result.status.toUpperCase(),
      entity_type: "Examination result",
      created_at: result.updated_at,
    }));

  return {
    stats: [
      { label: "Assigned classes", value: classesAssigned, note: "Classes assigned to you", icon: Layers3, tone: "green" },
      { label: "Assigned subjects", value: subjectsAssigned, note: "Subjects assigned to you", icon: BookOpen, tone: "lavender" },
      { label: "Open examinations", value: examinations.length, note: "Available for mark entry", icon: ClipboardCheck, tone: "gold" },
      { label: "Draft marks", value: countStatus("draft"), note: "Saved, not submitted", icon: Clock3, tone: "blue" },
      { label: "Awaiting review", value: countStatus("submitted"), note: "Submitted to headteacher", icon: ClipboardCheck, tone: "green" },
      { label: "Returned", value: countStatus("returned"), note: "Needs your attention", icon: Clock3, tone: "gold" },
      { label: "Approved", value: countStatus("approved"), note: "Reviewed results", icon: GraduationCap, tone: "lavender" },
    ],
    classes,
    recentStudents: [],
    activities,
    yearLabel: yearResponse.data?.name ?? "Academic year not set",
    termLabel,
  };
}

function titleCase(value: string) {
  return value.charAt(0).toUpperCase() + value.slice(1).toLowerCase();
}

function formatTime(value: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

function buildDashboard(profile: Profile, userId: string) {
  return profile.role === "teacher"
    ? loadTeacherDashboard(userId)
    : loadAdminDashboard(profile.role);
}

export function DashboardPage() {
  const { profile, session } = useAuth();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!profile || !session) return;
    let active = true;
    setLoading(true);
    setError(null);
    void buildDashboard(profile, session.user.id)
      .then((result) => {
        if (active) setData(result);
      })
      .catch((loadError: unknown) => {
        if (active) {
          setData(null);
          setError(loadError instanceof Error ? loadError.message : "Unable to load dashboard data.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [profile, session, retry]);

  const dateLabel = useMemo(
    () => new Intl.DateTimeFormat(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date()),
    [],
  );

  if (!profile) return null;
  const firstName = profile.full_name.trim().split(/\s+/)[0] || "there";
  const greeting = new Date().getHours() < 12 ? "Good morning" : new Date().getHours() < 17 ? "Good afternoon" : "Good evening";
  const dashboardTitle = profile.role === "teacher"
    ? "Your teaching overview"
    : profile.role === "headteacher"
      ? "School review overview"
      : "School overview";
  const actionLink = profile.role === "teacher" ? "/examinations" : "/results";
  const actionText = profile.role === "teacher" ? "Enter marks" : profile.role === "headteacher" ? "Review results" : "Manage results";
  const activityTitle = profile.role === "teacher"
    ? "Your submissions"
    : profile.role === "headteacher"
      ? "Recent results"
      : "School activity";

  return (
    <div className="dashboard-page">
      <div className="page-heading-row">
        <div>
          <p className="eyebrow">DASHBOARD</p>
          <h1>{dashboardTitle}</h1>
          <p className="page-date">{dateLabel}</p>
        </div>
        <div className="term-pill">
          <span className="term-dot" />
          <span>{data ? `${data.yearLabel} · ${data.termLabel}` : "School term"}</span>
        </div>
      </div>

      <section className="welcome-banner">
        <div className="welcome-copy">
          <span className="banner-label">BAREKUMA D/A J.H.S</span>
          <h2>{greeting}, {firstName}</h2>
          <p>
            {profile.role === "teacher"
              ? "Here’s a quick look at your classes and assessment work."
              : profile.role === "headteacher"
                ? "Review school progress and keep assessment work moving."
                : "A clear view of your school records, assessments, and results."}
          </p>
          <Link className="button button-dark" to={actionLink}>
            {actionText}
            <ArrowRight size={16} />
          </Link>
        </div>
        <div className="welcome-illustration" aria-hidden="true">
          <div className="illustration-sun" />
          <div className="illustration-book">
            <BookOpen size={54} strokeWidth={1.3} />
          </div>
          <span className="illustration-star star-one">✦</span>
          <span className="illustration-star star-two">✦</span>
          <span className="illustration-leaf" />
        </div>
      </section>

      {error && (
        <section className="dashboard-error" role="alert">
          <div>
            <strong>Couldn’t load live school data</strong>
            <p>{error}</p>
            <span>Check that the Supabase migration has been run and your account has the right role.</span>
          </div>
          <button className="button button-outline" onClick={() => setRetry((value) => value + 1)}>Try again</button>
        </section>
      )}

      <div className="section-title-row">
        <div>
          <p className="eyebrow">AT A GLANCE</p>
          <h2>School statistics</h2>
        </div>
        <span className="live-label"><span /> Live from Supabase</span>
      </div>

      <section className={`stats-grid ${profile.role === "teacher" ? "stats-grid-teacher" : ""}`}>
        {(data?.stats ?? []).map((stat) => <StatCard key={stat.label} stat={stat} role={profile.role} />)}
        {loading && Array.from({ length: profile.role === "teacher" ? 6 : 6 }, (_, index) => (
          <div className="stat-card stat-card-loading" key={`loading-${index}`} aria-hidden="true">
            <span className="skeleton skeleton-icon" />
            <span className="skeleton skeleton-label" />
            <span className="skeleton skeleton-number" />
          </div>
        ))}
        {!loading && !error && data?.stats.length === 0 && <p className="muted-copy">No dashboard statistics are available for this account.</p>}
      </section>

      <section className="dashboard-panels">
        <div className="panel class-panel">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">ENROLMENT</p>
              <h2>{profile.role === "teacher" ? "Students in your classes" : "Students by class"}</h2>
            </div>
            <span className="panel-icon"><UsersRound size={18} /></span>
          </div>
          {loading ? (
            <div className="panel-loading"><span className="skeleton skeleton-line" /><span className="skeleton skeleton-line" /><span className="skeleton skeleton-line" /></div>
          ) : error ? (
            <p className="muted-copy">Class totals are unavailable while the dashboard data is loading.</p>
          ) : data?.classes.length ? (
            <div className="class-bars">
              {data.classes.map((schoolClass) => {
                const max = Math.max(...data.classes.map((item) => item.total), 1);
                const percent = schoolClass.total === 0 ? 0 : Math.max(6, (schoolClass.total / max) * 100);
                return (
                  <Link className="class-bar-row class-bar-link" key={schoolClass.id} to={`/students?classId=${encodeURIComponent(schoolClass.id)}`} aria-label={`View students in ${schoolClass.name}`}>
                    <div className="class-bar-label">
                      <span>{profile.role === "teacher" ? teacherClassLabel(schoolClass.name) : schoolClass.name}
                        {profile.role === "teacher" && schoolClass.subjects?.length ? <small className="class-bar-subjects">{schoolClass.subjects.join(" · ")}</small> : null}
                      </span>
                      <strong>{schoolClass.total}</strong>
                    </div>
                    <div className="class-bar-track" role="progressbar" aria-label={`${schoolClass.name} active students`} aria-valuenow={schoolClass.total} aria-valuemin={0} aria-valuemax={max}>
                      <span style={{ width: `${percent}%` }} />
                    </div>
                  </Link>
                );
              })}
            </div>
          ) : (
            <EmptyPanel
              text={profile.role === "teacher"
                ? "Class enrolment appears here once your active academic year and assignments are set."
                : "No classes have been added yet."}
            />
          )}
        </div>

        <div className="panel activity-panel">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">RECENT UPDATES</p>
              <h2>{activityTitle}</h2>
            </div>
            <span className="panel-icon panel-icon-lilac"><Clock3 size={18} /></span>
          </div>
          {loading ? (
            <div className="panel-loading"><span className="skeleton skeleton-line" /><span className="skeleton skeleton-line" /><span className="skeleton skeleton-line" /></div>
          ) : error ? (
            <p className="muted-copy">Recent activity is unavailable while the dashboard data is loading.</p>
          ) : data?.activities.length ? (
            <ul className="activity-list">
              {data.activities.map((activity) => (
                <li key={activity.id}>
                  <span className="activity-dot" />
                  <div>
                    <strong>{formatAction(activity.action)}</strong>
                    <span>{activity.entity_type} · {formatTime(activity.created_at)}</span>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <div className="activity-empty">
              <span className="empty-icon"><ClipboardCheck size={21} /></span>
              <p>{profile.role === "admin" ? "Activity will appear here as school records are updated." : "No results are waiting in your activity yet."}</p>
              <Link to={profile.role === "teacher" ? "/results" : "/results"}>View results <ArrowRight size={14} /></Link>
            </div>
          )}
        </div>
      </section>

      {profile.role === "admin" && (
        <section className="panel recent-panel">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">STUDENT RECORDS</p>
              <h2>Recently added students</h2>
            </div>
            <Link className="panel-link" to="/students">View all <ArrowRight size={15} /></Link>
          </div>
          {loading ? (
            <div className="panel-loading"><span className="skeleton skeleton-line" /><span className="skeleton skeleton-line" /></div>
          ) : error ? (
            <p className="muted-copy">Student records are unavailable while the dashboard data is loading.</p>
          ) : data?.recentStudents.length ? (
            <div className="table-scroll">
              <table className="simple-table">
                <thead><tr><th>Student</th><th>Student ID</th><th>Registered</th><th>Status</th></tr></thead>
                <tbody>
                  {data.recentStudents.map((student) => (
                    <tr key={student.id}>
                      <td><span className="table-avatar">{student.first_name[0]}{student.surname[0]}</span>{student.first_name} {student.surname}</td>
                      <td className="table-id">{student.student_id}</td>
                      <td>{formatTime(student.created_at)}</td>
                      <td><span className={`status-badge status-${student.status}`}>{titleCase(student.status)}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyPanel text="No student records yet. Newly registered students will appear here." />
          )}
        </section>
      )}
    </div>
  );
}

function StatCard({ stat, role }: { stat: Stat; role: UserRole }) {
  const Icon = stat.icon;
  const path = statPagePath(role, stat.label);
  return (
    <Link className="stat-card-link" to={path} aria-label={`${stat.label}: ${stat.value}. Open details`}>
      <article className="stat-card">
        <div className={`stat-icon stat-icon-${stat.tone}`}><Icon size={20} strokeWidth={1.8} /></div>
        <div className="stat-label">{stat.label}</div>
        <div className="stat-value">{stat.value.toLocaleString()}</div>
        <div className="stat-note">{stat.note}</div>
      </article>
    </Link>
  );
}

function statPagePath(role: UserRole, label: string) {
  if (label.includes("student")) return "/students";
  if (label === "Teachers") return "/teachers";
  if (label.toLowerCase().includes("class") || label.toLowerCase().includes("subject")) return "/classes";
  if (label.includes("examination")) return "/examinations";
  if (label === "Approved") return "/results";
  return role === "teacher" ? "/submissions" : "/results";
}

function EmptyPanel({ text }: { text: string }) {
  return <div className="empty-panel"><span className="empty-icon"><Layers3 size={20} /></span><p>{text}</p></div>;
}

function formatAction(action: string) {
  return action
    .toLowerCase()
    .split("_")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}
