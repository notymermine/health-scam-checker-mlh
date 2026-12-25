# Vercel conversion candidate (hosted web path)

Project root on Vercel: `app/`. Framework: Vite (static) + two functions.

## Files in this candidate
- `api/[...path].mjs` — Node catch-all for /api/*. Reuses the audited handler from
  `server/index.mjs` unchanged: auth session/logout, /api/verify (PHI screen +
  contract validation), deliberate 501 media-proxy refusals. No filesystem use.
- `api/regulatory.py` — Python function, token-gated wrapper around the SAME
  server/regulatory_runner.py -> modules/regulatory_identity Verifier.
  Not a public proxy: x-internal-token header required (503 if unconfigured,
  401 on mismatch); lookup mode comes from deployment env only (LIVE_LOOKUPS /
  REGULATORY_FIXTURES), the request body's mode is ignored; errors return only
  the exception type; request logging disabled.
- `server/verify.mjs` — ONE additive change: runRegulatory uses HTTP transport
  when VERIHEALTH_REGULATORY_URL is set (serverless), otherwise spawns python3
  exactly as before. All existing tests exercise the unchanged spawn path.
- `vercel.json` — build `npm run build`, output `dist/client`, SPA fallback
  rewrite, includeFiles for the Python function's module + runner.

## Env on Vercel
- VERIHEALTH_INTERNAL_TOKEN (shared secret Node -> Python function)
- VERIHEALTH_REGULATORY_URL = https://<deployment>/api/regulatory
- REGULATORY_FIXTURES=1 for deterministic demo, or unset for honest abstain
- LIVE_LOOKUPS stays UNSET for the public demo (no live NPPES/openFDA calls
  from Vercel infra unless the team decides otherwise)
- No GOOGLE_/FACEBOOK_ keys and AUTH_REQUIRED unset -> session endpoint
  reports required:false (demo runs without login)

## OPEN ACCESS DECISION (do not publish silently)
This candidate as configured is a public, no-login, fixture/abstain demo: no
accounts, no uploads retained, images processed on-device only (media routes
are 501 by design). Real user accounts / OAuth sessions need an external
session store (Supabase lane) - in-memory sessions do not survive serverless.
That choice belongs to Kevin/the team before publish.

## Validation done locally (workspace, Node 22.23)
- 67/67 vitest + tsc --noEmit clean AFTER the verify.mjs patch.
- Split emulation: api/regulatory.py served standalone returned 401 without
  token, real fixture Verifier finding with token, and IGNORED a client-sent
  "mode":"live" (env-derived fixture won). Node catch-all served
  /api/auth/session, full /api/verify end-to-end via HTTP transport
  (regulatory: concern, clinical: insufficient_evidence, meta: offline
  fixture), and the 501 media refusal.
- NOT PROVEN: actual Vercel build/runtime (Python function bundling,
  includeFiles glob, cold-start). First real `vercel deploy` must verify
  /api/regulatory responds before announcing.

## Live public lookups (LIVE_LOOKUPS)

The server-side checks run in three modes, selected only by deployment env
(`regulatoryMode` in `server/verify.mjs`): `LIVE_LOOKUPS=1` -> live,
else `REGULATORY_FIXTURES=1` -> fixture, else disabled (honest abstention).

Live mode uses keyless public sources with guarded transports:
- PubMed (NCBI E-utilities) for clinical-literature retrieval
  (`retrievePubMed`; HTTPS to NCBI origins only).
- openFDA (`api.fda.gov` only; no credentials, no redirects) for recall
  enforcement records and FAERS adverse-event report counts. A report count
  is never presented as causation or incidence; absence of records is never
  presented as clearance.
- NPPES / openFDA product records via the token-gated Python function
  (`api/regulatory.py`), which reads the mode from its own deployment env,
  never from the request, and logs nothing.

Every live path still abstains on failure, timeout, or no records: live
retrieval makes findings better grounded, never automatically favorable.
