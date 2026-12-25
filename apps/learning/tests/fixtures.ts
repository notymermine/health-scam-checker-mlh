import type { Course } from "../src/types";

export const testCourse: Course = {
  id: "test-course",
  title: "Test course",
  contentVersion: "test-v1",
  sources: [],
  modules: [1, 2, 3].map((number) => ({
    id: `module-${number}`,
    title: `Module ${number}`,
    summary: "Test module",
    lessons: [
      {
        id: `lesson-${number}-a`,
        title: "Lesson A",
        summary: "Test lesson",
        required: true,
        status: "ready" as const,
        kind: "conversation" as const,
        startNodeId: `start-${number}-a`,
        nodes: [
          {
            id: `start-${number}-a`,
            messages: ["Start"],
            choices: [{
              id: `choice-${number}-a`,
              label: "Finish",
              nextNodeId: `complete-${number}-a`,
              feedback: { id: `feedback-${number}-a`, message: "Good", required: true },
            }],
          },
          { id: `complete-${number}-a`, messages: ["Done"], completion: true },
        ],
      },
      {
        id: `lesson-${number}-b`,
        title: "Lesson B",
        summary: "Test lesson",
        required: true,
        status: "ready" as const,
        kind: "conversation" as const,
        startNodeId: `start-${number}-b`,
        nodes: [
          {
            id: `start-${number}-b`,
            messages: ["Start"],
            choices: [{
              id: `choice-${number}-b`,
              label: "Finish",
              nextNodeId: `complete-${number}-b`,
              feedback: { id: `feedback-${number}-b`, message: "Good", required: true },
            }],
          },
          { id: `complete-${number}-b`, messages: ["Done"], completion: true },
        ],
      },
    ],
  })),
};
