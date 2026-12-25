# Health Scam Checker

## MLH code sample — Remy Ma

My team built Health Scam Checker for Brown University’s [Hack for Humanity 2026: Mis/Disinformation](https://chrhs.watson.brown.edu/education/hack-humanity/hack-humanity-2026-misdisinformation), organized by the Center for Human Rights and Humanitarian Studies. The project helps people evaluate online health claims. This copy includes the full project so reviewers can see how its parts fit together.

I contributed across the project, including the claim-checking experience,
how the app presents results, and the interactive learning tools. The main
web app is in [`app`](app), and the React and TypeScript learning module is in
[`apps/learning`](apps/learning). To see how the learning module works, start with
[`src/App.tsx`](apps/learning/src/App.tsx) for the learner interface,
[`src/progress.ts`](apps/learning/src/progress.ts) for lesson completion and
saved progress, and [`src/streak.ts`](apps/learning/src/streak.ts) for
counting practice days. The [learning tests](apps/learning/tests) include
cases for unlocking lessons, recovering from invalid saved progress, and
counting repeated practice on the same day.

See the [learning app setup guide](apps/learning/README.md) to run that
part of the project locally. The original project documentation follows.

A privacy-first, automated verification system designed to evaluate health and wellness advertising claims through lateral reading and empirical evidence, without producing arbitrary overall "scam scores."


---


## The Three-Check Architecture


The application evaluates advertising claims through three distinct, independent checks:


1. **Check 1: Who is behind it?**
   Assesses the transparency and identity of the product manufacturer or promoter, including entity registration, physical headquarters, and disclosed medical advisory personnel.
2. **Check 2: What is its track record?**
   Reviews historical regulatory compliance and public enforcement actions, including FDA Warning Letters and FTC deceptive marketing actions.
3. **Check 3: Does the evidence support the claim?**
   Evaluates the specific assertions made in the advertisement against primary scientific literature and clinical trial records. The evidence pipeline extracts key ingredients, target conditions, and claimed outcomes, querying **PubMed (NCBI E-utilities)** and **ClinicalTrials.gov (API v2)** to assess methodological strength and determine whether research supports, contradicts, or fails to address the claim.


---


## Medical & Epistemic Safeguards


The evaluation pipeline enforces strict scientific and communication safeguards:


- **Absence of Evidence is Not Proof of Falsehood**: If no studies exist for a specific assertion, the system reports `INSUFFICIENT_EVIDENCE`, never that the claim is definitively false.
- **Ingredient Mention Does Not Support Product Claims**: The existence of general research on an ingredient does not validate proprietary blends, commercial products, or rapid effect timelines.
- **Preclinical vs. Human Evidence**: Cellular assays and animal models are explicitly categorized as `PRECLINICAL`, with clear disclaimers that they do not demonstrate clinical efficacy or safety in humans.
- **Ongoing Clinical Trials Are Not Proof**: Registered or recruiting trials in `ClinicalTrials.gov` indicate investigative interest, not completed clinical outcomes.
- **Correlation Does Not Establish Causation**: Observational and epidemiological associations are noted with methodological limitations regarding confounding variables.
- **Educational Scope Only**: Outputs do not provide patient-specific medical advice, diagnosis, or treatment recommendations.


---


## Content Signals & Database Governance


- **AI Signals Panel**: Evaluates content origin independently from the three health checks. It displays platform-provided disclosures (such as YouTube's altered or synthetic content label) and provenance metadata (e.g. C2PA credentials). A missing AI label indicates unknown provenance, not authentic human content, and AI labels never dictate whether a medical claim is true.
- **Shared Company Database**: Approved policy (Nov 2026): scan history is device-local only (the in-app Library uses browser localStorage). The shared Supabase database stores accounts/friend relationships and public source references only - no central store of scanned claims or promoter names, and no long-retention claim archives. In-memory processing is used for real-time capture and analysis; raw audio and screen recordings are never persisted.


---


## Running Tests & Verification


- **Python Tests** (contracts, live literature clients, quality assessment, adapters, safeguards):
  ```bash
  python -m unittest discover -s tests -p "test_*.py"
  ```
- **Demo Runner** (runs sample claims through the three checks and panels):
  ```bash
  python demo/demo_app.py
  ```

---


## Technical Guide


### Architecture


- `app/` - Vite + React + TypeScript client plus a Node (`node:http`) server (`app/server/`): authentication sessions, `POST /api/verify` with a PHI identifier screen and frozen contract validation, and deliberate 501 refusals for media-proxy routes (capture runs through on-device adapters, mock-labeled by default).
- `app/modules/regulatory_identity/` - Python verifier for maker identity / regulatory record checks (CMS NPPES and openFDA), executed through `server/regulatory_runner.py`.
- `app/packages/` - `multimodal-capture` (capture pipeline) and `medical-evidence` (clinical-trial methodology assessment).
- Supabase - accounts, friend relationships (RPC-only writes), and public source references. See the data policy above.
- `apps/ios/` - native iOS shell (separate lane).
- `apps/api/` - Python evidence/retrieval stack with its own test suite.


### Honesty contract (enforced by tests)


- No overall "trust score" is produced; the frozen UI contract forbids one.
- Automated checks never issue a safety clearance or a fraud verdict. Unavailable or unresolved data yields `not_verified` / `insufficient_evidence`, and zero records means "lookup complete, nothing found" - never "verified safe".
- In the public demo deployment, live third-party lookups are disabled and every check abstains honestly. Canned fixture responses are never presented as real findings (fixture mode is off in production after a fixture-guard review, Nov 8 2026).
- Preclinical evidence is labeled as such; background condition-only retrieval is never presented as direct evidence for a claim.


### Running locally


```bash
cd app
npm install
npm run build          # tsc --noEmit && vite build
node server/index.mjs  # serves the app + API on http://localhost:4173
```


### Tests


```bash
cd app && CI=true npx vitest run        # frontend/server/contract suites
python3 -m unittest discover -s tests   # Python evidence/retrieval stack
```


### Deployment (Vercel)


Production: https://health-scam-checker.vercel.app (project `health-scam-checker`, root directory `app/`). Details in `DEPLOY-VERCEL.md`.


- `app/api/router.mjs` (Node) serves every `/api/*` route except `/api/regulatory`; `vercel.json` rewrites `/api/:path*` to it because the `[...path]` catch-all only received single-segment paths on this platform.
- `app/api/regulatory.py` (Python) is token-gated (`x-internal-token`) and runs the same regulatory runner; the mode is derived from deployment env, never from the request.
- Environment variables (Production + Preview): `AUTH_ORIGIN` (must be the HTTPS origin of the deployment), `VERIHEALTH_INTERNAL_TOKEN` (stored only in the team vault), `VERIHEALTH_REGULATORY_URL`, `REGULATORY_FIXTURES=0`, `LIVE_LOOKUPS` unset.
- `/learning/` serves a committed prebuilt bundle from `app/public/learning/`. The Vercel build does NOT rebuild `apps/learning`: after changing learning source, run `npm --prefix apps/learning test` and `node scripts/build-learning.mjs` (outputs `dist/learning/`), then copy the fresh `index.html` + `assets/` into `app/public/learning/` (removing stale hashed files) and commit the result with the source change. A merged learning PR without the refreshed artifact leaves production serving the old bundle (observed Nov 8 2026, fixed in PR #21).


### AI-use disclosure (competition policy)


AI coding assistants were used for code, debugging, tests, and documentation under team direction, per the hackathon's AI policy. Concretely:

- PR #9 (Python honest-findings, six files): patch prepared locally by an AI assistant, applied and pushed via the team's Antigravity setup, independently reviewed before merge.
- PR #10 (Vercel deployment conversion): prepared locally by an AI assistant, landed through the GitHub web editor after review.
- PR #11 (honesty test suite): generated with Antigravity, file-verified and fresh-run (77/77) before merge.
- The Vercel routing fix (`app/api/router.mjs`, the `vercel.json` rewrite) and this Technical Guide were written by an AI assistant operating the team's accounts with authorization.

Product ideas, pitch, and presentation materials are human-authored. Provenance of AI-assisted changes is preserved per change route.

