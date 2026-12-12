import type * as ExcelJS from "exceljs";
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { ArrowDownToLine, ArrowLeft, Check, ClipboardCheck, FileUp, Save, Send } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { useAuth } from "../auth/AuthProvider";
import { supabase } from "../lib/supabase";

type Examination = {
  id: string;
  name: string;
  academic_year_id: string;
  term_id: string;
  class_id: string;
  subject_id: string;
  status: "draft" | "open" | "closed" | "completed" | "archived";
  year_is_active?: boolean;
  term_is_open?: boolean;
};
type Student = { id: string; student_id: string; first_name: string; middle_name: string | null; surname: string };
type ResultStatus = "draft" | "submitted" | "returned" | "approved" | "locked";
type Result = {
  id: string;
  student_id: string;
  individual_test: number | null;
  group_work: number | null;
  class_test: number | null;
  project: number | null;
  examination_mark: number | null;
  status: ResultStatus;
  review_comment: string | null;
};
type Marks = { individual_test: string; group_work: string; class_test: string; project: string; examination_mark: string };
type DraftRow = {
  examination_id: string;
  student_id: string;
  teacher_id: string;
  individual_test: number | null;
  group_work: number | null;
  class_test: number | null;
  project: number | null;
  examination_mark: number | null;
  status: "draft";
};
type MarkField = keyof Marks;
const markFields: { key: MarkField; label: string; max: number }[] = [
  { key: "individual_test", label: "Individual test", max: 15 },
  { key: "group_work", label: "Group work", max: 15 },
  { key: "class_test", label: "Class test", max: 15 },
  { key: "project", label: "Project", max: 15 },
  { key: "examination_mark", label: "Exam mark", max: 100 },
];
const emptyMarks: Marks = { individual_test: "", group_work: "", class_test: "", project: "", examination_mark: "" };
const resultNumberFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const workbookHeaders = [
  "Student ID",
  "Student name",
  "Individual test / 15",
  "Group work / 15",
  "Class test / 15",
  "Project / 15",
  "Exam mark / 100",
];
const workbookColumns = [
  { header: workbookHeaders[0], key: "student_id", width: 18 },
  { header: workbookHeaders[1], key: "student_name", width: 30 },
  { header: workbookHeaders[2], key: "individual_test", width: 20 },
  { header: workbookHeaders[3], key: "group_work", width: 18 },
  { header: workbookHeaders[4], key: "class_test", width: 18 },
  { header: workbookHeaders[5], key: "project", width: 16 },
  { header: workbookHeaders[6], key: "examination_mark", width: 18 },
];

function termTitle(value: string) {
  return `${value.charAt(0).toUpperCase()}${value.slice(1)} Term`;
}

function numericValue(value: string) {
  return value.trim() === "" ? null : Number(value);
}

function resultStatusLabel(value: ResultStatus | undefined) {
  if (!value) return "Not started";
  if (value === "returned") return "Returned for correction";
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function workbookCellText(value: ExcelJS.CellValue) {
  if (value == null) return "";
  if (typeof value === "string" || typeof value === "number") return String(value).trim();
  throw new Error("The workbook contains a formula or unsupported cell value. Paste plain values into the system template.");
}

function isSameMarks(left: Marks | undefined, right: Marks | undefined) {
  return markFields.every(({ key }) => {
    const leftValue = numericValue(left?.[key] ?? "");
    const rightValue = numericValue(right?.[key] ?? "");
    return leftValue === rightValue || (leftValue === null && rightValue === null);
  });
}

export function MarksEntryPage() {
  const { examId } = useParams<{ examId: string }>();
  const { profile, session } = useAuth();
  const [exam, setExam] = useState<Examination | null>(null);
  const [students, setStudents] = useState<Student[]>([]);
  const [results, setResults] = useState<Result[]>([]);
  const [marks, setMarks] = useState<Record<string, Marks>>({});
  const [className, setClassName] = useState("");
  const [subjectName, setSubjectName] = useState("");
  const [yearName, setYearName] = useState("");
  const [termName, setTermName] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<"save" | "submit" | "import" | "export" | null>(null);
  const [autoSaveStatus, setAutoSaveStatus] = useState<"saved" | "pending" | "saving" | "error">("saved");
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dirtyStudentIds = useRef(new Set<string>());
  const marksRef = useRef<Record<string, Marks>>({});
  const autoSavePromise = useRef<Promise<void> | null>(null);
  const [autoSaveRevision, setAutoSaveRevision] = useState(0);

  const loadPage = useCallback(async () => {
    if (!examId) {
      setError("Examination was not specified.");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const { data: examData, error: examError } = await supabase
        .from("examinations")
        .select("id, name, academic_year_id, term_id, class_id, subject_id, status")
        .eq("id", examId)
        .maybeSingle();
      if (examError) throw new Error(examError.message);
      if (!examData) throw new Error("This examination is unavailable or you are not assigned to it.");
      const currentExam = examData as Examination;

      const [enrolmentResult, yearResult, termResult, classResult, subjectResult] = await Promise.all([
        supabase.from("student_enrollments").select("student_id").eq("class_id", currentExam.class_id).eq("academic_year_id", currentExam.academic_year_id).is("ended_on", null),
        supabase.from("academic_years").select("name, is_active").eq("id", currentExam.academic_year_id).maybeSingle(),
        supabase.from("terms").select("number, is_open").eq("id", currentExam.term_id).maybeSingle(),
        supabase.from("classes").select("name").eq("id", currentExam.class_id).maybeSingle(),
        supabase.from("subjects").select("name").eq("id", currentExam.subject_id).maybeSingle(),
      ]);
      const metadataError = enrolmentResult.error ?? yearResult.error ?? termResult.error ?? classResult.error ?? subjectResult.error;
      if (metadataError) throw new Error(metadataError.message);
      currentExam.year_is_active = yearResult.data?.is_active ?? false;
      currentExam.term_is_open = termResult.data?.is_open ?? false;
      const studentIds = (enrolmentResult.data ?? []).map((item) => item.student_id);
      const [studentsResult, resultsResult] = await Promise.all([
        studentIds.length
          ? supabase.from("students").select("id, student_id, first_name, middle_name, surname").in("id", studentIds).order("surname").order("first_name")
          : Promise.resolve({ data: [], error: null }),
        supabase.from("examination_results").select("id, student_id, individual_test, group_work, class_test, project, examination_mark, status, review_comment").eq("examination_id", examId),
      ]);
      const recordsError = studentsResult.error ?? resultsResult.error;
      if (recordsError) throw new Error(recordsError.message);
      const resultRows = (resultsResult.data ?? []) as Result[];
      const initialMarks: Record<string, Marks> = {};
      for (const result of resultRows) {
        initialMarks[result.student_id] = {
          individual_test: result.individual_test == null ? "" : String(result.individual_test),
          group_work: result.group_work == null ? "" : String(result.group_work),
          class_test: result.class_test == null ? "" : String(result.class_test),
          project: result.project == null ? "" : String(result.project),
          examination_mark: result.examination_mark == null ? "" : String(result.examination_mark),
        };
      }
      setExam(currentExam);
      dirtyStudentIds.current.clear();
      setAutoSaveStatus("saved");
      setStudents((studentsResult.data ?? []) as Student[]);
      setResults(resultRows);
      setMarks(initialMarks);
      setYearName(yearResult.data?.name ?? "");
      setTermName(termResult.data?.number ? termTitle(termResult.data.number) : "");
      setClassName(classResult.data?.name ?? "");
      setSubjectName(subjectResult.data?.name ?? "");
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load marks for this examination.");
      setExam(null);
      setStudents([]);
      setResults([]);
    } finally {
      setLoading(false);
    }
  }, [examId]);

  useEffect(() => { void loadPage(); }, [loadPage]);

  const resultMap = useMemo(() => new Map(results.map((result) => [result.student_id, result])), [results]);
  const editable = profile?.role === "teacher" && exam?.status === "open" && exam.year_is_active === true && exam.term_is_open === true;
  const editableStudents = useMemo(
    () => students.filter((student) => !["submitted", "approved", "locked"].includes(resultMap.get(student.id)?.status ?? "")),
    [students, resultMap],
  );
  const enteredCount = students.filter((student) => {
    const values = marks[student.id] ?? emptyMarks;
    return markFields.every(({ key }) => values[key].trim() !== "");
  }).length;
  const marksValid = students.every((student) => markFields.every(({ key, max }) => {
    const value = numericValue((marks[student.id] ?? emptyMarks)[key]);
    return value === null || (Number.isFinite(value) && value >= 0 && value <= max);
  }));
  const canSubmit = students.length > 0 && editableStudents.length > 0 && enteredCount === students.length
    && marksValid;

  useEffect(() => {
    marksRef.current = marks;
  }, [marks]);

  function updateMark(studentId: string, field: MarkField, value: string) {
    dirtyStudentIds.current.add(studentId);
    setAutoSaveStatus("pending");
    setError(null);
    setMarks((current) => ({ ...current, [studentId]: { ...(current[studentId] ?? emptyMarks), [field]: value } }));
  }

  function prepareRows(studentIds?: string[], sourceMarks = marks): DraftRow[] {
    const editableIds = new Set(editableStudents.map((student) => student.id));
    const selectedIds = studentIds ?? editableStudents.map((student) => student.id);
    return selectedIds.filter((studentId) => editableIds.has(studentId)).map((studentId) => {
      const values = sourceMarks[studentId] ?? emptyMarks;
      const parsed = Object.fromEntries(markFields.map(({ key }) => [key, numericValue(values[key])])) as Record<MarkField, number | null>;
      return {
        examination_id: exam!.id,
        student_id: studentId,
        teacher_id: session!.user.id,
        ...parsed,
        status: "draft" as const,
      };
    });
  }

  async function saveDrafts(rows = prepareRows()) {
    if (!exam || !session) return false;
    const invalidRow = rows.find((row) => markFields.some(({ key, max }) => {
      const value = row[key];
      return value !== null && (!Number.isFinite(value) || value < 0 || value > max);
    }));
    if (invalidRow) {
      setError("Correct all marks outside their allowed ranges before saving.");
      return false;
    }
    const rowsToSave = rows.filter((row) =>
      resultMap.has(row.student_id) || markFields.some(({ key }) => row[key] !== null),
    );
    if (!rowsToSave.length) {
      setToast("There are no draft marks to save.");
      return true;
    }
    const { error: saveError } = await supabase.from("examination_results").upsert(rowsToSave, { onConflict: "examination_id,student_id" });
    if (saveError) {
      setError(saveError.message);
      return false;
    }
    return true;
  }

  useEffect(() => {
    if (!editable || loading || busy || !dirtyStudentIds.current.size) return;

    const timer = window.setTimeout(() => {
      if (autoSavePromise.current) return;
      const idsToSave = [...dirtyStudentIds.current].filter((studentId) =>
        markFields.every(({ key, max }) => {
          const value = numericValue(marks[studentId]?.[key] ?? "");
          return value === null || (Number.isFinite(value) && value >= 0 && value <= max);
        }),
      );
      if (!idsToSave.length) return;
      const snapshot = marks;
      const rows = prepareRows(idsToSave, snapshot);
      const rowsToSave = rows.filter((row) =>
        resultMap.has(row.student_id) || markFields.some(({ key }) => row[key] !== null),
      );
      if (!rowsToSave.length) {
        for (const studentId of idsToSave) {
          if (isSameMarks(marksRef.current[studentId], snapshot[studentId])) dirtyStudentIds.current.delete(studentId);
        }
        setAutoSaveStatus(dirtyStudentIds.current.size ? "pending" : "saved");
        setAutoSaveRevision((value) => value + 1);
        return;
      }

      setAutoSaveStatus("saving");
      autoSavePromise.current = (async () => {
        let savedSuccessfully = false;
        try {
          const { error: saveError } = await supabase
            .from("examination_results")
            .upsert(rowsToSave, { onConflict: "examination_id,student_id" });
          if (saveError) throw new Error(saveError.message);
          savedSuccessfully = true;
          for (const studentId of idsToSave) {
            if (isSameMarks(marksRef.current[studentId], snapshot[studentId])) dirtyStudentIds.current.delete(studentId);
          }
          setAutoSaveStatus(dirtyStudentIds.current.size ? "pending" : "saved");
        } catch (saveError) {
          setAutoSaveStatus("error");
          setError(saveError instanceof Error ? saveError.message : "Automatic saving failed. Use Save drafts and try again.");
        } finally {
          autoSavePromise.current = null;
          if (savedSuccessfully && dirtyStudentIds.current.size) setAutoSaveRevision((value) => value + 1);
        }
      })();
    }, 650);

    return () => window.clearTimeout(timer);
  }, [autoSaveRevision, busy, editable, editableStudents, loading, marks, marksValid, resultMap, session]);

  async function handleSave() {
    if (!editable) return;
    setError(null);
    setBusy("save");
    try {
      if (autoSavePromise.current) await autoSavePromise.current;
      if (await saveDrafts()) {
        dirtyStudentIds.current.clear();
        setAutoSaveStatus("saved");
        setToast("Draft marks saved.");
        await loadPage();
      }
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Could not save draft marks.");
    } finally {
      setBusy(null);
    }
  }

  async function handleSubmit() {
    if (!editable || !exam || !canSubmit) return;
    if (!window.confirm("Submit all complete marks for headteacher review? Submitted marks will be locked for editing.")) return;
    setError(null);
    setBusy("submit");
    try {
      if (autoSavePromise.current) await autoSavePromise.current;
      if (!(await saveDrafts())) return;
      dirtyStudentIds.current.clear();
      setAutoSaveStatus("saved");
      const { data, error: submitError } = await supabase.rpc("submit_exam_results", { p_examination_id: exam.id });
      if (submitError) throw new Error(submitError.message);
      setToast(`${data ?? editableStudents.length} student result(s) submitted for review.`);
      await loadPage();
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Could not submit results.");
    } finally {
      setBusy(null);
    }
  }

  async function handleExport() {
    if (!exam) return;
    setError(null);
    setBusy("export");
    try {
      const ExcelJSModule = await import("exceljs");
      const workbook = new ExcelJSModule.Workbook();
      const worksheet = workbook.addWorksheet("Marks");
      worksheet.columns = workbookColumns;
      worksheet.views = [{ state: "frozen", ySplit: 1 }];
      worksheet.autoFilter = `A1:G${Math.max(students.length + 1, 1)}`;
      worksheet.getRow(1).height = 30;
      worksheet.getRow(1).eachCell((cell) => {
        cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF347B50" } };
        cell.alignment = { vertical: "middle", wrapText: true };
      });
      worksheet.addRows(students.map((student) => {
        const values = marks[student.id] ?? emptyMarks;
        const exportMark = (value: string) => {
          const parsed = numericValue(value);
          return parsed === null || Number.isFinite(parsed) ? parsed : value;
        };
        return [
          student.student_id,
          `${student.first_name}${student.middle_name ? ` ${student.middle_name}` : ""} ${student.surname}`,
          exportMark(values.individual_test),
          exportMark(values.group_work),
          exportMark(values.class_test),
          exportMark(values.project),
          exportMark(values.examination_mark),
        ];
      }));
      const instructions = workbook.addWorksheet("Instructions");
      instructions.addRows([
        ["BAREKUMA D/A J.H.S. — EXAMINATION MARKS"],
        ["Edit only the five mark columns on the Marks sheet."],
        ["Keep Student ID unchanged; it is used to match each student during import."],
        ["Valid ranges: each continuous-assessment mark is 0–15; exam mark is 0–100."],
        ["Import this completed workbook from the marks-entry page. Blank mark cells clear the matching saved mark."],
        [`Examination: ${exam.name}`, `Class: ${className}`, `Subject: ${subjectName}`],
      ]);
      instructions.getColumn(1).width = 95;
      instructions.getColumn(2).width = 28;
      instructions.getColumn(3).width = 28;
      instructions.getRow(1).font = { bold: true, size: 14, color: { argb: "FF347B50" } };
      const output = await workbook.xlsx.writeBuffer();
      const bytes = new Uint8Array(output);
      const url = URL.createObjectURL(new Blob([bytes], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `${className}-${subjectName}-${exam.name}-marks.xlsx`.replace(/[\\/:*?"<>|]+/g, "-");
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setToast("Excel workbook downloaded with the current marks.");
    } catch (exportError) {
      setError(exportError instanceof Error ? exportError.message : "Could not export the marks workbook.");
    } finally {
      setBusy(null);
    }
  }

  async function handleImport(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !exam || !session || !editable) return;
    setError(null);
    setBusy("import");
    try {
      if (file.size > 5 * 1024 * 1024) throw new Error("The workbook is too large. Choose a file smaller than 5 MB.");
      if (autoSavePromise.current) await autoSavePromise.current;

      const ExcelJSModule = await import("exceljs");
      const workbook = new ExcelJSModule.Workbook();
      await workbook.xlsx.load(await file.arrayBuffer());
      const worksheet = workbook.getWorksheet("Marks");
      if (!worksheet) throw new Error('This workbook does not contain a "Marks" sheet. Download the system template and use it for import.');
      if (worksheet.rowCount > students.length + 1) throw new Error("The workbook contains more rows than the current class register.");
      const headers = workbookHeaders.map((_, index) => workbookCellText(worksheet.getRow(1).getCell(index + 1).value));
      if (headers.some((header, index) => header !== workbookHeaders[index])) {
        throw new Error("The workbook columns do not match the system template. Do not rename or reorder the template headers.");
      }

      const studentsById = new Map(students.map((student) => [student.student_id.toLocaleLowerCase(), student]));
      const seenIds = new Set<string>();
      const importRows: Array<{ studentId: string; values: Marks }> = [];
      const validationErrors: string[] = [];
      const currentMarks = marksRef.current;
      for (let rowNumber = 2; rowNumber <= worksheet.rowCount; rowNumber += 1) {
        const row = worksheet.getRow(rowNumber);
        const cells = workbookHeaders.map((_, index) => workbookCellText(row.getCell(index + 1).value));
        if (cells.every((cell) => cell === "")) continue;
        const id = cells[0];
        if (!id) {
          validationErrors.push(`Row ${rowNumber}: Student ID is required.`);
          continue;
        }
        const normalizedId = id.toLocaleLowerCase();
        if (seenIds.has(normalizedId)) {
          validationErrors.push(`Row ${rowNumber}: duplicate Student ID "${id}".`);
          continue;
        }
        seenIds.add(normalizedId);
        const student = studentsById.get(normalizedId);
        if (!student) {
          validationErrors.push(`Row ${rowNumber}: Student ID "${id}" is not in this class register.`);
          continue;
        }
        const result = resultMap.get(student.id);
        const values = {} as Marks;
        markFields.forEach(({ key, max }, index) => {
          const raw = cells[index + 2];
          if (raw === "") {
            values[key] = "";
            return;
          }
          const parsed = Number(raw);
          if (!Number.isFinite(parsed) || parsed < 0 || parsed > max) {
            validationErrors.push(`Row ${rowNumber}: ${markFields[index].label} must be a number from 0 to ${max}.`);
          } else {
            values[key] = String(parsed);
          }
        });
        if (result && ["submitted", "approved", "locked"].includes(result.status)
          && !isSameMarks(currentMarks[student.id], values)) {
          validationErrors.push(`Row ${rowNumber}: marks for ${student.student_id} are locked and cannot be changed.`);
          continue;
        }
        importRows.push({ studentId: student.id, values });
      }
      if (validationErrors.length) {
        throw new Error(`The workbook was not imported:\n${validationErrors.slice(0, 8).join("\n")}${validationErrors.length > 8 ? `\n…and ${validationErrors.length - 8} more issue(s).` : ""}`);
      }
      if (!importRows.length) throw new Error("No student marks were found in the workbook.");

      const pendingIds = [...dirtyStudentIds.current];
      if (pendingIds.length) {
        const pendingRows = prepareRows(pendingIds, currentMarks);
        if (!(await saveDrafts(pendingRows))) throw new Error("Unsaved on-screen marks could not be saved. Correct the error and try the import again.");
      }
      dirtyStudentIds.current.clear();
      setAutoSaveStatus("saved");
      const rowsToImport: DraftRow[] = importRows
        .filter(({ studentId }) => !["submitted", "approved", "locked"].includes(resultMap.get(studentId)?.status ?? ""))
        .filter(({ studentId, values }) => resultMap.has(studentId) || markFields.some(({ key }) => numericValue(values[key]) !== null))
        .map(({ studentId, values }) => ({
          examination_id: exam.id,
          student_id: studentId,
          teacher_id: session.user.id,
          ...Object.fromEntries(markFields.map(({ key }) => [key, numericValue(values[key])])) as Record<MarkField, number | null>,
          status: "draft",
        }));
      if (rowsToImport.length) {
        const { error: importError } = await supabase.from("examination_results")
          .upsert(rowsToImport, { onConflict: "examination_id,student_id" });
        if (importError) throw new Error(importError.message);
      }
      const { error: refreshError, data: refreshedResults } = await supabase
        .from("examination_results")
        .select("id, student_id, individual_test, group_work, class_test, project, examination_mark, status, review_comment")
        .eq("examination_id", exam.id);
      if (refreshError) throw new Error(refreshError.message);
      setResults((refreshedResults ?? []) as Result[]);
      const importedValues = Object.fromEntries(importRows.map(({ studentId, values }) => [studentId, values]));
      setMarks((current) => ({ ...current, ...importedValues }));
      setToast(`${rowsToImport.length} student mark row(s) imported successfully.`);
    } catch (importError) {
      setError(importError instanceof Error ? importError.message : "Could not import the marks workbook.");
    } finally {
      setBusy(null);
    }
  }

  function retryOrReload() {
    setError(null);
    if (dirtyStudentIds.current.size) {
      setAutoSaveStatus("pending");
      setAutoSaveRevision((value) => value + 1);
    } else {
      void loadPage();
    }
  }

  if (!profile) return null;

  return (
    <section className="marks-page">
      <div className="marks-back"><Link to="/examinations"><ArrowLeft size={15} /> Back to examinations</Link></div>
      <div className="page-heading-row catalog-heading">
        <div>
          <p className="eyebrow">MARKS ENTRY</p>
          <h1>{exam?.name ?? "Examination marks"}</h1>
          <p className="page-date">{className || "Class"} · {subjectName || "Subject"} · {termName}{yearName ? `, ${yearName}` : ""}</p>
        </div>
        {exam && <span className={`status-badge status-exam-${exam.status}`}>{exam.status.charAt(0).toUpperCase() + exam.status.slice(1)}</span>}
      </div>

      {toast && <div className="student-toast" role="status"><Check size={16} />{toast}</div>}
      {error && <div className="students-error catalog-error" role="alert"><div><strong>Marks need attention</strong><p>{error}</p></div><button className="button button-outline" onClick={retryOrReload}>{dirtyStudentIds.current.size ? "Retry save" : "Reload"}</button></div>}
      {editable && <div className="exam-tip"><ClipboardCheck size={16} /><span>Each subject register includes every student enrolled in this class. Enter the four continuous-assessment marks (each out of 15) and the examination mark (out of 100). Leave absent or unmarked students blank until confirmed; all marks are required before submission.</span></div>}

      <div className="exam-summary marks-summary">
        <article className="student-summary-card"><span className="student-summary-icon"><ClipboardCheck size={18} /></span><div><span>Enrolled students</span><strong>{loading ? "—" : students.length}</strong></div></article>
        <article className="student-summary-card"><span className="student-summary-icon student-summary-icon-gold"><Check size={18} /></span><div><span>Complete marks</span><strong>{loading ? "—" : `${enteredCount} / ${students.length}`}</strong></div></article>
        <article className="student-summary-card"><span className="student-summary-icon student-summary-icon-lilac"><Send size={17} /></span><div><span>Submitted for review</span><strong>{results.filter((result) => ["submitted", "approved"].includes(result.status)).length}</strong></div></article>
      </div>

      {!loading && exam && !editable && <div className="exam-tip exam-tip-muted"><ClipboardCheck size={16} /><span>{exam.status !== "open" ? `This examination is ${exam.status}. Marks are read-only until an administrator opens it.` : !exam.year_is_active ? "This examination's academic year is not active. Marks are read-only until the year is activated." : "This examination's term is closed. Marks are read-only until the term is reopened."}</span></div>}
      <div className="panel marks-panel">
        <div className="students-toolbar">
          <div className="students-toolbar-title"><div><p className="eyebrow">CLASS REGISTER</p><h2>Student marks</h2></div><span className="record-count">{students.length} students</span></div>
          <div className="marks-toolbar-actions">
            <div className="marks-file-actions">
              <button className="button button-outline" disabled={busy !== null || loading || !exam} onClick={() => void handleExport()}><ArrowDownToLine size={14} />{busy === "export" ? "Exporting…" : "Export Excel"}</button>
              {editable && <>
                <input ref={fileInputRef} className="marks-file-input" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(event) => void handleImport(event)} />
                <button className="button button-outline" disabled={busy !== null || loading} onClick={() => fileInputRef.current?.click()}><FileUp size={14} />{busy === "import" ? "Importing…" : "Import Excel"}</button>
                <button className="button button-outline" disabled={busy !== null || loading || !marksValid} onClick={() => void handleSave()}><Save size={14} />{busy === "save" ? "Saving…" : "Save drafts"}</button>
                <button className="button button-primary" disabled={busy !== null || loading || !canSubmit} onClick={() => void handleSubmit()}><Send size={14} />{busy === "submit" ? "Submitting…" : "Submit for review"}</button>
              </>}
            </div>
            {editable && <span className={`marks-autosave marks-autosave-${autoSaveStatus}`} aria-live="polite">
              {autoSaveStatus === "saving" ? "Saving changes…" : autoSaveStatus === "pending" ? (marksValid ? "Changes will save automatically" : "Fix invalid marks to save") : autoSaveStatus === "error" ? "Autosave failed — retry below" : "All changes saved"}
            </span>}
          </div>
        </div>
        <div className="table-scroll marks-table-scroll">
          <table className="simple-table marks-table">
            <thead><tr><th className="marks-student-col">Student</th><th>Individual<br />test / 15</th><th>Group work<br />/ 15</th><th>Class test<br />/ 15</th><th>Project<br />/ 15</th><th>Exam<br />/ 100</th><th>Total<br />/ 100</th><th>Workflow</th></tr></thead>
            <tbody>
              {loading ? Array.from({ length: 5 }, (_, index) => <tr key={index}><td colSpan={8}><span className="student-row-skeleton" /></td></tr>)
                : students.length ? students.map((student) => {
                  const values = marks[student.id] ?? emptyMarks;
                  const result = resultMap.get(student.id);
                  const sbaValues = markFields.slice(0, 4).map(({ key }) => numericValue(values[key]));
                  const examMark = numericValue(values.examination_mark);
                  const scaledSba = sbaValues.every((value) => value !== null && Number.isFinite(value))
                    ? Math.round((sbaValues.reduce<number>((sum, value) => sum + (value ?? 0), 0) / 60) * 50)
                    : null;
                  const total = scaledSba !== null && examMark !== null && Number.isFinite(examMark) ? scaledSba + examMark / 2 : null;
                  const rowEditable = editable && busy === null && !["submitted", "approved", "locked"].includes(result?.status ?? "");
                  const invalid = (key: MarkField, max: number) => {
                    const value = numericValue(values[key]);
                    return value !== null && (!Number.isFinite(value) || value < 0 || value > max);
                  };
                  return (
                    <tr key={student.id}>
                      <td className="marks-student-col"><strong>{student.surname}, {student.first_name}{student.middle_name ? ` ${student.middle_name}` : ""}</strong><small>{student.student_id}</small></td>
                      {markFields.map(({ key, max, label }) => (
                        <td key={key} data-label={`${label} / ${max}`}><input className={`mark-input${invalid(key, max) ? " mark-input-invalid" : ""}`} type="number" min="0" max={max} step="0.01" inputMode="decimal" aria-label={`${label} for ${student.first_name} ${student.surname}, maximum ${max}`} value={values[key]} disabled={!rowEditable} placeholder="—" onChange={(event) => updateMark(student.id, key, event.target.value)} /></td>
                      ))}
                      <td data-label="Total / 100"><strong className={total === null ? "mark-total-empty" : "mark-total"}>{total === null ? "—" : resultNumberFormat.format(total)}</strong></td>
                      <td data-label="Workflow"><span className={`status-badge status-result-${result?.status ?? "none"}`}>{resultStatusLabel(result?.status)}</span>{result?.status === "returned" && result.review_comment && <small className="returned-comment">{result.review_comment}</small>}</td>
                    </tr>
                  );
                }) : <tr><td colSpan={8}><div className="students-empty"><span className="empty-icon"><ClipboardCheck size={20} /></span><strong>{error ? "Student register unavailable" : "No students enrolled in this class"}</strong><p>Enrol students in this class and academic year before entering examination marks.</p></div></td></tr>}
            </tbody>
          </table>
        </div>
        <div className="exam-table-footer"><span>Continuous assessment is scaled to 50%; examination mark is scaled to 50%.</span>{editable && <span>{editableStudents.length} editable</span>}</div>
      </div>
    </section>
  );
}
