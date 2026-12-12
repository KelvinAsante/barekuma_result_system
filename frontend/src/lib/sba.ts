export type SbaRawMarks = {
  individual_test: string;
  group_work: string;
  class_test: string;
  project: string;
  examination_mark: string;
};

export type SbaCalculation = {
  rawSba: number | null;
  scaledSba: number | null;
  examinationMark: number | null;
  scaledExamination: number | null;
  overallTotal: number | null;
};

function validMark(value: string, maximum: number) {
  if (value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 && parsed <= maximum
    ? Math.round((parsed + Number.EPSILON) * 100) / 100
    : null;
}

export function calculateSbaMarks(marks: SbaRawMarks): SbaCalculation {
  const componentCents = [
    validMark(marks.individual_test, 15),
    validMark(marks.group_work, 15),
    validMark(marks.class_test, 15),
    validMark(marks.project, 15),
  ].map((mark) => mark === null ? null : Math.round(mark * 100));
  const rawSbaCents = componentCents.every((mark) => mark !== null)
    ? componentCents.reduce<number>((total, mark) => total + (mark ?? 0), 0)
    : null;
  const rawSba = rawSbaCents === null ? null : rawSbaCents / 100;
  const scaledSba = rawSbaCents === null ? null : Math.floor((rawSbaCents * 50 + 3000) / 6000);
  const examinationMark = validMark(marks.examination_mark, 100);
  const examinationCents = examinationMark === null ? null : Math.round(examinationMark * 100);
  const scaledExamination = examinationCents === null ? null : Math.floor((examinationCents + 1) / 2) / 100;
  const overallTotal = scaledSba === null || scaledExamination === null
    ? null
    : scaledSba + scaledExamination;

  return { rawSba, scaledSba, examinationMark, scaledExamination, overallTotal };
}

export function rankCompleteResults(results: Array<{ studentId: string; total: number | null }>) {
  const completeResults = results
    .filter((result): result is { studentId: string; total: number } => result.total !== null)
    .sort((left, right) => right.total - left.total);
  const positions = new Map<string, number>();
  let previousTotal: number | null = null;
  let currentPosition = 0;

  completeResults.forEach((result, index) => {
    if (result.total !== previousTotal) currentPosition = index + 1;
    positions.set(result.studentId, currentPosition);
    previousTotal = result.total;
  });

  return positions;
}
