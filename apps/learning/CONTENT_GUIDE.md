# Learning content integration

The application reads the supplied source files directly. Do not copy their content into UI components:

- `content /Healthwise_Questions_and_Answers (1).json`
- `content /Healthwise_Module_Articles.txt`

The directory currently has a trailing space in its name (`content `), which is reflected in the imports.

## Questions

The typed adapter in `src/content/course.ts` preserves the JSON hierarchy and order:

```text
world → lesson → question
```

Every world becomes a module and every source lesson becomes a five-question practice lesson. Stable lesson IDs use `practice-<source lesson ID>` and question IDs remain unchanged. All answer modes in the file are supported:

- `single_selection`: one large response button.
- `multiple_selection`: toggle the complete answer set.
- `category_assignment`: tap a category for every option.
- `ordered_selection`: tap items in order, with an Undo control and no dragging.

Feedback and explicitly referenced source links appear after submission. Incorrect answers can be retried; required feedback is acknowledged before continuing.

## Articles

Each article section must start with:

```text
MODULE <number>: <module title>
<article title>
```

Sections are separated by a line of equals signs. The adapter first matches by module number and falls back to a normalized exact title match only when no numeric match exists. Missing or ambiguous matches stop content loading rather than guessing.

The supplied Module 3 titles differ: the question module is `What Regulatory Status Really Means` and the article heading is `Regulated vs. Unregulated`. They are matched by the explicit module number `3`, and both strings are preserved.

Paragraphs are displayed without rewriting. Estimated reading time is derived at 200 words per minute and is informational only. The current article file contains no explicit source URLs, so no article source list is displayed. Question feedback continues to show sources from its explicit `source_ids`.

## Progress rules

- The article is the first required lesson in each module.
- Completing it unlocks every practice in that module.
- Reading completion does not add a streak activity date.
- Completing or replaying a practice lesson adds one local-calendar activity date.
- The next module unlocks only after its article and all five practices are complete.
- Articles and completed practices remain available to revisit.
- The existing versioned local-storage record and previously stored completion IDs are preserved.

## Validation checklist

Run:

```sh
npm test
npm run build
```

Validation checks declared and actual lesson/question counts, duplicate stable IDs, missing content, source references, answer indices, category assignments, article matches, and completion paths for legacy conversation content.
