import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  ArrowRight,
  CalendarDays,
  Check,
  ClipboardCheck,
  Clock3,
  Plus,
  RefreshCw,
  X,
} from "lucide-react";
import { Link } from "react-router-dom";
import { useAuth, type UserRole } from "../auth/AuthProvider";
import { supabase } from "../lib/supabase";
import { useSessionDraft } from "../lib/useSessionDraft";

type ExamStatus = "draft" | "open" | "closed" | "completed" | "archived";
type AcademicYear = { id: string; name: string; is_active: boolean };
type SchoolTerm = { id: string; academic_year_id: string; number: "first" | "second" | "third"; is_open: boolean };
type SchoolClass = { id: string; name: string; is_active: boolean };
type Subject = { id: string; code: string; name: string; is_active: boolean };
type Examination = {
  id: string;
  name: string;
  academic_year_id: string;
  term_id: string;
  class_id: string;
  subject_id: string;
  starts_on: string | null;
  ends_on: string | null;
  status: ExamStatus;
  created_at: string;
};
type ExaminationCreateDraft = {
  open: boolean;
  name: string;
  yearId: string;
  termId: string;
  classId: string;
  subjectId: string;
  startsOn: string;
  endsOn: string;
};
type ExaminationFiltersDraft = {
  yearId: string;
  termId: string;
  classId: string;
  subjectId: string;
  status: ExamStatus | "";
};
const emptyExaminationDraft: ExaminationCreateDraft = {
  open: false, name: "", yearId: "", termId: "", classId: "", subjectId: "", startsOn: "", endsOn: "",
};
const emptyExaminationFiltersDraft: ExaminationFiltersDraft = {
  yearId: "", termId: "", classId: "", subjectId: "", status: "",
};

function termTitle(value: SchoolTerm["number"]) {
  return `${value.charAt(0).toUpperCase()}${value.slice(1)} Term`;
}

function prettyDate(value: string | null) {
  if (!value) return "Not scheduled";
  return new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" }).format(new Date(`${value}T00:00:00`));
}

function roleTitle(role: UserRole) {
  return role === "admin" ? "Administrator" : role === "headteacher" ? "Headteacher" : "Teacher";
}

export function ExaminationsPage() {
  const { profile, session } = useAuth();
  const [exams, setExams] = useState<Examination[]>([]);
  const [years, setYears] = useState<AcademicYear[]>([]);
  const [terms, setTerms] = useState<SchoolTerm[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busyExam, setBusyExam] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [createDraft, setCreateDraft, clearCreateDraft] = useSessionDraft("examinations:create", emptyExaminationDraft);
  const { open: showCreate, name, yearId, termId, classId, subjectId, startsOn, endsOn } = createDraft;
  const updateCreateDraft = (patch: Partial<ExaminationCreateDraft>) => setCreateDraft((current) => ({ ...current, ...patch }));
  const [filters, setFilters] = useSessionDraft("examinations:filters", emptyExaminationFiltersDraft);
  const { yearId: filterYear, termId: filterTerm, classId: filterClass, subjectId: filterSubject, status: filterStatus } = filters;
  const updateFilters = (patch: Partial<ExaminationFiltersDraft>) => setFilters((current) => ({ ...current, ...patch }));
  const isAdmin = profile?.role === "admin";
  const isTeacher = profile?.role === "teacher";

  const loadExaminations = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [examsResult, yearsResult, termsResult, classesResult, subjectsResult] = await Promise.all([
      supabase
        .from("examinations")
        .select("id, name, academic_year_id, term_id, class_id, subject_id, starts_on, ends_on, status, created_at")
        .order("created_at", { ascending: false }),
      supabase.from("academic_years").select("id, name, is_active"),
      supabase.from("terms").select("id, academic_year_id, number, is_open"),
      supabase.from("classes").select("id, name, is_active").order("name"),
      supabase.from("subjects").select("id, code, name, is_active").order("name"),
    ]);

    const loadError = examsResult.error ?? yearsResult.error ?? termsResult.error ?? classesResult.error ?? subjectsResult.error;
    if (loadError) {
      setError(loadError.message);
      setExams([]);
    } else {
      setExams((examsResult.data ?? []) as Examination[]);
      setYears((yearsResult.data ?? []) as AcademicYear[]);
      setTerms((termsResult.data ?? []) as SchoolTerm[]);
      setClasses((classesResult.data ?? []) as SchoolClass[]);
      setSubjects((subjectsResult.data ?? []) as Subject[]);
    }
    setLoading(false);
  }, []);

  useEffect(() => { void loadExaminations(); }, [loadExaminations]);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const activeYear = years.find((year) => year.is_active);
  const openTerm = activeYear && terms.find((term) => term.academic_year_id === activeYear.id && term.is_open);
  const eligibleTerms = terms.filter((term) => term.academic_year_id === yearId);
  const classNames = useMemo(() => new Map(classes.map((item) => [item.id, item.name])), [classes]);
  const subjectNames = useMemo(() => new Map(subjects.map((item) => [item.id, item.name])), [subjects]);
  const yearNames = useMemo(() => new Map(years.map((item) => [item.id, item.name])), [years]);
  const termNames = useMemo(() => new Map(terms.map((item) => [item.id, termTitle(item.number)])), [terms]);
  const filteredExams = exams.filter((exam) =>
    (!filterYear || exam.academic_year_id === filterYear)
    && (!filterTerm || exam.term_id === filterTerm)
    && (!filterClass || exam.class_id === filterClass)
    && (!filterSubject || exam.subject_id === filterSubject)
    && (!filterStatus || exam.status === filterStatus),
  );
  const filteredTerms = terms.filter((term) => !filterYear || term.academic_year_id === filterYear);
  const teacherClassIds = new Set(exams.map((exam) => exam.class_id));
  const teacherSubjectIds = new Set(exams.map((exam) => exam.subject_id));
  const selectableClasses = classes.filter((schoolClass) => schoolClass.is_active && (!isTeacher || teacherClassIds.has(schoolClass.id)));
  const selectableSubjects = subjects.filter((subject) => subject.is_active && (!isTeacher || teacherSubjectIds.has(subject.id)));
  const openCount = exams.filter((exam) => exam.status === "open").length;
  const activeClasses = classes.filter((schoolClass) => schoolClass.is_active);
  const activeSubjects = subjects.filter((subject) => subject.is_active);
  const selectedClasses = classId ? activeClasses.filter((schoolClass) => schoolClass.id === classId) : activeClasses;
  const selectedSubjects = subjectId ? activeSubjects.filter((subject) => subject.id === subjectId) : activeSubjects;

  function startCreate() {
    setError(null);
    setCreateDraft({
      ...emptyExaminationDraft,
      open: true,
      yearId: activeYear?.id ?? "",
      termId: openTerm?.id ?? "",
    });
  }

  function closeCreate() {
    clearCreateDraft();
  }

  async function createExamination(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isAdmin) return;
    if (selectedClasses.length === 0 || selectedSubjects.length === 0) {
      setError("There must be at least one active class and one active subject to create examinations.");
      return;
    }
    setError(null);
    setSaving(true);
    const examinationRows = selectedClasses.flatMap((schoolClass) =>
      selectedSubjects.map((subject) => ({
        name: name.trim(),
        academic_year_id: yearId,
        term_id: termId,
        class_id: schoolClass.id,
        subject_id: subject.id,
        starts_on: startsOn || null,
        ends_on: endsOn || null,
        status: "draft" as const,
      })),
    );
    const { error: insertError } = await supabase.from("examinations").insert(examinationRows);
    setSaving(false);
    if (insertError) {
      setError(insertError.code === "23505"
        ? "An examination already exists for at least one selected class, subject, academic year, and term. Only one SBA register is allowed per class-subject-term."
        : insertError.message);
      return;
    }
    clearCreateDraft();
    setToast(`Created ${examinationRows.length} draft examination${examinationRows.length === 1 ? "" : "s"} across ${selectedClasses.length} class${selectedClasses.length === 1 ? "" : "es"} and ${selectedSubjects.length} subject${selectedSubjects.length === 1 ? "" : "s"}.`);
    await loadExaminations();
  }

  async function changeStatus(exam: Examination) {
    if (!isAdmin) return;
    const nextStatus: ExamStatus = exam.status === "open" ? "closed" : "open";
    if (nextStatus === "closed" && !window.confirm("Close this examination? Teachers can no longer edit its marks.")) return;
    if (nextStatus === "open" && !window.confirm("Open this examination for mark entry?")) return;
    setError(null);
    setBusyExam(exam.id);
    try {
      const { error: statusError } = await supabase.rpc("set_examination_status", {
        p_examination_id: exam.id,
        p_status: nextStatus,
      });
      if (statusError) throw new Error(statusError.message);
      setToast(`Examination ${nextStatus}.`);
      await loadExaminations();
    } catch (statusError) {
      setError(statusError instanceof Error ? statusError.message : "Could not update examination status.");
    } finally {
      setBusyExam(null);
    }
  }

  if (!profile || !session) return null;

  return (
    <section className="examinations-page">
      <div className="page-heading-row catalog-heading">
        <div>
          <p className="eyebrow">{isAdmin ? "ASSESSMENT SETUP" : `${roleTitle(profile.role).toUpperCase()} WORKSPACE`}</p>
          <h1>Examinations</h1>
          <p className="page-date">Create, open, and track term assessments.</p>
        </div>
        {isAdmin && <button className="button button-primary" onClick={startCreate}><Plus size={16} /> Create examination</button>}
      </div>

      {toast && <div className="student-toast" role="status"><Check size={16} />{toast}</div>}
      {error && !showCreate && (
        <div className="students-error catalog-error" role="alert">
          <div><strong>{showCreate ? "Could not save this examination" : "Could not load or update examinations"}</strong><p>{error}</p></div>
          {!showCreate && <button className="button button-outline" onClick={() => void loadExaminations()}>Retry</button>}
        </div>
      )}

      <div className="exam-summary">
        <article className="student-summary-card">
          <span className="student-summary-icon"><ClipboardCheck size={18} /></span>
          <div><span>Total examinations</span><strong>{loading ? "—" : exams.length}</strong></div>
        </article>
        <article className="student-summary-card">
          <span className="student-summary-icon student-summary-icon-gold"><Clock3 size={18} /></span>
          <div><span>Open for mark entry</span><strong>{loading ? "—" : openCount}</strong></div>
        </article>
        <article className="student-summary-card exam-year-card">
          <span className="student-summary-icon student-summary-icon-lilac"><CalendarDays size={18} /></span>
          <div><span>Active academic year</span><strong>{activeYear?.name ?? "Not set"}</strong></div>
        </article>
      </div>

      <div className="panel exam-list-panel">
        <div className="students-toolbar">
          <div className="students-toolbar-title">
            <div><p className="eyebrow">ASSESSMENT RECORDS</p><h2>Examination list</h2></div>
            <span className="record-count">{filteredExams.length} shown</span>
          </div>
          <div className="student-filters exam-filters">
            <label className="select-filter">
              <CalendarDays size={14} />
              <select aria-label="Filter by academic year" value={filterYear} onChange={(event) => updateFilters({ yearId: event.target.value, termId: "" })}>
                <option value="">All academic years</option>
                {years.map((year) => <option key={year.id} value={year.id}>{year.name}{year.is_active ? " · Active" : ""}</option>)}
              </select>
            </label>
            <label className="select-filter">
              <select aria-label="Filter by term" value={filterTerm} onChange={(event) => updateFilters({ termId: event.target.value })}>
                <option value="">All terms</option>
                {filteredTerms.map((term) => <option key={term.id} value={term.id}>{termTitle(term.number)}</option>)}
              </select>
            </label>
            <label className="select-filter">
              <select aria-label="Filter by class" value={filterClass} onChange={(event) => updateFilters({ classId: event.target.value })}>
                <option value="">All assigned classes</option>
                {selectableClasses.map((schoolClass) => <option key={schoolClass.id} value={schoolClass.id}>{schoolClass.name}</option>)}
              </select>
            </label>
            <label className="select-filter">
              <select aria-label="Filter by subject" value={filterSubject} onChange={(event) => updateFilters({ subjectId: event.target.value })}>
                <option value="">All assigned subjects</option>
                {selectableSubjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}
              </select>
            </label>
            <label className="select-filter">
              <select aria-label="Filter by examination status" value={filterStatus} onChange={(event) => updateFilters({ status: event.target.value as ExamStatus | "" })}>
                <option value="">All statuses</option>
                <option value="draft">Draft</option>
                <option value="open">Open</option>
                <option value="closed">Closed</option>
                <option value="completed">Completed</option>
                <option value="archived">Archived</option>
              </select>
            </label>
          </div>
        </div>
        <div className="table-scroll">
          <table className="simple-table exam-table">
            <thead><tr><th>Examination</th><th>Class &amp; subject</th><th>Academic period</th><th>Dates</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>
              {loading ? (
                Array.from({ length: 5 }, (_, index) => <tr key={`exam-loading-${index}`}><td colSpan={6}><span className="student-row-skeleton" /></td></tr>)
              ) : filteredExams.length ? filteredExams.map((exam) => (
                <tr key={exam.id}>
                  <td><span className="table-avatar exam-avatar"><ClipboardCheck size={13} /></span><strong>{exam.name}</strong></td>
                  <td><span className="exam-detail">{classNames.get(exam.class_id) ?? "Class"} · {subjectNames.get(exam.subject_id) ?? "Subject"}</span></td>
                  <td><span className="exam-detail">{yearNames.get(exam.academic_year_id) ?? "Academic year"}<small>{termNames.get(exam.term_id) ?? "Term"}</small></span></td>
                  <td><span className="exam-detail">{prettyDate(exam.starts_on)}<small>to {prettyDate(exam.ends_on)}</small></span></td>
                  <td><span className={`status-badge status-exam-${exam.status}`}>{exam.status.charAt(0).toUpperCase() + exam.status.slice(1)}</span></td>
                  <td>
                    {isAdmin ? (
                      <button
                        className={`exam-action ${exam.status === "open" ? "exam-action-close" : ""}`}
                        disabled={busyExam === exam.id || !["draft", "open", "closed"].includes(exam.status)}
                        onClick={() => void changeStatus(exam)}
                      >
                        {busyExam === exam.id ? "Updating…" : exam.status === "open" ? "Close exam" : exam.status === "closed" ? "Reopen exam" : "Open exam"}
                      </button>
                    ) : isTeacher && exam.status === "open" ? (
                      <Link className="exam-enter-link" to={`/examinations/${exam.id}/marks`}>Enter marks <ArrowRight size={14} /></Link>
                    ) : (
                      <span className="exam-no-action">{profile.role === "headteacher" ? "Progress view" : "Not open"}</span>
                    )}
                  </td>
                </tr>
              )) : (
                <tr><td colSpan={6}>
                  <div className="students-empty">
                    <span className="empty-icon"><ClipboardCheck size={20} /></span>
                    <strong>{error ? "Examinations unavailable" : isTeacher ? "No assigned examinations yet" : "No examinations found"}</strong>
                    <p>{isTeacher ? "Your assigned examinations will appear here when an administrator opens them." : "Create an exam for a term and academic year. It can cover all active classes and subjects."}</p>
                    {isAdmin && !error && <button className="button button-primary" onClick={startCreate}><Plus size={15} /> Create examination</button>}
                  </div>
                </td></tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="exam-table-footer">
          <span>Mark entry is enabled only during an open exam and term.</span>
          <button className="pagination-button" onClick={() => void loadExaminations()} disabled={loading}><RefreshCw size={13} /> Refresh</button>
        </div>
      </div>

      {showCreate && (
        <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) closeCreate(); }}>
          <section className="student-modal academic-modal" role="dialog" aria-modal="true" aria-labelledby="create-exam-title">
            <header className="modal-header">
              <div><p className="eyebrow">ASSESSMENT SETUP</p><h2 id="create-exam-title">Create examination</h2><p>New examinations start as drafts and must be opened before marks can be entered.</p></div>
              <button className="modal-close" aria-label="Close dialog" disabled={saving} onClick={closeCreate}><X size={19} /></button>
            </header>
            <form className="student-form" onSubmit={(event) => void createExamination(event)}>
              <label className="form-field"><span>Examination name <b>*</b></span><input autoFocus required maxLength={120} placeholder="e.g. First Term Examination" value={name} onChange={(event) => updateCreateDraft({ name: event.target.value })} /></label>
              <div className="form-grid">
                <label className="form-field"><span>Academic year <b>*</b></span><select required value={yearId} onChange={(event) => updateCreateDraft({ yearId: event.target.value, termId: "" })}><option value="">Select year</option>{years.map((year) => <option key={year.id} value={year.id}>{year.name}</option>)}</select></label>
                <label className="form-field"><span>Term <b>*</b></span><select required value={termId} onChange={(event) => updateCreateDraft({ termId: event.target.value })}><option value="">Select term</option>{eligibleTerms.map((term) => <option key={term.id} value={term.id}>{termTitle(term.number)}{term.is_open ? " · Open" : ""}</option>)}</select></label>
              </div>
              <div className="form-grid">
                <label className="form-field"><span>Class <small>(optional)</small></span><select value={classId} onChange={(event) => updateCreateDraft({ classId: event.target.value })}><option value="">All active classes ({activeClasses.length})</option>{activeClasses.map((schoolClass) => <option key={schoolClass.id} value={schoolClass.id}>{schoolClass.name} only</option>)}</select></label>
                <label className="form-field"><span>Subject <small>(optional)</small></span><select value={subjectId} onChange={(event) => updateCreateDraft({ subjectId: event.target.value })}><option value="">All active subjects ({activeSubjects.length})</option>{activeSubjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name} only</option>)}</select></label>
              </div>
              <p className="exam-scope-note">Leave both as “All” to create this exam for every active class and subject. The academic year, term, and dates apply to all created records.</p>
              {selectedClasses.length > 0 && selectedSubjects.length > 0 && (
                <p className="exam-scope-count">This will create {selectedClasses.length * selectedSubjects.length} draft examination{selectedClasses.length * selectedSubjects.length === 1 ? "" : "s"}.</p>
              )}
              <div className="form-grid">
                <label className="form-field"><span>Start date</span><input type="date" value={startsOn} onChange={(event) => updateCreateDraft({ startsOn: event.target.value })} /></label>
                <label className="form-field"><span>End date</span><input type="date" min={startsOn || undefined} value={endsOn} onChange={(event) => updateCreateDraft({ endsOn: event.target.value })} /></label>
              </div>
              {error && <div className="form-alert form-alert-error" role="alert">{error}</div>}
              <footer className="modal-actions">
                <button className="button button-outline" type="button" disabled={saving} onClick={closeCreate}>Cancel</button>
                <button className="button button-primary" type="submit" disabled={saving}>{saving ? "Creating…" : <><Plus size={15} /> Create draft</>}</button>
              </footer>
            </form>
          </section>
        </div>
      )}
    </section>
  );
}
