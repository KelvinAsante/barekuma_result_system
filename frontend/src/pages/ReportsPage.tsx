import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Download, FileText, Printer, RefreshCw, Save, Search, X } from "lucide-react";
import { useAuth } from "../auth/AuthProvider";
import { supabase } from "../lib/supabase";
import { buildClassSubjectTotals, buildStudentAverages, positionLabel, type ClassSubjectScore, type ClassSubjectTotal } from "../lib/reporting";
import { useSessionDraft } from "../lib/useSessionDraft";

type AcademicYear = { id: string; name: string; is_active: boolean };
type SchoolTerm = { id: string; number: "first" | "second" | "third"; is_open: boolean };
type SchoolClass = { id: string; name: string };
type Subject = { id: string; name: string };
type Enrollment = { student_id: string; class_id: string };
type Student = { id: string; student_id: string; first_name: string; middle_name: string | null; surname: string; gender: "female" | "male" | "other"; status: string };
type Examination = { id: string; name: string; academic_year_id: string; class_id: string; subject_id: string; term_id: string; status: string };
type ApprovedResult = {
  id: string;
  examination_id: string;
  student_id: string;
  individual_test: number | null;
  group_work: number | null;
  class_test: number | null;
  project: number | null;
  raw_sba: number | null;
  scaled_sba: number | null;
  examination_mark: number | null;
  scaled_examination: number | null;
  overall_total: number | null;
  position: number | null;
  updated_at: string;
};
type GradeScale = { id: string; grade: string; min_mark: number; max_mark: number; remark: string; is_active: boolean };
type PublishedResult = ApprovedResult & { exam: Examination };
type ReportsViewDraft = {
  yearId: string;
  termId: string;
  classId: string;
  studentSearch: string;
  leaderboardClassId?: string;
};
type ReportStudentDraft = { student: Student; classId: string } | null;
const emptyReportsViewDraft: ReportsViewDraft = {
  yearId: "", termId: "", classId: "", studentSearch: "",
};
type ClassSubjectMatrix = {
  schoolClass: SchoolClass;
  subjects: Subject[];
  rows: Array<ClassSubjectTotal & { student: Student }>;
  studentCount: number;
};
type ReportDetails = {
  attendance_open_days: string;
  attendance_present_days: string;
  attitude: string;
  conduct: string;
  interest: string;
  class_teacher_remarks: string;
  headteacher_remarks: string;
  promoted_to: string;
  next_term_begins: string;
  vacation_begins: string;
};
type ReportCardTermDraft = { details: ReportDetails; dirty: boolean };
type ReportCardDraft = { termId: string; byTerm: Record<string, ReportCardTermDraft> };

const emptyReportDetails: ReportDetails = {
  attendance_open_days: "",
  attendance_present_days: "",
  attitude: "",
  conduct: "",
  interest: "",
  class_teacher_remarks: "",
  headteacher_remarks: "",
  promoted_to: "",
  next_term_begins: "",
  vacation_begins: "",
};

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
  const [examinations, setExaminations] = useState<Examination[]>([]);
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [publishedResults, setPublishedResults] = useState<PublishedResult[]>([]);
  const [gradeScales, setGradeScales] = useState<GradeScale[]>([]);
  const [schoolName, setSchoolName] = useState("BAREKUMA D/A JHS");
  const [viewDraft, setViewDraft] = useSessionDraft("reports:view", emptyReportsViewDraft);
  const { yearId, termId } = viewDraft;
  const updateViewDraft = (patch: Partial<ReportsViewDraft>) => setViewDraft((current) => ({ ...current, ...patch }));
  const [reportStudent, setReportStudent, clearReportStudent] = useSessionDraft<ReportStudentDraft>("reports:active-report-card", null);
  const [toast, setToast] = useState<string | null>(null);
  const [printClassReport, setPrintClassReport] = useState(false);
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
      const [yearsResult, classesResult, subjectsResult, gradesResult, settingsResult] = await Promise.all([
        supabase.from("academic_years").select("id, name, is_active").order("starts_on", { ascending: false, nullsFirst: false }),
        supabase.from("classes").select("id, name").order("display_order"),
        supabase.from("subjects").select("id, name").order("name"),
        supabase.from("grading_scales").select("id, grade, min_mark, max_mark, remark, is_active").eq("is_active", true).order("min_mark"),
        supabase.from("school_settings").select("school_name").eq("id", "school").maybeSingle(),
      ]);
      const loadError = yearsResult.error ?? classesResult.error ?? subjectsResult.error ?? gradesResult.error ?? settingsResult.error;
      if (loadError) throw new Error(loadError.message);
      const yearRows = (yearsResult.data ?? []) as AcademicYear[];
      setYears(yearRows);
      setClasses((classesResult.data ?? []) as SchoolClass[]);
      setSubjects((subjectsResult.data ?? []) as Subject[]);
      setGradeScales((gradesResult.data ?? []) as GradeScale[]);
      setSchoolName(settingsResult.data?.school_name || "BAREKUMA D/A JHS");
      setViewDraft((current) => ({
        ...current,
        yearId: current.yearId || yearRows.find((year) => year.is_active)?.id || yearRows[0]?.id || "",
      }));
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
      setExaminations([]);
      setEnrollments([]);
      setStudents([]);
      setPublishedResults([]);
      setReportLoading(false);
      return;
    }
    setReportLoading(true);
    setError(null);
    try {
      const [termsResult, enrollmentResult, examsResult] = await Promise.all([
        supabase.from("terms").select("id, number, is_open").eq("academic_year_id", yearId).order("number"),
        supabase.from("student_enrollments").select("student_id, class_id").eq("academic_year_id", yearId).is("ended_on", null),
        supabase.from("examinations").select("id, name, academic_year_id, class_id, subject_id, term_id, status").eq("academic_year_id", yearId).order("created_at", { ascending: false }),
      ]);
      const firstError = termsResult.error ?? enrollmentResult.error ?? examsResult.error;
      if (firstError) throw new Error(firstError.message);
      const termRows = (termsResult.data ?? []) as SchoolTerm[];
      setTerms(termRows);
      const currentTermId = termId === "all"
        ? ""
        : termId || termRows.find((term) => term.is_open)?.id || termRows[0]?.id || "";
      if (!termId && currentTermId) updateViewDraft({ termId: currentTermId });
      const allExams = (examsResult.data ?? []) as Examination[];
      setExaminations(allExams);
      const enrollmentRows = (enrollmentResult.data ?? []) as Enrollment[];
      setEnrollments(enrollmentRows);
      const studentIds = [...new Set(enrollmentRows.map((row) => row.student_id))];
      const examIds = allExams.map((exam) => exam.id);
      const [studentsResult, resultsResult] = await Promise.all([
        studentIds.length
          ? supabase.from("students").select("id, student_id, first_name, middle_name, surname, gender, status").in("id", studentIds)
          : Promise.resolve({ data: [], error: null }),
        examIds.length
          ? supabase.from("examination_results").select("id, examination_id, student_id, individual_test, group_work, class_test, project, raw_sba, scaled_sba, examination_mark, scaled_examination, overall_total, position, updated_at").in("examination_id", examIds).in("status", ["approved", "locked"]).not("overall_total", "is", null).order("updated_at", { ascending: false })
          : Promise.resolve({ data: [], error: null }),
      ]);
      const secondError = studentsResult.error ?? resultsResult.error;
      if (secondError) throw new Error(secondError.message);

      const studentMap = new Map(((studentsResult.data ?? []) as Student[]).map((student) => [student.id, student]));
      setStudents([...studentMap.values()]);
      const classByStudent = new Map(enrollmentRows.map((row) => [row.student_id, row.class_id]));
      const examMap = new Map(allExams.map((exam) => [exam.id, exam]));
      setPublishedResults(((resultsResult.data ?? []) as ApprovedResult[])
        .flatMap((result) => {
          const exam = examMap.get(result.examination_id);
          if (!exam || classByStudent.get(result.student_id) !== exam.class_id) return [];
          return [{ ...result, exam }];
        }));
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load the school reports.");
      setExaminations([]);
      setEnrollments([]);
      setStudents([]);
      setPublishedResults([]);
    } finally {
      setReportLoading(false);
    }
  }, [profile?.role, termId, yearId]);

  useEffect(() => { void loadMetadata(); }, [loadMetadata]);
  useEffect(() => { void loadReport(); }, [loadReport]);

  const selectedYear = years.find((year) => year.id === yearId);
  const studentById = useMemo(() => new Map(students.map((student) => [student.id, student])), [students]);
  const classById = useMemo(() => new Map(classes.map((schoolClass) => [schoolClass.id, schoolClass.name])), [classes]);
  const classSubjectMatrices = useMemo<ClassSubjectMatrix[]>(() => classes.map((schoolClass) => {
    const classEnrollments = enrollments.filter((enrollment) => enrollment.class_id === schoolClass.id);
    const classStudents = classEnrollments
      .map((enrollment) => studentById.get(enrollment.student_id))
      .filter((student): student is Student => Boolean(student));
    const subjectIds = [...new Set(examinations
      .filter((exam) => exam.class_id === schoolClass.id && (termId === "all" || !termId || exam.term_id === termId))
      .map((exam) => exam.subject_id))];
    const classScores: ClassSubjectScore[] = publishedResults
      .filter((result) => result.exam.class_id === schoolClass.id
        && (termId === "all" || !termId || result.exam.term_id === termId))
      .map((result) => ({
        studentId: result.student_id,
        subjectId: result.exam.subject_id,
        total: result.overall_total == null ? null : Number(result.overall_total),
      }));
    const totals = buildClassSubjectTotals(classStudents.map((student) => student.id), subjectIds, classScores);
    return {
      schoolClass,
      subjects: subjectIds
        .map((subjectId) => subjects.find((subject) => subject.id === subjectId))
        .filter((subject): subject is Subject => Boolean(subject))
        .sort((left, right) => left.name.localeCompare(right.name)),
      rows: totals.flatMap((row) => {
        const student = studentById.get(row.studentId);
        return student ? [{ ...row, student }] : [];
      }),
      studentCount: classStudents.length,
    };
  }), [classes, enrollments, examinations, publishedResults, studentById, subjects, termId]);
  const selectedMatrix = classSubjectMatrices.find((matrix) => matrix.schoolClass.id === (viewDraft.classId || viewDraft.leaderboardClassId))
    ?? classSubjectMatrices[0];
  const studentSearch = viewDraft.studentSearch ?? "";
  const visibleMatrixRows = useMemo(() => {
    if (!selectedMatrix) return [];
    const searchTerm = studentSearch.trim().toLocaleLowerCase();
    return searchTerm ? selectedMatrix.rows.filter((row) =>
      `${row.student.first_name} ${row.student.middle_name ?? ""} ${row.student.surname} ${row.student.student_id}`
        .toLocaleLowerCase().includes(searchTerm),
    ) : selectedMatrix.rows;
  }, [selectedMatrix, studentSearch]);
  const loading = metadataLoading || reportLoading;

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4200);
    return () => window.clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    if (!printClassReport) return;
    const finishPrint = () => setPrintClassReport(false);
    window.addEventListener("afterprint", finishPrint);
    window.requestAnimationFrame(() => window.print());
    return () => window.removeEventListener("afterprint", finishPrint);
  }, [printClassReport]);

  if (!profile) return null;
  if (profile.role !== "admin") {
    return (
      <section className="module-page"><p className="eyebrow">SCHOOL REPORTS</p><h1>Reports</h1><div className="panel module-panel"><span className="module-icon"><FileText size={22} /></span><div><h2>Administrator access required</h2><p>School-wide reports are available to administrators.</p></div></div></section>
    );
  }

  function ReportCardDialog({
    student,
    classId,
    className,
    yearId,
    yearName,
    preferredTermId,
    terms,
    results,
    subjects,
    gradeScales,
    schoolName,
    onClose,
    onSaved,
  }: {
    student: Student;
    classId: string;
    className: string;
    yearId: string;
    yearName: string;
    preferredTermId: string;
    terms: SchoolTerm[];
    results: PublishedResult[];
    subjects: Subject[];
    gradeScales: GradeScale[];
    schoolName: string;
    onClose: () => void;
    onSaved: () => void;
  }) {
    const [reportDraft, setReportDraft] = useSessionDraft<ReportCardDraft>(
      `reports:terminal-report:${student.id}:${yearId}`,
      { termId: preferredTermId || terms[0]?.id || "", byTerm: {} },
    );
    const { termId } = reportDraft;
    const details = reportDraft.byTerm[termId]?.details ?? emptyReportDetails;
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
      if (termId && !terms.some((term) => term.id === termId)) {
        setReportDraft((current) => ({ ...current, termId: preferredTermId || terms[0]?.id || "" }));
      }
    }, [preferredTermId, setReportDraft, termId, terms]);

    useEffect(() => {
      let active = true;
      if (!termId) return () => { active = false; };
      void (async () => {
        setLoading(true);
        setError(null);
        try {
          const { data, error: loadError } = await supabase.from("student_term_reports")
            .select("attendance_open_days, attendance_present_days, attitude, conduct, interest, class_teacher_remarks, headteacher_remarks, promoted_to, next_term_begins, vacation_begins")
            .eq("student_id", student.id)
            .eq("academic_year_id", yearId)
            .eq("term_id", termId)
            .maybeSingle();
          if (loadError) throw new Error(loadError.message);
          if (!active) return;
          const savedDetails: ReportDetails = data ? {
            attendance_open_days: data.attendance_open_days == null ? "" : String(data.attendance_open_days),
            attendance_present_days: data.attendance_present_days == null ? "" : String(data.attendance_present_days),
            attitude: data.attitude ?? "",
            conduct: data.conduct ?? "",
            interest: data.interest ?? "",
            class_teacher_remarks: data.class_teacher_remarks ?? "",
            headteacher_remarks: data.headteacher_remarks ?? "",
            promoted_to: data.promoted_to ?? "",
            next_term_begins: data.next_term_begins ?? "",
            vacation_begins: data.vacation_begins ?? "",
          } : emptyReportDetails;
          setReportDraft((current) => {
            if (current.byTerm[termId]?.dirty) return current;
            return {
              ...current,
              byTerm: { ...current.byTerm, [termId]: { details: savedDetails, dirty: false } },
            };
          });
        } catch (loadError) {
          if (active) setError(loadError instanceof Error ? loadError.message : "Could not load saved report-card details.");
        } finally {
          if (active) setLoading(false);
        }
      })();
      return () => { active = false; };
    }, [student.id, termId, yearId]);

    const studentResults = results
      .filter((result) => result.student_id === student.id && result.exam.class_id === classId && result.exam.term_id === termId)
      .sort((left, right) => (subjects.find((subject) => subject.id === left.exam.subject_id)?.name ?? "")
        .localeCompare(subjects.find((subject) => subject.id === right.exam.subject_id)?.name ?? ""));
    const subjectNames = new Map(subjects.map((subject) => [subject.id, subject.name]));
    const ranking = buildStudentAverages(
      results.filter((result) => result.exam.term_id === termId).map((result) => ({
        studentId: result.student_id,
        classId: result.exam.class_id,
        total: result.overall_total == null ? null : Number(result.overall_total),
      })),
      classId,
    ).find((entry) => entry.studentId === student.id);
    const selectedTerm = terms.find((term) => term.id === termId);
    function update<K extends keyof ReportDetails>(field: K, value: ReportDetails[K]) {
      setReportDraft((current) => {
        const saved = current.byTerm[current.termId];
        return {
          ...current,
          byTerm: {
            ...current.byTerm,
            [current.termId]: {
              details: { ...(saved?.details ?? emptyReportDetails), [field]: value },
              dirty: true,
            },
          },
        };
      });
    }

    async function saveReport() {
      if (!termId) {
        setError("Select a term before saving the report card.");
        return;
      }
      const opened = details.attendance_open_days.trim() ? Number(details.attendance_open_days) : null;
      const present = details.attendance_present_days.trim() ? Number(details.attendance_present_days) : null;
      if ((opened !== null && (!Number.isInteger(opened) || opened < 0))
        || (present !== null && (!Number.isInteger(present) || present < 0))
        || (opened !== null && present !== null && present > opened)) {
        setError("Attendance must be whole numbers, and days present cannot exceed days school was open.");
        return;
      }
      setSaving(true);
      setError(null);
      try {
        const { error: saveError } = await supabase.from("student_term_reports").upsert({
          student_id: student.id,
          class_id: classId,
          academic_year_id: yearId,
          term_id: termId,
          attendance_open_days: opened,
          attendance_present_days: present,
          attitude: details.attitude.trim(),
          conduct: details.conduct.trim(),
          interest: details.interest.trim(),
          class_teacher_remarks: details.class_teacher_remarks.trim(),
          headteacher_remarks: details.headteacher_remarks.trim(),
          promoted_to: details.promoted_to.trim(),
          next_term_begins: details.next_term_begins || null,
          vacation_begins: details.vacation_begins || null,
        }, { onConflict: "student_id,academic_year_id,term_id" });
        if (saveError) throw new Error(saveError.message);
        setReportDraft((current) => {
          const saved = current.byTerm[termId];
          if (!saved || JSON.stringify(saved.details) !== JSON.stringify(details)) return current;
          return {
            ...current,
            byTerm: { ...current.byTerm, [termId]: { ...saved, dirty: false } },
          };
        });
        onSaved();
      } catch (saveError) {
        setError(saveError instanceof Error ? saveError.message : "Could not save terminal report details.");
      } finally {
        setSaving(false);
      }
    }

    return (
      <div className="modal-backdrop report-card-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) onClose(); }}>
        <section className="student-modal report-card-modal" role="dialog" aria-modal="true" aria-labelledby="terminal-report-title">
          <header className="modal-header report-card-controls">
            <div><p className="eyebrow">TERMINAL REPORT</p><h2 id="terminal-report-title">{student.surname}, {student.first_name}</h2><p>{student.student_id} · {className} · {yearName}</p></div>
            <div className="report-card-actions"><button className="button button-outline" onClick={() => window.print()}><Printer size={14} /> Print</button><button className="button button-primary" disabled={saving || loading || !termId} onClick={() => void saveReport()}><Save size={14} />{saving ? "Saving…" : "Save details"}</button><button className="modal-close" aria-label="Close report card" disabled={saving} onClick={onClose}><X size={19} /></button></div>
          </header>
          {error && <div className="form-alert form-alert-error" role="alert">{error}</div>}
          <div className="report-card-period no-print">
            <label className="form-field"><span>Term</span><select value={termId} onChange={(event) => setReportDraft((current) => ({ ...current, termId: event.target.value }))}><option value="">Select term</option>{terms.map((term) => <option key={term.id} value={term.id}>{termTitle(term.number)}</option>)}</select></label>
            {loading && <span className="muted-copy">Loading saved report details…</span>}
          </div>
          <article className="terminal-report-card">
            <header className="terminal-report-heading">
              <h1>{schoolName}</h1>
              <p>JUNIOR HIGH SCHOOL</p>
              <h2>TERMINAL REPORT CARD</h2>
              <span>{yearName} · {selectedTerm ? termTitle(selectedTerm.number) : "Select term"}</span>
            </header>
            <div className="terminal-report-student">
              <div><span>Name of student</span><strong>{student.surname}, {student.first_name}{student.middle_name ? ` ${student.middle_name}` : ""}</strong></div>
              <div><span>Student ID</span><strong>{student.student_id}</strong></div>
              <div><span>Class</span><strong>{className}</strong></div>
              <div><span>Position in class</span><strong>{positionLabel(ranking?.position)}</strong></div>
            </div>
            <div className="table-scroll report-card-subject-scroll">
              <table className="simple-table terminal-report-subjects">
                <thead><tr><th>Subject</th><th>Class score / 50</th><th>Exam score / 50</th><th>Total / 100</th><th>Position</th><th>Grade</th><th>Remark</th></tr></thead>
                <tbody>{studentResults.length ? studentResults.map((result) => {
                  const total = result.overall_total == null ? null : Number(result.overall_total);
                  const grade = total === null ? undefined : gradeScales.find((item) => total >= Number(item.min_mark) && total <= Number(item.max_mark));
                  return <tr key={result.id}><td><strong>{subjectNames.get(result.exam.subject_id) ?? "Subject"}</strong></td><td>{formattedNumber(result.scaled_sba == null ? null : Number(result.scaled_sba))}</td><td>{formattedNumber(result.scaled_examination == null ? null : Number(result.scaled_examination))}</td><td>{formattedNumber(total)}</td><td>{positionLabel(result.position)}</td><td>{grade?.grade ?? "—"}</td><td>{grade?.remark ?? "—"}</td></tr>;
                }) : <tr><td colSpan={7}>No published subject results for this student and term.</td></tr>}</tbody>
                {studentResults.length > 0 && <tfoot><tr><th colSpan={3}>Average of available subject totals</th><th>{formattedNumber(ranking?.average ?? null)}</th><th>{positionLabel(ranking?.position)}</th><th colSpan={2}></th></tr></tfoot>}
              </table>
            </div>
            <div className="terminal-report-attendance">
              <label><span>Days school opened</span><input type="number" min="0" step="1" value={details.attendance_open_days} onChange={(event) => update("attendance_open_days", event.target.value)} /></label>
              <label><span>Days present</span><input type="number" min="0" step="1" value={details.attendance_present_days} onChange={(event) => update("attendance_present_days", event.target.value)} /></label>
              <label><span>Promoted to</span><input maxLength={120} value={details.promoted_to} onChange={(event) => update("promoted_to", event.target.value)} /></label>
            </div>
            <div className="terminal-report-traits">
              <label><span>Attitude</span><input maxLength={1000} value={details.attitude} onChange={(event) => update("attitude", event.target.value)} /></label>
              <label><span>Conduct</span><input maxLength={1000} value={details.conduct} onChange={(event) => update("conduct", event.target.value)} /></label>
              <label><span>Interest</span><input maxLength={1000} value={details.interest} onChange={(event) => update("interest", event.target.value)} /></label>
            </div>
            <div className="terminal-report-remarks">
              <label><span>Class teacher’s remarks</span><textarea rows={2} maxLength={2000} value={details.class_teacher_remarks} onChange={(event) => update("class_teacher_remarks", event.target.value)} /></label>
              <label><span>Headteacher’s remarks</span><textarea rows={2} maxLength={2000} value={details.headteacher_remarks} onChange={(event) => update("headteacher_remarks", event.target.value)} /></label>
            </div>
            <div className="terminal-report-dates">
              <label><span>Vacation begins</span><input type="date" value={details.vacation_begins} onChange={(event) => update("vacation_begins", event.target.value)} /></label>
              <label><span>Next term begins</span><input type="date" value={details.next_term_begins} onChange={(event) => update("next_term_begins", event.target.value)} /></label>
            </div>
            <footer className="terminal-report-signatures"><span>Class teacher’s signature: _________________________</span><span>Headteacher’s signature: _________________________</span></footer>
          </article>
        </section>
      </div>
    );
  }

  return (
    <section className={`reports-page${printClassReport ? " reports-page-printing-matrix" : ""}${reportStudent ? " reports-page-printing-report" : ""}`}>
      <div className="page-heading-row catalog-heading">
        <div><p className="eyebrow">SCHOOL ANALYTICS</p><h1>Reports</h1><p className="page-date">Compare published subject totals and class positions.</p></div>
        <div className="report-actions"><button className="pagination-button" onClick={() => void loadReport()} disabled={loading}><RefreshCw size={13} /> Refresh</button></div>
      </div>
      {error && <div className="students-error catalog-error" role="alert"><div><strong>Could not load reports</strong><p>{error}</p></div><button className="button button-outline" onClick={() => { void loadMetadata(); void loadReport(); }}>Retry</button></div>}
      {toast && <div className="student-toast" role="status"><Check size={16} />{toast}</div>}

      <div className="report-toolbar">
        <label className="select-filter"><span>Academic year</span><select aria-label="Report academic year" value={yearId} onChange={(event) => updateViewDraft({ yearId: event.target.value, termId: "" })} disabled={metadataLoading}><option value="">Select year</option>{years.map((year) => <option key={year.id} value={year.id}>{year.name}{year.is_active ? " · Active" : ""}</option>)}</select></label>
        <label className="select-filter"><span>Term</span><select aria-label="Report term" value={termId} onChange={(event) => updateViewDraft({ termId: event.target.value })} disabled={!yearId || metadataLoading}><option value="">Choose a term</option><option value="all">All terms</option>{terms.map((term) => <option key={term.id} value={term.id}>{termTitle(term.number)}{term.is_open ? " · Open" : ""}</option>)}</select></label>
        <span className="report-period">{selectedYear?.name ?? "No academic year selected"}</span>
      </div>

      <div className="report-class-tabs" role="group" aria-label="Select class report">
        {classSubjectMatrices.map((matrix) => <button
          key={matrix.schoolClass.id}
          type="button"
          aria-pressed={selectedMatrix?.schoolClass.id === matrix.schoolClass.id}
          className={`report-class-tab${selectedMatrix?.schoolClass.id === matrix.schoolClass.id ? " report-class-tab-active" : ""}`}
          onClick={() => updateViewDraft({ classId: matrix.schoolClass.id })}
        >{matrix.schoolClass.name}</button>)}
      </div>

      <div className="panel report-panel class-matrix-panel">
        <div className="students-toolbar">
          <div className="students-toolbar-title"><div><p className="eyebrow">SUBJECT TOTALS BY CLASS</p><h2>{selectedMatrix?.schoolClass.name ?? "Class report"}</h2></div><span className="record-count">{visibleMatrixRows.length} students</span></div>
          <div className="report-actions">
            <label className="student-search report-matrix-search"><Search size={15} /><input type="search" value={studentSearch} placeholder="Search student name" aria-label="Search students in class report" onChange={(event) => updateViewDraft({ studentSearch: event.target.value })} /></label>
            <button className="button button-outline" disabled={loading || !selectedMatrix} onClick={() => setPrintClassReport(true)}><Printer size={14} /> Print class report</button>
            <button className="pagination-button" disabled={loading || !selectedMatrix} onClick={() => {
              if (!selectedMatrix) return;
              downloadCsv(`subject-totals-${selectedMatrix.schoolClass.name}-${selectedYear?.name ?? "report"}.csv`, [
                ["Student name", ...selectedMatrix.subjects.map((subject) => subject.name), "Overall subject total", "Position"],
                ...visibleMatrixRows.map((row) => [
                  `${row.student.surname}, ${row.student.first_name}${row.student.middle_name ? ` ${row.student.middle_name}` : ""}`,
                  ...selectedMatrix.subjects.map((subject) => row.subjectTotals[subject.id] ?? ""),
                  row.total ?? "",
                  positionLabel(row.position),
                ]),
              ]);
            }}><Download size={13} /> Export CSV</button>
          </div>
        </div>
        <div className="class-matrix-print-heading">
          <h1>{schoolName}</h1><h2>CLASS SUBJECT TOTALS</h2>
          <p>{selectedYear?.name ?? "Academic year"} · {termId && termId !== "all" ? termTitle(terms.find((term) => term.id === termId)?.number ?? "first") : "All terms"} · {selectedMatrix?.schoolClass.name ?? "Class"}</p>
        </div>
        {loading && (!selectedMatrix || !selectedMatrix.subjects.length)
          ? <div className="students-empty"><span className="student-row-skeleton" /><strong>Loading class subject totals…</strong></div>
          : !selectedMatrix ? <div className="students-empty"><strong>No classes are available for this report.</strong></div>
            : !selectedMatrix.subjects.length ? <div className="students-empty"><span className="empty-icon"><FileText size={20} /></span><strong>No examinations for this class and period</strong><p>Create examinations for this class and academic period to show subject totals.</p></div>
          : <div className="table-scroll class-matrix-scroll">
            <table className="simple-table report-table class-subject-matrix">
              <thead><tr>
                <th className="class-matrix-student-column">Student name</th>
                {selectedMatrix.subjects.map((subject) => <th key={subject.id}>{subject.name}</th>)}
                <th className="class-matrix-total-column">Overall subject total</th><th className="class-matrix-position-column">Position</th>
              </tr></thead>
              <tbody>{loading ? Array.from({ length: 4 }, (_, index) => <tr key={index}><td colSpan={selectedMatrix.subjects.length + 3}><span className="student-row-skeleton" /></td></tr>)
                : visibleMatrixRows.length ? visibleMatrixRows.map((row) => <tr key={row.student.id}>
                  <td className="class-matrix-student-column">
                    <button className="class-matrix-student-link" onClick={() => setReportStudent({ student: row.student, classId: selectedMatrix.schoolClass.id })}>
                      {row.student.surname}, {row.student.first_name}{row.student.middle_name ? ` ${row.student.middle_name}` : ""}
                    </button>
                    <small>{row.student.student_id}</small>
                  </td>
                  {selectedMatrix.subjects.map((subject) => <td key={subject.id}>{formattedNumber(row.subjectTotals[subject.id] ?? null)}</td>)}
                  <td className="class-matrix-total-column"><strong>{formattedNumber(row.total)}</strong></td>
                  <td className="class-matrix-position-column"><strong>{positionLabel(row.position)}</strong></td>
                </tr>) : <tr><td colSpan={selectedMatrix.subjects.length + 3}><div className="students-empty"><span className="empty-icon"><FileText size={20} /></span><strong>{studentSearch.trim() ? "No students match this search" : selectedMatrix.studentCount ? "No published subject results for this period" : "No students enrolled in this class"}</strong><p>{studentSearch.trim() ? "Try another student name or ID." : selectedMatrix.studentCount ? "Published subject marks will appear here when teachers submit results." : "Enrol students in this class and academic year to build its report."}</p></div></td></tr>}</tbody>
            </table>
          </div>}
        <div className="exam-table-footer"><span>Subject values use the latest published result for each student and subject. Overall totals sum available subjects; positions are assigned when all listed subjects have published marks, with ties sharing a position.</span></div>
      </div>
      {reportStudent && (
        <ReportCardDialog
          key={`${reportStudent.student.id}-${reportStudent.classId}-${yearId}`}
          student={reportStudent.student}
          classId={reportStudent.classId}
          className={classById.get(reportStudent.classId) ?? "Class"}
          yearId={yearId}
          yearName={selectedYear?.name ?? ""}
          preferredTermId={termId !== "all" ? termId : ""}
          terms={terms}
          results={publishedResults}
          subjects={subjects}
          gradeScales={gradeScales}
          schoolName={schoolName}
          onClose={() => clearReportStudent(null)}
          onSaved={() => { clearReportStudent(null); setToast("Terminal report details saved."); }}
        />
      )}
    </section>
  );
}
