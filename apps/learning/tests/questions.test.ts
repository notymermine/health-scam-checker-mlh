import { describe, expect, it } from "vitest";
import { contentMatchReport, course } from "../src/content/course";
import { isQuestionCorrect } from "../src/questions";

const questions = course.modules.flatMap((module) => module.lessons.flatMap((lesson) => lesson.questions ?? []));

describe("supplied course content", () => {
  it("preserves all 125 questions across 25 practice lessons", () => {
    expect(questions).toHaveLength(125);
    expect(course.modules.flatMap((module) => module.lessons.filter((lesson) => lesson.kind === "practice"))).toHaveLength(25);
    expect(new Set(questions.map((question) => question.id)).size).toBe(125);
  });

  it("matches every article without ambiguity and records the module 3 title difference", () => {
    expect(contentMatchReport.missing).toEqual([]);
    expect(contentMatchReport.ambiguous).toEqual([]);
    expect(contentMatchReport.titleDifferences).toEqual([
      "Module 3: question title “What Regulatory Status Really Means” differs from article title “Regulated vs. Unregulated”; matched by ID.",
    ]);
    expect(course.modules.map((module) => module.lessons[0]?.kind)).toEqual(["article", "article", "article", "article", "article"]);
  });

  it("grades every supplied answer key according to its declared mode", () => {
    for (const question of questions) expect(isQuestionCorrect(question, question.correct_answer_indices), question.id).toBe(true);
  });

  it("requires exact sets and exact order", () => {
    const multiple = questions.find((question) => question.answer_mode === "multiple_selection")!;
    expect(isQuestionCorrect(multiple, [...multiple.correct_answer_indices, 99])).toBe(false);
    const ordered = questions.find((question) => question.answer_mode === "ordered_selection")!;
    expect(isQuestionCorrect(ordered, [...ordered.correct_answer_indices].reverse())).toBe(false);
    const categories = questions.find((question) => question.answer_mode === "category_assignment")!;
    expect(isQuestionCorrect(categories, categories.correct_answer_indices.slice(1))).toBe(false);
  });
});
