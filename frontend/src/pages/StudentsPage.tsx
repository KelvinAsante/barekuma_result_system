import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
  UserRound,
  UsersRound,
  X,
} from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { useAuth } from "../auth/AuthProvider";
import { supabase } from "../lib/supabase";
import { useSessionDraft } from "../lib/useSessionDraft";

type StudentStatus = "active" | "withdrawn" | "transferred" | "inactive" | "completed";
type Gender = "female" | "male";
type RecordedGender = Gender | "other";
type SchoolClass = { id: string; name: string };
type Student = {
  id: string;
  student_id: string;
  first_name: string;
  middle_name: string | null;
  surname: string;
  gender: RecordedGender;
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
type StudentListDraft = {
  search: string;
  status: StudentStatus | "";
  classId: string;
  page: number;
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

function initials(student: Pick<Student, "first_name" | "surname">) {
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
  const [listDraft, setListDraft] = useSessionDraft<StudentListDraft>("students:list-filters", {
    search: "", status: "", classId: searchParams.get("classId") ?? "", page: 0,
  });
  const { search, status, classId, page } = listDraft;
  const updateListDraft = useCallback(
    (patch: Partial<StudentListDraft>) => setListDraft((current) => ({ ...current, ...patch })),
    [setListDraft],
  );
  const [showRegister, setShowRegister, clearShowRegister] = useSessionDraft("students:register:open", false);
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
    const requestedClassId = searchParams.get("classId");
    if (requestedClassId && requestedClassId !== classId) updateListDraft({ classId: requestedClassId, page: 0 });
  }, [classId, searchParams, updateListDraft]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const classNames = useMemo(() => new Map(classes.map((item) => [item.id, item.name])), [classes]);
  const canGoForward = (page + 1) * pageSize < total;

  function selectClass(nextClassId: string) {
    updateListDraft({ classId: nextClassId, page: 0 });
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      if (nextClassId) next.set("classId", nextClassId);
      else next.delete("classId");
      return next;
    }, { replace: true });
  }

  async function deleteStudent(student: Student) {
    if (!isAdmin) return;
    if (!window.confirm(`Permanently delete ${studentName(student)} (${student.student_id}) and all their class enrolments, examination results, term report cards, and result workflow history? Shared class and exam records for other students will remain. This cannot be undone.`)) return;
    setError(null);
    setDeletingId(student.id);
    try {
      const { error: deleteError } = await supabase.rpc("delete_student", { p_student_id: student.id });
      if (deleteError) throw new Error(deleteError.message);
      setToast(`Student ${student.student_id} deleted.`);
      if (students.length === 1 && page > 0) updateListDraft({ page: page - 1 });
      setRefresh((value) => value + 1);
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Could not delete this student.");
    } finally {
      setDeletingId(null);
    }
  }

  if (profile?.role === "teacher") {
    return <TeacherStudentDirectory />;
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
                  updateListDraft({ page: 0, search: event.target.value });
                }}
              />
              {search && <button aria-label="Clear search" onClick={() => updateListDraft({ search: "", page: 0 })}><X size={14} /></button>}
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
              <select value={status} onChange={(event) => updateListDraft({ status: event.target.value as StudentStatus | "", page: 0 })}>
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
            <button className="pagination-button" disabled={page === 0 || loading} onClick={() => updateListDraft({ page: Math.max(0, page - 1) })}>
              <ArrowLeft size={15} /> Previous
            </button>
            <button className="pagination-button" disabled={!canGoForward || loading} onClick={() => updateListDraft({ page: page + 1 })}>
              Next <ArrowRight size={15} />
            </button>
          </div>
        </div>
      </div>

      {showRegister && (
        <RegisterStudentDialog
          classes={classes}
          activeYear={activeYear}
          onClose={() => clearShowRegister(false)}
          onCreated={(studentId) => {
            clearShowRegister(false);
            setToast(`Student registered with ID ${studentId} and enrolled in the active academic year.`);
            updateListDraft({ page: 0 });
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
  const [form, setForm, clearForm] = useSessionDraft<StudentForm>("students:register:fields", emptyForm);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function closeForm() {
    clearForm(emptyForm);
    onClose();
  }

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
      clearForm(emptyForm);
      onCreated(studentId);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not register the student.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) closeForm(); }}>
      <section className="student-modal" role="dialog" aria-modal="true" aria-labelledby="register-title">
        <header className="modal-header">
          <div>
            <p className="eyebrow">STUDENT RECORDS</p>
            <h2 id="register-title">Register a student</h2>
            <p>Student will be enrolled in {activeYear?.name ?? "the active academic year"}.</p>
          </div>
          <button className="modal-close" aria-label="Close dialog" disabled={busy} onClick={closeForm}><X size={19} /></button>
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

type TeacherRosterAssignment = { class_id: string; subject_id: string };
type TeacherRosterOpenExam = { id: string; name: string; subjectName: string };
type TeacherRosterClass = { id: string; name: string; subjects: string[]; studentCount: number };
type TeacherRosterStudent = Pick<Student, "id" | "student_id" | "first_name" | "middle_name" | "surname" | "gender" | "status">;

function formClassLabel(name: string) {
  const formMatch = name.match(/^(?:JHS|Form)\s*([123])$/i);
  return formMatch ? `Form ${formMatch[1]}` : name;
}

function TeacherStudentDirectory() {
  const [searchParams] = useSearchParams();
  const requestedClassId = searchParams.get("classId") ?? "";
  const [classes, setClasses] = useState<TeacherRosterClass[]>([]);
  const [students, setStudents] = useState<TeacherRosterStudent[]>([]);
  const [openExams, setOpenExams] = useState<TeacherRosterOpenExam[]>([]);
  const [selectedClass, setSelectedClass] = useState<TeacherRosterClass | null>(null);
  const [yearName, setYearName] = useState("");
  const [search, setSearch] = useSessionDraft(`students:teacher-roster:${requestedClassId || "classes"}:search`, "");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadRoster = useCallback(async () => {
    setLoading(true);
    setError(null);
    setStudents([]);
    setOpenExams([]);
    setSelectedClass(null);
    try {
      const { data: year, error: yearError } = await supabase.from("academic_years")
        .select("id, name").eq("is_active", true).maybeSingle();
      if (yearError) throw new Error(yearError.message);
      setYearName(year?.name ?? "");
      if (!year) {
        setClasses([]);
        return;
      }

      const { data: assignmentData, error: assignmentError } = await supabase.from("teacher_assignments")
        .select("class_id, subject_id").eq("academic_year_id", year.id);
      if (assignmentError) throw new Error(assignmentError.message);
      const assignments = (assignmentData ?? []) as TeacherRosterAssignment[];
      const classIds = [...new Set(assignments.map((item) => item.class_id))];
      if (!classIds.length) {
        setClasses([]);
        return;
      }
      const subjectIds = [...new Set(assignments.map((item) => item.subject_id))];
      const [classResult, subjectResult, enrolmentResult] = await Promise.all([
        supabase.from("classes").select("id, name, display_order").in("id", classIds).order("display_order"),
        supabase.from("subjects").select("id, name").in("id", subjectIds).order("name"),
        supabase.from("student_enrollments").select("class_id, student_id").in("class_id", classIds).eq("academic_year_id", year.id).is("ended_on", null),
      ]);
      const resultError = classResult.error ?? subjectResult.error ?? enrolmentResult.error;
      if (resultError) throw new Error(resultError.message);
      const subjectNames = new Map((subjectResult.data ?? []).map((subject) => [subject.id, subject.name]));
      const enrollments = enrolmentResult.data ?? [];
      const rosterClasses = (classResult.data ?? []).map((schoolClass) => ({
        id: schoolClass.id,
        name: schoolClass.name,
        studentCount: enrollments.filter((enrollment) => enrollment.class_id === schoolClass.id).length,
        subjects: [...new Set(assignments.filter((item) => item.class_id === schoolClass.id)
          .map((item) => subjectNames.get(item.subject_id)).filter((name): name is string => Boolean(name)))],
      }));
      setClasses(rosterClasses);
      const requestedClass = rosterClasses.find((item) => item.id === requestedClassId);
      if (!requestedClass) return;
      setSelectedClass(requestedClass);
      const studentIds = enrollments.filter((item) => item.class_id === requestedClass.id).map((item) => item.student_id);
      const assignedSubjectIds = [...new Set(assignments
        .filter((item) => item.class_id === requestedClass.id)
        .map((item) => item.subject_id))];
      const [examsResult, studentsResult] = await Promise.all([
        supabase.from("examinations")
          .select("id, name, subject_id")
          .eq("class_id", requestedClass.id)
          .eq("academic_year_id", year.id)
          .eq("status", "open")
          .in("subject_id", assignedSubjectIds),
        studentIds.length
          ? supabase.from("students")
            .select("id, student_id, first_name, middle_name, surname, gender, status")
            .in("id", studentIds)
            .order("surname")
            .order("first_name")
          : Promise.resolve({ data: [], error: null }),
      ]);
      if (examsResult.error) throw new Error(examsResult.error.message);
      if (studentsResult.error) throw new Error(studentsResult.error.message);
      setOpenExams((examsResult.data ?? []).map((exam) => ({
        id: exam.id,
        name: exam.name,
        subjectName: subjectNames.get(exam.subject_id) ?? "Subject",
      })));
      setStudents((studentsResult.data ?? []) as TeacherRosterStudent[]);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load your class register.");
      setClasses([]);
    } finally {
      setLoading(false);
    }
  }, [requestedClassId]);

  useEffect(() => { void loadRoster(); }, [loadRoster]);

  const filteredStudents = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    return term ? students.filter((student) =>
      `${student.first_name} ${student.middle_name ?? ""} ${student.surname} ${student.student_id}`.toLocaleLowerCase().includes(term),
    ) : students;
  }, [search, students]);

  return (
    <section className="teacher-roster-page">
      <div className="page-heading-row catalog-heading">
        <div><p className="eyebrow">{selectedClass ? "MY CLASS REGISTER" : "ASSIGNED CLASSES"}</p><h1>{selectedClass ? formClassLabel(selectedClass.name) : "My students"}</h1><p className="page-date">{yearName || "No active academic year"}{selectedClass ? ` · ${selectedClass.subjects.join(", ")}` : " · Select an assigned class to see its students."}</p></div>
      </div>
      {error && <div className="students-error catalog-error" role="alert"><div><strong>Student register unavailable</strong><p>{error}</p></div><button className="button button-outline" onClick={() => void loadRoster()}>Retry</button></div>}
      {loading ? <div className="teacher-class-grid">{Array.from({ length: 3 }, (_, index) => <div className="teacher-assignment-card teacher-assignment-card-loading" key={index}><span className="student-row-skeleton" /></div>)}</div>
        : !selectedClass ? classes.length ? <div className="teacher-class-grid">
          {classes.map((schoolClass) => <Link className="teacher-assignment-card" to={`/students?classId=${encodeURIComponent(schoolClass.id)}`} key={schoolClass.id}>
            <span className="teacher-assignment-label">ASSIGNED CLASS</span><strong className="teacher-assignment-class">{formClassLabel(schoolClass.name)}</strong>
            <span className="teacher-assignment-count">{schoolClass.studentCount} students</span><span className="teacher-assignment-subject-title">Your subjects</span>
            <span className="teacher-assignment-subjects">{schoolClass.subjects.map((subject) => <span className="teacher-subject-chip" key={subject}>{subject}</span>)}</span>
            <span className="teacher-assignment-open">Open student list <ChevronRight size={16} /></span>
          </Link>)}
        </div> : <div className="panel module-panel"><span className="module-icon"><UsersRound size={22} /></span><div><h2>No class assignments found</h2><p>Ask your administrator to assign your classes and subjects for the active academic year.</p></div></div>
        : <div className="panel teacher-roster-panel">
          <div className="teacher-roster-toolbar">
            <Link className="teacher-roster-back" to="/classes"><ArrowLeft size={16} /> My classes</Link>
            <label className="student-search teacher-roster-search"><Search size={15} /><input value={search} placeholder="Search students" aria-label="Search students by name" onChange={(event) => setSearch(event.target.value)} /><kbd>Ctrl K</kbd></label>
            <span className="record-count">{filteredStudents.length} students</span>
          </div>
          <div className="teacher-roster-exams">
            <div className="teacher-roster-exams-heading"><ClipboardCheck size={16} /><strong>Open examinations</strong></div>
            {openExams.length ? <div className="teacher-roster-exam-links">
              {openExams.map((exam) => <Link className="teacher-open-exam" to={`/examinations/${exam.id}/marks`} key={exam.id}>
                <span>{exam.name}</span><small>{exam.subjectName}</small><ChevronRight size={15} />
              </Link>)}
            </div> : <p>No open examinations for this class.</p>}
          </div>
          <div className="teacher-roster-list">
            {filteredStudents.length ? filteredStudents.map((student, index) => <article className="teacher-roster-student" key={student.id}>
              <span className="teacher-roster-number">{index + 1}</span><span className="teacher-roster-avatar">{initials(student)}</span>
              <span className="teacher-roster-name"><strong>{student.surname}, {student.first_name}{student.middle_name ? ` ${student.middle_name}` : ""}</strong><small>{student.student_id}</small></span>
              <span className="status-badge">{student.status}</span>
            </article>) : <div className="students-empty"><span className="empty-icon"><UsersRound size={20} /></span><strong>{search ? "No students match this search" : "No students enrolled in this class"}</strong><p>Student records are read-only for teachers.</p></div>}
          </div>
        </div>}
    </section>
  );
}
