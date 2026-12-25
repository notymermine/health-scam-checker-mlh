import type { Course, CourseModule, LearningProgress, Lesson } from "./types";

export const STORAGE_KEY = "health-scam-checker.learning-progress.v1";
export const EMPTY_PROGRESS: LearningProgress = {
  version: 1,
  completedLessonIds: [],
  activityDates: [],
  activeLesson: null,
};

export function isLessonCompletable(lesson: Lesson): boolean {
  if (lesson.status !== "ready") return false;
  if (lesson.kind === "article") return Boolean(lesson.article?.paragraphs.length);
  if (lesson.kind === "practice") return Boolean(lesson.questions?.length);
  return Boolean(lesson.startNodeId && lesson.nodes?.length);
}

export function isLessonAccessible(module: CourseModule, lesson: Lesson, progress: LearningProgress): boolean {
  if (!isLessonCompletable(lesson)) return false;
  if (lesson.kind === "article") return true;
  const article = module.lessons.find((candidate) => candidate.kind === "article");
  return !article || progress.completedLessonIds.includes(article.id);
}

export function isModuleComplete(module: CourseModule, progress: LearningProgress): boolean {
  const required = module.lessons.filter((lesson) => lesson.required);
  return required.length > 0 && required.every((lesson) => isLessonCompletable(lesson) && progress.completedLessonIds.includes(lesson.id));
}

export function isModuleUnlocked(course: Course, moduleId: string, progress: LearningProgress): boolean {
  const index = course.modules.findIndex((module) => module.id === moduleId);
  if (index < 0) return false;
  if (index === 0) return true;
  const previous = course.modules[index - 1];
  return previous ? isModuleComplete(previous, progress) : false;
}

export function moduleProgress(module: CourseModule, progress: LearningProgress): { completed: number; total: number } {
  return {
    completed: module.lessons.filter((lesson) => progress.completedLessonIds.includes(lesson.id) && isLessonCompletable(lesson)).length,
    total: module.lessons.length,
  };
}

export function nextLesson(course: Course, progress: LearningProgress): Lesson | undefined {
  if (progress.activeLesson) {
    for (const module of course.modules) {
      const active = module.lessons.find((lesson) => lesson.id === progress.activeLesson?.lessonId);
      if (active && isModuleUnlocked(course, module.id, progress) && isLessonAccessible(module, active, progress)) return active;
    }
  }
  for (const module of course.modules) {
    if (!isModuleUnlocked(course, module.id, progress)) continue;
    const lesson = module.lessons.find((candidate) => isLessonAccessible(module, candidate, progress) && !progress.completedLessonIds.includes(candidate.id));
    if (lesson) return lesson;
  }
  return course.modules.flatMap((module) => module.lessons).find((lesson) => isLessonCompletable(lesson));
}

export function completeLesson(progress: LearningProgress, lessonId: string, activityDate: string, countsAsPractice = true): LearningProgress {
  return {
    version: 1,
    completedLessonIds: [...new Set([...progress.completedLessonIds, lessonId])],
    activityDates: countsAsPractice ? [...new Set([...progress.activityDates, activityDate])].sort() : progress.activityDates,
    activeLesson: null,
  };
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function isDate(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

export function loadProgress(storage: StorageLike | undefined): LearningProgress {
  if (!storage) return EMPTY_PROGRESS;
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return EMPTY_PROGRESS;
    const data: unknown = JSON.parse(raw);
    if (!data || typeof data !== "object" || (data as { version?: unknown }).version !== 1) return EMPTY_PROGRESS;
    const candidate = data as Partial<LearningProgress>;
    if (!Array.isArray(candidate.completedLessonIds) || !candidate.completedLessonIds.every((id) => typeof id === "string")) return EMPTY_PROGRESS;
    if (!Array.isArray(candidate.activityDates) || !candidate.activityDates.every(isDate)) return EMPTY_PROGRESS;
    const active = candidate.activeLesson;
    if (active !== null && active !== undefined && (
      typeof active !== "object" || typeof active.lessonId !== "string" || typeof active.nodeId !== "string" ||
      !Number.isInteger(active.visibleMessageCount) || active.visibleMessageCount < 1 ||
      !Array.isArray(active.reviewedFeedbackIds) || !active.reviewedFeedbackIds.every((id) => typeof id === "string")
    )) return EMPTY_PROGRESS;
    return {
      version: 1,
      completedLessonIds: [...new Set(candidate.completedLessonIds)],
      activityDates: [...new Set(candidate.activityDates)].sort(),
      activeLesson: active ?? null,
    };
  } catch {
    return EMPTY_PROGRESS;
  }
}

export function saveProgress(storage: StorageLike | undefined, progress: LearningProgress): boolean {
  try {
    if (!storage) return false;
    storage.setItem(STORAGE_KEY, JSON.stringify(progress));
    return true;
  } catch {
    return false;
  }
}
