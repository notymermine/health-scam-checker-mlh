import { useEffect, useMemo, useState } from "react";
import { course } from "./content/course";
import { validateCourse } from "./content/validate";
import {
  EMPTY_PROGRESS,
  completeLesson,
  isLessonCompletable,
  isLessonAccessible,
  isModuleComplete,
  isModuleUnlocked,
  loadProgress,
  moduleProgress,
  nextLesson,
  saveProgress,
  type StorageLike,
} from "./progress";
import { isQuestionCorrect } from "./questions";
import { deriveStreak, localDateKey } from "./streak";
import type { CourseModule, LearningProgress, Lesson, PracticeQuestion } from "./types";
import { SocialPanel } from "./account/SocialPanel";
import { useAccount } from "./account/useAccount";

const BASE = "/learning";

function browserStorage(): StorageLike | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

function routePath(): string {
  const path = window.location.pathname;
  return path.startsWith(BASE) ? path.slice(BASE.length) || "/" : path;
}

function useRoute() {
  const [path, setPath] = useState(routePath);
  useEffect(() => {
    const onPopState = () => setPath(routePath());
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);
  const navigate = (next: string, replace = false) => {
    const url = `${BASE}${next === "/" ? "/" : next}`;
    window.history[replace ? "replaceState" : "pushState"]({}, "", url);
    setPath(routePath());
    window.scrollTo({ top: 0, behavior: "auto" });
  };
  return { path, navigate };
}

function findLesson(lessonId: string): { lesson: Lesson; module: CourseModule } | undefined {
  for (const module of course.modules) {
    const lesson = module.lessons.find((candidate) => candidate.id === lessonId);
    if (lesson) return { lesson, module };
  }
  return undefined;
}

function AppIcon({ name }: { name: "shield" | "scan" | "learn" | "library" | "friends" | "account" | "book" | "practice" | "check" | "lock" }) {
  const paths = {
    shield: <><path d="M12 3 5 6v5c0 4.8 2.8 8 7 10 4.2-2 7-5.2 7-10V6l-7-3Z" /><path d="m9 12 2 2 4-4" /></>,
    scan: <><path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3" /><path d="M8 12h8" /></>,
    learn: <><path d="M5 4.5h9a3 3 0 0 1 3 3V20H8a3 3 0 0 1-3-3V4.5Z" /><path d="M8 4.5v12h9M8 8h6M8 11h6" /></>,
    library: <><path d="M5 4h4v16H5zM10 4h4v16h-4zM15 5l4-1 2 15-4 1z" /></>,
    friends: <><circle cx="9" cy="8" r="3" /><circle cx="17" cy="9" r="2.5" /><path d="M3.5 20a5.5 5.5 0 0 1 11 0M14 15a4.5 4.5 0 0 1 6.5 4" /></>,
    account: <><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>,
    book: <><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H11v16H6.5A2.5 2.5 0 0 0 4 21.5v-16ZM20 5.5A2.5 2.5 0 0 0 17.5 3H13v16h4.5a2.5 2.5 0 0 1 2.5 2.5v-16Z" /></>,
    practice: <><path d="m12 3 2.4 5 5.6.8-4 3.9.9 5.5-4.9-2.6-4.9 2.6.9-5.5-4-3.9 5.6-.8L12 3Z" /></>,
    check: <path d="m5 12 4 4L19 6" />,
    lock: <><rect x="5" y="10" width="14" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></>,
  };
  return <svg className="app-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}

interface AppHeaderProps {
  navigate: (path: string) => void;
  onUnavailable: (feature: string) => void;
  onFriends: () => void;
  onAccount: () => void;
  accountConfigured: boolean;
  accountLabel: string;
}

function AppHeader({ navigate, onUnavailable, onFriends, onAccount, accountConfigured, accountLabel }: AppHeaderProps) {
  return (
    <header className="site-header">
      <button className="brand-button" onClick={() => navigate("/")}>
        <span className="brand-mark"><AppIcon name="shield" /></span>
        <span><strong>VeriHealth</strong><small>Check health claims with confidence</small></span>
      </button>
      <nav className="primary-nav" aria-label="Primary navigation">
        <button onClick={() => onUnavailable("Scan")} aria-label="Scan — setup required"><AppIcon name="scan" /><span className="nav-copy"><span>Scan</span><small>Setup required</small></span></button>
        <button className="is-active" aria-current="page" onClick={() => navigate("/")}><AppIcon name="learn" /><span>Learn</span></button>
        <button onClick={() => onUnavailable("Library")} aria-label="Library — setup required"><AppIcon name="library" /><span className="nav-copy"><span>Library</span><small>Setup required</small></span></button>
      </nav>
      <div className="account-actions">
        <button onClick={onFriends} aria-label={accountConfigured ? "Friends" : "Friends — Supabase setup required"}><AppIcon name="friends" /><span className="action-copy">Friends{accountConfigured ? null : <small>Setup</small>}</span></button>
        <button className="account-button" onClick={onAccount} aria-label={accountConfigured ? `Account — ${accountLabel}` : "Guest account — Supabase setup required"}><AppIcon name="account" /><span className="action-copy">{accountLabel}{accountConfigured ? null : <small>Setup</small>}</span></button>
      </div>
    </header>
  );
}

function StateBadge({ state }: { state: "Locked" | "Available" | "In progress" | "Completed" | "Draft" }) {
  const symbol = { Locked: "🔒", Available: "○", "In progress": "◐", Completed: "✓", Draft: "◇" }[state];
  return <span className={`badge badge-${state.toLowerCase().replace(" ", "-")}`}><span aria-hidden="true">{symbol}</span> {state}</span>;
}

function Home({ progress, navigate }: { progress: LearningProgress; navigate: (path: string) => void }) {
  const streak = deriveStreak(progress.activityDates);
  const next = nextLesson(course, progress);
  const nextLocation = next ? findLesson(next.id) : undefined;
  const [selectedId, setSelectedId] = useState(next?.id ?? course.modules[0]?.lessons[0]?.id ?? "");
  const selectedLocation = findLesson(selectedId);

  const nodeState = (module: CourseModule, lesson: Lesson): "Completed" | "Current" | "Available" | "Locked" => {
    if (progress.completedLessonIds.includes(lesson.id)) return "Completed";
    if (!isModuleUnlocked(course, module.id, progress) || !isLessonAccessible(module, lesson, progress)) return "Locked";
    if (next?.id === lesson.id) return "Current";
    return "Available";
  };

  const selectedState = selectedLocation ? nodeState(selectedLocation.module, selectedLocation.lesson) : "Locked";
  const selectedLockedReason = selectedLocation && selectedState === "Locked"
    ? !isModuleUnlocked(course, selectedLocation.module.id, progress)
      ? `Complete every required lesson in the previous module to unlock ${selectedLocation.module.title}.`
      : `Finish “${selectedLocation.module.lessons.find((lesson) => lesson.kind === "article")?.title}” to unlock this practice.`
    : "";

  return (
    <main id="main" className="page-shell learning-home">
      <section className="learning-summary" aria-labelledby="learning-title">
        <div>
          <p className="eyebrow">VeriHealth Academy</p>
          <h1 id="learning-title">Your learning path</h1>
          <p>Build confidence one short reading and practice at a time.</p>
        </div>
        <div className="summary-actions">
          <div className="streak-pill" aria-label={`${streak.count} day practice streak`}><span aria-hidden="true">✦</span><strong>{streak.count}</strong><span>{streak.count === 1 ? "day streak" : "day streak"}</span></div>
          <button className="button button-primary continue-button" disabled={!next} onClick={() => next && navigate(`/lessons/${next.id}`)}>
            {progress.activeLesson ? "Resume Learning" : "Continue Learning"}<span aria-hidden="true">→</span>
          </button>
          {next && nextLocation ? <p>Next: {next.title}</p> : null}
        </div>
      </section>

      <section className="practice-status" aria-labelledby="streak-title">
        <div className="status-icon"><AppIcon name={streak.practicedToday ? "check" : "practice"} /></div>
        <div><h2 id="streak-title">{streak.practicedToday ? "Today’s practice is complete" : "A little practice goes a long way"}</h2><p>{streak.practicedToday ? "Come back tomorrow to continue your streak." : "Reading is always worthwhile; only completed practices count toward your streak."}</p></div>
      </section>

      {selectedLocation ? (
        <section className={`roadmap-selection state-${selectedState.toLowerCase()}`} aria-live="polite" aria-label="Selected lesson">
          <div className="selection-icon"><AppIcon name={selectedLocation.lesson.kind === "article" ? "book" : selectedState === "Completed" ? "check" : selectedState === "Locked" ? "lock" : "practice"} /></div>
          <div><span className="node-state-label">{selectedState}</span><h2>{selectedLocation.lesson.title}</h2><p>{selectedState === "Locked" ? selectedLockedReason : selectedLocation.lesson.summary}</p></div>
          {selectedState !== "Locked" ? <button className="button button-primary" onClick={() => navigate(`/lessons/${selectedLocation.lesson.id}`)}>{selectedState === "Completed" ? "Review" : selectedLocation.lesson.kind === "article" ? "Read" : "Start"}</button> : <span className="locked-action"><AppIcon name="lock" /> Locked</span>}
        </section>
      ) : null}

      <section className="roadmap" aria-labelledby="modules-title">
        <div className="roadmap-heading"><p className="eyebrow">Learning roadmap</p><h2 id="modules-title">Five modules, one clear path</h2><p>Select any available lesson to see details.</p></div>
        <ol className="roadmap-modules">
          {course.modules.map((module, moduleIndex) => {
            const counts = moduleProgress(module, progress);
            const unlocked = isModuleUnlocked(course, module.id, progress);
            return (
              <li className={`roadmap-module ${!unlocked ? "is-locked" : ""}`} key={module.id}>
                <header className="roadmap-module-heading">
                  <span>Module {moduleIndex + 1}</span>
                  <div><h3>{module.title}</h3><p>{counts.completed} of {counts.total} lessons complete</p></div>
                  <button className="text-button" disabled={!unlocked} onClick={() => navigate(`/modules/${module.id}`)}>View list</button>
                </header>
                <ol className="roadmap-nodes">
                  {module.lessons.map((lesson, lessonIndex) => {
                    const state = nodeState(module, lesson);
                    const selected = selectedId === lesson.id;
                    const icon = lesson.kind === "article" ? "book" : state === "Completed" ? "check" : state === "Locked" ? "lock" : "practice";
                    return (
                      <li className={`roadmap-node shift-${lessonIndex % 3} state-${state.toLowerCase()} ${selected ? "is-selected" : ""}`} key={lesson.id}>
                        <button aria-label={`${lesson.title} — ${state}`} aria-pressed={selected} onClick={() => setSelectedId(lesson.id)}>
                          <span className="node-orb"><AppIcon name={icon} /></span>
                          <span className="node-copy"><strong>{lesson.kind === "article" ? "Read" : `Practice ${lessonIndex}`}</strong><small>{lesson.title}</small><em>{state}</em></span>
                        </button>
                      </li>
                    );
                  })}
                </ol>
              </li>
            );
          })}
        </ol>
      </section>
      <p className="privacy-note">Progress is saved only on this device and browser. Clearing browser data may remove it.</p>
    </main>
  );
}

function ModulePage({ module, progress, navigate }: { module: CourseModule; progress: LearningProgress; navigate: (path: string) => void }) {
  const unlocked = isModuleUnlocked(course, module.id, progress);
  const moduleIndex = course.modules.findIndex((candidate) => candidate.id === module.id);
  if (!unlocked) {
    const previous = course.modules[moduleIndex - 1];
    return (
      <main id="main" className="page-shell narrow-page">
        <button className="text-button" onClick={() => navigate("/")}>← Back to learning home</button>
        <section className="locked-panel">
          <div className="large-icon" aria-hidden="true">🔒</div>
          <p className="eyebrow">Module locked</p>
          <h1>{module.title}</h1>
          <p>Complete every required lesson in {previous?.title ?? "the previous module"} to unlock this module. Missing a practice day never changes access.</p>
          <button className="button button-primary" onClick={() => navigate("/")}>Return to learning home</button>
        </section>
      </main>
    );
  }

  return (
    <main id="main" className="page-shell narrow-page">
      <button className="text-button" onClick={() => navigate("/")}>← Back to learning home</button>
      <header className="module-header">
        <p className="eyebrow">Module {moduleIndex + 1} of {course.modules.length}</p>
        <h1>{module.title}</h1>
        <p>{module.summary}</p>
      </header>
      <h2>Lessons</h2>
      <ol className="lesson-list">
        {module.lessons.map((lesson, index) => {
          const complete = progress.completedLessonIds.includes(lesson.id);
          const active = progress.activeLesson?.lessonId === lesson.id;
          const ready = isLessonCompletable(lesson);
          const accessible = isLessonAccessible(module, lesson, progress);
          return (
            <li key={lesson.id} className="lesson-card">
              <span className="lesson-index" aria-hidden="true">{index + 1}</span>
              <div>
                <StateBadge state={!ready ? "Draft" : complete ? "Completed" : !accessible ? "Locked" : active ? "In progress" : "Available"} />
                <h3>{lesson.title}</h3>
                <p>{lesson.summary}</p>
                {!ready ? <p className="draft-note">This placeholder cannot be completed and does not unlock another module.</p> : null}
                {ready && !accessible ? <p className="draft-note">Finish the introduction article to unlock this practice.</p> : null}
              </div>
              <button className="button button-secondary" disabled={!ready || !accessible} onClick={() => navigate(`/lessons/${lesson.id}`)}>
                {!ready ? "Not available" : !accessible ? "Locked" : complete ? lesson.kind === "article" ? "Reread" : "Replay" : active ? "Resume" : lesson.kind === "article" ? "Read" : "Start"}
              </button>
            </li>
          );
        })}
      </ol>
    </main>
  );
}

interface LearningPageProps {
  lesson: Lesson;
  module: CourseModule;
  progress: LearningProgress;
  setProgress: (progress: LearningProgress) => void;
  navigate: (path: string) => void;
}

function newlyUnlockedModule(before: LearningProgress, after: LearningProgress): CourseModule | undefined {
  const beforeUnlocked = new Set(course.modules.filter((candidate) => isModuleUnlocked(course, candidate.id, before)).map((candidate) => candidate.id));
  return course.modules.find((candidate) => !beforeUnlocked.has(candidate.id) && isModuleUnlocked(course, candidate.id, after));
}

function ArticlePage({ lesson, module, progress, setProgress, navigate }: LearningPageProps) {
  const article = lesson.article!;

  useEffect(() => {
    setProgress({
      ...progress,
      activeLesson: { lessonId: lesson.id, nodeId: lesson.id, visibleMessageCount: 1, reviewedFeedbackIds: [] },
    });
    // Save the reading position without creating practice activity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lesson.id]);

  const finishReading = () => {
    const updated = completeLesson(progress, lesson.id, localDateKey(new Date()), false);
    setProgress(updated);
    navigate(`/completed/${lesson.id}`);
  };

  return (
    <main id="main" className="article-page">
      <nav className="lesson-controls" aria-label="Article controls">
        <button className="text-button" onClick={() => navigate(`/modules/${module.id}`)}>← Back</button>
        <span>{module.title}</span>
        <button className="text-button" onClick={() => navigate("/")}>Exit</button>
      </nav>
      <article className="article-content">
        <p className="eyebrow">Module introduction</p>
        <h1>{article.title}</h1>
        <p className="reading-time">About {article.estimatedMinutes} min read · No timer</p>
        <div className="article-body">
          {article.paragraphs.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
        </div>
        {article.sources.length ? (
          <section className="article-sources" aria-labelledby="article-sources-title">
            <h2 id="article-sources-title">Sources</h2>
            <ul>{article.sources.map((source) => <li key={source.id}><a href={source.url} target="_blank" rel="noreferrer">{source.title} — {source.publisher}</a></li>)}</ul>
          </section>
        ) : null}
        <div className="article-finish">
          <p>Finishing this reading unlocks all practices in this module. It does not affect your practice streak.</p>
          <button className="button button-primary button-wide" onClick={finishReading}>I’ve finished reading <span aria-hidden="true">→</span></button>
        </div>
      </article>
    </main>
  );
}

function QuestionResponse({ question, answer, setAnswer }: { question: PracticeQuestion; answer: number[]; setAnswer: (answer: number[]) => void }) {
  if (question.answer_mode === "category_assignment") {
    return (
      <div className="category-question">
        {question.options.map((option, optionIndex) => (
          <fieldset className="category-row" key={optionIndex}>
            <legend>{option}</legend>
            <div>
              {question.categories!.map((category, categoryIndex) => (
                <button
                  type="button"
                  className={`category-button ${answer[optionIndex] === categoryIndex ? "is-selected" : ""}`}
                  aria-pressed={answer[optionIndex] === categoryIndex}
                  key={categoryIndex}
                  onClick={() => {
                    const next = Array.from({ length: question.options.length }, (_, index) => answer[index] ?? -1);
                    next[optionIndex] = categoryIndex;
                    setAnswer(next);
                  }}
                >{category}</button>
              ))}
            </div>
          </fieldset>
        ))}
      </div>
    );
  }

  if (question.answer_mode === "ordered_selection") {
    return (
      <div>
        <div className="ordered-answer" aria-live="polite">
          <strong>Your order</strong>
          {answer.length ? <ol>{answer.map((index) => <li key={index}>{question.options[index]}</li>)}</ol> : <p>No items selected yet.</p>}
          <button className="text-button" disabled={!answer.length} onClick={() => setAnswer(answer.slice(0, -1))}>Undo last</button>
        </div>
        <div className="choice-list">
          {question.options.map((option, index) => (
            <button className="choice-button" disabled={answer.includes(index)} key={index} onClick={() => setAnswer([...answer, index])}>
              {option}<span aria-hidden="true">+</span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  const multiple = question.answer_mode === "multiple_selection";
  return (
    <div className="choice-list">
      {question.options.map((option, index) => {
        const selected = answer.includes(index);
        return (
          <button
            className={`choice-button ${selected ? "is-selected" : ""}`}
            aria-pressed={selected}
            key={index}
            onClick={() => setAnswer(multiple ? selected ? answer.filter((value) => value !== index) : [...answer, index] : [index])}
          >
            <span>{option}</span><span aria-hidden="true">{selected ? "✓" : "○"}</span>
          </button>
        );
      })}
    </div>
  );
}

function PracticePage({ lesson, module, progress, setProgress, navigate }: LearningPageProps) {
  const questions = lesson.questions!;
  const saved = progress.activeLesson?.lessonId === lesson.id ? progress.activeLesson : null;
  const savedIndex = Math.max(0, questions.findIndex((question) => question.id === saved?.nodeId));
  const [questionIndex, setQuestionIndex] = useState(savedIndex);
  const [reviewed, setReviewed] = useState<string[]>([...(saved?.reviewedFeedbackIds ?? [])]);
  const [answer, setAnswer] = useState<number[]>(() => questions[savedIndex]!.answer_mode === "category_assignment" ? Array(questions[savedIndex]!.options.length).fill(-1) : []);
  const [result, setResult] = useState<boolean | null>(null);
  const question = questions[questionIndex]!;
  const categoryComplete = question.answer_mode !== "category_assignment" || (answer.length === question.options.length && answer.every((value) => value >= 0));
  const canSubmit = answer.length > 0 && categoryComplete;

  useEffect(() => {
    setProgress({
      ...progress,
      activeLesson: { lessonId: lesson.id, nodeId: question.id, visibleMessageCount: questionIndex + 1, reviewedFeedbackIds: reviewed },
    });
    // Save progress after each acknowledged question.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lesson.id, question.id, questionIndex, reviewed.join("|")]);

  const resetResponse = () => {
    setAnswer(question.answer_mode === "category_assignment" ? Array(question.options.length).fill(-1) : []);
    setResult(null);
  };

  useEffect(() => {
    resetResponse();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [question.id]);

  const submit = () => setResult(isQuestionCorrect(question, answer));

  const finishPractice = (nextReviewed: string[]) => {
    const before = { ...progress, activeLesson: { lessonId: lesson.id, nodeId: question.id, visibleMessageCount: questions.length, reviewedFeedbackIds: nextReviewed } };
    const updated = completeLesson(before, lesson.id, localDateKey(new Date()), true);
    setProgress(updated);
    const unlocked = newlyUnlockedModule(progress, updated);
    navigate(`/completed/${lesson.id}${unlocked ? `?unlocked=${encodeURIComponent(unlocked.id)}` : ""}`);
  };

  const continueAfterFeedback = () => {
    if (!result) {
      resetResponse();
      return;
    }
    const nextReviewed = [...new Set([...reviewed, question.id])];
    setReviewed(nextReviewed);
    if (questionIndex === questions.length - 1) {
      finishPractice(nextReviewed);
      return;
    }
    setQuestionIndex((index) => index + 1);
  };

  const goBack = () => {
    if (result !== null) {
      resetResponse();
      return;
    }
    if (questionIndex === 0) navigate(`/modules/${module.id}`);
    else setQuestionIndex((index) => index - 1);
  };

  const restart = () => {
    setQuestionIndex(0);
    setReviewed([]);
    setAnswer([]);
    setResult(null);
  };

  const sources = question.source_ids.map((id) => course.sources.find((source) => source.id === id)).filter((source) => source !== undefined);

  return (
    <main id="main" className="lesson-page">
      <nav className="lesson-controls" aria-label="Practice controls">
        <button className="text-button" onClick={goBack}>← Back</button>
        <span>{lesson.title}</span>
        <div><button className="text-button" onClick={() => navigate(`/modules/${module.id}`)}>Exit</button><button className="text-button" onClick={restart}>Restart</button></div>
      </nav>
      <div className="lesson-progress" role="progressbar" aria-label="Practice progress" aria-valuemin={1} aria-valuemax={questions.length} aria-valuenow={questionIndex + 1}>
        <span style={{ width: `${((questionIndex + 1) / questions.length) * 100}%` }} />
      </div>
      <section className="conversation" aria-labelledby="practice-title">
        <p className="eyebrow">Question {questionIndex + 1} of {questions.length}</p>
        <h1 id="practice-title">{question.prompt}</h1>
        {question.scenario ? <div className="scenario">{question.scenario}</div> : null}

        {result === null ? (
          <>
            <QuestionResponse question={question} answer={answer} setAnswer={setAnswer} />
            <button className="button button-primary submit-answer" disabled={!canSubmit} onClick={submit}>Check answer</button>
          </>
        ) : (
          <div className={`feedback-panel ${result ? "is-correct" : "is-retry"}`} role="status">
            <p className="feedback-label">{result ? "Answer reviewed" : "Let’s try that again"}</p>
            <p>{question.explanation}</p>
            {sources.length ? <div className="feedback-sources"><strong>Sources</strong><ul>{sources.map((source) => <li key={source.id}><a href={source.url} target="_blank" rel="noreferrer">{source.title} — {source.publisher}</a></li>)}</ul></div> : null}
            <button className="button button-primary" onClick={continueAfterFeedback}>{result ? questionIndex === questions.length - 1 ? "Finish lesson" : "Continue" : "Try again"}</button>
          </div>
        )}
      </section>
    </main>
  );
}

interface LessonPageProps {
  lesson: Lesson;
  module: CourseModule;
  progress: LearningProgress;
  setProgress: (progress: LearningProgress) => void;
  navigate: (path: string) => void;
}

function LessonPage({ lesson, module, progress, setProgress, navigate }: LessonPageProps) {
  const nodes = lesson.nodes ?? [];
  const saved = progress.activeLesson?.lessonId === lesson.id ? progress.activeLesson : null;
  const initialNode = nodes.some((node) => node.id === saved?.nodeId) ? saved!.nodeId : lesson.startNodeId!;
  const [nodeId, setNodeId] = useState(initialNode);
  const [visibleCount, setVisibleCount] = useState(saved?.visibleMessageCount ?? 1);
  const [reviewed, setReviewed] = useState<string[]>([...(saved?.reviewedFeedbackIds ?? [])]);
  const [pendingChoiceId, setPendingChoiceId] = useState<string | null>(null);
  const [history, setHistory] = useState<string[]>([]);
  const node = nodes.find((candidate) => candidate.id === nodeId)!;
  const pendingChoice = node.choices?.find((choice) => choice.id === pendingChoiceId);
  const messagesComplete = visibleCount >= node.messages.length;

  useEffect(() => {
    setProgress({ ...progress, activeLesson: { lessonId: lesson.id, nodeId, visibleMessageCount: visibleCount, reviewedFeedbackIds: reviewed } });
    // State is intentionally persisted on each meaningful lesson step.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lesson.id, nodeId, visibleCount, reviewed.join("|")]);

  const continueFromFeedback = () => {
    if (!pendingChoice) return;
    const nextReviewed = pendingChoice.feedback.required ? [...new Set([...reviewed, pendingChoice.feedback.id])] : reviewed;
    setReviewed(nextReviewed);
    if (pendingChoice.retry) {
      setPendingChoiceId(null);
      return;
    }
    setHistory((current) => [...current, nodeId]);
    setNodeId(pendingChoice.nextNodeId);
    setVisibleCount(1);
    setPendingChoiceId(null);
  };

  const goBack = () => {
    const previous = history.at(-1);
    if (!previous) {
      navigate(`/modules/${module.id}`);
      return;
    }
    setHistory((current) => current.slice(0, -1));
    setNodeId(previous);
    setVisibleCount(1);
    setPendingChoiceId(null);
  };

  const restart = () => {
    setNodeId(lesson.startNodeId!);
    setVisibleCount(1);
    setReviewed([]);
    setPendingChoiceId(null);
    setHistory([]);
  };

  const finish = () => {
    if (!node.completion || pendingChoice) return;
    const beforeUnlocked = new Set(course.modules.filter((candidate) => isModuleUnlocked(course, candidate.id, progress)).map((candidate) => candidate.id));
    const updated = completeLesson(progress, lesson.id, localDateKey(new Date()));
    setProgress(updated);
    const newlyUnlocked = course.modules.find((candidate) => !beforeUnlocked.has(candidate.id) && isModuleUnlocked(course, candidate.id, updated));
    navigate(`/completed/${lesson.id}${newlyUnlocked ? `?unlocked=${encodeURIComponent(newlyUnlocked.id)}` : ""}`);
  };

  return (
    <main id="main" className="lesson-page">
      <nav className="lesson-controls" aria-label="Lesson controls">
        <button className="text-button" onClick={goBack}>← Back</button>
        <span>{module.title}</span>
        <div><button className="text-button" onClick={() => navigate(`/modules/${module.id}`)}>Exit</button><button className="text-button" onClick={restart}>Restart</button></div>
      </nav>
      <div className="lesson-progress" aria-label="Conversation progress"><span /></div>
      <section className="conversation" aria-labelledby="lesson-title">
        <p className="eyebrow">Conversation lesson</p>
        <h1 id="lesson-title">{lesson.title}</h1>
        <div className="message-stack" aria-live="polite">
          {node.messages.slice(0, visibleCount).map((message, index) => <div className="message" key={`${node.id}-${index}`}>{message}</div>)}
        </div>

        {!messagesComplete ? (
          <button className="button button-primary" onClick={() => setVisibleCount((count) => count + 1)}>Continue</button>
        ) : pendingChoice ? (
          <div className="feedback-panel" role="status">
            <p className="feedback-label">Feedback</p>
            <p>{pendingChoice.feedback.message}</p>
            <button className="button button-primary" onClick={continueFromFeedback}>{pendingChoice.retry ? "Try again" : "Continue"}</button>
          </div>
        ) : node.completion ? (
          <div className="completion-action">
            <p>You have reached the end and reviewed the required feedback on this path.</p>
            <button className="button button-primary button-wide" onClick={finish}>Complete lesson</button>
          </div>
        ) : (
          <fieldset className="choice-list">
            <legend>Choose a response</legend>
            {node.choices?.map((choice) => <button key={choice.id} className="choice-button" onClick={() => setPendingChoiceId(choice.id)}>{choice.label}<span aria-hidden="true">→</span></button>)}
          </fieldset>
        )}
      </section>
    </main>
  );
}

function CompletionPage({ lesson, progress, navigate }: { lesson: Lesson; progress: LearningProgress; navigate: (path: string) => void }) {
  const params = new URLSearchParams(window.location.search);
  const unlocked = course.modules.find((module) => module.id === params.get("unlocked"));
  const next = nextLesson(course, { ...progress, activeLesson: null });
  const actualNext = next?.id === lesson.id ? undefined : next;
  const location = findLesson(lesson.id)!;
  const counts = moduleProgress(location.module, progress);
  return (
    <main id="main" className="page-shell narrow-page">
      <section className="finish-card">
        <div className="finish-check" aria-hidden="true">✓</div>
        <p className="eyebrow">{lesson.kind === "article" ? "Reading complete" : "Lesson complete"}</p>
        <h1>{lesson.title}</h1>
        <p>{counts.completed} of {counts.total} lessons completed in {location.module.title}.</p>
        {lesson.kind === "article" ? <div className="unlock-notice"><strong>Practices unlocked</strong><span>You can now choose any practice in this module. Reading completion did not change your practice streak.</span></div> : null}
        {unlocked ? <div className="unlock-notice"><strong>New module unlocked</strong><span>{unlocked.title} is now available.</span></div> : null}
        <div className="finish-actions">
          <button className="button button-primary" disabled={!actualNext} onClick={() => actualNext && navigate(`/lessons/${actualNext.id}`)}>{lesson.kind === "article" ? "Start a practice" : "Next lesson"}</button>
          <button className="button button-secondary" onClick={() => navigate("/")}>Return to learning home</button>
        </div>
        {!actualNext ? <p className="draft-note">The next lesson has not been supplied yet. You can replay completed lessons at any time.</p> : null}
      </section>
    </main>
  );
}

export function App() {
  const validationIssues = useMemo(() => validateCourse(course), []);
  const storage = useMemo(browserStorage, []);
  const [progress, setProgressState] = useState(() => loadProgress(storage));
  const [storageAvailable, setStorageAvailable] = useState(() => storage !== undefined);
  const [unavailableFeature, setUnavailableFeature] = useState<string | null>(null);
  const account = useAccount();
  const [socialPanel, setSocialPanel] = useState<"account" | "friends" | null>(() => new URLSearchParams(window.location.search).has("invite") ? "friends" : null);
  const { path, navigate } = useRoute();

  const setProgress = (next: LearningProgress) => {
    setProgressState(next);
    setStorageAvailable(saveProgress(storage, next));
  };

  if (validationIssues.length) {
    return <main className="page-shell"><h1>Learning content needs attention</h1><p>The course could not start because its content is invalid.</p><ul>{validationIssues.map((issue, index) => <li key={`${issue.location}-${index}`}>{issue.location}: {issue.message}</li>)}</ul></main>;
  }

  let view;
  const moduleMatch = path.match(/^\/modules\/([^/]+)$/);
  const lessonMatch = path.match(/^\/lessons\/([^/]+)$/);
  const completionMatch = path.match(/^\/completed\/([^/]+)$/);

  if (path === "/") {
    view = <Home progress={progress} navigate={navigate} />;
  } else if (moduleMatch) {
    const module = course.modules.find((candidate) => candidate.id === decodeURIComponent(moduleMatch[1]!));
    view = module ? <ModulePage module={module} progress={progress} navigate={navigate} /> : null;
  } else if (lessonMatch) {
    const found = findLesson(decodeURIComponent(lessonMatch[1]!));
    const allowed = found && isModuleUnlocked(course, found.module.id, progress) && isLessonAccessible(found.module, found.lesson, progress);
    view = allowed
      ? found.lesson.kind === "article"
        ? <ArticlePage lesson={found.lesson} module={found.module} progress={progress} setProgress={setProgress} navigate={navigate} />
        : found.lesson.kind === "practice"
          ? <PracticePage lesson={found.lesson} module={found.module} progress={progress} setProgress={setProgress} navigate={navigate} />
          : <LessonPage lesson={found.lesson} module={found.module} progress={progress} setProgress={setProgress} navigate={navigate} />
      : found ? <ModulePage module={found.module} progress={progress} navigate={navigate} /> : null;
  } else if (completionMatch) {
    const found = findLesson(decodeURIComponent(completionMatch[1]!));
    view = found && progress.completedLessonIds.includes(found.lesson.id) ? <CompletionPage lesson={found.lesson} progress={progress} navigate={navigate} /> : null;
  }

  if (!view) view = <main id="main" className="page-shell narrow-page"><h1>Page not found</h1><button className="button button-primary" onClick={() => navigate("/")}>Return to learning home</button></main>;

  return (
    <>
      <a className="skip-link" href="#main">Skip to main content</a>
      <AppHeader
        navigate={navigate}
        onUnavailable={setUnavailableFeature}
        onFriends={() => setSocialPanel("friends")}
        onAccount={() => setSocialPanel("account")}
        accountConfigured={account.configured}
        accountLabel={account.profile?.displayName ?? (account.configured ? "Sign in" : "Guest")}
      />
      {unavailableFeature ? (
        <div className="integration-warning" role="status">
          <div><strong>{unavailableFeature} requires host-app setup.</strong><span>This checkout has no shared route or account service for that feature. Guest learning remains available.</span></div>
          <button className="text-button" onClick={() => setUnavailableFeature(null)} aria-label="Dismiss setup message">Dismiss</button>
        </div>
      ) : null}
      {!storageAvailable ? <div className="storage-warning" role="status">Progress cannot be saved in this browser right now. You can still explore this session.</div> : null}
      {view}
      {socialPanel ? <SocialPanel mode={socialPanel} account={account} onClose={() => setSocialPanel(null)} /> : null}
      <PendingInviteOpener pendingInvite={account.pendingInvite} openFriends={() => setSocialPanel("friends")} />
    </>
  );
}

// When an invite is restored after an OAuth round trip, bring the user back
// to the Friends panel so they can act on it. Opens once per restored code
// (the effect key is the invite value); it never sends anything itself.
function PendingInviteOpener({ pendingInvite, openFriends }: { pendingInvite: string | null; openFriends(): void }) {
  useEffect(() => {
    if (pendingInvite) openFriends();
  }, [pendingInvite]);  // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
