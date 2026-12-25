export type StableId = string;

export interface SourceReference {
  id: StableId;
  publisher: string;
  title: string;
  url: string;
  scope: string;
  accessed_on: string;
}

export type QuestionType = "build" | "choice" | "flags" | "label" | "match" | "sort" | "swipe" | "trail";
export type AnswerMode = "single_selection" | "multiple_selection" | "category_assignment" | "ordered_selection";

export interface PracticeQuestion {
  id: StableId;
  type: QuestionType;
  prompt: string;
  scenario: string | null;
  options: readonly string[];
  correct_answer_indices: readonly number[];
  correct_answers: readonly string[];
  explanation: string;
  source_ids: readonly StableId[];
  answer_mode: AnswerMode;
  categories?: readonly string[];
  ordered?: boolean;
  assembled_answer?: string;
}

export interface ArticleContent {
  moduleNumber: number;
  moduleTitle: string;
  title: string;
  paragraphs: readonly string[];
  estimatedMinutes: number;
  sources: readonly SourceReference[];
}

export interface Feedback {
  id: StableId;
  message: string;
  required: boolean;
}

export interface ConversationChoice {
  id: StableId;
  label: string;
  nextNodeId: StableId;
  feedback: Feedback;
  retry?: boolean;
}

export interface ConversationNode {
  id: StableId;
  messages: readonly string[];
  choices?: readonly ConversationChoice[];
  completion?: true;
}

export interface Lesson {
  id: StableId;
  title: string;
  summary: string;
  required: boolean;
  status: "ready" | "placeholder";
  kind: "article" | "practice" | "conversation";
  article?: ArticleContent;
  questions?: readonly PracticeQuestion[];
  startNodeId?: StableId;
  nodes?: readonly ConversationNode[];
}

export interface CourseModule {
  id: StableId;
  title: string;
  summary: string;
  lessons: readonly Lesson[];
}

export interface Course {
  id: StableId;
  title: string;
  modules: readonly CourseModule[];
  sources: readonly SourceReference[];
  contentVersion: string;
}

export interface ActiveLessonPosition {
  lessonId: StableId;
  nodeId: StableId;
  visibleMessageCount: number;
  reviewedFeedbackIds: readonly StableId[];
}

export interface LearningProgress {
  version: 1;
  completedLessonIds: readonly StableId[];
  activityDates: readonly string[];
  activeLesson: ActiveLessonPosition | null;
}
