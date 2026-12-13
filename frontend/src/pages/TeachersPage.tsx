import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { BookOpen, Check, GraduationCap, Plus, RefreshCw, Trash2, UsersRound, X } from "lucide-react";
import { useAuth } from "../auth/AuthProvider";
import { supabase } from "../lib/supabase";
import { useSessionDraft } from "../lib/useSessionDraft";

type Teacher = { id: string; email: string; full_name: string; is_active: boolean };
type TeacherDetails = { profile_id: string; staff_id: string; gender: "female" | "male" | "other" | null; phone: string | null };
type Assignment = { id: string; teacher_id: string; class_id: string; subject_id: string };
type SchoolClass = { id: string; name: string };
type Subject = { id: string; name: string };
type TeacherSetupDraft = { teacher: Teacher | null; phone: string; gender: "" | "female" | "male" };
type DeleteTeacherResponse = { deleted: boolean; assignments_removed: number; results_removed: number };
const emptyTeacherSetupDraft: TeacherSetupDraft = { teacher: null, phone: "", gender: "" };

export function TeachersPage() {
  const { profile } = useAuth();
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [details, setDetails] = useState<TeacherDetails[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [yearName, setYearName] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [setupDraft, setSetupDraft, clearSetupDraft] = useSessionDraft("teachers:add-details", emptyTeacherSetupDraft);
  const { teacher: setupTeacher, phone, gender } = setupDraft;
  const updateSetupDraft = (patch: Partial<TeacherSetupDraft>) => setSetupDraft((current) => ({ ...current, ...patch }));
  const [approvingTeacherId, setApprovingTeacherId] = useState<string | null>(null);
  const [deletingTeacherId, setDeletingTeacherId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const canManage = profile?.role === "admin";
  const canView = canManage || profile?.role === "headteacher";

  const loadTeachers = useCallback(async () => {
    if (!canView) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [teacherResult, yearResult, classResult, subjectResult] = await Promise.all([
        supabase.from("profiles").select("id, email, full_name, is_active").eq("role", "teacher").order("full_name"),
        supabase.from("academic_years").select("id, name").eq("is_active", true).maybeSingle(),
        supabase.from("classes").select("id, name").order("name"),
        supabase.from("subjects").select("id, name").order("name"),
      ]);
      const firstError = teacherResult.error ?? yearResult.error ?? classResult.error ?? subjectResult.error;
      if (firstError) throw new Error(firstError.message);
      const teacherRows = (teacherResult.data ?? []) as Teacher[];
      const teacherIds = teacherRows.map((teacher) => teacher.id);
      const [detailsResult, assignmentResult] = await Promise.all([
        teacherIds.length
          ? supabase.from("teacher_details").select("profile_id, staff_id, gender, phone").in("profile_id", teacherIds)
          : Promise.resolve({ data: [], error: null }),
        teacherIds.length && yearResult.data
          ? supabase.from("teacher_assignments").select("id, teacher_id, class_id, subject_id").in("teacher_id", teacherIds).eq("academic_year_id", yearResult.data.id)
          : Promise.resolve({ data: [], error: null }),
      ]);
      const secondError = detailsResult.error ?? assignmentResult.error;
      if (secondError) throw new Error(secondError.message);
      setTeachers(teacherRows);
      setDetails((detailsResult.data ?? []) as TeacherDetails[]);
      setAssignments((assignmentResult.data ?? []) as Assignment[]);
      setClasses((classResult.data ?? []) as SchoolClass[]);
      setSubjects((subjectResult.data ?? []) as Subject[]);
      setYearName(yearResult.data?.name ?? null);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load teacher records.");
      setTeachers([]);
      setDetails([]);
      setAssignments([]);
    } finally {
      setLoading(false);
    }
  }, [canView]);

  useEffect(() => { void loadTeachers(); }, [loadTeachers]);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const detailsByTeacher = useMemo(() => new Map(details.map((item) => [item.profile_id, item])), [details]);
  const classNames = useMemo(() => new Map(classes.map((item) => [item.id, item.name])), [classes]);
  const subjectNames = useMemo(() => new Map(subjects.map((item) => [item.id, item.name])), [subjects]);
  const activeTeachers = teachers.filter((teacher) => teacher.is_active).length;
  const unregisteredTeachers = teachers.filter((teacher) => !detailsByTeacher.has(teacher.id)).length;
  const pendingTeachers = teachers.filter((teacher) => !teacher.is_active && detailsByTeacher.has(teacher.id)).length;

  function beginSetup(teacher: Teacher) {
    setError(null);
    setSetupDraft({ teacher, phone: "", gender: "" });
  }

  function closeSetup() {
    clearSetupDraft();
  }

  async function saveTeacherDetails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canManage || !setupTeacher) return;
    setSaving(true);
    setError(null);
    try {
      const { data: savedDetails, error: saveError } = await supabase.from("teacher_details").insert({
        profile_id: setupTeacher.id,
        gender,
        phone: phone.trim() || null,
      }).select("staff_id").single();
      if (saveError || !savedDetails) {
        throw new Error(saveError?.message ?? "Could not read the generated staff ID.");
      }
      clearSetupDraft();
      setToast(`Staff ID ${savedDetails.staff_id} generated for ${setupTeacher.full_name || setupTeacher.email}.`);
      await loadTeachers();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Could not save teacher details.");
    } finally {
      setSaving(false);
    }
  }

  async function approveTeacher(teacher: Teacher) {
    if (!canManage) return;
    const teacherAssignments = assignments.filter((assignment) => assignment.teacher_id === teacher.id);
    if (!detailsByTeacher.has(teacher.id) || teacherAssignments.length === 0) {
      setError("This teacher must have staff details and at least one current-year class-subject assignment before approval.");
      return;
    }
    const assignmentNames = [...new Set(teacherAssignments.map((assignment) =>
      `${classNames.get(assignment.class_id) ?? "Class"} · ${subjectNames.get(assignment.subject_id) ?? "Subject"}`,
    ))];
    if (!window.confirm(`Approve ${teacher.full_name || teacher.email} for ${assignmentNames.join(", ")}? They will be able to sign in and enter results for these assignments.`)) return;

    setError(null);
    setApprovingTeacherId(teacher.id);
    try {
      const { data, error: approvalError } = await supabase
        .from("profiles")
        .update({ is_active: true })
        .eq("id", teacher.id)
        .eq("role", "teacher")
        .eq("is_active", false)
        .select("id")
        .maybeSingle();
      if (approvalError) throw new Error(approvalError.message);
      if (!data) throw new Error("This teacher account could not be approved. Refresh the directory and try again.");
      setToast(`Approved ${teacher.full_name || teacher.email}.`);
      await loadTeachers();
    } catch (approvalError) {
      setError(approvalError instanceof Error ? approvalError.message : "Could not approve this teacher.");
    } finally {
      setApprovingTeacherId(null);
    }
  }

  async function deleteTeacher(teacher: Teacher) {
    if (!canManage) return;
    const teacherName = teacher.full_name || teacher.email;
    if (!window.confirm(`Permanently delete ${teacherName}? This removes all class and subject assignments, every examination result entered by this teacher, and related result workflow history. Any reviewer links under this teacher's account will also be cleared. This cannot be undone.`)) return;

    setError(null);
    setDeletingTeacherId(teacher.id);
    try {
      const { data, error: deleteError } = await supabase.functions.invoke<DeleteTeacherResponse>("delete-teacher", {
        body: { teacher_id: teacher.id },
      });
      if (deleteError) {
        let message = deleteError.message;
        if (deleteError.context instanceof Response) {
          const responseBody = await deleteError.context.clone().json().catch(() => null) as { error?: unknown } | null;
          if (typeof responseBody?.error === "string") message = responseBody.error;
        }
        throw new Error(message);
      }
      if (!data?.deleted) throw new Error("The teacher could not be deleted. Refresh and try again.");
      setToast(`Deleted ${teacherName}; removed ${data.assignments_removed} assignment(s) and ${data.results_removed} result(s).`);
      await loadTeachers();
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Could not delete this teacher.");
    } finally {
      setDeletingTeacherId(null);
    }
  }

  if (!profile) return null;
  if (!canView) {
    return (
      <section className="module-page">
        <p className="eyebrow">SCHOOL DIRECTORY</p>
        <h1>Teachers</h1>
        <div className="panel module-panel"><span className="module-icon"><GraduationCap size={22} /></span><div><h2>Administrator access required</h2><p>Teacher records are available to school administrators and the headteacher.</p></div></div>
      </section>
    );
  }

  return (
    <section className="teachers-page">
      <div className="page-heading-row catalog-heading">
        <div><p className="eyebrow">SCHOOL DIRECTORY</p><h1>Teachers</h1><p className="page-date">Teacher accounts, staff details, and current-year class assignments.</p></div>
        <div className="teacher-header-actions">
          <span className="term-pill">{yearName ?? "Academic year not set"}</span>
        </div>
      </div>
      {toast && <div className="student-toast" role="status"><Check size={16} />{toast}</div>}
      {error && <div className="students-error catalog-error" role="alert"><div><strong>Teacher records</strong><p>{error}</p></div><button className="button button-outline" onClick={() => void loadTeachers()}>Retry</button></div>}

      {canManage && <div className="exam-tip"><GraduationCap size={16} /><span>Teachers register themselves and choose their teaching assignments. Review the requested assignments below, then approve an account to allow sign-in and result entry.</span></div>}

      <div className="exam-summary teacher-summary">
        <article className="student-summary-card"><span className="student-summary-icon"><UsersRound size={18} /></span><div><span>Teacher accounts</span><strong>{loading ? "—" : teachers.length}</strong></div></article>
        <article className="student-summary-card"><span className="student-summary-icon student-summary-icon-gold"><GraduationCap size={18} /></span><div><span>Active teachers</span><strong>{loading ? "—" : activeTeachers}</strong></div></article>
        <article className="student-summary-card"><span className="student-summary-icon student-summary-icon-lilac"><BookOpen size={18} /></span><div><span>Assignments {yearName ? `· ${yearName}` : ""}</span><strong>{loading ? "—" : assignments.length}</strong></div></article>
      </div>

      <div className="panel teachers-panel">
        <div className="students-toolbar">
          <div className="students-toolbar-title"><div><p className="eyebrow">STAFF DIRECTORY</p><h2>Teaching staff</h2></div><span className="record-count">{teachers.length} teachers</span></div>
          <button className="pagination-button" onClick={() => void loadTeachers()} disabled={loading}><RefreshCw size={13} /> Refresh</button>
        </div>
        <div className="table-scroll">
          <table className="simple-table teachers-table">
            <thead><tr><th>Teacher</th><th>Staff ID</th><th>Contact</th><th>Current-year assignments</th><th>Account</th>{canManage && <th>Action</th>}</tr></thead>
            <tbody>
              {loading ? Array.from({ length: 5 }, (_, index) => <tr key={index}><td colSpan={canManage ? 6 : 5}><span className="student-row-skeleton" /></td></tr>)
                : teachers.length ? teachers.map((teacher) => {
                  const teacherDetails = detailsByTeacher.get(teacher.id);
                  const teacherAssignments = assignments.filter((assignment) => assignment.teacher_id === teacher.id);
                  const assignmentLabels = [...new Set(teacherAssignments.map((assignment) => `${classNames.get(assignment.class_id) ?? "Class"} · ${subjectNames.get(assignment.subject_id) ?? "Subject"}`))];
                  const teacherName = teacher.full_name || teacher.email;
                  return (
                    <tr key={teacher.id}>
                      <td><span className="table-avatar teacher-avatar"><GraduationCap size={14} /></span><strong>{teacherName}</strong><small>{teacher.email}</small></td>
                      <td className="table-id">{teacherDetails?.staff_id ?? "Not set"}</td>
                      <td>{teacherDetails?.phone ?? "—"}</td>
                      <td>{assignmentLabels.length ? <div className="teacher-assignment-list">{assignmentLabels.slice(0, 3).map((label) => <span key={label}>{label}</span>)}{assignmentLabels.length > 3 && <small>+{assignmentLabels.length - 3} more</small>}</div> : <span className="exam-no-action">No assignments this year</span>}</td>
                      <td><span className={`status-badge ${teacher.is_active ? "status-active" : "status-inactive"}`}>{teacher.is_active ? "Active" : "Inactive"}</span></td>
                      {canManage && <td>
                        <div className="teacher-row-actions">
                          {!teacherDetails ? <button className="exam-action" disabled={deletingTeacherId === teacher.id} onClick={() => beginSetup(teacher)}><Plus size={13} /> Add details</button>
                            : !teacher.is_active ? <button className="exam-action" disabled={approvingTeacherId === teacher.id || deletingTeacherId === teacher.id} onClick={() => void approveTeacher(teacher)}>{approvingTeacherId === teacher.id ? "Approving…" : "Approve account"}</button>
                              : <span className="exam-no-action">Approved</span>}
                          <button className="student-delete-button" disabled={deletingTeacherId === teacher.id} onClick={() => void deleteTeacher(teacher)}><Trash2 size={13} />{deletingTeacherId === teacher.id ? "Deleting…" : "Delete"}</button>
                        </div>
                      </td>}
                    </tr>
                  );
                }) : <tr><td colSpan={canManage ? 6 : 5}><div className="students-empty"><span className="empty-icon"><GraduationCap size={20} /></span><strong>{error ? "Teacher records unavailable" : "No teacher accounts found"}</strong><p>{canManage ? "Teacher sign-up registrations will appear here for approval." : "Teacher accounts registered by staff appear here."}</p></div></td></tr>}
            </tbody>
          </table>
        </div>
        <div className="exam-table-footer"><span>{pendingTeachers} account(s) awaiting approval · {unregisteredTeachers} account(s) need staff details.</span></div>
      </div>

      {setupTeacher && (
        <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) closeSetup(); }}>
          <section className="student-modal teacher-modal" role="dialog" aria-modal="true" aria-labelledby="teacher-details-title">
            <header className="modal-header"><div><p className="eyebrow">STAFF DIRECTORY</p><h2 id="teacher-details-title">Add teacher details</h2><p>{setupTeacher.full_name || setupTeacher.email}</p></div><button className="modal-close" aria-label="Close dialog" disabled={saving} onClick={closeSetup}><X size={19} /></button></header>
            <form className="student-form" onSubmit={(event) => void saveTeacherDetails(event)}>
              <div className="form-grid">
                <label className="form-field"><span>Gender <b>*</b></span><select autoFocus required value={gender} onChange={(event) => updateSetupDraft({ gender: event.target.value as typeof gender })}><option value="">Choose gender</option><option value="female">Female</option><option value="male">Male</option></select></label>
                <label className="form-field"><span>Phone</span><input type="tel" maxLength={30} value={phone} onChange={(event) => updateSetupDraft({ phone: event.target.value })} /></label>
              </div>
              {error && <div className="form-alert form-alert-error" role="alert">{error}</div>}
              <footer className="modal-actions"><button className="button button-outline" type="button" disabled={saving} onClick={closeSetup}>Cancel</button><button className="button button-primary" type="submit" disabled={saving}>{saving ? "Saving…" : "Save staff details"}</button></footer>
            </form>
          </section>
        </div>
      )}

    </section>
  );
}
