import type { PracticeQuestion } from "./types";

export function sameOrderedValues(actual: readonly number[], expected: readonly number[]): boolean {
  return actual.length === expected.length && actual.every((value, index) => value === expected[index]);
}

export function sameValueSet(actual: readonly number[], expected: readonly number[]): boolean {
  if (actual.length !== expected.length) return false;
  const actualSet = new Set(actual);
  return actualSet.size === expected.length && expected.every((value) => actualSet.has(value));
}

export function isQuestionCorrect(question: PracticeQuestion, answer: readonly number[]): boolean {
  if (question.answer_mode === "multiple_selection") return sameValueSet(answer, question.correct_answer_indices);
  return sameOrderedValues(answer, question.correct_answer_indices);
}
