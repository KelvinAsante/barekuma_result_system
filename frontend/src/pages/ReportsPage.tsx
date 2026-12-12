import { useCallback, useEffect, useMemo, useState } from "react";
import { BookOpen, Download, FileText, Printer, RefreshCw, UsersRound } from "lucide-react";
import { useAuth } from "../auth/AuthProvider";
import { supabase } from "../lib/supabase";

type AcademicYear = { id: string; name: string; is_active: boolean };
type SchoolTerm = { id: string; number: "first" | "second" | "third" };
type SchoolClass = { id: string; name: string };
type Subject = { id: string; name: string };
type Enrollment = { student_id: string; class_id: string };
type Student = { id: string; gender: "female" | "male" | "other"; status: string };
type Examination = { id: string; name: string; class_id: string; subject_id: string; term_id: string; status: string };
type ApprovedResult = { examination_id: string; overall_total: number | null };
type ClassReport = { id: string; name: string; enrolled: number; female: number; male: number; other: number };
type ExamReport = Examination & { subject_name: string; term_name: string; approved_count: number; average: number | null; highest: number | null };

function termTitle(value: SchoolTerm["number"]) {
  return `${value.charAt(0).toUpperCase()}${value.slice(1)} Term`;
}

function formattedNumber(value: number | null) {
  return value == null ? "—" : new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(value);
}

function csvCell(value: string | number | null) {
  return `"${String(value ?? "").replace(/"/g, '""')}"`;
}

function downloadCsv(filename: string, rows: Array<Array<string | number | null>>) {
  const contents = rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
  const file = new Blob([contents], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(file);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function ReportsPage() {
  const { profile } = useAuth();
  const [years, setYears] = useState<AcademicYear[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [terms, setTerms] = useState<SchoolTerm[]>([]);
  const [classReports, setClassReports] = useState<ClassReport[]>([]);
  const [examReports, setExamReports] = useState<ExamReport[]>([]);
  const [yearId, setYearId] = useState("");
  const [termId, setTermId] = useState("");
  const [metadataLoading, setMetadataLoading] = useState(true);
  const [reportLoading, setReportLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadMetadata = useCallback(async () => {
    if (profile?.role !== "admin") {
      setMetadataLoading(false);
      return;
    }
    setMetadataLoading(true);
    setError(null);
    try {
      const [yearsResult, classesResult, subjectsResult] = await Promise.all([
        supabase.from("academic_years").select("id, name, is_active").order("starts_on", { ascending: false, nullsFirst: false }),
        supabase.from("classes").select("id, name").order("display_order"),
        supabase.from("subjects").select("id, name").order("name"),
      ]);
      const loadError = yearsResult.error ?? classesResult.error ?? subjectsResult.error;
      if (loadError) throw new Error(loadError.message);
      const yearRows = (yearsResult.data ?? []) as AcademicYear[];
      setYears(yearRows);
      setClasses((classesResult.data ?? []) as SchoolClass[]);
      setSubjects((subjectsResult.data ?? []) as Subject[]);
      setYearId((current) => current || yearRows.find((year) => year.is_active)?.id || yearRows[0]?.id || "");
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load report filters.");
      setYears([]);
      setClasses([]);
      setSubjects([]);
    } finally {
      setMetadataLoading(false);
    }
  }, [profile?.role]);

  const loadReport = useCallback(async () => {
    if (profile?.role !== "admin" || !yearId) {
      setTerms([]);
      setClassReports([]);
      setExamReports([]);
      setReportLoading(false);
      return;
    }
    setReportLoading(true);
    setError(null);
    try {
      const [termsResult, enrollmentResult, examsResult] = await Promise.all([
        supabase.from("terms").select("id, number").eq("academic_year_id", yearId).order("number"),
        supabase.from("student_enrollments").select("student_id, class_id").eq("academic_year_id", yearId).is("ended_on", null),
        supabase.from("examinations").select("id, name, class_id, subject_id, term_id, status").eq("academic_year_id", yearId).order("created_at", { ascending: false }),
      ]);
      const firstError = termsResult.error ?? enrollmentResult.error ?? examsResult.error;
      if (firstError) throw new Error(firstError.message);
      const termRows = (termsResult.data ?? []) as SchoolTerm[];
      setTerms(termRows);
      const filteredExams = ((examsResult.data ?? []) as Examination[]).filter((exam) => !termId || exam.term_id === termId);
      const enrollmentRows = (enrollmentResult.data ?? []) as Enrollment[];
      const studentIds = [...new Set(enrollmentRows.map((row) => row.student_id))];
      const examIds = filteredExams.map((exam) => exam.id);
      const [studentsResult, resultsResult] = await Promise.all([
        studentIds.length
          ? supabase.from("students").select("id, gender, status").in("id", studentIds)
          : Promise.resolve({ data: [], error: null }),
        examIds.length
          ? supabase.from("examination_results").select("examination_id, overall_total").in("examination_id", examIds).eq("status", "approved").not("overall_total", "is", null)
          : Promise.resolve({ data: [], error: null }),
      ]);
      const secondError = studentsResult.error ?? resultsResult.error;
      if (secondError) throw new Error(secondError.message);

      const studentMap = new Map(((studentsResult.data ?? []) as Student[]).map((student) => [student.id, student]));
      const enrollmentsByClass = new Map<string, Enrollment[]>();
      for (const enrollment of enrollmentRows) {
        const group = enrollmentsByClass.get(enrollment.class_id) ?? [];
        group.push(enrollment);
        enrollmentsByClass.set(enrollment.class_id, group);
      }
      setClassReports(classes.map((schoolClass) => {
        const studentRows = (enrollmentsByClass.get(schoolClass.id) ?? [])
          .map((enrollment) => studentMap.get(enrollment.student_id))
          .filter((student): student is Student => Boolean(student));
        return {
          id: schoolClass.id,
          name: schoolClass.name,
          enrolled: studentRows.length,
          female: studentRows.filter((student) => student.gender === "female").length,
          male: studentRows.filter((student) => student.gender === "male").length,
          other: studentRows.filter((student) => student.gender === "other").length,
        };
      }));

      const termMap = new Map(termRows.map((term) => [term.id, termTitle(term.number)]));
      const subjectMap = new Map(subjects.map((subject) => [subject.id, subject.name]));
      const scoresByExam = new Map<string, number[]>();
      for (const result of (resultsResult.data ?? []) as ApprovedResult[]) {
        if (result.overall_total == null) continue;
        const scores = scoresByExam.get(result.examination_id) ?? [];
        scores.push(Number(result.overall_total));
        scoresByExam.set(result.examination_id, scores);
      }
      setExamReports(filteredExams.map((exam) => {
        const scores = scoresByExam.get(exam.id) ?? [];
        return {
          ...exam,
          subject_name: subjectMap.get(exam.subject_id) ?? "Subject",
          term_name: termMap.get(exam.term_id) ?? "Term",
          approved_count: scores.length,
          average: scores.length ? scores.reduce((sum, score) => sum + score, 0) / scores.length : null,
          highest: scores.length ? Math.max(...scores) : null,
        };
      }));
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load the school reports.");
      setClassReports([]);
      setExamReports([]);
    } finally {
      setReportLoading(false);
    }
  }, [classes, profile?.role, subjects, termId, yearId]);

  useEffect(() => { void loadMetadata(); }, [loadMetadata]);
  useEffect(() => { void loadReport(); }, [loadReport]);

  const selectedYear = years.find((year) => year.id === yearId);
  const totalEnrolled = classReports.reduce((sum, item) => sum + item.enrolled, 0);
  const approvedResultCount = examReports.reduce((sum, item) => sum + item.approved_count, 0);
  const averageApproved = useMemo(() => {
    const weightedTotal = examReports.reduce((sum, item) => sum + (item.average ?? 0) * item.approved_count, 0);
    return approvedResultCount ? weightedTotal / approvedResultCount : null;
  }, [approvedResultCount, examReports]);
  const loading = metadataLoading || reportLoading;

  if (!profile) return null;
  if (profile.role !== "admin") {
    return (
      <section className="module-page"><p className="eyebrow">SCHOOL REPORTS</p><h1>Reports</h1><div className="panel module-panel"><span className="module-icon"><FileText size={22} /></span><div><h2>Administrator access required</h2><p>School-wide reports are available to administrators.</p></div></div></section>
    );
  }

  return (
    <section className="reports-page">
      <div className="page-heading-row catalog-heading">
        <div><p className="eyebrow">SCHOOL ANALYTICS</p><h1>Reports</h1><p className="page-date">Review enrolment and approved examination outcomes.</p></div>
        <div className="report-actions"><button className="button button-outline" onClick={() => window.print()}><Printer size={15} /> Print</button><button className="pagination-button" onClick={() => void loadReport()} disabled={loading}><RefreshCw size={13} /> Refresh</button></div>
      </div>
      {error && <div className="students-error catalog-error" role="alert"><div><strong>Could not load reports</strong><p>{error}</p></div><button className="button button-outline" onClick={() => { void loadMetadata(); void loadReport(); }}>Retry</button></div>}

      <div className="report-toolbar">
        <label className="select-filter"><span>Academic year</span><select aria-label="Report academic year" value={yearId} onChange={(event) => { setYearId(event.target.value); setTermId(""); }} disabled={metadataLoading}><option value="">Select year</option>{years.map((year) => <option key={year.id} value={year.id}>{year.name}{year.is_active ? " · Active" : ""}</option>)}</select></label>
        <label className="select-filter"><span>Term</span><select aria-label="Report term" value={termId} onChange={(event) => setTermId(event.target.value)} disabled={!yearId || metadataLoading}><option value="">All terms</option>{terms.map((term) => <option key={term.id} value={term.id}>{termTitle(term.number)}</option>)}</select></label>
        <span className="report-period">{selectedYear?.name ?? "No academic year selected"}</span>
      </div>

      <div className="exam-summary report-summary">
        <article className="student-summary-card"><span className="student-summary-icon"><UsersRound size={18} /></span><div><span>Currently enrolled</span><strong>{loading ? "—" : totalEnrolled}</strong></div></article>
        <article className="student-summary-card"><span className="student-summary-icon student-summary-icon-gold"><FileText size={18} /></span><div><span>Approved student results</span><strong>{loading ? "—" : approvedResultCount}</strong></div></article>
        <article className="student-summary-card"><span className="student-summary-icon student-summary-icon-lilac"><BookOpen size={18} /></span><div><span>Average approved total</span><strong>{loading ? "—" : formattedNumber(averageApproved)}</strong></div></article>
      </div>

      <div className="panel report-panel">
        <div className="students-toolbar">
          <div className="students-toolbar-title"><div><p className="eyebrow">ENROLMENT</p><h2>Students by class</h2></div><span className="record-count">{classReports.length} classes</span></div>
          <button className="pagination-button" disabled={loading || classReports.length === 0} onClick={() => downloadCsv(`enrolment-${selectedYear?.name ?? "report"}.csv`, [["Class", "Enrolled", "Female", "Male", "Other"], ...classReports.map((item) => [item.name, item.enrolled, item.female, item.male, item.other])])}><Download size={13} /> Export CSV</button>
        </div>
        <div className="table-scroll">
          <table className="simple-table report-table">
            <thead><tr><th>Class</th><th>Enrolled</th><th>Female</th><th>Male</th><th>Other / not specified</th></tr></thead>
            <tbody>{loading ? Array.from({ length: 3 }, (_, index) => <tr key={index}><td colSpan={5}><span className="student-row-skeleton" /></td></tr>)
              : classReports.length ? classReports.map((item) => <tr key={item.id}><td><strong>{item.name}</strong></td><td>{item.enrolled}</td><td>{item.female}</td><td>{item.male}</td><td>{item.other}</td></tr>)
                : <tr><td colSpan={5}><div className="students-empty"><span className="empty-icon"><FileText size={20} /></span><strong>No enrolment data for this year</strong><p>Active student enrolments will be summarized here.</p></div></td></tr>}</tbody>
          </table>
        </div>
      </div>

      <div className="panel report-panel">
        <div className="students-toolbar">
          <div className="students-toolbar-title"><div><p className="eyebrow">ASSESSMENT OUTCOMES</p><h2>Approved examination results</h2></div><span className="record-count">{examReports.length} exams</span></div>
          <button className="pagination-button" disabled={loading || examReports.length === 0} onClick={() => downloadCsv(`approved-results-${selectedYear?.name ?? "report"}.csv`, [["Examination", "Class", "Subject", "Term", "Approved students", "Average / 100", "Highest / 100"], ...examReports.map((item) => [item.name, classes.find((schoolClass) => schoolClass.id === item.class_id)?.name ?? "Class", item.subject_name, item.term_name, item.approved_count, item.average == null ? "" : formattedNumber(item.average), item.highest == null ? "" : formattedNumber(item.highest)])])}><Download size={13} /> Export CSV</button>
        </div>
        <div className="table-scroll">
          <table className="simple-table report-table exam-report-table">
            <thead><tr><th>Examination</th><th>Class</th><th>Subject</th><th>Term</th><th>Approved</th><th>Average</th><th>Highest</th></tr></thead>
            <tbody>{loading ? Array.from({ length: 3 }, (_, index) => <tr key={index}><td colSpan={7}><span className="student-row-skeleton" /></td></tr>)
              : examReports.length ? examReports.map((item) => <tr key={item.id}><td><strong>{item.name}</strong></td><td>{classes.find((schoolClass) => schoolClass.id === item.class_id)?.name ?? "—"}</td><td>{item.subject_name}</td><td>{item.term_name}</td><td>{item.approved_count}</td><td>{formattedNumber(item.average)}</td><td>{formattedNumber(item.highest)}</td></tr>)
                : <tr><td colSpan={7}><div className="students-empty"><span className="empty-icon"><FileText size={20} /></span><strong>No examinations match this period</strong><p>Create examinations and approve results to build this report.</p></div></td></tr>}</tbody>
          </table>
        </div>
        <div className="exam-table-footer"><span>Only approved results are included. Unreviewed and returned marks are excluded.</span></div>
      </div>
    </section>
  );
}
