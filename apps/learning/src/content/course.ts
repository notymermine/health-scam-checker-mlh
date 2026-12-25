import questionBankJson from "../../content /Healthwise_Questions_and_Answers (1).json";
import articlesText from "../../content /Healthwise_Module_Articles.txt?raw";
import type { ArticleContent, Course, PracticeQuestion, SourceReference } from "../types";

interface QuestionLessonSource {
  id: string;
  title: string;
  questions: PracticeQuestion[];
}

interface QuestionWorldSource {
  id: number;
  title: string;
  lessons: QuestionLessonSource[];
}

interface QuestionBankSource {
  title: string;
  content_version: string;
  total_lessons: number;
  total_questions: number;
  worlds: QuestionWorldSource[];
  sources: SourceReference[];
}

export interface ContentMatchReport {
  missing: readonly string[];
  ambiguous: readonly string[];
  titleDifferences: readonly string[];
}

const questionBank = questionBankJson as unknown as QuestionBankSource;

function normalizeTitle(value: string): string {
  return value.toLocaleLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function readingMinutes(paragraphs: readonly string[]): number {
  const words = paragraphs.join(" ").trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.ceil(words / 200));
}

function parseArticles(value: string): ArticleContent[] {
  return value
    .split(/^={10,}\s*$/m)
    .map((section) => section.trim())
    .filter(Boolean)
    .map((section) => {
      const blocks = section.split(/\r?\n\s*\r?\n/).map((block) => block.trim()).filter(Boolean);
      const headingLines = (blocks.shift() ?? "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
      const moduleMatch = headingLines[0]?.match(/^MODULE\s+(\d+):\s*(.+)$/i);
      if (!moduleMatch || !headingLines[1]) throw new Error(`Invalid article heading: ${headingLines.join(" | ")}`);
      return {
        moduleNumber: Number(moduleMatch[1]),
        moduleTitle: moduleMatch[2]!.trim(),
        title: headingLines[1],
        paragraphs: blocks,
        estimatedMinutes: readingMinutes(blocks),
        // The supplied article file contains no source metadata or URLs.
        sources: [],
      };
    });
}

const articles = parseArticles(articlesText);
const missing: string[] = [];
const ambiguous: string[] = [];
const titleDifferences: string[] = [];

function articleForWorld(world: QuestionWorldSource): ArticleContent | undefined {
  const byId = articles.filter((article) => article.moduleNumber === world.id);
  if (byId.length > 1) {
    ambiguous.push(`Module ${world.id} has ${byId.length} articles with the same module number.`);
    return undefined;
  }
  if (byId.length === 1) {
    const article = byId[0]!;
    if (normalizeTitle(article.moduleTitle) !== normalizeTitle(world.title)) {
      titleDifferences.push(`Module ${world.id}: question title “${world.title}” differs from article title “${article.moduleTitle}”; matched by ID.`);
    }
    return article;
  }

  const byTitle = articles.filter((article) => normalizeTitle(article.moduleTitle) === normalizeTitle(world.title));
  if (byTitle.length === 1) return byTitle[0];
  if (byTitle.length > 1) ambiguous.push(`Module ${world.id} title “${world.title}” matches multiple articles.`);
  else missing.push(`No article matches module ${world.id} “${world.title}”.`);
  return undefined;
}

const matchedArticles = new Map(questionBank.worlds.map((world) => [world.id, articleForWorld(world)]));

for (const article of articles) {
  if (!questionBank.worlds.some((world) => world.id === article.moduleNumber || normalizeTitle(world.title) === normalizeTitle(article.moduleTitle))) {
    missing.push(`Article module ${article.moduleNumber} “${article.moduleTitle}” has no question-world match.`);
  }
}

export const contentMatchReport: ContentMatchReport = { missing, ambiguous, titleDifferences };

if (missing.length || ambiguous.length) {
  throw new Error(`Course content mapping failed:\n${[...missing, ...ambiguous].join("\n")}`);
}

const actualLessons = questionBank.worlds.flatMap((world) => world.lessons).length;
const actualQuestions = questionBank.worlds.flatMap((world) => world.lessons.flatMap((lesson) => lesson.questions)).length;
if (actualLessons !== questionBank.total_lessons || actualQuestions !== questionBank.total_questions) {
  throw new Error(`Question counts do not match declarations: ${actualLessons}/${questionBank.total_lessons} lessons, ${actualQuestions}/${questionBank.total_questions} questions.`);
}

export const course: Course = {
  id: "healthwise-academy",
  title: questionBank.title,
  contentVersion: questionBank.content_version,
  sources: questionBank.sources,
  modules: questionBank.worlds.map((world) => {
    const article = matchedArticles.get(world.id)!;
    return {
      // Retain prior route IDs so existing bookmarks and access remain stable.
      id: `placeholder-module-${world.id}`,
      title: world.title,
      summary: article.title,
      lessons: [
        {
          id: `article-${world.id}`,
          title: article.title,
          summary: `Introduction to ${world.title}`,
          required: true,
          status: "ready" as const,
          kind: "article" as const,
          article,
        },
        ...world.lessons.map((lesson) => ({
          id: `practice-${lesson.id}`,
          title: lesson.title,
          summary: `${lesson.questions.length} practice questions`,
          required: true,
          status: "ready" as const,
          kind: "practice" as const,
          questions: lesson.questions,
        })),
      ],
    };
  }),
};
