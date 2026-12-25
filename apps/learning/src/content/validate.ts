import type { Course, Lesson } from "../types";

export interface ContentIssue {
  code: "duplicate-id" | "missing-content" | "missing-reference" | "invalid-completion-path";
  location: string;
  message: string;
}

function readyLessonIssues(lesson: Lesson, location: string): ContentIssue[] {
  const issues: ContentIssue[] = [];
  if (lesson.kind === "article") {
    if (!lesson.article?.title.trim() || !lesson.article.paragraphs.length || lesson.article.paragraphs.some((paragraph) => !paragraph.trim())) {
      issues.push({ code: "missing-content", location, message: "Article lessons need a title and non-empty paragraphs." });
    }
    return issues;
  }
  if (lesson.kind === "practice") {
    if (!lesson.questions?.length) {
      issues.push({ code: "missing-content", location, message: "Practice lessons need questions." });
      return issues;
    }
    for (const question of lesson.questions) {
      if (!question.prompt.trim() || !question.options.length || !question.explanation.trim() || !question.correct_answer_indices.length) {
        issues.push({ code: "missing-content", location: `${location}/${question.id}`, message: "Questions need a prompt, options, answers, and feedback." });
      }
      if (question.correct_answer_indices.some((index) => !Number.isInteger(index) || index < 0 || (question.answer_mode !== "category_assignment" && index >= question.options.length))) {
        issues.push({ code: "missing-reference", location: `${location}/${question.id}`, message: "Question answer indices are invalid." });
      }
      if (question.answer_mode === "category_assignment" && (!question.categories?.length || question.correct_answer_indices.length !== question.options.length || question.correct_answer_indices.some((index) => index >= question.categories!.length))) {
        issues.push({ code: "missing-reference", location: `${location}/${question.id}`, message: "Category assignments must reference a category for every option." });
      }
    }
    return issues;
  }
  if (!lesson.startNodeId || !lesson.nodes?.length) {
    return [{ code: "missing-content", location, message: "Ready lessons need a start node and conversation nodes." }];
  }

  const nodeIds = new Set(lesson.nodes.map((node) => node.id));
  if (!nodeIds.has(lesson.startNodeId)) {
    issues.push({ code: "missing-reference", location, message: `Start node '${lesson.startNodeId}' does not exist.` });
    issues.push({ code: "invalid-completion-path", location, message: "Completion cannot be reached because the start node is missing." });
  }
  for (const node of lesson.nodes) {
    if (!node.messages.length || node.messages.some((message) => !message.trim())) {
      issues.push({ code: "missing-content", location: `${location}/${node.id}`, message: "Nodes need at least one non-empty message." });
    }
    if (!node.completion && !node.choices?.length) {
      issues.push({ code: "missing-content", location: `${location}/${node.id}`, message: "Non-completion nodes need choices." });
    }
    for (const choice of node.choices ?? []) {
      if (!nodeIds.has(choice.nextNodeId)) {
        issues.push({ code: "missing-reference", location: `${location}/${node.id}/${choice.id}`, message: `Next node '${choice.nextNodeId}' does not exist.` });
      }
      if (!choice.label.trim() || !choice.feedback.message.trim()) {
        issues.push({ code: "missing-content", location: `${location}/${node.id}/${choice.id}`, message: "Choices need a label and feedback." });
      }
    }
  }

  if (nodeIds.has(lesson.startNodeId)) {
    const reachable = new Set<string>();
    const pending = [lesson.startNodeId];
    while (pending.length) {
      const id = pending.pop();
      if (!id || reachable.has(id)) continue;
      reachable.add(id);
      const node = lesson.nodes.find((candidate) => candidate.id === id);
      for (const choice of node?.choices ?? []) if (nodeIds.has(choice.nextNodeId)) pending.push(choice.nextNodeId);
    }
    if (!lesson.nodes.some((node) => node.completion && reachable.has(node.id))) {
      issues.push({ code: "invalid-completion-path", location, message: "No completion node is reachable from the start node." });
    } else {
      const canFinish = new Set(lesson.nodes.filter((node) => node.completion).map((node) => node.id));
      let changed = true;
      while (changed) {
        changed = false;
        for (const node of lesson.nodes) {
          if (canFinish.has(node.id)) continue;
          const forwardChoices = (node.choices ?? []).filter((choice) => !choice.retry);
          if (forwardChoices.length && forwardChoices.every((choice) => canFinish.has(choice.nextNodeId))) {
            canFinish.add(node.id);
            changed = true;
          }
        }
      }
      const trapped = [...reachable].filter((id) => !canFinish.has(id));
      if (trapped.length) {
        issues.push({ code: "invalid-completion-path", location, message: `Every non-retry branch must reach completion; check ${trapped.join(", ")}.` });
      }
    }
  }
  return issues;
}

export function validateCourse(course: Course): ContentIssue[] {
  const issues: ContentIssue[] = [];
  const ids = new Map<string, string>();
  const record = (id: string, location: string) => {
    const prior = ids.get(id);
    if (prior) issues.push({ code: "duplicate-id", location, message: `ID '${id}' is already used at ${prior}.` });
    else ids.set(id, location);
  };

  record(course.id, "course");
  if (!course.modules.length) issues.push({ code: "missing-content", location: "course", message: "A course needs modules." });
  for (const module of course.modules) {
    const moduleLocation = `module/${module.id}`;
    record(module.id, moduleLocation);
    if (!module.lessons.length) issues.push({ code: "missing-content", location: moduleLocation, message: "A module needs lessons." });
    for (const lesson of module.lessons) {
      const lessonLocation = `${moduleLocation}/lesson/${lesson.id}`;
      record(lesson.id, lessonLocation);
      if (lesson.status === "ready") issues.push(...readyLessonIssues(lesson, lessonLocation));
      for (const question of lesson.questions ?? []) {
        record(question.id, `${lessonLocation}/question/${question.id}`);
        for (const sourceId of question.source_ids) {
          if (!course.sources.some((source) => source.id === sourceId)) {
            issues.push({ code: "missing-reference", location: `${lessonLocation}/question/${question.id}`, message: `Source '${sourceId}' does not exist.` });
          }
        }
      }
      for (const node of lesson.nodes ?? []) {
        record(node.id, `${lessonLocation}/node/${node.id}`);
        for (const choice of node.choices ?? []) {
          record(choice.id, `${lessonLocation}/choice/${choice.id}`);
          record(choice.feedback.id, `${lessonLocation}/feedback/${choice.feedback.id}`);
        }
      }
    }
  }
  return issues;
}
