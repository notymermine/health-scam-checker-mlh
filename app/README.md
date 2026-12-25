# Health Scam Checker — connected frontend + backend (Agent 04 integration)

Google/Facebook login and logout are available through the Node server. See
[authentication setup](docs/authentication.md) and `.env.example` for provider
registration, callbacks, session behavior, and production configuration.

Local integration build for the HFH hackathon repo (kevinsrun/health-scam-checker).
This directory is NOT pushed; landing is a separate coordinated job (draft PR, no merge).

## What this is

A connected app chaining the teammates' modules end to end:

```
capture (Agent 02) ─► CapturedClaim[] ─► /api/verify (this server) ─► ScanResult ─► findings UI
                                           ├─ clinical evidence (Agent 01 medical, offline)
                                           ├─ patient safety vs synthetic demo patient (recorded fixture replay)
                                           └─ regulatory/identity (Agent 03, Python child process)
```

- `packages/multimodal-capture/` — Agent 02's package vendored UNCHANGED from branch
  feat/multimodal-capture (its own PR #4 owns it; consumed from source via Vite aliases).
- `packages/medical-evidence/` — built dist + fixtures of the medical module
  (feat/medical-evidence head e8854b9), layout preserved so fixture-relative URLs resolve.
- `modules/regulatory_identity/` — Agent 03's Python module vendored UNCHANGED from main.
- `server/` — Node backend: static hosting, `/api/verify`, media-proxy stubs.
  All credentials and the live-lookup toggle live only in this process's environment.
- `src/` — React UI: consent gate -> capture (Agent 02 component) -> findings with
  per-section source badges (mock / live / recorded replay / synthetic / disabled).

## Honesty boundaries (by design, enforced by tests)

- Capture defaults to Agent 02's on-device MOCK adapters (hardcoded sample text);
  the badge and the package's own banner say so before capture. Live OCR/STT requires
  server-side proxy credentials this scaffold does not implement (routes return 501).
- Clinical evidence runs OFFLINE: no live PubMed/ClinicalTrials retrieval in this
  deployment; findings abstain (`insufficient_evidence` / `not_verified`).
- Regulatory/identity lookups run through Agent 03's Python module in a child process.
  Default mode `disabled` (checks abstain); `REGULATORY_FIXTURES=1` uses deterministic
  fixture responses; `LIVE_LOOKUPS=1` performs real CMS NPPES/openFDA queries and the
  UI badge switches to "live public CMS/FDA queries".
- Patient safety uses synthetic demo patients and recorded openFDA replays only.
  Never real patient data. Findings lead with the transparency header.
- `?preview=findings` renders a labeled fixture preview for visual review.

## Commands

```
npm install
npm test        # 15 tests: TS/Python contract boundary, server boundary, UI consent+findings
npm run build   # tsc --noEmit + vite build -> dist/client
npm run serve   # node server/index.mjs (PORT, REGULATORY_FIXTURES=1, LIVE_LOOKUPS=1)
npm run dev     # vite dev server with /api proxy to :4173
```

## Contract boundary

The shared contract (CapturedClaim / CheckFinding / ScanResult) is frozen and owned
by the contract owner. `server/contract-validate.mjs` enforces it at runtime on both
directions of the TS/Python boundary; `tests/contract-boundary.test.mjs` round-trips
real claims through the actual Python module (fixture and disabled modes) and
validates the returned findings, including module-specific `details` preservation.

