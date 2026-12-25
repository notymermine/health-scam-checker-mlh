# VeriHealth API

The backend for the VeriHealth app. It reads a screenshot or photo, then runs the three
checks against the team's engines:

```
image ─► capture (Agent 02) ─► product, claims, supplement label
                                   ├─► FDA Approval Status ─ Agent 03, modules/regulatory_identity (Python bridge)
                                   ├─► Manufacturer Complaints ─ openFDA food + drug recall records
                                   └─► Clinical Trials Quality ─ Agent 01, src/medical (PubMed, ClinicalTrials.gov)
```

## Product research (the scan's main path)

With `EXA_API_KEY` and a Gemini key set, `POST /api/scan` doesn't read claims off the image.
It identifies the product, researches it online, verifies every fact against a quote, and
passes clean search keys to the three checks. Firecrawl (`FIRECRAWL_API_KEY`) is optional.
It reads the brand's page whole, footer included. Without these keys, the scan falls back to
reading text off the image. See `docs/research-agent-plan.md` for the design, what worked
and the scorecard. Run `npm run eval -- <image> [baseline.json]` to score it live.

The response carries `research`: who makes the product, its category, its ingredients (with
amounts when the brand's label image shows them), regulator documents that name it, every
source read, and the keys each check searched by.

## Run

Needs Node 23.6+ (runs TypeScript directly) and Python 3.12.

```sh
npm run dev          # builds the capture package and src/medical, then serves http://127.0.0.1:8787 with reload
npm test             # 43 tests: research agent (faked services), scan pipeline, engines, HTTP behaviour
npm run eval -- <image> [baseline.json]   # live research run, scored against a manual baseline
npm run typecheck
```

There are no dependencies to install: the API uses Node built-ins, the capture package's build,
and the root package's `dist/medical`.

Keys for text recognition are read from `.env.local` here, then from
`packages/multimodal-capture/.env.local`. With none, scans return sample text and the three
checks don't run. See `.env.example` for the other settings.

## Routes

| Route | Use |
|---|---|
| `POST /api/scan` | Image bytes (`content-type: image/jpeg\|png\|webp`, `x-scan-source: screenshot\|camera`) → `VeriHealthScan` (`apps/ios/src/lib/types.ts`) |
| `GET /api/health` | Which text reader and checks are active; no secrets |
| `POST /api/capture/ocr` | Image → transcript, for the capture package's web demo (`npm run dev` there proxies `/api` here) |

| Status | When |
|---|---|
| 400 | Empty body |
| 401 | `VERIHEALTH_DEMO_TOKEN` is set and missing |
| 413 | Over 10 MB |
| 415 | Not a JPEG, PNG or WebP image (HEIC gets a "convert to JPEG" message) |
| 429 | Per-device rate limit, or every text reader rate-limited |
| 502 | Text recognition failed |
| 504 | Over the 60 s budget |

## How the checks behave

- **Fallback:** text recognition tries Google Vision if keyed, else Gemini → OpenRouter → Groq
  (`processing.ocr` says which answered, `processing.fallbacks` which failed first). Sample
  text never triggers real lookups.
- **FDA Approval Status:** `Verifier().check_product()` via `bridge/regulatory.py`, with a 15 s
  timeout. A declared supplement ("Supplement Facts", the FDA disclaimer) is passed as
  `declaredCategory`. A failure abstains (`insufficient_evidence`) and never crashes the scan.
- **Manufacturer Complaints:** openFDA recall records by product name, in food (supplements)
  and drug.
  - An ongoing recall is `concern`. Closed recalls only, or no records, are `not_verified`.
  - "No records" is never shown as a pass.
  - FTC complaint data isn't public, so it is never counted.
- **Clinical Trials Quality:** PubMed (general and human-trial searches) plus
  ClinicalTrials.gov, using the image's exact ingredients or else the product name.
  - Agent 01's `assessClinicalEvidence` abstains without reviewer extractions.
  - `clinicalSummary.appraised` stays false, and no Garg appraisal is claimed.
- **Missing product:** both product checks say "Product not identified from the image."
- **Unconfirmed product name:** when the name was only detected, every product finding says so.
- **Contract:** every response is validated against the shared contract plus the
  `VeriHealthScan` extension before it's sent. `promoterName` is dropped, and
  `promoterCheck` and `patientSafetyCheck` stay unset.

## Privacy

- **Images and text:** held in memory for one request.
- **Logs:** method, status, timing, which text reader answered and the check statuses.
  Never claim text, product names or image data.
- **Lookups:** product names and ingredients go to openFDA, PubMed and ClinicalTrials.gov.
- **Text readers:** the image goes to them, and free tiers may keep or review it, as
  `processing.notice` says.

## Related work

`app/` on `main` (PR #5, connected app) has its own web app and server. Its server runs a recall
check against openFDA drug records and FAERS report counts, plus an approved-labeling
comparison. This API serves the iOS app (`apps/ios`) and links the same engines on `main`
directly. It searches food recalls too, because supplements are recalled under food.
Converging the two servers is a team decision.

### Clinical takeaways

The API optionally summarizes the final reviewed clinical finding and its returned excerpts with the existing text-model provider configuration. No new key is required. `clinicalSummary.takeaways` contains three short points and their supporting source IDs. This is a reading aid; it never changes finding status or performs a study-quality appraisal.

Generation has a five-second total budget. It sends up to eight complete excerpts (at most 8,000 characters each), counts, and limitations; oversized excerpts are excluded instead of being cut mid-conclusion. Output with missing or unknown citations, duplicate points, the wrong point count, or oversized text is rejected. If generation is unavailable, the app displays an explicitly labeled factual record summary. Images are not sent to this step, and source content is not logged.
