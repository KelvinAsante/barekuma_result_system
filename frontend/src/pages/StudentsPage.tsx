import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
  UserRound,
  UsersRound,
  X,
} from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { useAuth } from "../auth/AuthProvider";
import { supabase } from "../lib/supabase";

type StudentStatus = "active" | "withdrawn" | "transferred" | "inactive" | "completed";
type Gender = "female" | "male" | "other";
type SchoolClass = { id: string; name: string };
type Student = {
  id: string;
  student_id: string;
  first_name: string;
  middle_name: string | null;
  surname: string;
  gender: Gender;
  date_of_admission: string | null;
  guardian_phone: string | null;
  status: StudentStatus;
  created_at: string;
};
type Enrollment = { student_id: string; class_id: string; academic_year_id: string };
type StudentForm = {
  firstName: string;
  middleName: string;
  surname: string;
  gender: Gender | "";
  classId: string;
};

const pageSize = 20;
const statusOptions: Array<{ value: StudentStatus | ""; label: string }> = [
  { value: "", label: "All statuses" },
  { value: "active", label: "Active" },
  { value: "inactive", label: "Inactive" },
  { value: "withdrawn", label: "Withdrawn" },
  { value: "transferred", label: "Transferred" },
  { value: "completed", label: "Completed" },
];

const emptyForm: StudentForm = {
  firstName: "",
  middleName: "",
  surname: "",
  gender: "",
  classId: "",
};

function safeSearchTerm(value: string) {
  return value.replace(/[(),.%_*\\]/g, " ").replace(/\s+/g, " ").trim();
}

function studentName(student: Student) {
  return [student.first_name, student.middle_name, student.surname].filter(Boolean).join(" ");
}

function formatDate(value: string | null) {
  if (!value) return "—";
  return new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" }).format(new Date(`${value}T00:00:00`));
}

function initials(student: Student) {
  return `${student.first_name[0] ?? ""}${student.surname[0] ?? ""}`.toUpperCase();
}

export function StudentsPage() {
  const { profile } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [students, setStudents] = useState<Student[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [activeYear, setActiveYear] = useState<{ id: string; name: string } | null>(null);
  const [total, setTotal] = useState(0);
  const [activeTotal, setActiveTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<StudentStatus | "">("");
  const [classId, setClassId] = useState(() => searchParams.get("classId") ?? "");
  const [page, setPage] = useState(0);
  const [showRegister, setShowRegister] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const isAdmin = profile?.role === "admin";

  const loadStudents = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [classResult, yearResult, activeCountResult] = await Promise.all([
        supabase.from("classes").select("id, name").eq("is_active", true).order("display_order"),
        supabase.from("academic_years").select("id, name").eq("is_active", true).maybeSingle(),
        supabase.from("students").select("id", { count: "exact", head: true }).eq("status", "active"),
      ]);
      if (classResult.error) throw new Error(classResult.error.message);
      if (yearResult.error) throw new Error(yearResult.error.message);
      if (activeCountResult.error) throw new Error(activeCountResult.error.message);
      setClasses(classResult.data ?? []);
      setActiveYear(yearResult.data);
      setActiveTotal(activeCountResult.count ?? 0);

      let enrolledStudentIds: string[] | null = null;
      if (classId) {
        if (!yearResult.data) {
          setStudents([]);
          setEnrollments([]);
          setTotal(0);
          setLoading(false);
          return;
        }
        const enrollmentResult = await supabase
          .from("student_enrollments")
          .select("student_id")
          .eq("class_id", classId)
          .eq("academic_year_id", yearResult.data.id)
          .is("ended_on", null);
        if (enrollmentResult.error) throw new Error(enrollmentResult.error.message);
        enrolledStudentIds = [...new Set((enrollmentResult.data ?? []).map((row) => row.student_id))];
      }

      if (enrolledStudentIds?.length === 0) {
        setStudents([]);
        setEnrollments([]);
        setTotal(0);
        setLoading(false);
        return;
      }

      let query = supabase
        .from("students")
        .select("id, student_id, first_name, middle_name, surname, gender, date_of_admission, guardian_phone, status, created_at", { count: "exact" })
        .order("surname", { ascending: true })
        .order("first_name", { ascending: true });

      if (status) query = query.eq("status", status);
      if (enrolledStudentIds) query = query.in("id", enrolledStudentIds);
      const term = safeSearchTerm(search);
      if (term) {
        query = query.or(`student_id.ilike.%${term}%,first_name.ilike.%${term}%,surname.ilike.%${term}%`);
      }

      const studentsResult = await query.range(page * pageSize, (page + 1) * pageSize - 1);
      if (studentsResult.error) throw new Error(studentsResult.error.message);
      const rows = (studentsResult.data ?? []) as Student[];
      setStudents(rows);
      setTotal(studentsResult.count ?? 0);

      if (!yearResult.data || rows.length === 0) {
        setEnrollments([]);
        return;
      }

      const enrollmentResult = await supabase
        .from("student_enrollments")
        .select("student_id, class_id, academic_year_id")
        .in("student_id", rows.map((row) => row.id))
        .eq("academic_year_id", yearResult.data.id)
        .is("ended_on", null);
      if (enrollmentResult.error) throw new Error(enrollmentResult.error.message);
      setEnrollments((enrollmentResult.data ?? []) as Enrollment[]);
    } catch (loadError) {
      setStudents([]);
      setEnrollments([]);
      setError(loadError instanceof Error ? loadError.message : "Could not load student records.");
    } finally {
      setLoading(false);
    }
  }, [classId, page, refresh, search, status]);

  useEffect(() => {
    void loadStudents();
  }, [loadStudents]);

  useEffect(() => {
    setClassId(searchParams.get("classId") ?? "");
    setPage(0);
  }, [searchParams]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const classNames = useMemo(() => new Map(classes.map((item) => [item.id, item.name])), [classes]);
  const canGoForward = (page + 1) * pageSize < total;

  function selectClass(nextClassId: string) {
    setClassId(nextClassId);
    setPage(0);
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      if (nextClassId) next.set("classId", nextClassId);
      else next.delete("classId");
      return next;
    }, { replace: true });
  }

  async function deleteStudent(student: Student) {
    if (!isAdmin) return;
    if (!window.confirm(`Permanently delete ${studentName(student)} (${student.student_id}) and all enrolments? Students with examination results cannot be deleted because their academic history must be preserved.`)) return;
    setError(null);
    setDeletingId(student.id);
    try {
      const { error: deleteError } = await supabase.rpc("delete_student", { p_student_id: student.id });
      if (deleteError) throw new Error(deleteError.message);
      setToast(`Student ${student.student_id} deleted.`);
      if (students.length === 1 && page > 0) setPage((value) => value - 1);
      setRefresh((value) => value + 1);
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Could not delete this student.");
    } finally {
      setDeletingId(null);
    }
  }

  if (profile?.role === "teacher") {
    return (
      <section className="module-page">
        <p className="eyebrow">TEACHER</p>
        <h1>Students</h1>
        <div className="panel module-panel">
          <span className="module-icon"><UsersRound size={22} /></span>
          <div>
            <h2>Student lists are available from your assigned classes</h2>
            <p>Choose an assigned class from My classes to view its students. Student records are not editable by teachers.</p>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="students-page">
      <div className="page-heading-row students-heading">
        <div>
          <p className="eyebrow">{isAdmin ? "SCHOOL RECORDS" : "SCHOOL DIRECTORY"}</p>
          <h1>Students</h1>
          <p className="page-date">Manage student profiles and current class enrolment.</p>
        </div>
        {isAdmin && (
          <button className="button button-primary" onClick={() => setShowRegister(true)}>
            <Plus size={16} /> Register student
          </button>
        )}
      </div>

      {toast && <div className="student-toast" role="status"><Check size={16} />{toast}</div>}

      <div className="student-class-tabs" role="group" aria-label="Filter students by class">
        <button className={`student-class-tab${classId ? "" : " student-class-tab-active"}`} onClick={() => selectClass("")}>All classes</button>
        {classes.map((schoolClass) => (
          <button key={schoolClass.id} className={`student-class-tab${classId === schoolClass.id ? " student-class-tab-active" : ""}`} onClick={() => selectClass(schoolClass.id)}>
            {schoolClass.name}
          </button>
        ))}
      </div>

      <div className="student-summary">
        <article className="student-summary-card">
          <span className="student-summary-icon"><UsersRound size={18} /></span>
          <div><span>Active students</span><strong>{loading ? "—" : activeTotal.toLocaleString()}</strong></div>
        </article>
        <article className="student-summary-card">
          <span className="student-summary-icon student-summary-icon-gold"><UserRound size={18} /></span>
          <div><span>Showing records</span><strong>{loading ? "—" : total.toLocaleString()}</strong></div>
        </article>
        <article className="student-summary-card student-year-card">
          <span className="student-summary-icon student-summary-icon-lilac"><ArrowDown size={18} /></span>
          <div><span>Active academic year</span><strong>{activeYear?.name ?? "Not set"}</strong></div>
        </article>
      </div>

      <div className="panel students-list-panel">
        <div className="students-toolbar">
          <div className="students-toolbar-title">
            <div>
              <p className="eyebrow">STUDENT DIRECTORY</p>
              <h2>{classId ? classNames.get(classId) ?? "Selected class" : "All students"}</h2>
            </div>
            <span className="record-count">{total.toLocaleString()} records</span>
          </div>
          <div className="student-filters">
            <label className="student-search">
              <Search size={16} />
              <input
                type="search"
                placeholder="Search name or student ID"
                value={search}
                onChange={(event) => {
                  setPage(0);
                  setSearch(event.target.value);
                }}
              />
              {search && <button aria-label="Clear search" onClick={() => setSearch("")}><X size={14} /></button>}
            </label>
            <label className="select-filter">
              <SlidersHorizontal size={15} />
              <select value={classId} onChange={(event) => selectClass(event.target.value)}>
                <option value="">All classes</option>
                {classes.map((schoolClass) => <option key={schoolClass.id} value={schoolClass.id}>{schoolClass.name}</option>)}
              </select>
              <ChevronDown size={14} />
            </label>
            <label className="select-filter">
              <select value={status} onChange={(event) => { setStatus(event.target.value as StudentStatus | ""); setPage(0); }}>
                {statusOptions.map((option) => <option key={option.label} value={option.value}>{option.label}</option>)}
              </select>
              <ChevronDown size={14} />
            </label>
          </div>
        </div>

        {error && (
          <div className="students-error" role="alert">
            <div><strong>Student records could not be loaded or updated</strong><p>{error}</p></div>
            <button className="button button-outline" onClick={() => setRefresh((value) => value + 1)}>Retry</button>
          </div>
        )}

        <div className="table-scroll">
          <table className="simple-table students-table">
            <thead>
              <tr><th>Student</th><th>Student ID</th><th>Class</th><th>Gender</th><th>Guardian contact</th><th>Status</th><th>Admission date</th>{isAdmin && <th>Action</th>}</tr>
            </thead>
            <tbody>
              {loading ? (
                Array.from({ length: 5 }, (_, index) => (
                  <tr key={`student-loading-${index}`}><td colSpan={isAdmin ? 8 : 7}><span className="student-row-skeleton" /></td></tr>
                ))
              ) : students.length ? (
                students.map((student) => {
                  const enrollment = enrollments.find((row) => row.student_id === student.id);
                  return (
                    <tr key={student.id}>
                      <td><span className="table-avatar">{initials(student)}</span><span className="student-table-name">{studentName(student)}</span></td>
                      <td className="table-id">{student.student_id}</td>
                      <td>{enrollment ? classNames.get(enrollment.class_id) ?? "—" : "Not enrolled"}</td>
                      <td>{student.gender.charAt(0).toUpperCase() + student.gender.slice(1)}</td>
                      <td>{student.guardian_phone ?? "—"}</td>
                      <td><span className={`status-badge status-${student.status}`}>{student.status.charAt(0).toUpperCase() + student.status.slice(1)}</span></td>
                      <td>{formatDate(student.date_of_admission)}</td>
                      {isAdmin && <td><button className="student-delete-button" aria-label={`Delete ${studentName(student)}`} title="Delete student" disabled={deletingId === student.id} onClick={() => void deleteStudent(student)}><Trash2 size={14} />{deletingId === student.id ? "Deleting…" : "Delete"}</button></td>}
                    </tr>
                  );
                })
              ) : (
                <tr><td colSpan={isAdmin ? 8 : 7}>
                  <div className="students-empty">
                    <span className="empty-icon"><UsersRound size={21} /></span>
                    <strong>{error ? "Student list unavailable" : search || status || classId ? "No students match these filters" : "No student records yet"}</strong>
                    <p>{error ? "Fix the connection or access issue and try again." : "Register students or change your filters to see records."}</p>
                    {isAdmin && !error && !search && !status && !classId && (
                      <button className="button button-primary" onClick={() => setShowRegister(true)}><Plus size={15} /> Register first student</button>
                    )}
                  </div>
                </td></tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="students-pagination">
          <span>{total ? `Showing ${page * pageSize + 1}–${Math.min((page + 1) * pageSize, total)} of ${total}` : "No records"}</span>
          <div>
            <button className="pagination-button" disabled={page === 0 || loading} onClick={() => setPage((value) => Math.max(0, value - 1))}>
              <ArrowLeft size={15} /> Previous
            </button>
            <button className="pagination-button" disabled={!canGoForward || loading} onClick={() => setPage((value) => value + 1)}>
              Next <ArrowRight size={15} />
            </button>
          </div>
        </div>
      </div>

      {showRegister && (
        <RegisterStudentDialog
          classes={classes}
          activeYear={activeYear}
          onClose={() => setShowRegister(false)}
          onCreated={(studentId) => {
            setShowRegister(false);
            setToast(`Student registered with ID ${studentId} and enrolled in the active academic year.`);
            setPage(0);
            setRefresh((value) => value + 1);
          }}
        />
      )}
    </section>
  );
}

function RegisterStudentDialog({
  classes,
  activeYear,
  onClose,
  onCreated,
}: {
  classes: SchoolClass[];
  activeYear: { id: string; name: string } | null;
  onClose: () => void;
  onCreated: (studentId: string) => void;
}) {
  const [form, setForm] = useState<StudentForm>(emptyForm);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function update<K extends keyof StudentForm>(key: K, value: StudentForm[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!form.gender) {
      setError("Select the student’s gender.");
      return;
    }
    if (!activeYear) {
      setError("Set an active academic year before registering students.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { data: studentId, error: requestError } = await supabase.rpc("register_student", {
        p_first_name: form.firstName.trim(),
        p_middle_name: form.middleName.trim() || null,
        p_surname: form.surname.trim(),
        p_gender: form.gender,
        p_class_id: form.classId,
      });

      if (requestError) {
        setError(requestError.message);
        return;
      }
      if (typeof studentId !== "string" || !studentId) {
        throw new Error("The student was saved, but the generated ID was not returned. Refresh the student list before retrying.");
      }
      onCreated(studentId);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not register the student.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <section className="student-modal" role="dialog" aria-modal="true" aria-labelledby="register-title">
        <header className="modal-header">
          <div>
            <p className="eyebrow">STUDENT RECORDS</p>
            <h2 id="register-title">Register a student</h2>
            <p>Student will be enrolled in {activeYear?.name ?? "the active academic year"}.</p>
          </div>
          <button className="modal-close" aria-label="Close dialog" disabled={busy} onClick={onClose}><X size={19} /></button>
        </header>

        {!activeYear && <div className="form-alert form-alert-error">An administrator must set an active academic year before registration.</div>}

        <form className="student-form" onSubmit={(event) => void handleSubmit(event)}>
          <div className="form-section-label">STUDENT INFORMATION</div>
          <div className="form-grid">
            <label className="form-field">
              <span>First name <b>*</b></span>
              <input autoFocus required maxLength={80} value={form.firstName} onChange={(event) => update("firstName", event.target.value)} />
            </label>
            <label className="form-field">
              <span>Surname <b>*</b></span>
              <input required maxLength={80} value={form.surname} onChange={(event) => update("surname", event.target.value)} />
            </label>
          </div>
          <div className="form-grid">
            <label className="form-field">
              <span>Middle name</span>
              <input maxLength={80} value={form.middleName} onChange={(event) => update("middleName", event.target.value)} />
            </label>
            <label className="form-field">
              <span>Gender <b>*</b></span>
              <select required value={form.gender} onChange={(event) => update("gender", event.target.value as Gender | "")}>
                <option value="">Choose gender</option>
                <option value="female">Female</option>
                <option value="male">Male</option>
                <option value="other">Other</option>
              </select>
            </label>
          </div>
          <label className="form-field">
            <span>Current class <b>*</b></span>
            <select required value={form.classId} onChange={(event) => update("classId", event.target.value)}>
              <option value="">Select a class</option>
              {classes.map((schoolClass) => <option key={schoolClass.id} value={schoolClass.id}>{schoolClass.name}</option>)}
            </select>
          </label>

          {error && <div className="form-alert form-alert-error" role="alert">{error}</div>}
          <footer className="modal-actions">
            <button className="button button-outline" type="button" disabled={busy} onClick={onClose}>Cancel</button>
            <button className="button button-primary" type="submit" disabled={busy || !activeYear || classes.length === 0}>
              {busy ? "Registering…" : <><Plus size={15} /> Register student</>}
            </button>
          </footer>
        </form>
      </section>
    </div>
  );
}
