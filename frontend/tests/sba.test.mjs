import assert from "node:assert/strict";
import test from "node:test";
import { calculateSbaMarks, rankCompleteResults } from "../src/lib/sba.ts";

function marks({ individual_test = "10", group_work = "10", class_test = "10", project = "10", examination_mark = "70" } = {}) {
  return { individual_test, group_work, class_test, project, examination_mark };
}

test("calculates SBA table conversions and the combined total", () => {
  for (const [raw, scaled] of [[40, 33], [42, 35], [44, 37], [45, 38], [47, 39], [50, 42], [55, 46], [60, 50]]) {
    const component = String(raw / 4);
    assert.equal(calculateSbaMarks(marks({
      individual_test: component,
      group_work: component,
      class_test: component,
      project: component,
    })).scaledSba, scaled);
  }

  const result = calculateSbaMarks(marks());
  assert.deepEqual(result, {
    rawSba: 40,
    scaledSba: 33,
    examinationMark: 70,
    scaledExamination: 35,
    overallTotal: 68,
  });
  assert.equal(calculateSbaMarks(marks({ examination_mark: "65" })).scaledExamination, 32.5);
  assert.equal(calculateSbaMarks(marks({ examination_mark: "75" })).scaledExamination, 37.5);
  assert.equal(calculateSbaMarks(marks({ examination_mark: "65.01" })).scaledExamination, 32.51);
  assert.equal(calculateSbaMarks(marks({
    individual_test: "0.75",
    group_work: "0.75",
    class_test: "0.75",
    project: "0.75",
  })).scaledSba, 3);

  assert.deepEqual(calculateSbaMarks(marks({
    individual_test: "0",
    group_work: "0",
    class_test: "0",
    project: "0",
    examination_mark: "0",
  })), {
    rawSba: 0,
    scaledSba: 0,
    examinationMark: 0,
    scaledExamination: 0,
    overallTotal: 0,
  });
  assert.deepEqual(calculateSbaMarks(marks({
    individual_test: "15",
    group_work: "15",
    class_test: "15",
    project: "15",
    examination_mark: "100",
  })), {
    rawSba: 60,
    scaledSba: 50,
    examinationMark: 100,
    scaledExamination: 50,
    overallTotal: 100,
  });
});

test("does not finalize incomplete or out-of-range marks", () => {
  assert.equal(calculateSbaMarks(marks({ project: "" })).rawSba, null);
  assert.equal(calculateSbaMarks(marks({ project: "" })).overallTotal, null);
  assert.equal(calculateSbaMarks(marks({ individual_test: "16" })).rawSba, null);
  assert.equal(calculateSbaMarks(marks({ group_work: "-1" })).rawSba, null);
  assert.equal(calculateSbaMarks(marks({ examination_mark: "101" })).overallTotal, null);
  assert.equal(calculateSbaMarks(marks({ examination_mark: "-1" })).scaledExamination, null);
});

test("uses competition positions and excludes incomplete students", () => {
  const positions = rankCompleteResults([
    { studentId: "a", total: 95 },
    { studentId: "b", total: 90 },
    { studentId: "c", total: 85 },
    { studentId: "d", total: 85 },
    { studentId: "e", total: 78 },
    { studentId: "f", total: 70 },
    { studentId: "incomplete", total: null },
  ]);
  assert.deepEqual([...positions], [["a", 1], ["b", 2], ["c", 3], ["d", 3], ["e", 5], ["f", 6]]);
  assert.equal(positions.has("incomplete"), false);
  assert.equal(rankCompleteResults([{ studentId: "other-class", total: 70 }]).get("other-class"), 1);
});
