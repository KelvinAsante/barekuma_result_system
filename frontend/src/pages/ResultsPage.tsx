import type * as ExcelJS from "exceljs";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowDownToLine, Check, ClipboardCheck, FileText, Printer, Search } from "lucide-react";
import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthProvider";
import { buildClassSubjectTotals, type ClassSubjectScore, type ClassSubjectTotal } from "../lib/reporting";
import { supabase } from "../lib/supabase";
import { useSessionDraft } from "../lib/useSessionDraft";

type ResultStatus = "draft" | "submitted" | "returned" | "approved" | "locked";
type Result = {
  id: string;
  student_id: string;
  examination_id: string;
  teacher_id: string;
  individual_test: number | null;
  group_work: number | null;
  class_test: number | null;
  project: number | null;
  raw_sba: number | null;
  examination_mark: number | null;
  scaled_sba: number | null;
  scaled_examination: number | null;
  overall_total: number | null;
  position: number | null;
  status: ResultStatus;
  review_comment: string | null;
  updated_at: string;
};
type Student = { id: string; student_id: string; first_name: string; middle_name: string | null; surname: string };
type Examination = { id: string; name: string; class_id: string; subject_id: string; academic_year_id: string; term_id: string; status: string };
type SchoolClass = { id: string; name: string };
type Subject = { id: string; name: string };
type AcademicYear = { id: string; name: string };
type SchoolTerm = { id: string; number: string; academic_year_id?: string };
type GradeScale = { id: string; grade: string; min_mark: number; max_mark: number; remark: string; is_active: boolean };
type ResultView = Result & { student?: Student; exam?: Examination };
type ResultsFilterDraft = {
  status: ResultStatus | "";
  classId: string;
  subjectId: string;
  yearId: string;
  termId: string;
  studentSearch: string;
};
const emptyResultsFilterDraft: ResultsFilterDraft = {
  status: "", classId: "", subjectId: "", yearId: "", termId: "", studentSearch: "",
};

function termTitle(value: string) {
  return `${value.charAt(0).toUpperCase()}${value.slice(1)} Term`;
}

function positionLabel(position: number | null) {
  if (!position) return "—";
  const suffix = position % 100 >= 11 && position % 100 <= 13 ? "th"
    : position % 10 === 1 ? "st" : position % 10 === 2 ? "nd" : position % 10 === 3 ? "rd" : "th";
  return `${position}${suffix}`;
}

function resultGrade(total: number | null, grades: GradeScale[]) {
  if (total === null) return "—";
  return grades.find((grade) => total >= Number(grade.min_mark) && total <= Number(grade.max_mark))?.grade ?? "—";
}

function displayTotal(value: number | null) {
  return value == null ? "—" : new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(Number(value));
}

function statusTitle(value: ResultStatus) {
  if (value === "returned") return "Returned";
  if (value === "approved") return "Published";
  return value.charAt(0).toUpperCase() + value.slice(1);
}

export function ResultsPage() {
  const { profile } = useAuth();
  const [results, setResults] = useState<ResultView[]>([]);
  const [classMatrixStudents, setClassMatrixStudents] = useState<Student[]>([]);
  const [classMatrixRows, setClassMatrixRows] = useState<ClassSubjectTotal[]>([]);
  const [classMatrixLoading, setClassMatrixLoading] = useState(false);
  const [classMatrixError, setClassMatrixError] = useState<string | null>(null);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [years, setYears] = useState<AcademicYear[]>([]);
  const [terms, setTerms] = useState<SchoolTerm[]>([]);
  const [gradeScales, setGradeScales] = useState<GradeScale[]>([]);
  const [schoolName, setSchoolName] = useState("BAREKUMA D/A JHS");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filters, setFilters] = useSessionDraft("results:filters", emptyResultsFilterDraft);
  const { status: filterStatus, classId: filterClass, subjectId: filterSubject, yearId: filterYear, termId: filterTerm, studentSearch } = filters;
  const updateFilters = (patch: Partial<ResultsFilterDraft>) => setFilters((current) => ({ ...current, ...patch }));
  const isTeacher = profile?.role === "teacher";

  const loadResults = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      let resultsRequest = supabase
        .from("examination_results")
        .select("id, student_id, examination_id, teacher_id, individual_test, group_work, class_test, project, raw_sba, examination_mark, scaled_sba, scaled_examination, overall_total, position, status, review_comment, updated_at")
        .order("updated_at", { ascending: false })
        .limit(500);
      if (profile?.role === "teacher") resultsRequest = resultsRequest.eq("teacher_id", profile.id);
      const [resultResponse, gradeResponse, settingResponse] = await Promise.all([
        resultsRequest,
        supabase.from("grading_scales").select("id, grade, min_mark, max_mark, remark, is_active").eq("is_active", true).order("min_mark"),
        supabase.from("school_settings").select("school_name").eq("id", "school").maybeSingle(),
      ]);
      const { data: resultData, error: resultError } = resultResponse;
      if (resultError) throw new Error(resultError.message);
      if (gradeResponse.error) throw new Error(gradeResponse.error.message);
      if (settingResponse.error) throw new Error(settingResponse.error.message);
      setGradeScales((gradeResponse.data ?? []) as GradeScale[]);
      setSchoolName(settingResponse.data?.school_name || "BAREKUMA D/A JHS");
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
      if (profile?.role === "admin") {
        const [classResult, subjectResult, yearResult, termResult] = await Promise.all([
          supabase.from("classes").select("id, name").order("display_order"),
          supabase.from("subjects").select("id, name").order("name"),
          supabase.from("academic_years").select("id, name").order("starts_on", { ascending: false, nullsFirst: false }),
          supabase.from("terms").select("id, number, academic_year_id").order("number"),
        ]);
        const metadataError = classResult.error ?? subjectResult.error ?? yearResult.error ?? termResult.error;
        if (metadataError) throw new Error(metadataError.message);
        setClasses((classResult.data ?? []) as SchoolClass[]);
        setSubjects((subjectResult.data ?? []) as Subject[]);
        setYears((yearResult.data ?? []) as AcademicYear[]);
        setTerms((termResult.data ?? []) as SchoolTerm[]);
      } else {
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
      }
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
    if (profile?.role !== "admin" || !filterClass || !filterYear || !filterTerm) {
      setClassMatrixStudents([]);
      setClassMatrixRows([]);
      setClassMatrixError(null);
      setClassMatrixLoading(false);
      return;
    }

    let cancelled = false;
    async function loadClassMatrix() {
      setClassMatrixLoading(true);
      setClassMatrixError(null);
      try {
        const enrollmentResponse = await supabase
          .from("student_enrollments")
          .select("student_id")
          .eq("class_id", filterClass)
          .eq("academic_year_id", filterYear)
          .is("ended_on", null);
        if (enrollmentResponse.error) throw new Error(enrollmentResponse.error.message);
        const studentIds = [...new Set((enrollmentResponse.data ?? []).map((row) => row.student_id))];
        const [studentResponse, examResponse] = await Promise.all([
          studentIds.length
            ? supabase.from("students").select("id, student_id, first_name, middle_name, surname").in("id", studentIds)
            : Promise.resolve({ data: [], error: null }),
          supabase.from("examinations")
            .select("id, subject_id")
            .eq("class_id", filterClass)
            .eq("academic_year_id", filterYear)
            .eq("term_id", filterTerm),
        ]);
        const lookupError = studentResponse.error ?? examResponse.error;
        if (lookupError) throw new Error(lookupError.message);
        const studentRows = (studentResponse.data ?? []) as Student[];
        const examRows = (examResponse.data ?? []) as { id: string; subject_id: string }[];
        const examIds = examRows.map((exam) => exam.id);
        const subjectByExam = new Map(examRows.map((exam) => [exam.id, exam.subject_id]));
        const resultResponse = examIds.length
          ? await supabase.from("examination_results")
            .select("student_id, examination_id, overall_total, updated_at")
            .in("examination_id", examIds)
            .in("status", ["approved", "locked"])
            .not("overall_total", "is", null)
            .order("updated_at", { ascending: false })
          : { data: [], error: null };
        if (resultResponse.error) throw new Error(resultResponse.error.message);
        const classScores: ClassSubjectScore[] = ((resultResponse.data ?? []) as {
          student_id: string;
          examination_id: string;
          overall_total: number | null;
        }[]).map((result) => ({
          studentId: result.student_id,
          subjectId: subjectByExam.get(result.examination_id) ?? "",
          total: result.overall_total == null ? null : Number(result.overall_total),
        }));
        const rows = buildClassSubjectTotals(
          studentRows.map((student) => student.id),
          subjects.map((subject) => subject.id),
          classScores,
        );
        if (!cancelled) {
          setClassMatrixStudents(studentRows);
          setClassMatrixRows(rows);
        }
      } catch (matrixLoadError) {
        if (!cancelled) {
          setClassMatrixError(matrixLoadError instanceof Error ? matrixLoadError.message : "Could not load class totals.");
          setClassMatrixStudents([]);
          setClassMatrixRows([]);
        }
      } finally {
        if (!cancelled) setClassMatrixLoading(false);
      }
    }
    void loadClassMatrix();
    return () => { cancelled = true; };
  }, [filterClass, filterTerm, filterYear, profile?.role, subjects]);
  const classMap = useMemo(() => new Map(classes.map((item) => [item.id, item.name])), [classes]);
  const subjectMap = useMemo(() => new Map(subjects.map((item) => [item.id, item.name])), [subjects]);
  const yearMap = useMemo(() => new Map(years.map((item) => [item.id, item.name])), [years]);
  const termMap = useMemo(() => new Map(terms.map((item) => [item.id, termTitle(item.number)])), [terms]);
  const filteredResults = results.filter((result) => {
    const exam = result.exam;
    const studentName = result.student
      ? `${result.student.first_name} ${result.student.middle_name ?? ""} ${result.student.surname} ${result.student.student_id}`.toLocaleLowerCase()
      : "";
    return (!filterStatus || result.status === filterStatus)
      && (!filterClass || exam?.class_id === filterClass)
      && (!filterSubject || exam?.subject_id === filterSubject)
      && (!filterYear || exam?.academic_year_id === filterYear)
      && (!filterTerm || exam?.term_id === filterTerm)
      && (!studentSearch.trim() || studentName.includes(studentSearch.trim().toLocaleLowerCase()));
  });
  const pendingCount = results.filter((result) => result.status === "draft" || result.status === "returned").length;
  const approvedCount = results.filter((result) => result.status === "approved" || result.status === "locked").length;

  async function exportResults() {
    setError(null);
    try {
      const ExcelJSModule = await import("exceljs");
      const workbook = new ExcelJSModule.Workbook();
      const worksheet = workbook.addWorksheet("SBA Record");
      worksheet.columns = [
        { header: "No.", key: "serial", width: 7 },
        { header: "Student ID", key: "student_id", width: 18 },
        { header: "Name of pupil / student", key: "student_name", width: 30 },
        { header: "Individual Test / 15", key: "individual_test", width: 17 },
        { header: "Group Work / 15", key: "group_work", width: 17 },
        { header: "Class Test / 15", key: "class_test", width: 17 },
        { header: "Project / 15", key: "project", width: 15 },
        { header: "SBA Total / 60", key: "raw_sba", width: 15 },
        { header: "SBA Converted / 50", key: "scaled_sba", width: 18 },
        { header: "End of Term Exams / 100", key: "examination_mark", width: 22 },
        { header: "Examination Converted / 50", key: "scaled_examination", width: 22 },
        { header: "Overall Total / 50 + 50", key: "overall_total", width: 18 },
        { header: "Position", key: "position", width: 12 },
        { header: "Grade", key: "grade", width: 12 },
        { header: "Workflow", key: "status", width: 15 },
      ];
      worksheet.views = [{ state: "frozen", ySplit: 1 }];
      worksheet.autoFilter = `A1:O${filteredResults.length + 1}`;
      worksheet.addRows(filteredResults.map((result, index) => ({
        serial: index + 1,
        student_id: result.student?.student_id ?? "",
        student_name: result.student ? `${result.student.surname}, ${result.student.first_name}${result.student.middle_name ? ` ${result.student.middle_name}` : ""}` : "",
        individual_test: result.individual_test,
        group_work: result.group_work,
        class_test: result.class_test,
        project: result.project,
        raw_sba: result.raw_sba,
        scaled_sba: result.scaled_sba,
        examination_mark: result.examination_mark,
        scaled_examination: result.scaled_examination,
        overall_total: result.overall_total,
        position: positionLabel(result.position),
        grade: resultGrade(result.overall_total, gradeScales),
        status: statusTitle(result.status),
      })));
      worksheet.getRow(1).height = 30;
      worksheet.getRow(1).eachCell((cell) => {
        cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF347B50" } };
        cell.alignment = { vertical: "middle", wrapText: true };
      });
      const details = workbook.addWorksheet("Cover");
      details.addRows([
        [schoolName],
        ["SCHOOL-BASED ASSESSMENT CUMULATIVE RECORD"],
        [`Academic year: ${filterYear ? yearMap.get(filterYear) : "All listed years"}`],
        [`Term: ${filterTerm ? termMap.get(filterTerm) : "All listed terms"}`],
        [`Class: ${filterClass ? classMap.get(filterClass) : "All listed classes"}`],
        [`Subject: ${filterSubject ? subjectMap.get(filterSubject) : "All listed subjects"}`],
        [`Teacher: ${profile?.full_name ?? "School staff"}`],
        [`Number on roll: ${filteredResults.length}`],
        ["Class teacher signature: __________________________"],
        ["Headteacher signature: __________________________"],
      ]);
      details.getColumn(1).width = 55;
      details.getRow(1).font = { bold: true, size: 15, color: { argb: "FF347B50" } };
      const output = await workbook.xlsx.writeBuffer();
      const bytes = new Uint8Array(output);
      const url = URL.createObjectURL(new Blob([bytes], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "Barekuma-SBA-cumulative-record.xlsx";
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (exportError) {
      setError(exportError instanceof Error ? exportError.message : "Could not export the SBA cumulative record.");
    }
  }

  if (!profile) return null;

  return (
    <section className="results-page">
      <div className="page-heading-row catalog-heading">
        <div><p className="eyebrow">{isTeacher ? "TEACHER WORKSPACE" : "ASSESSMENT RECORDS"}</p><h1>{isTeacher ? "My results" : "Results"}</h1><p className="page-date">View published results and the status of marks still being entered.</p></div>
      </div>
      <div className="results-print-heading">
        <h1>{schoolName}</h1><h2>SCHOOL-BASED ASSESSMENT CUMULATIVE RECORD</h2>
        <p>{filterYear ? yearMap.get(filterYear) : "All academic years"} · {filterTerm ? termMap.get(filterTerm) : "All terms"} · {filterClass ? classMap.get(filterClass) : "All classes"} · {filterSubject ? subjectMap.get(filterSubject) : "All subjects"}</p>
        <p>Generated {new Intl.DateTimeFormat(undefined, { dateStyle: "long" }).format(new Date())} · {filteredResults.length} result records</p>
        <p>Prepared by: {profile.full_name}</p>
      </div>
      {error && <div className="students-error catalog-error" role="alert"><div><strong>Results workflow</strong><p>{error}</p></div><button className="button button-outline" onClick={() => { setError(null); void loadResults(); }}>Retry</button></div>}

      <div className="exam-summary">
        <article className="student-summary-card"><span className="student-summary-icon student-summary-icon-gold"><ClipboardCheck size={18} /></span><div><span>Draft or returned</span><strong>{loading ? "—" : pendingCount}</strong></div></article>
        <article className="student-summary-card"><span className="student-summary-icon"><Check size={18} /></span><div><span>Published</span><strong>{loading ? "—" : approvedCount}</strong></div></article>
        <article className="student-summary-card exam-year-card"><span className="student-summary-icon student-summary-icon-lilac"><FileText size={17} /></span><div><span>Results listed</span><strong>{loading ? "—" : results.length}{results.length === 500 ? "+" : ""}</strong></div></article>
      </div>
      <div className="panel results-panel">
        <div className="students-toolbar">
          <div className="students-toolbar-title"><div><p className="eyebrow">RESULT REGISTER</p><h2>SBA cumulative results</h2></div><span className="record-count">{filteredResults.length} shown</span></div>
          <div className="results-toolbar-actions">
            <label className="student-search"><Search size={15} /><input type="search" value={studentSearch} placeholder="Search student" aria-label="Search results by student" onChange={(event) => updateFilters({ studentSearch: event.target.value })} /></label>
            <div className="student-filters exam-filters">
              <label className="select-filter"><select aria-label="Filter by academic year" value={filterYear} onChange={(event) => updateFilters({ yearId: event.target.value, termId: "" })}><option value="">All academic years</option>{years.map((year) => <option key={year.id} value={year.id}>{year.name}</option>)}</select></label>
              <label className="select-filter"><select aria-label="Filter by term" value={filterTerm} onChange={(event) => updateFilters({ termId: event.target.value })}><option value="">All terms</option>{terms.filter((term) => !filterYear || !term.academic_year_id || term.academic_year_id === filterYear).map((term) => <option key={term.id} value={term.id}>{termTitle(term.number)}</option>)}</select></label>
              <label className="select-filter"><select aria-label="Filter by class" value={filterClass} onChange={(event) => updateFilters({ classId: event.target.value })}><option value="">All classes</option>{classes.map((schoolClass) => <option key={schoolClass.id} value={schoolClass.id}>{schoolClass.name}</option>)}</select></label>
              <label className="select-filter"><select aria-label="Filter by subject" value={filterSubject} onChange={(event) => updateFilters({ subjectId: event.target.value })}><option value="">All subjects</option>{subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}</select></label>
              <label className="select-filter"><select aria-label="Filter results by status" value={filterStatus} onChange={(event) => updateFilters({ status: event.target.value as ResultStatus | "" })}><option value="">All statuses</option><option value="returned">Returned</option><option value="approved">Published</option><option value="draft">Draft</option><option value="locked">Locked</option></select></label>
            </div>
            <div className="results-export-actions"><button className="button button-outline" disabled={loading || !filteredResults.length} onClick={() => window.print()}><Printer size={14} /> Print</button><button className="button button-outline" disabled={loading || !filteredResults.length} onClick={() => void exportResults()}><ArrowDownToLine size={14} /> Excel</button></div>
          </div>
        </div>
        {!isTeacher && (
          <section className="class-results-matrix" aria-labelledby="class-results-matrix-title">
            <div className="class-results-matrix-heading">
              <div><p className="eyebrow">CLASS PERFORMANCE</p><h3 id="class-results-matrix-title">Subject totals and class position</h3></div>
              <span className="record-count">{classMatrixRows.filter((row) => row.position !== null).length} ranked</span>
            </div>
            {!filterClass || !filterYear || !filterTerm
              ? <p className="class-results-matrix-message">Select an academic year, term, and class above to view the class subject totals.</p>
              : classMatrixError
                ? <p className="class-results-matrix-error" role="alert">{classMatrixError}</p>
                : <div className="table-scroll class-results-matrix-scroll">
                  <table className="simple-table class-results-matrix-table">
                    <thead><tr><th>No.</th><th>Student</th>{subjects.map((subject) => <th key={subject.id}>{subject.name}<small>/ 100</small></th>)}<th>Total of subjects<small>/ {subjects.length * 100}</small></th><th>Position</th><th>Subjects published</th></tr></thead>
                    <tbody>
                      {classMatrixLoading
                        ? Array.from({ length: 4 }, (_, index) => <tr key={index}><td colSpan={subjects.length + 5}><span className="student-row-skeleton" /></td></tr>)
                        : classMatrixRows.length
                          ? classMatrixRows.map((row, index) => {
                            const student = classMatrixStudents.find((item) => item.id === row.studentId);
                            return <tr key={row.studentId}>
                              <td>{index + 1}</td>
                              <td><strong>{student ? `${student.surname}, ${student.first_name}${student.middle_name ? ` ${student.middle_name}` : ""}` : "Student"}</strong><small className="results-student-id">{student?.student_id ?? ""}</small></td>
                              {subjects.map((subject) => <td key={subject.id}>{displayTotal(row.subjectTotals[subject.id] ?? null)}</td>)}
                              <td><strong className="results-total">{displayTotal(row.total)}</strong></td>
                              <td><strong className="class-results-position">{positionLabel(row.position)}</strong></td>
                              <td>{row.publishedSubjectCount} / {subjects.length}</td>
                            </tr>;
                          })
                          : <tr><td colSpan={subjects.length + 5}><div className="students-empty"><strong>No students enrolled in this class and year</strong><p>Active class enrolments will appear here.</p></div></td></tr>}
                    </tbody>
                  </table>
                </div>}
            {!classMatrixError && filterClass && filterYear && filterTerm && <p className="class-results-matrix-message">Class totals sum each student’s published subject marks. Students missing any subject result are shown with a partial total and no position; ties share a position.</p>}
          </section>
        )}
        <div className="table-scroll">
          <table className="simple-table results-table sba-results-table">
            <thead><tr><th>No.</th><th>Student</th><th>Individual<br />Test / 15</th><th>Group<br />Work / 15</th><th>Class<br />Test / 15</th><th>Project<br />/ 15</th><th>SBA Total<br />/ 60</th><th>SBA Converted<br />/ 50</th><th>End of Term<br />Exams / 100</th><th>Exam Converted<br />/ 50</th><th>Overall Total<br />50 + 50</th><th>Position</th><th>Grade</th><th>Class · Subject</th><th>Academic year · Term</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>
              {loading ? Array.from({ length: 5 }, (_, index) => <tr key={index}><td colSpan={17}><span className="student-row-skeleton" /></td></tr>)
                : filteredResults.length ? filteredResults.map((result) => (
                  <tr key={result.id}>
                    <td>{filteredResults.indexOf(result) + 1}</td>
                    <td><strong>{result.student ? `${result.student.surname}, ${result.student.first_name}${result.student.middle_name ? ` ${result.student.middle_name}` : ""}` : "Student"}</strong><small className="results-student-id">{result.student?.student_id ?? ""}</small></td>
                    <td>{displayTotal(result.individual_test)}</td><td>{displayTotal(result.group_work)}</td><td>{displayTotal(result.class_test)}</td><td>{displayTotal(result.project)}</td>
                    <td>{displayTotal(result.raw_sba)}</td><td>{displayTotal(result.scaled_sba)}</td><td>{displayTotal(result.examination_mark)}</td><td>{displayTotal(result.scaled_examination)}</td>
                    <td><strong className="results-total">{displayTotal(result.overall_total)}</strong></td>
                    <td>{positionLabel(result.position)}</td>
                    <td>{resultGrade(result.overall_total, gradeScales)}</td>
                    <td><span className="exam-detail">{classMap.get(result.exam?.class_id ?? "") ?? "Class"}<small>{subjectMap.get(result.exam?.subject_id ?? "") ?? "Subject"}</small></span></td>
                    <td><span className="exam-detail">{yearMap.get(result.exam?.academic_year_id ?? "") ?? "Academic year"}<small>{termMap.get(result.exam?.term_id ?? "") ?? "Term"}</small></span></td>
                    <td><span className={`status-badge status-result-${result.status}`}>{statusTitle(result.status)}</span>{result.status === "returned" && result.review_comment && <small className="returned-comment">{result.review_comment}</small>}</td>
                    <td>{isTeacher && result.status !== "locked" && result.exam?.status === "open"
                      ? <Link className="exam-enter-link" to={`/examinations/${result.examination_id}/marks`}>Edit marks</Link>
                      : <span className="exam-no-action">—</span>}</td>
                  </tr>
                ))                 : <tr><td colSpan={17}><div className="students-empty"><span className="empty-icon"><FileText size={20} /></span><strong>{error ? "Results unavailable" : filterStatus ? `No ${statusTitle(filterStatus).toLowerCase()} results found` : "No results to display"}</strong><p>{filterStatus ? "Choose another status filter to view other result records." : "Results appear here as teachers save and publish marks."}</p></div></td></tr>}
            </tbody>
          </table>
        </div>
        <div className="exam-table-footer"><span>Result records are limited to the latest 500 submissions.</span><button className="pagination-button" onClick={() => void loadResults()} disabled={loading}><ClipboardCheck size={13} /> Refresh</button></div>
      </div>
      <div className="results-print-signatures"><span>Class teacher signature: __________________________</span><span>Headteacher signature: __________________________</span></div>
    </section>
  );
}
