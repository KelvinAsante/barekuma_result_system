import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  BookOpen,
  Check,
  ChevronRight,
  Layers3,
  Plus,
  RefreshCw,
  ToggleLeft,
  ToggleRight,
} from "lucide-react";
import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthProvider";
import { supabase } from "../lib/supabase";
import { useSessionDraft } from "../lib/useSessionDraft";

type SchoolClass = { id: string; name: string; display_order: number; is_active: boolean };
type Subject = { id: string; code: string; name: string; is_active: boolean };
type CatalogDraft = { tab: "classes" | "subjects"; showForm: boolean; className: string; subjectCode: string; subjectName: string };
const emptyCatalogDraft: CatalogDraft = { tab: "classes", showForm: false, className: "", subjectCode: "", subjectName: "" };

export function ClassesSubjectsPage() {
  const { profile } = useAuth();
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [catalogDraft, setCatalogDraft, clearCatalogDraft] = useSessionDraft("catalog:create", emptyCatalogDraft);
  const { tab, showForm, className, subjectCode, subjectName } = catalogDraft;
  const updateCatalogDraft = (patch: Partial<CatalogDraft>) => setCatalogDraft((current) => ({ ...current, ...patch }));
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const isAdmin = profile?.role === "admin";

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [classResult, subjectResult] = await Promise.all([
      supabase.from("classes").select("id, name, display_order, is_active").order("display_order"),
      supabase.from("subjects").select("id, code, name, is_active").order("name"),
    ]);

    if (classResult.error || subjectResult.error) {
      setError(classResult.error?.message ?? subjectResult.error?.message ?? "Could not load school classes and subjects.");
      setClasses([]);
      setSubjects([]);
    } else {
      setClasses(classResult.data ?? []);
      setSubjects(subjectResult.data ?? []);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => setMessage(null), 3600);
    return () => window.clearTimeout(timer);
  }, [message]);

  const activeClasses = useMemo(() => classes.filter((item) => item.is_active).length, [classes]);
  const activeSubjects = useMemo(() => subjects.filter((item) => item.is_active).length, [subjects]);
  const maxDisplayOrder = useMemo(
    () => classes.reduce((max, item) => Math.max(max, item.display_order), 0),
    [classes],
  );
  const records = tab === "classes" ? classes : subjects;

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isAdmin) return;
    setSaving(true);
    setError(null);

    const result = tab === "classes"
      ? await supabase.from("classes").insert({
          name: className.trim(),
          display_order: maxDisplayOrder + 1,
        })
      : await supabase.from("subjects").insert({
          code: subjectCode.trim().toUpperCase(),
          name: subjectName.trim(),
        });

    setSaving(false);
    if (result.error) {
      const message = result.error.code === "23505"
        ? tab === "classes" ? "A class with that name or order already exists." : "That subject code or name is already in use."
        : result.error.message;
      setError(message);
      return;
    }

    clearCatalogDraft({ ...emptyCatalogDraft, tab });
    setMessage(tab === "classes" ? "Class added successfully." : "Subject added successfully.");
    await loadCatalog();
  }

  async function toggleActive(record: SchoolClass) {
    if (!isAdmin) return;
    const label = record.name;
    const nextActive = !record.is_active;
    if (!nextActive && !window.confirm(`Deactivate class “${label}”? Historical records will be kept.`)) {
      return;
    }

    setError(null);
    const { error: updateError } = await supabase
      .from("classes")
      .update({ is_active: nextActive })
      .eq("id", record.id);
    if (updateError) {
      setError(updateError.message);
      return;
    }
    setMessage(`Class ${nextActive ? "activated" : "deactivated"}.`);
    await loadCatalog();
  }

  function openCreateForm() {
    setError(null);
    updateCatalogDraft({ showForm: true });
  }

  function closeCreateForm() {
    clearCatalogDraft({ ...emptyCatalogDraft, tab });
  }

  if (!profile) return null;
  if (profile.role === "teacher") return <TeacherClassesView />;

  return (
    <section className="catalog-page">
      <div className="page-heading-row catalog-heading">
        <div>
          <p className="eyebrow">{isAdmin ? "SCHOOL SETUP" : "SCHOOL DIRECTORY"}</p>
          <h1>Classes &amp; subjects</h1>
          <p className="page-date">Keep class groups and the school subject list up to date.</p>
        </div>
        {isAdmin && (
          <button className="button button-primary" onClick={openCreateForm}>
            <Plus size={16} /> Add {tab === "classes" ? "class" : "subject"}
          </button>
        )}
      </div>

      {message && <div className="student-toast" role="status"><Check size={16} />{message}</div>}
      {error && (
        <div className="students-error catalog-error" role="alert">
          <div><strong>{showForm ? "Could not save this record" : "Could not load or update records"}</strong><p>{error}</p></div>
          {!showForm && <button className="button button-outline" onClick={() => void loadCatalog()}>Retry</button>}
        </div>
      )}

      <div className="catalog-stats">
        <article className="student-summary-card">
          <span className="student-summary-icon"><Layers3 size={18} /></span>
          <div><span>Active classes</span><strong>{loading ? "—" : activeClasses}</strong></div>
        </article>
        <article className="student-summary-card">
          <span className="student-summary-icon student-summary-icon-lilac"><BookOpen size={18} /></span>
          <div><span>Active subjects</span><strong>{loading ? "—" : activeSubjects}</strong></div>
        </article>
        <article className="student-summary-card catalog-total-card">
          <span className="student-summary-icon student-summary-icon-gold"><RefreshCw size={17} /></span>
          <div><span>Past records</span><strong>{loading ? "—" : classes.length - activeClasses + subjects.length - activeSubjects}</strong></div>
        </article>
      </div>

      <div className="panel catalog-panel">
        <div className="catalog-tabs" role="tablist" aria-label="Catalog type">
          <button className={`catalog-tab ${tab === "classes" ? "catalog-tab-active" : ""}`} role="tab" aria-selected={tab === "classes"} onClick={() => { updateCatalogDraft({ tab: "classes", showForm: false }); setError(null); }}>
            <Layers3 size={16} /> Classes <span>{activeClasses}</span>
          </button>
          <button className={`catalog-tab ${tab === "subjects" ? "catalog-tab-active" : ""}`} role="tab" aria-selected={tab === "subjects"} onClick={() => { updateCatalogDraft({ tab: "subjects", showForm: false }); setError(null); }}>
            <BookOpen size={16} /> Subjects <span>{activeSubjects}</span>
          </button>
        </div>

        {showForm && isAdmin && (
          <form className="catalog-create-form" onSubmit={(event) => void handleCreate(event)}>
            <div className="catalog-create-heading">
              <div>
                <strong>Add {tab === "classes" ? "class" : "subject"}</strong>
                <span>Records with history can be deactivated, not deleted.</span>
              </div>
              <button type="button" className="text-button" onClick={() => { closeCreateForm(); setError(null); }}>Cancel</button>
            </div>
            {tab === "classes" ? (
              <div className="catalog-create-row">
                <label className="form-field">
                  <span>Class name <b>*</b></span>
                  <input autoFocus required maxLength={40} placeholder="e.g. JHS 1 Gold" value={className} onChange={(event) => updateCatalogDraft({ className: event.target.value })} />
                </label>
                <div className="catalog-order-note">Display order: {maxDisplayOrder + 1}</div>
                <button className="button button-primary" type="submit" disabled={saving}>{saving ? "Saving…" : "Add class"}</button>
              </div>
            ) : (
              <div className="catalog-create-row catalog-subject-row">
                <label className="form-field">
                  <span>Subject code <b>*</b></span>
                  <input autoFocus required maxLength={20} placeholder="e.g. MAT" value={subjectCode} onChange={(event) => updateCatalogDraft({ subjectCode: event.target.value.toUpperCase() })} />
                </label>
                <label className="form-field">
                  <span>Subject name <b>*</b></span>
                  <input required maxLength={100} placeholder="e.g. Mathematics" value={subjectName} onChange={(event) => updateCatalogDraft({ subjectName: event.target.value })} />
                </label>
                <button className="button button-primary" type="submit" disabled={saving}>{saving ? "Saving…" : "Add subject"}</button>
              </div>
            )}
          </form>
        )}

        <div className="catalog-table-heading">
          <div>
            <p className="eyebrow">{tab === "classes" ? "CLASS LIST" : "SUBJECT LIST"}</p>
            <h2>{tab === "classes" ? "School classes" : "School subjects"}</h2>
          </div>
          <span className="record-count">{records.length} records</span>
        </div>

        <div className="table-scroll">
          <table className="simple-table catalog-table">
            {tab === "classes" ? (
              <>
                <thead><tr><th>Class name</th><th>Display order</th><th>Status</th>{isAdmin && <th>Action</th>}</tr></thead>
                <tbody>
                  {loading && <CatalogLoading colSpan={isAdmin ? 4 : 3} />}
                  {!loading && classes.length === 0 && <CatalogEmpty colSpan={isAdmin ? 4 : 3} text="No classes have been added yet." />}
                  {!loading && classes.map((schoolClass) => (
                    <tr key={schoolClass.id}>
                      <td><span className="table-avatar catalog-avatar"><Layers3 size={13} /></span><strong>{schoolClass.name}</strong></td>
                      <td>{schoolClass.display_order}</td>
                      <td><span className={`status-badge status-${schoolClass.is_active ? "active" : "inactive"}`}>{schoolClass.is_active ? "Active" : "Inactive"}</span></td>
                      {isAdmin && <td><CatalogToggle active={schoolClass.is_active} label={schoolClass.name} onClick={() => void toggleActive(schoolClass)} /></td>}
                    </tr>
                  ))}
                </tbody>
              </>
            ) : (
              <>
                <thead><tr><th>Subject</th><th>Code</th><th>Status</th></tr></thead>
                <tbody>
                  {loading && <CatalogLoading colSpan={3} />}
                  {!loading && subjects.length === 0 && <CatalogEmpty colSpan={3} text="No subjects have been added yet." />}
                  {!loading && subjects.map((subject) => (
                    <tr key={subject.id}>
                      <td><span className="table-avatar catalog-avatar catalog-avatar-lilac"><BookOpen size={13} /></span><strong>{subject.name}</strong></td>
                      <td className="table-id">{subject.code}</td>
                      <td><span className={`status-badge status-${subject.is_active ? "active" : "inactive"}`}>{subject.is_active ? "Active" : "Inactive"}</span></td>
                    </tr>
                  ))}
                </tbody>
              </>
            )}
          </table>
        </div>
        <p className="catalog-footnote">
          <ChevronRight size={14} /> Deactivated classes remain available in historical examination records.
        </p>
      </div>
    </section>
  );
}

type TeacherAssignment = { class_id: string; subject_id: string; academic_year_id: string };
type AssignedClassCard = {
  id: string;
  name: string;
  studentCount: number;
  subjects: string[];
};

function teacherClassLabel(name: string) {
  const formMatch = name.match(/^(?:JHS|Form)\s*([123])$/i);
  return formMatch ? `Form ${formMatch[1]}` : name;
}

function TeacherClassesView() {
  const [classes, setClasses] = useState<AssignedClassCard[]>([]);
  const [yearName, setYearName] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAssignments = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data: year, error: yearError } = await supabase
        .from("academic_years")
        .select("id, name")
        .eq("is_active", true)
        .maybeSingle();
      if (yearError) throw new Error(yearError.message);
      setYearName(year?.name ?? "");
      if (!year) {
        setClasses([]);
        return;
      }

      const { data: assignments, error: assignmentsError } = await supabase
        .from("teacher_assignments")
        .select("class_id, subject_id, academic_year_id")
        .eq("academic_year_id", year.id);
      if (assignmentsError) throw new Error(assignmentsError.message);
      const rows = (assignments ?? []) as TeacherAssignment[];
      if (!rows.length) {
        setClasses([]);
        return;
      }

      const classIds = [...new Set(rows.map((item) => item.class_id))];
      const subjectIds = [...new Set(rows.map((item) => item.subject_id))];
      const [classResult, subjectResult, enrolmentResult] = await Promise.all([
        supabase.from("classes").select("id, name, display_order").in("id", classIds).order("display_order"),
        supabase.from("subjects").select("id, name").in("id", subjectIds).order("name"),
        supabase.from("student_enrollments").select("class_id").in("class_id", classIds).eq("academic_year_id", year.id).is("ended_on", null),
      ]);
      const loadError = classResult.error ?? subjectResult.error ?? enrolmentResult.error;
      if (loadError) throw new Error(loadError.message);
      const subjectNames = new Map((subjectResult.data ?? []).map((item) => [item.id, item.name]));
      const counts = new Map<string, number>();
      for (const enrolment of enrolmentResult.data ?? []) {
        counts.set(enrolment.class_id, (counts.get(enrolment.class_id) ?? 0) + 1);
      }
      setClasses((classResult.data ?? []).map((schoolClass) => ({
        id: schoolClass.id,
        name: schoolClass.name,
        studentCount: counts.get(schoolClass.id) ?? 0,
        subjects: [...new Set(rows.filter((item) => item.class_id === schoolClass.id)
          .map((item) => subjectNames.get(item.subject_id)).filter((name): name is string => Boolean(name)))],
      })));
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load your class and subject assignments.");
      setClasses([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadAssignments(); }, [loadAssignments]);

  return (
    <section className="teacher-classes-page">
      <div className="page-heading-row catalog-heading">
        <div><p className="eyebrow">MY TEACHING ASSIGNMENTS</p><h1>My classes</h1><p className="page-date">{yearName ? `${yearName} · Your assigned classes and subjects` : "Classes and subjects assigned to you"}</p></div>
      </div>
      {error && <div className="students-error catalog-error" role="alert"><div><strong>Could not load assignments</strong><p>{error}</p></div><button className="button button-outline" onClick={() => void loadAssignments()}>Retry</button></div>}
      {loading ? <div className="teacher-class-grid">{Array.from({ length: 3 }, (_, index) => <div className="teacher-assignment-card teacher-assignment-card-loading" key={index}><span className="student-row-skeleton" /></div>)}</div>
        : classes.length ? <div className="teacher-class-grid">
          {classes.map((schoolClass) => (
            <Link className="teacher-assignment-card" to={`/students?classId=${encodeURIComponent(schoolClass.id)}`} key={schoolClass.id}>
              <span className="teacher-assignment-label">ASSIGNED CLASS</span>
              <strong className="teacher-assignment-class">{teacherClassLabel(schoolClass.name)}</strong>
              <span className="teacher-assignment-count">{schoolClass.studentCount} students</span>
              <span className="teacher-assignment-subject-title">Subjects you teach</span>
              <span className="teacher-assignment-subjects">{schoolClass.subjects.map((subject) => <span className="teacher-subject-chip" key={subject}>{subject}</span>)}</span>
              <span className="teacher-assignment-open">View class students <ChevronRight size={16} /></span>
            </Link>
          ))}
        </div> : <div className="panel module-panel"><span className="module-icon"><BookOpen size={22} /></span><div><h2>No active class assignments</h2><p>{yearName ? "Ask your administrator to assign your subjects and classes for this academic year." : "An administrator needs to set the active academic year and assign your classes and subjects."}</p></div></div>}
    </section>
  );
}

function CatalogLoading({ colSpan }: { colSpan: number }) {
  return <tr><td colSpan={colSpan}><div className="catalog-loading"><span className="student-row-skeleton" /><span className="student-row-skeleton" /><span className="student-row-skeleton" /></div></td></tr>;
}

function CatalogEmpty({ colSpan, text }: { colSpan: number; text: string }) {
  return <tr><td colSpan={colSpan}><div className="students-empty"><span className="empty-icon"><Layers3 size={20} /></span><strong>{text}</strong><p>Use “Add” to create a record for the school.</p></div></td></tr>;
}

function CatalogToggle({ active, label, onClick }: { active: boolean; label: string; onClick: () => void }) {
  const Icon = active ? ToggleRight : ToggleLeft;
  return (
    <button className={`catalog-toggle ${active ? "catalog-toggle-active" : ""}`} onClick={onClick} aria-label={`${active ? "Deactivate" : "Activate"} ${label}`}>
      <Icon size={16} /> {active ? "Deactivate" : "Activate"}
    </button>
  );
}
