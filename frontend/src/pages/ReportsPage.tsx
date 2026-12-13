import { useCallback, useEffect, useMemo, useState } from "react";
import { BookOpen, Check, Download, FileText, Printer, RefreshCw, Save, UsersRound, X } from "lucide-react";
import { useAuth } from "../auth/AuthProvider";
import { supabase } from "../lib/supabase";
import { buildStudentAverages, positionLabel } from "../lib/reporting";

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
};
type ClassReport = { id: string; name: string; enrolled: number; female: number; male: number; other: number };
type ExamReport = Examination & { subject_name: string; term_name: string; approved_count: number; average: number | null; highest: number | null };
type GradeScale = { id: string; grade: string; min_mark: number; max_mark: number; remark: string; is_active: boolean };
type PublishedResult = ApprovedResult & { exam: Examination };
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
  const [classReports, setClassReports] = useState<ClassReport[]>([]);
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [examReports, setExamReports] = useState<ExamReport[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [publishedResults, setPublishedResults] = useState<PublishedResult[]>([]);
  const [gradeScales, setGradeScales] = useState<GradeScale[]>([]);
  const [schoolName, setSchoolName] = useState("BAREKUMA D/A JHS");
  const [yearId, setYearId] = useState("");
  const [termId, setTermId] = useState("");
  const [leaderboardClassId, setLeaderboardClassId] = useState("");
  const [classSbaId, setClassSbaId] = useState("");
  const [classSbaSubjectId, setClassSbaSubjectId] = useState("");
  const [classSbaTermId, setClassSbaTermId] = useState("");
  const [reportStudent, setReportStudent] = useState<{ student: Student; classId: string } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [printLeaderboardOnly, setPrintLeaderboardOnly] = useState(false);
  const [printClassSbaOnly, setPrintClassSbaOnly] = useState(false);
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
      setEnrollments([]);
      setExamReports([]);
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
      if (!termId && currentTermId) setTermId(currentTermId);
      const allExams = (examsResult.data ?? []) as Examination[];
      const filteredExams = allExams.filter((exam) => !currentTermId || exam.term_id === currentTermId);
      const enrollmentRows = (enrollmentResult.data ?? []) as Enrollment[];
      setEnrollments(enrollmentRows);
      const studentIds = [...new Set(enrollmentRows.map((row) => row.student_id))];
      const examIds = allExams.map((exam) => exam.id);
      const [studentsResult, resultsResult] = await Promise.all([
        studentIds.length
          ? supabase.from("students").select("id, student_id, first_name, middle_name, surname, gender, status").in("id", studentIds)
          : Promise.resolve({ data: [], error: null }),
        examIds.length
          ? supabase.from("examination_results").select("id, examination_id, student_id, individual_test, group_work, class_test, project, raw_sba, scaled_sba, examination_mark, scaled_examination, overall_total, position").in("examination_id", examIds).in("status", ["approved", "locked"]).not("overall_total", "is", null)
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
        if (!filteredExams.some((exam) => exam.id === result.examination_id)) continue;
        const exam = examMap.get(result.examination_id);
        if (!exam || classByStudent.get(result.student_id) !== exam.class_id) continue;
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
      setEnrollments([]);
      setExamReports([]);
      setStudents([]);
      setPublishedResults([]);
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
  const studentById = useMemo(() => new Map(students.map((student) => [student.id, student])), [students]);
  const classById = useMemo(() => new Map(classes.map((schoolClass) => [schoolClass.id, schoolClass.name])), [classes]);
  const leaderboard = useMemo(() => {
    const scores = publishedResults
      .filter((result) => termId === "all" || !termId || result.exam.term_id === termId)
      .map((result) => ({
        studentId: result.student_id,
        classId: result.exam.class_id,
        total: result.overall_total == null ? null : Number(result.overall_total),
      }));
    return buildStudentAverages(scores, leaderboardClassId || undefined)
      .flatMap((entry) => {
        const student = studentById.get(entry.studentId);
        return student ? [{ ...entry, student }] : [];
      });
  }, [leaderboardClassId, publishedResults, studentById, termId]);
  const selectedClass = classes.find((schoolClass) => schoolClass.id === classSbaId);
  const classSbaStudents = useMemo(() => {
    const enrolledIds = new Set(enrollments
      .filter((enrollment) => enrollment.class_id === classSbaId)
      .map((enrollment) => enrollment.student_id));
    return [...enrolledIds]
      .flatMap((studentId) => {
        const student = studentById.get(studentId);
        return student ? [student] : [];
      })
      .sort((left, right) => left.surname.localeCompare(right.surname) || left.first_name.localeCompare(right.first_name));
  }, [classSbaId, enrollments, studentById]);
  const classSbaResults = useMemo(() => publishedResults
    .filter((result) => result.exam.class_id === classSbaId
      && result.exam.subject_id === classSbaSubjectId
      && result.exam.term_id === classSbaTermId),
  [classSbaId, classSbaSubjectId, classSbaTermId, publishedResults]);
  const classSbaResultByStudent = useMemo(
    () => new Map(classSbaResults.map((result) => [result.student_id, result])),
    [classSbaResults],
  );
  const loading = metadataLoading || reportLoading;

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4200);
    return () => window.clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    if (!printLeaderboardOnly) return;
    const finishPrint = () => setPrintLeaderboardOnly(false);
    window.addEventListener("afterprint", finishPrint);
    window.requestAnimationFrame(() => window.print());
    return () => window.removeEventListener("afterprint", finishPrint);
  }, [printLeaderboardOnly]);
  useEffect(() => {
    if (!printClassSbaOnly) return;
    const finishPrint = () => setPrintClassSbaOnly(false);
    window.addEventListener("afterprint", finishPrint);
    window.requestAnimationFrame(() => window.print());
    return () => window.removeEventListener("afterprint", finishPrint);
  }, [printClassSbaOnly]);

  function openClassSba(classId: string) {
    setClassSbaId(classId);
    setClassSbaSubjectId(subjects[0]?.id ?? "");
    setClassSbaTermId(termId && termId !== "all"
      ? termId
      : terms.find((term) => term.is_open)?.id ?? terms[0]?.id ?? "");
    window.setTimeout(() => document.getElementById("class-sba-register")?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    }), 0);
  }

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
    const [termId, setTermId] = useState(preferredTermId || terms[0]?.id || "");
    const [details, setDetails] = useState<ReportDetails>(emptyReportDetails);
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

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
          if (!data) {
            setDetails(emptyReportDetails);
            return;
          }
          setDetails({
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
      setDetails((current) => ({ ...current, [field]: value }));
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
            <label className="form-field"><span>Term</span><select value={termId} onChange={(event) => setTermId(event.target.value)}><option value="">Select term</option>{terms.map((term) => <option key={term.id} value={term.id}>{termTitle(term.number)}</option>)}</select></label>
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
    <section className={`reports-page${printLeaderboardOnly ? " reports-page-printing-leaderboard" : ""}${printClassSbaOnly ? " reports-page-printing-class-sba" : ""}${reportStudent ? " reports-page-printing-report" : ""}`}>
      <div className="page-heading-row catalog-heading">
        <div><p className="eyebrow">SCHOOL ANALYTICS</p><h1>Reports</h1><p className="page-date">Review enrolment, published outcomes, and class performance.</p></div>
        <div className="report-actions"><button className="button button-outline" onClick={() => window.print()}><Printer size={15} /> Print</button><button className="pagination-button" onClick={() => void loadReport()} disabled={loading}><RefreshCw size={13} /> Refresh</button></div>
      </div>
      {error && <div className="students-error catalog-error" role="alert"><div><strong>Could not load reports</strong><p>{error}</p></div><button className="button button-outline" onClick={() => { void loadMetadata(); void loadReport(); }}>Retry</button></div>}
      {toast && <div className="student-toast" role="status"><Check size={16} />{toast}</div>}

      <div className="report-toolbar">
        <label className="select-filter"><span>Academic year</span><select aria-label="Report academic year" value={yearId} onChange={(event) => { setYearId(event.target.value); setTermId(""); }} disabled={metadataLoading}><option value="">Select year</option>{years.map((year) => <option key={year.id} value={year.id}>{year.name}{year.is_active ? " · Active" : ""}</option>)}</select></label>
        <label className="select-filter"><span>Term</span><select aria-label="Report term" value={termId} onChange={(event) => { setTermId(event.target.value); if (event.target.value && event.target.value !== "all") setClassSbaTermId(event.target.value); }} disabled={!yearId || metadataLoading}><option value="">Choose a term</option><option value="all">All terms</option>{terms.map((term) => <option key={term.id} value={term.id}>{termTitle(term.number)}{term.is_open ? " · Open" : ""}</option>)}</select></label>
        <label className="select-filter"><span>Leaderboard</span><select aria-label="Leaderboard class" value={leaderboardClassId} onChange={(event) => setLeaderboardClassId(event.target.value)} disabled={metadataLoading}><option value="">All classes</option>{classes.map((schoolClass) => <option key={schoolClass.id} value={schoolClass.id}>{schoolClass.name}</option>)}</select></label>
        <span className="report-period">{selectedYear?.name ?? "No academic year selected"}</span>
      </div>

      <div className="exam-summary report-summary">
        <article className="student-summary-card"><span className="student-summary-icon"><UsersRound size={18} /></span><div><span>Currently enrolled</span><strong>{loading ? "—" : totalEnrolled}</strong></div></article>
        <article className="student-summary-card"><span className="student-summary-icon student-summary-icon-gold"><FileText size={18} /></span><div><span>Published student results</span><strong>{loading ? "—" : approvedResultCount}</strong></div></article>
        <article className="student-summary-card"><span className="student-summary-icon student-summary-icon-lilac"><BookOpen size={18} /></span><div><span>Average published total</span><strong>{loading ? "—" : formattedNumber(averageApproved)}</strong></div></article>
      </div>

      <div className="panel report-panel leaderboard-panel">
        <div className="students-toolbar">
          <div className="students-toolbar-title"><div><p className="eyebrow">STUDENT PERFORMANCE</p><h2>{leaderboardClassId ? `${classById.get(leaderboardClassId) ?? "Class"} leaderboard` : "School leaderboard"}</h2></div><span className="record-count">{leaderboard.length} students ranked</span></div>
          <div className="report-actions">
            <button className="button button-outline" disabled={loading || leaderboard.length === 0} onClick={() => setPrintLeaderboardOnly(true)}><Printer size={14} /> Print class list</button>
            <button className="pagination-button" disabled={loading || leaderboard.length === 0} onClick={() => downloadCsv(`student-leaderboard-${selectedYear?.name ?? "report"}.csv`, [["Position", "Student ID", "Student", "Class", "Average / 100", "Subjects with results"], ...leaderboard.map((entry) => [positionLabel(entry.position), entry.student.student_id, `${entry.student.surname}, ${entry.student.first_name}${entry.student.middle_name ? ` ${entry.student.middle_name}` : ""}`, classById.get(entry.classId) ?? "Class", formattedNumber(entry.average), entry.subjectCount])])}><Download size={13} /> Export CSV</button>
          </div>
        </div>
        <div className="leaderboard-print-heading"><h1>{schoolName}</h1><h2>CLASS PERFORMANCE LIST</h2><p>{selectedYear?.name ?? "Academic year"} · {termId && termId !== "all" ? termTitle(terms.find((term) => term.id === termId)?.number ?? "first") : "All terms"} · {leaderboardClassId ? classById.get(leaderboardClassId) : "All classes"}</p></div>
        <div className="table-scroll">
          <table className="simple-table report-table leaderboard-table">
            <thead><tr><th>Position</th><th>Student ID</th><th>Name of student</th><th>Class</th><th>Average total / 100</th><th>Results included</th><th className="no-print">Report card</th></tr></thead>
            <tbody>{loading ? Array.from({ length: 4 }, (_, index) => <tr key={index}><td colSpan={7}><span className="student-row-skeleton" /></td></tr>)
              : leaderboard.length ? leaderboard.map((entry) => <tr key={`${entry.classId}-${entry.student.id}`}>
                <td><strong>{positionLabel(entry.position)}</strong></td><td>{entry.student.student_id}</td>
                <td><strong>{entry.student.surname}, {entry.student.first_name}{entry.student.middle_name ? ` ${entry.student.middle_name}` : ""}</strong></td>
                <td>{classById.get(entry.classId) ?? "—"}</td><td>{formattedNumber(entry.average)}</td><td>{entry.subjectCount}</td>
                <td className="no-print"><button className="exam-action" onClick={() => setReportStudent({ student: entry.student, classId: entry.classId })}><FileText size={13} /> View report</button></td>
              </tr>)
                : <tr><td colSpan={7}><div className="students-empty"><span className="empty-icon"><FileText size={20} /></span><strong>No published student results for this period</strong><p>Students appear here after their teachers publish complete results.</p></div></td></tr>}</tbody>
          </table>
        </div>
        <div className="exam-table-footer"><span>Ranking uses the average of each student’s available published subject totals; ties share a position and the next position is skipped.</span></div>
      </div>

      <div className="panel report-panel">
        <div className="students-toolbar">
          <div className="students-toolbar-title"><div><p className="eyebrow">ENROLMENT</p><h2>Students by class</h2></div><span className="record-count">{classReports.length} classes</span></div>
          <button className="pagination-button" disabled={loading || classReports.length === 0} onClick={() => downloadCsv(`enrolment-${selectedYear?.name ?? "report"}.csv`, [["Class", "Enrolled", "Female", "Male", "Legacy gender"], ...classReports.map((item) => [item.name, item.enrolled, item.female, item.male, item.other])])}><Download size={13} /> Export CSV</button>
        </div>
        <div className="table-scroll">
          <table className="simple-table report-table">
            <thead><tr><th>Class</th><th>Enrolled</th><th>Female</th><th>Male</th><th>Legacy gender</th><th>Results</th></tr></thead>
            <tbody>{loading ? Array.from({ length: 3 }, (_, index) => <tr key={index}><td colSpan={6}><span className="student-row-skeleton" /></td></tr>)
              : classReports.length ? classReports.map((item) => <tr key={item.id}><td><button className="class-report-class-link" onClick={() => openClassSba(item.id)}>{item.name}</button></td><td>{item.enrolled}</td><td>{item.female}</td><td>{item.male}</td><td>{item.other}</td><td><button className="exam-action" onClick={() => openClassSba(item.id)}>View class SBA</button></td></tr>)
                : <tr><td colSpan={6}><div className="students-empty"><span className="empty-icon"><FileText size={20} /></span><strong>No enrolment data for this year</strong><p>Active student enrolments will be summarized here.</p></div></td></tr>}</tbody>
          </table>
        </div>
      </div>

      {selectedClass && (
        <div className="panel report-panel class-sba-panel" id="class-sba-register">
          <div className="students-toolbar">
            <div className="students-toolbar-title"><div><p className="eyebrow">SBA CUMULATIVE RECORD</p><h2>{selectedClass.name} · {subjects.find((subject) => subject.id === classSbaSubjectId)?.name ?? "Select subject"}</h2></div><span className="record-count">{classSbaStudents.length} students on roll</span></div>
            <div className="report-actions">
              <button className="button button-outline" disabled={!classSbaSubjectId || !classSbaTermId || classSbaStudents.length === 0} onClick={() => setPrintClassSbaOnly(true)}><Printer size={14} /> Print SBA sheet</button>
              <button className="pagination-button" onClick={() => { setClassSbaId(""); setClassSbaSubjectId(""); }}><X size={14} /> Close</button>
            </div>
          </div>
          <div className="class-sba-controls no-print">
            <div className="class-sba-subject-tabs" role="group" aria-label="SBA subjects">
              {subjects.map((subject) => <button key={subject.id} type="button" aria-pressed={classSbaSubjectId === subject.id} className={`class-sba-subject-tab${classSbaSubjectId === subject.id ? " class-sba-subject-tab-active" : ""}`} onClick={() => setClassSbaSubjectId(subject.id)}>{subject.name}</button>)}
            </div>
            <label className="select-filter"><span>Term</span><select aria-label="SBA register term" value={classSbaTermId} onChange={(event) => setClassSbaTermId(event.target.value)}><option value="">Select term</option>{terms.map((term) => <option key={term.id} value={term.id}>{termTitle(term.number)}{term.is_open ? " · Open" : ""}</option>)}</select></label>
          </div>
          <div className="class-sba-print-heading">
            <h1>{schoolName}</h1><h2>SCHOOL-BASED ASSESSMENT CUMULATIVE RECORD</h2>
            <p>{selectedYear?.name ?? "Academic year"} · {termTitle(terms.find((term) => term.id === classSbaTermId)?.number ?? "first")} · {selectedClass.name} · {subjects.find((subject) => subject.id === classSbaSubjectId)?.name ?? "Subject"}</p>
            <p>Prepared by: {profile.full_name} · Number on roll: {classSbaStudents.length}</p>
          </div>
          <div className="table-scroll class-sba-table-scroll">
            <table className="simple-table class-sba-table">
              <thead><tr>
                <th>Ser.<small>No.</small></th><th className="class-sba-student-column">Name of Pupils/Students</th>
                <th>Individual Test<small>15</small></th><th>Group Work<small>15</small></th><th>Class Test<small>15</small></th><th>Project<small>15</small></th>
                <th>Total<small>60</small></th><th>60 Marks Scaled to 50 Marks<small>50</small></th><th>End of Term Exams<small>100</small></th>
                <th>50%<small>50</small></th><th>Overall Total<small>50 + 50</small></th><th>Position/Grade</th>
              </tr></thead>
              <tbody>{classSbaStudents.length ? classSbaStudents.map((student, index) => {
                const result = classSbaResultByStudent.get(student.id);
                const total = result?.overall_total == null ? null : Number(result.overall_total);
                const grade = total === null ? undefined : gradeScales.find((item) => total >= Number(item.min_mark) && total <= Number(item.max_mark));
                return <tr key={student.id}>
                  <td>{index + 1}</td>
                  <td className="class-sba-student-column"><strong>{student.surname}, {student.first_name}{student.middle_name ? ` ${student.middle_name}` : ""}</strong><small>{student.student_id}</small></td>
                  <td>{formattedNumber(result?.individual_test == null ? null : Number(result.individual_test))}</td>
                  <td>{formattedNumber(result?.group_work == null ? null : Number(result.group_work))}</td>
                  <td>{formattedNumber(result?.class_test == null ? null : Number(result.class_test))}</td>
                  <td>{formattedNumber(result?.project == null ? null : Number(result.project))}</td>
                  <td>{formattedNumber(result?.raw_sba == null ? null : Number(result.raw_sba))}</td>
                  <td>{formattedNumber(result?.scaled_sba == null ? null : Number(result.scaled_sba))}</td>
                  <td>{formattedNumber(result?.examination_mark == null ? null : Number(result.examination_mark))}</td>
                  <td>{formattedNumber(result?.scaled_examination == null ? null : Number(result.scaled_examination))}</td>
                  <td><strong>{formattedNumber(total)}</strong></td>
                  <td>{result ? <><strong>{positionLabel(result.position)}</strong><small>{grade?.grade ?? "—"}</small></> : "—"}</td>
                </tr>;
              }) : <tr><td colSpan={12}>No currently enrolled students in this class.</td></tr>}</tbody>
            </table>
          </div>
          {!classSbaResults.length && classSbaStudents.length > 0 && <div className="exam-table-footer"><span>No published marks for this subject and term yet. The class register is shown with blank result cells.</span></div>}
        </div>
      )}

      <div className="panel report-panel">
        <div className="students-toolbar">
          <div className="students-toolbar-title"><div><p className="eyebrow">ASSESSMENT OUTCOMES</p><h2>Published examination results</h2></div><span className="record-count">{examReports.length} exams</span></div>
          <button className="pagination-button" disabled={loading || examReports.length === 0} onClick={() => downloadCsv(`published-results-${selectedYear?.name ?? "report"}.csv`, [["Examination", "Class", "Subject", "Term", "Published students", "Average / 100", "Highest / 100"], ...examReports.map((item) => [item.name, classes.find((schoolClass) => schoolClass.id === item.class_id)?.name ?? "Class", item.subject_name, item.term_name, item.approved_count, item.average == null ? "" : formattedNumber(item.average), item.highest == null ? "" : formattedNumber(item.highest)])])}><Download size={13} /> Export CSV</button>
        </div>
        <div className="table-scroll">
          <table className="simple-table report-table exam-report-table">
            <thead><tr><th>Examination</th><th>Class</th><th>Subject</th><th>Term</th><th>Published</th><th>Average</th><th>Highest</th></tr></thead>
            <tbody>{loading ? Array.from({ length: 3 }, (_, index) => <tr key={index}><td colSpan={7}><span className="student-row-skeleton" /></td></tr>)
              : examReports.length ? examReports.map((item) => <tr key={item.id}><td><strong>{item.name}</strong></td><td>{classes.find((schoolClass) => schoolClass.id === item.class_id)?.name ?? "—"}</td><td>{item.subject_name}</td><td>{item.term_name}</td><td>{item.approved_count}</td><td>{formattedNumber(item.average)}</td><td>{formattedNumber(item.highest)}</td></tr>)
                : <tr><td colSpan={7}><div className="students-empty"><span className="empty-icon"><FileText size={20} /></span><strong>No examinations match this period</strong><p>Create examinations and publish teacher-submitted results to build this report.</p></div></td></tr>}</tbody>
          </table>
        </div>
        <div className="exam-table-footer"><span>Only published results are included. Draft and returned marks are excluded.</span></div>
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
          onClose={() => setReportStudent(null)}
          onSaved={() => { setReportStudent(null); setToast("Terminal report details saved."); }}
        />
      )}
    </section>
  );
}
