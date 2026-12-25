import { describe, expect, it } from "vitest";
import {
  EMPTY_PROGRESS,
  completeLesson,
  isModuleComplete,
  isModuleUnlocked,
  isLessonAccessible,
  loadProgress,
  moduleProgress,
  saveProgress,
  STORAGE_KEY,
  type StorageLike,
} from "../src/progress";
import { testCourse } from "./fixtures";
import { course } from "../src/content/course";

describe("module access and progress", () => {
  it("starts with only module one unlocked", () => {
    expect(isModuleUnlocked(testCourse, "module-1", EMPTY_PROGRESS)).toBe(true);
    expect(isModuleUnlocked(testCourse, "module-2", EMPTY_PROGRESS)).toBe(false);
    expect(isModuleUnlocked(testCourse, "module-3", EMPTY_PROGRESS)).toBe(false);
  });

  it("does not unlock from partial progress and unlocks after every required lesson", () => {
    const partial = { ...EMPTY_PROGRESS, completedLessonIds: ["lesson-1-a"] };
    expect(moduleProgress(testCourse.modules[0]!, partial)).toEqual({ completed: 1, total: 2 });
    expect(isModuleComplete(testCourse.modules[0]!, partial)).toBe(false);
    expect(isModuleUnlocked(testCourse, "module-2", partial)).toBe(false);

    const complete = { ...partial, completedLessonIds: ["lesson-1-a", "lesson-1-b"] };
    expect(isModuleComplete(testCourse.modules[0]!, complete)).toBe(true);
    expect(isModuleUnlocked(testCourse, "module-2", complete)).toBe(true);
    expect(isModuleUnlocked(testCourse, "module-3", complete)).toBe(false);
  });

  it("preserves completion on replay and records one activity per date", () => {
    const first = completeLesson(EMPTY_PROGRESS, "lesson-1-a", "2026-11-07");
    const replay = completeLesson(first, "lesson-1-a", "2026-11-07");
    expect(replay.completedLessonIds).toEqual(["lesson-1-a"]);
    expect(replay.activityDates).toEqual(["2026-11-07"]);
  });

  it("can complete reading without recording practice activity", () => {
    const read = completeLesson(EMPTY_PROGRESS, "article-1", "2026-11-07", false);
    expect(read.completedLessonIds).toEqual(["article-1"]);
    expect(read.activityDates).toEqual([]);
  });

  it("uses the article as a practice gate and still unlocks modules sequentially", () => {
    const firstModule = course.modules[0]!;
    const article = firstModule.lessons[0]!;
    const firstPractice = firstModule.lessons[1]!;
    expect(isLessonAccessible(firstModule, firstPractice, EMPTY_PROGRESS)).toBe(false);

    const afterReading = { ...EMPTY_PROGRESS, completedLessonIds: [article.id] };
    expect(isLessonAccessible(firstModule, firstPractice, afterReading)).toBe(true);
    expect(isModuleUnlocked(course, course.modules[1]!.id, afterReading)).toBe(false);

    const moduleComplete = { ...EMPTY_PROGRESS, completedLessonIds: firstModule.lessons.map((lesson) => lesson.id) };
    expect(isModuleComplete(firstModule, moduleComplete)).toBe(true);
    expect(isModuleUnlocked(course, course.modules[1]!.id, moduleComplete)).toBe(true);
  });
});

describe("safe progress storage", () => {
  it("round-trips an active lesson position for refresh and resume", () => {
    const memory = new Map<string, string>();
    const storage: StorageLike = {
      getItem: (key) => memory.get(key) ?? null,
      setItem: (key, value) => { memory.set(key, value); },
    };
    const progress = {
      ...EMPTY_PROGRESS,
      activeLesson: { lessonId: "lesson-1-a", nodeId: "start-1-a", visibleMessageCount: 1, reviewedFeedbackIds: ["feedback"] },
    };
    expect(saveProgress(storage, progress)).toBe(true);
    expect(loadProgress(storage)).toEqual(progress);
  });

  it("returns empty progress for corrupt or unknown saved data", () => {
    const storage: StorageLike = {
      getItem: () => "{not-json",
      setItem: () => undefined,
    };
    expect(loadProgress(storage)).toEqual(EMPTY_PROGRESS);
    const wrongVersion: StorageLike = {
      getItem: () => JSON.stringify({ version: 99, completedLessonIds: [] }),
      setItem: () => undefined,
    };
    expect(loadProgress(wrongVersion)).toEqual(EMPTY_PROGRESS);
  });

  it("continues safely when browser storage is unavailable", () => {
    const broken: StorageLike = {
      getItem: () => { throw new Error("blocked"); },
      setItem: () => { throw new Error("blocked"); },
    };
    expect(loadProgress(broken)).toEqual(EMPTY_PROGRESS);
    expect(saveProgress(broken, EMPTY_PROGRESS)).toBe(false);
    expect(saveProgress(undefined, EMPTY_PROGRESS)).toBe(false);
    expect(STORAGE_KEY).toContain("v1");
  });
});
