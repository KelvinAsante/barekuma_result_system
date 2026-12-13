import assert from "node:assert/strict";
import test from "node:test";
import { buildClassSubjectTotals, buildStudentAverages, positionLabel } from "../src/lib/reporting.ts";

test("averages available published subjects and assigns competition positions", () => {
  const entries = buildStudentAverages([
    { studentId: "a", classId: "form-1", total: 90 },
    { studentId: "a", classId: "form-1", total: 70 },
    { studentId: "b", classId: "form-1", total: 80 },
    { studentId: "b", classId: "form-1", total: 80 },
    { studentId: "decimal-a", classId: "form-1", total: 80.1 },
    { studentId: "decimal-b", classId: "form-1", total: 100 },
    { studentId: "decimal-b", classId: "form-1", total: 60.2 },
    { studentId: "c", classId: "form-2", total: 100 },
    { studentId: "incomplete", classId: "form-1", total: null },
  ]);
  assert.deepEqual(entries.map(({ studentId, average, position }) => [studentId, average, position]), [
    ["c", 100, 1],
    ["decimal-a", 80.1, 2],
    ["decimal-b", 80.1, 2],
    ["a", 80, 4],
    ["b", 80, 4],
  ]);
  assert.deepEqual(buildStudentAverages([
    { studentId: "a", classId: "form-1", total: 90 },
    { studentId: "b", classId: "form-2", total: 80 },
  ], "form-2").map(({ studentId, position }) => [studentId, position]), [["b", 1]]);
});

test("formats ordinal positions including the teens", () => {
  assert.equal(positionLabel(1), "1st");
  assert.equal(positionLabel(2), "2nd");
  assert.equal(positionLabel(3), "3rd");
  assert.equal(positionLabel(11), "11th");
  assert.equal(positionLabel(23), "23rd");
});

test("sums published subject totals and ranks only students with every subject published", () => {
  const rows = buildClassSubjectTotals(
    ["a", "b", "c", "d"],
    ["math", "english"],
    [
      { studentId: "a", subjectId: "math", total: 80 },
      { studentId: "a", subjectId: "english", total: 70 },
      { studentId: "b", subjectId: "math", total: 75 },
      { studentId: "b", subjectId: "english", total: 65 },
      { studentId: "c", subjectId: "math", total: 75 },
      { studentId: "c", subjectId: "english", total: 75 },
      { studentId: "d", subjectId: "math", total: 100 },
      { studentId: "a", subjectId: "math", total: 99 },
    ],
  );

  assert.deepEqual(rows.map(({ studentId, total, publishedSubjectCount, position }) => [
    studentId, total, publishedSubjectCount, position,
  ]), [
    ["a", 150, 2, 1],
    ["c", 150, 2, 1],
    ["b", 140, 2, 3],
    ["d", 100, 1, null],
  ]);
  assert.equal(rows[3].subjectTotals.english, undefined);
});
