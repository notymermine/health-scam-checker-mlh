import { describe, expect, it } from "vitest";
import { course } from "../src/content/course";
import { validateCourse } from "../src/content/validate";
import type { Course, Lesson } from "../src/types";
import { testCourse } from "./fixtures";

describe("content validation", () => {
  it("accepts the bundled neutral course", () => {
    expect(validateCourse(course)).toEqual([]);
  });

  it("reports duplicate IDs, missing references, and missing content", () => {
    const invalid: Course = {
      id: "duplicate",
      title: "Invalid",
      contentVersion: "invalid",
      sources: [],
      modules: [{
        id: "duplicate",
        title: "Module",
        summary: "",
        lessons: [{
          id: "lesson",
          title: "Lesson",
          summary: "",
          required: true,
          status: "ready",
          kind: "conversation",
          startNodeId: "missing",
          nodes: [{ id: "node", messages: [], choices: [{ id: "choice", label: "", nextNodeId: "absent", feedback: { id: "feedback", message: "", required: true } }] }],
        }],
      }],
    };
    const codes = validateCourse(invalid).map((issue) => issue.code);
    expect(codes).toContain("duplicate-id");
    expect(codes).toContain("missing-reference");
    expect(codes).toContain("missing-content");
    expect(codes).toContain("invalid-completion-path");
  });

  it("rejects a reachable branch that cannot complete", () => {
    const invalid = structuredClone(testCourse);
    const lesson = invalid.modules[0]!.lessons[0]!;
    const nodes = [...lesson.nodes!];
    nodes.push({ id: "trap", messages: ["Trapped"], choices: [{ id: "loop", label: "Loop", nextNodeId: "trap", feedback: { id: "loop-feedback", message: "Loop", required: true } }] });
    const start = { ...nodes[0]!, choices: [...nodes[0]!.choices!, { id: "trap-choice", label: "Trap", nextNodeId: "trap", feedback: { id: "trap-feedback", message: "Trap", required: true } }] };
    nodes[0] = start;
    (invalid.modules[0]!.lessons as Lesson[])[0] = { ...lesson, nodes };
    expect(validateCourse(invalid).some((issue) => issue.code === "invalid-completion-path")).toBe(true);
  });
});
