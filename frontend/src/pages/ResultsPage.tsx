import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Check, ClipboardCheck, Eye, FileText, MessageSquareText, Send, X } from "lucide-react";
import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthProvider";
import { supabase } from "../lib/supabase";

type ResultStatus = "draft" | "submitted" | "returned" | "approved" | "locked";
type Result = {
  id: string;
  student_id: string;
  examination_id: string;
  teacher_id: string;
  scaled_sba: number | null;
  scaled_examination: number | null;
  overall_total: number | null;
  status: ResultStatus;
  review_comment: string | null;
  updated_at: string;
};
type Student = { id: string; student_id: string; first_name: string; middle_name: string | null; surname: string };
type Examination = { id: string; name: string; class_id: string; subject_id: string; academic_year_id: string; term_id: string; status: string };
type SchoolClass = { id: string; name: string };
type Subject = { id: string; name: string };
type AcademicYear = { id: string; name: string };
type SchoolTerm = { id: string; number: string };
type ResultView = Result & { student?: Student; exam?: Examination };

function termTitle(value: string) {
  return `${value.charAt(0).toUpperCase()}${value.slice(1)} Term`;
}

function displayTotal(value: number | null) {
  return value == null ? "—" : new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(Number(value));
}

function statusTitle(value: ResultStatus) {
  return value === "returned" ? "Returned" : value.charAt(0).toUpperCase() + value.slice(1);
}

export function ResultsPage() {
  const { profile } = useAuth();
  const [results, setResults] = useState<ResultView[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [years, setYears] = useState<AcademicYear[]>([]);
  const [terms, setTerms] = useState<SchoolTerm[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [reviewResult, setReviewResult] = useState<ResultView | null>(null);
  const [comment, setComment] = useState("");
  const [filterStatus, setFilterStatus] = useState<ResultStatus | "">("");
  const isHeadteacher = profile?.role === "headteacher";
  const isTeacher = profile?.role === "teacher";

  useEffect(() => {
    if (isHeadteacher) setFilterStatus("submitted");
  }, [isHeadteacher]);

  const loadResults = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      let resultsRequest = supabase
        .from("examination_results")
        .select("id, student_id, examination_id, teacher_id, scaled_sba, scaled_examination, overall_total, status, review_comment, updated_at")
        .order("updated_at", { ascending: false })
        .limit(500);
      if (profile?.role === "teacher") resultsRequest = resultsRequest.eq("teacher_id", profile.id);
      const { data: resultData, error: resultError } = await resultsRequest;
      if (resultError) throw new Error(resultError.message);
      const rows = (resultData ?? []) as Result[];
      const studentIds = [...new Set(rows.map((row) => row.student_id))];
      const examIds = [...new Set(rows.map((row) => row.examination_id))];
      const [studentsResult, examsResult] = await Promise.all([
        studentIds.length ? supabase.from("students").select("id, student_id, first_name, middle_name, surname").in("id", studentIds) : Promise.resolve({ data: [], error: null }),
        examIds.length ? supabase.from("examinations").select("id, name, class_id, subject_id, academic_year_id, term_id, status").in("id", examIds) : Promise.resolve({ data: [], error: null }),
      ]);
      const entityError = studentsResult.error ?? examsResult.error;
      if (entityError) throw new Error(entityError.message);
      const studentMap = new Map(((studentsResult.data ?? []) as Student[]).map((student) => [student.id, student]));
      const examRows = (examsResult.data ?? []) as Examination[];
      const examMap = new Map(examRows.map((exam) => [exam.id, exam]));
      const classIds = [...new Set(examRows.map((exam) => exam.class_id))];
      const subjectIds = [...new Set(examRows.map((exam) => exam.subject_id))];
      const yearIds = [...new Set(examRows.map((exam) => exam.academic_year_id))];
      const termIds = [...new Set(examRows.map((exam) => exam.term_id))];
      const [classResult, subjectResult, yearResult, termResult] = await Promise.all([
        classIds.length ? supabase.from("classes").select("id, name").in("id", classIds) : Promise.resolve({ data: [], error: null }),
        subjectIds.length ? supabase.from("subjects").select("id, name").in("id", subjectIds) : Promise.resolve({ data: [], error: null }),
        yearIds.length ? supabase.from("academic_years").select("id, name").in("id", yearIds) : Promise.resolve({ data: [], error: null }),
        termIds.length ? supabase.from("terms").select("id, number").in("id", termIds) : Promise.resolve({ data: [], error: null }),
      ]);
      const metadataError = classResult.error ?? subjectResult.error ?? yearResult.error ?? termResult.error;
      if (metadataError) throw new Error(metadataError.message);
      setClasses((classResult.data ?? []) as SchoolClass[]);
      setSubjects((subjectResult.data ?? []) as Subject[]);
      setYears((yearResult.data ?? []) as AcademicYear[]);
      setTerms((termResult.data ?? []) as SchoolTerm[]);
      setResults(rows.map((row) => ({ ...row, student: studentMap.get(row.student_id), exam: examMap.get(row.examination_id) })));
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load examination results.");
      setResults([]);
    } finally {
      setLoading(false);
    }
  }, [profile?.id, profile?.role]);

  useEffect(() => { void loadResults(); }, [loadResults]);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const classMap = useMemo(() => new Map(classes.map((item) => [item.id, item.name])), [classes]);
  const subjectMap = useMemo(() => new Map(subjects.map((item) => [item.id, item.name])), [subjects]);
  const yearMap = useMemo(() => new Map(years.map((item) => [item.id, item.name])), [years]);
  const termMap = useMemo(() => new Map(terms.map((item) => [item.id, termTitle(item.number)])), [terms]);
  const filteredResults = results.filter((result) => !filterStatus || result.status === filterStatus);
  const pendingCount = results.filter((result) => result.status === "submitted").length;
  const approvedCount = results.filter((result) => result.status === "approved").length;

  async function review(decision: "approve" | "return", event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (!reviewResult) return;
    if (decision === "approve" && !window.confirm(`Approve results for ${reviewResult.student?.surname ?? "this student"}?`)) return;
    if (decision === "return" && !comment.trim()) {
      setError("Enter a clear correction note before returning these results.");
      return;
    }
    setError(null);
    setBusyId(reviewResult.id);
    try {
      const { error: reviewError } = await supabase.rpc("review_result", {
        target_result_id: reviewResult.id,
        decision,
        reviewer_comment: decision === "return" ? comment.trim() : null,
      });
      if (reviewError) throw new Error(reviewError.message);
      setToast(decision === "approve" ? "Result approved." : "Result returned to the teacher with your note.");
      setReviewResult(null);
      setComment("");
      await loadResults();
    } catch (reviewError) {
      setError(reviewError instanceof Error ? reviewError.message : "Could not review this result.");
    } finally {
      setBusyId(null);
    }
  }

  if (!profile) return null;

  return (
    <section className="results-page">
      <div className="page-heading-row catalog-heading">
        <div><p className="eyebrow">{isHeadteacher ? "HEADTEACHER WORKSPACE" : isTeacher ? "TEACHER WORKSPACE" : "ASSESSMENT RECORDS"}</p><h1>{isHeadteacher ? "Review results" : isTeacher ? "My submissions" : "Results"}</h1><p className="page-date">{isHeadteacher ? "Check submitted marks and approve them or return them with correction notes." : "View the progress and outcome of examination mark submissions."}</p></div>
      </div>
      {toast && <div className="student-toast" role="status"><Check size={16} />{toast}</div>}
      {error && <div className="students-error catalog-error" role="alert"><div><strong>Results workflow</strong><p>{error}</p></div><button className="button button-outline" onClick={() => { setError(null); void loadResults(); }}>Retry</button></div>}

      <div className="exam-summary">
        <article className="student-summary-card"><span className="student-summary-icon student-summary-icon-gold"><ClipboardCheck size={18} /></span><div><span>{isHeadteacher ? "Awaiting review" : "Submitted"}</span><strong>{loading ? "—" : pendingCount}</strong></div></article>
        <article className="student-summary-card"><span className="student-summary-icon"><Check size={18} /></span><div><span>Approved</span><strong>{loading ? "—" : approvedCount}</strong></div></article>
        <article className="student-summary-card exam-year-card"><span className="student-summary-icon student-summary-icon-lilac"><FileText size={17} /></span><div><span>Results listed</span><strong>{loading ? "—" : results.length}{results.length === 500 ? "+" : ""}</strong></div></article>
      </div>
      {isHeadteacher && <div className="exam-tip"><Eye size={16} /><span>Approval finalizes each student result. Returned results go back to the assigned teacher with your correction note.</span></div>}

      <div className="panel results-panel">
        <div className="students-toolbar">
          <div className="students-toolbar-title"><div><p className="eyebrow">RESULT REGISTER</p><h2>{isHeadteacher ? "Submitted and reviewed marks" : "Student result records"}</h2></div><span className="record-count">{filteredResults.length} shown</span></div>
          <div className="student-filters exam-filters"><label className="select-filter"><select aria-label="Filter results by status" value={filterStatus} onChange={(event) => setFilterStatus(event.target.value as ResultStatus | "")}><option value="">All statuses</option><option value="submitted">Submitted</option><option value="returned">Returned</option><option value="approved">Approved</option><option value="draft">Draft</option><option value="locked">Locked</option></select></label></div>
        </div>
        <div className="table-scroll">
          <table className="simple-table results-table">
            <thead><tr><th>Student</th><th>Examination</th><th>Academic period</th><th>SBA / 50</th><th>Exam / 50</th><th>Total / 100</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>
              {loading ? Array.from({ length: 5 }, (_, index) => <tr key={index}><td colSpan={8}><span className="student-row-skeleton" /></td></tr>)
                : filteredResults.length ? filteredResults.map((result) => (
                  <tr key={result.id}>
                    <td><strong>{result.student ? `${result.student.surname}, ${result.student.first_name}${result.student.middle_name ? ` ${result.student.middle_name}` : ""}` : "Student"}</strong><small className="results-student-id">{result.student?.student_id ?? ""}</small></td>
                    <td><strong>{result.exam?.name ?? "Examination"}</strong><small>{classMap.get(result.exam?.class_id ?? "") ?? "Class"} · {subjectMap.get(result.exam?.subject_id ?? "") ?? "Subject"}</small></td>
                    <td><span className="exam-detail">{yearMap.get(result.exam?.academic_year_id ?? "") ?? "Academic year"}<small>{termMap.get(result.exam?.term_id ?? "") ?? "Term"}</small></span></td>
                    <td>{displayTotal(result.scaled_sba)}</td><td>{displayTotal(result.scaled_examination)}</td><td><strong className="results-total">{displayTotal(result.overall_total)}</strong></td>
                    <td><span className={`status-badge status-result-${result.status}`}>{statusTitle(result.status)}</span>{result.status === "returned" && result.review_comment && <small className="returned-comment">{result.review_comment}</small>}</td>
                    <td>{isHeadteacher && result.status === "submitted"
                      ? <button className="exam-action" disabled={busyId === result.id} onClick={() => { setReviewResult(result); setComment(""); setError(null); }}><Eye size={13} /> Review</button>
                      : isTeacher && result.status === "returned" && result.exam?.status === "open"
                        ? <Link className="exam-enter-link" to={`/examinations/${result.examination_id}/marks`}>Correct marks <MessageSquareText size={13} /></Link>
                        : <span className="exam-no-action">—</span>}</td>
                  </tr>
                )) : <tr><td colSpan={8}><div className="students-empty"><span className="empty-icon"><FileText size={20} /></span><strong>{error ? "Results unavailable" : filterStatus ? `No ${statusTitle(filterStatus).toLowerCase()} results found` : isHeadteacher ? "No results awaiting review" : "No results to display"}</strong><p>{filterStatus ? "Choose another status filter to view other result records." : isHeadteacher ? "Teacher submissions will appear here after they submit a complete class register." : "Examination result records will appear here as teachers save or submit marks."}</p></div></td></tr>}
            </tbody>
          </table>
        </div>
        <div className="exam-table-footer"><span>Result records are limited to the latest 500 submissions.</span><button className="pagination-button" onClick={() => void loadResults()} disabled={loading}><ClipboardCheck size={13} /> Refresh</button></div>
      </div>

      {reviewResult && (
        <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !busyId) setReviewResult(null); }}>
          <section className="student-modal review-modal" role="dialog" aria-modal="true" aria-labelledby="review-result-title">
            <header className="modal-header"><div><p className="eyebrow">HEADTEACHER REVIEW</p><h2 id="review-result-title">{reviewResult.student ? `${reviewResult.student.surname}, ${reviewResult.student.first_name}` : "Review result"}</h2><p>{reviewResult.exam?.name ?? "Examination"} · {classMap.get(reviewResult.exam?.class_id ?? "") ?? "Class"} · {subjectMap.get(reviewResult.exam?.subject_id ?? "") ?? "Subject"}</p></div><button className="modal-close" aria-label="Close dialog" disabled={Boolean(busyId)} onClick={() => setReviewResult(null)}><X size={19} /></button></header>
            <div className="review-total"><span>Overall total</span><strong>{displayTotal(reviewResult.overall_total)} <small>/ 100</small></strong></div>
            <div className="review-actions">
              <button className="button button-primary" disabled={Boolean(busyId)} onClick={() => void review("approve")}><Check size={15} /> Approve result</button>
              <form className="review-return-form" onSubmit={(event) => void review("return", event)}>
                <label className="form-field"><span>Correction note <b>*</b></span><textarea required maxLength={1000} rows={3} placeholder="Explain what the teacher needs to correct…" value={comment} onChange={(event) => setComment(event.target.value)} /></label>
                <button className="button button-outline" type="submit" disabled={Boolean(busyId) || !comment.trim()}><Send size={14} /> {busyId === reviewResult.id ? "Sending…" : "Return for correction"}</button>
              </form>
            </div>
            {error && <div className="form-alert form-alert-error" role="alert">{error}</div>}
          </section>
        </div>
      )}
    </section>
  );
}
