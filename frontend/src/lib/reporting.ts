export type PublishedScore = {
  studentId: string;
  classId: string;
  total: number | null;
};

export type StudentAverage = {
  studentId: string;
  classId: string;
  total: number;
  subjectCount: number;
  average: number;
  position: number;
  scoreCents: number;
};

export type ClassSubjectScore = {
  studentId: string;
  subjectId: string;
  total: number | null;
};

export type ClassSubjectTotal = {
  studentId: string;
  subjectTotals: Record<string, number | null>;
  total: number | null;
  publishedSubjectCount: number;
  position: number | null;
};

export function buildClassSubjectTotals(
  studentIds: string[],
  subjectIds: string[],
  scores: ClassSubjectScore[],
): ClassSubjectTotal[] {
  const uniqueSubjectIds = [...new Set(subjectIds)];
  const subjectIdSet = new Set(uniqueSubjectIds);
  const rows = new Map<string, ClassSubjectTotal & { scoreCents: number }>();

  for (const studentId of studentIds) {
    rows.set(studentId, {
      studentId,
      subjectTotals: {},
      total: null,
      publishedSubjectCount: 0,
      position: null,
      scoreCents: 0,
    });
  }

  for (const score of scores) {
    const row = rows.get(score.studentId);
    if (!row || score.total === null || !subjectIdSet.has(score.subjectId)) continue;
    if (Object.prototype.hasOwnProperty.call(row.subjectTotals, score.subjectId)) continue;
    const scoreCents = Math.round(score.total * 100);
    row.subjectTotals[score.subjectId] = score.total;
    row.scoreCents += scoreCents;
    row.publishedSubjectCount += 1;
  }

  const results = [...rows.values()];
  for (const row of results) {
    row.total = row.publishedSubjectCount > 0 ? row.scoreCents / 100 : null;
  }
  results.sort((left, right) => {
    const leftComplete = uniqueSubjectIds.length > 0 && left.publishedSubjectCount === uniqueSubjectIds.length;
    const rightComplete = uniqueSubjectIds.length > 0 && right.publishedSubjectCount === uniqueSubjectIds.length;
    if (leftComplete !== rightComplete) return leftComplete ? -1 : 1;
    return right.scoreCents - left.scoreCents;
  });

  let position = 0;
  let previousScoreCents: number | null = null;
  let completeIndex = 0;
  for (const row of results) {
    if (uniqueSubjectIds.length === 0 || row.publishedSubjectCount !== uniqueSubjectIds.length) continue;
    completeIndex += 1;
    if (previousScoreCents === null || row.scoreCents !== previousScoreCents) position = completeIndex;
    row.position = position;
    previousScoreCents = row.scoreCents;
  }

  return results.map(({ scoreCents: _scoreCents, ...row }) => row);
}

export function buildStudentAverages(
  scores: PublishedScore[],
  classId?: string,
): StudentAverage[] {
  const grouped = new Map<string, { classId: string; scoreCents: number; subjectCount: number }>();
  for (const score of scores) {
    if (score.total === null || (classId && score.classId !== classId)) continue;
    const current = grouped.get(score.studentId) ?? {
      classId: score.classId,
      scoreCents: 0,
      subjectCount: 0,
    };
    current.scoreCents += Math.round(score.total * 100);
    current.subjectCount += 1;
    grouped.set(score.studentId, current);
  }

  const averages = [...grouped].map(([studentId, result]) => ({
    studentId,
    classId: result.classId,
    total: result.scoreCents / 100,
    subjectCount: result.subjectCount,
    average: result.scoreCents / result.subjectCount / 100,
    position: 0,
    scoreCents: result.scoreCents,
  })).sort((left, right) =>
    right.scoreCents * left.subjectCount - left.scoreCents * right.subjectCount,
  );

  let position = 0;
  let previous: StudentAverage | null = null;
  for (let index = 0; index < averages.length; index += 1) {
    const current = averages[index];
    if (!previous || current.scoreCents * previous.subjectCount !== previous.scoreCents * current.subjectCount) {
      position = index + 1;
    }
    current.position = position;
    previous = current;
  }
  return averages;
}

export function positionLabel(position: number | null | undefined) {
  if (!position) return "—";
  const suffix = position % 100 >= 11 && position % 100 <= 13 ? "th"
    : position % 10 === 1 ? "st"
      : position % 10 === 2 ? "nd"
        : position % 10 === 3 ? "rd" : "th";
  return `${position}${suffix}`;
}
