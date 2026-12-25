# Build the learning app from source

`apps/learning/` is imported unchanged from `feat/remy-learning-rebased` at `a01897939d85f60b405eedf0c210e141825a4f34`. Its Git tree is `c6353f9960e95b5f8362c865fb8d1361ff470b82`. The source, content, dependency lockfile, tests, documentation, and existing Supabase migration are included verbatim. No migration is applied and no external service is provisioned by this build.

## Install and build

Use Node 22 or newer (validated with Node 24.22.1 and npm 11.9.0). From repository root:

```sh
npm ci
npm ci --prefix apps/learning
npm run build
```

The root build compiles the existing TypeScript package and runs `build:learning`. To build only learning:

```sh
npm run build:learning
```

`scripts/build-learning.mjs` runs the imported app's own typecheck/Vite build with an explicit output directory of **repository-root `dist/learning/`** and the source's existing `/learning/` asset base. Paths resolve relative to the script, independently of the invoking shell's directory. Each build removes stale files only within that staging directory. The script does not install dependencies implicitly; `npm ci --prefix apps/learning` uses the imported lockfile and is required after a clean checkout or dependency change.

The generated directory is ignored by Git. The build does **not** copy into `app/public/learning/`, change host navigation, change routing, or change the deployed host build. Existing mounted assets remain byte-for-byte intact. This scoped change prepares reproducible source builds; replacing deployed assets is a separate integration step.

## Verify

```sh
npm run test:learning
npm test
npm --prefix app ci
npm --prefix app test
npm --prefix app run build
python3 -m unittest discover -s tests
```

`test:learning` runs the imported learning suite and two build integration tests. The build tests compile twice, compare the entire emitted file list and SHA-256 hashes, ensure stale staging files disappear, ensure adjacent output survives, verify source and mounted assets are unchanged, and verify generated JS/CSS references resolve under `/learning/assets/`.

Reproducibility means identical locked dependencies, source, build configuration, Node/npm toolchain, and Vite environment inputs. Default validation uses no configured Supabase account or live service. If building with `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`, those public client settings are additional build inputs and must match between compared builds. Never put secret/service-role keys in Vite variables. The original source's environment behavior is unchanged.

## Validation for this import

- Source tree matches the pinned upstream tree exactly, before and after builds.
- Both new build tests failed before the build command existed, then passed after implementation.
- Imported learning Vitest: 32/32 passed.
- Root Node suite: 58 existing tests plus 2 build tests, 60/60 passed.
- Host Vitest: 75/75 passed at base main `4b32efe8782ddfc4444d1ab0863829622e43d01b` in this checkout. These local counts differ from the externally reported 96 host / 40 Node counts; no tests were removed or excluded by this change.
- Python: 33/33 passed.
- Root build and host TypeScript/Vite build passed.

No production/live evaluations or Vercel outside-root checks were attempted, as directed. No network-policy changes are required or requested.

## Tracked content directory

The source content is tracked under `apps/learning/content `, with a literal trailing space in the directory name. Preserve that space in checkout paths, URLs, and quoted commands; `content/` is a different path.

- `apps/learning/content /Healthwise_Questions_and_Answers (1).json` — Git blob `26d2b92005ad684c23532465becea535930c1b8f`.
- `apps/learning/content /Healthwise_Module_Articles.txt` — Git blob `51ecbf934387f631aa6ff1279b6f0e55d3fe417c`.

Both files are present in the pinned source branch and this import. The reported missing-file errors came from requesting `content/` without the trailing space; no source content is missing and no recovery or regeneration step is needed. The existing imports in `src/content/course.ts` correctly reference `content ` and are unchanged.

To inspect the original source tree:

```sh
git ls-tree 'a01897939d85f60b405eedf0c210e141825a4f34:apps/learning/content '
```
