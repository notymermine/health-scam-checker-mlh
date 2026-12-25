# @health-scam-checker/multimodal-capture

Captures health claims from camera, screen, image, audio, video and pasted text, and
emits them as `CapturedClaim` objects (the shared contract in `src/contract.ts`).

```
media ─► validate ─► OCR / STT adapter ─► extractClaims ─► ExtractedClaim[] ─► review ─► CapturedClaim[]
          (upload)   (free vision model    (verbatim spans)   (claim + evidence)           (to Agent 04)
                      or mock if no creds)
```

VeriHealth now uses one input path: a single **screenshot or camera photo**, processed
server-side with `processImage`. The app integration is specified in
[`.agent04-instructions.md`](../../.agent04-instructions.md). Live camera/screen, audio,
video and text capture still work but aren't used by the app.

## Scripts

Requires Node 20+.

| | |
|---|---|
| `npm test` | Vitest (jsdom + node) |
| `npm run typecheck` | `tsc --noEmit` over src, tests and demo |
| `npm run build` | Emits `dist/` (ESM + `.d.ts`) |
| `npm run dev` | Demo page at http://localhost:5173. `/api` is proxied to the VeriHealth API (`apps/api`, `npm run dev` there), which holds the keys; without it, the page says so and uses sample text |
| `npm run scan -- <image> [--camera]` | Runs one image through the configured OCR and prints the hand-off JSON (Node 22+) |

## Integration (Agent 04)

**Drop-in UI.** `onClaims` fires when the user presses "Send to verification".

```tsx
import { createCapturePipeline, resolveAdapters } from "@health-scam-checker/multimodal-capture";
import { MultimodalCapture } from "@health-scam-checker/multimodal-capture/react";
import "@health-scam-checker/multimodal-capture/styles.css";

const pipeline = createCapturePipeline(
  resolveAdapters({ CAPTURE_OCR_ENDPOINT: "/api/capture/ocr", CAPTURE_STT_ENDPOINT: "/api/capture/stt" }),
); // create once (module scope or useMemo)

<MultimodalCapture pipeline={pipeline} onClaims={(claims /* CapturedClaim[] */) => verify(claims)} />;
```

**Headless.** Every `process*` call returns a `CaptureResult`. Use `toCapturedClaims` for the hand-off.

```ts
const result = await pipeline.processUpload(file);   // or processImage / processAudio / processVideo / processText
const claims = toCapturedClaims(result.claims);      // exact only; { includeUncertain: true } for all
```

**Screenshot or photo (the VeriHealth flow).** Run on the server:

```ts
await validateUpload(image);                          // rejects HEIC with a "convert to JPEG" message
const result = await pipeline.processImage(image, { sourceType: fromShareSheet ? "screen" : "image" });
result.product?.names[0];                             // product name, exact before inferred
result.product?.declaredCategory;                     // "dietary_supplement" if the image says so verbatim
```

`result.product` is present whenever text was read, even with no claims, so product checks can still run.

**What you can rely on**

- **Shape.** Objects contain only contract keys. Optional keys are omitted, never `""` or `[]`.
- **`text`** is the source wording, untranslated and unparaphrased: always a slice of the
  recognised text (`ExtractedClaim.wording.span`). Two caveats. Text is NFC-normalised, which
  is canonically equivalent. A trailing comma inside a quote (`"…," she said`) is dropped.
- **`productName` / `promoterName` / `ingredientNames`** appear only when found *exactly*:
  a label ("Ingredients:"), a ™/® mark, or a quote attribution. They also appear when the
  user accepted an inferred value in review. Inferred values stay in `ExtractedClaim.fields`
  with `certainty: "inferred"`.
- **`language`** is a BCP-47 tag, or `"und"` when undetermined. Claim detection covers
  en, es, fr, vi and zh. Other languages come back whole, as an `uncertain` item for review.
- **`claimId`** is deterministic: `clm_` plus a hash of sourceType and normalised text. The same
  claim seen in many frames gets one id. The same wording from two source types gets two ids,
  so dedupe on `text` if you need cross-source grouping.
- **Mock output.** When no OCR/STT credentials are configured, adapters return hardcoded
  sample text. `CaptureResult.mock` and `ExtractedClaim.transcript.mock` are then `true`;
  never treat those as real findings. `CapturedClaim` can't carry this flag. If you consume
  `onClaims`, use its second argument (`ExtractedClaim[]`) to check it.

The contract interface is declared in `src/contract.ts`. If a shared contract package
appears, replace that file with a re-export so there is one definition.

## Adapters and credentials

`resolveAdapters(env)` picks, per service: proxy endpoint, then provider key (server only),
then, for OCR, a chain of free vision models (server only), then mock. See `.env.example`.

| Variable | Where | Effect |
|---|---|---|
| `CAPTURE_OCR_ENDPOINT`, `CAPTURE_STT_ENDPOINT` | browser or server | POST media to your server (`createRemoteOcr/Stt`) |
| `GOOGLE_VISION_API_KEY` | server | Google Cloud Vision `DOCUMENT_TEXT_DETECTION` |
| `GEMINI_API_KEYS` | server | Chain step 1: Gemini `gemini-flash-lite-latest` (about 1–2 s per image) |
| `OPENROUTER_API_KEYS` | server | Chain step 2: OpenRouter `openrouter/free` (about 10–18 s) |
| `GROQ_API_KEYS` | server | Chain step 3: Groq `qwen/qwen3.8-27b` (was over capacity on 2026-11-07) |
| `CAPTURE_VLM_PROVIDERS` | server | Order or subset of the chain, e.g. `openrouter,gemini` |
| `CAPTURE_VLM_MODEL_<PROVIDER>` | server | Model override for one chain provider |
| `CAPTURE_VLM_PROVIDER` | server | Exactly one provider: `gemini`, `openrouter`, `groq`, `ollama` (local, no key) or `custom` |
| `CAPTURE_VLM_MODEL`, `CAPTURE_VLM_BASE_URL`, `CAPTURE_VLM_API_KEY` | server | Overrides for `CAPTURE_VLM_PROVIDER`; `custom` needs base URL and model |
| `DEEPGRAM_API_KEY` | server | Deepgram `nova-3-general`, with language detection |

Key variables take a comma-separated list; the singular `*_API_KEY` names also work.

**Fallback chain.** `createOcrFallback` tries each provider in order:
- **When it moves on:** a provider that is rate-limited, down, slower than 25 s or returns
  an unusable reply is skipped for the next one.
- **Cancelling:** a cancelled request stops the whole chain.
- **No mock text:** a failed live read never falls back to sample text.
- **When everything fails:** the result is `rate-limited` if any provider was
  rate-limited, otherwise `ocr-failed`.
- **Spare keys:** within one provider, the next key is used only when a key is rejected
  (401/403). Switching keys to get past a rate limit would circumvent the provider's quota
  terms, so a 429 moves to the next provider instead.

**Free vision model.** `createVlmOcr` sends the image to any OpenAI-compatible
`/chat/completions` endpoint. It asks for a verbatim transcription plus the product names
visible, and it treats the reply as follows:

- A reply that isn't the requested JSON (for example a description of the image) counts
  as a failed read. That keeps a model's own wording out of claims.
- A product name is kept only if it appears verbatim in the transcription, as `inferred`
  with basis `model-suggested`. Account handles and web addresses are dropped, as are
  pack sizes ("60 caps"), and the most specific name wins ("NeuroVive Focus" over "NeuroVive").
- HTTP 429 becomes the `rate-limited` issue, and the server handler passes it on as 429.

Free tiers change often, and their terms may let the provider keep or review inputs. That
is why `describeProcessing` says so and `resolveAdapters` warns. Use test screenshots.

Provider keys are ignored when a DOM is present, so they can't end up in a bundle. Serve
the endpoints with the fetch-standard handlers from `/server`:

```ts
import { createCaptureHandlers } from "@health-scam-checker/multimodal-capture/server";
const { ocr, stt } = createCaptureHandlers(process.env);
export const POST = ocr; // e.g. app/api/capture/ocr/route.ts in Next.js
```

Put authentication and rate limiting in front of these handlers.

Deepgram requests send `mip_opt_out=true` so audio isn't kept for model training. Deepgram
notes a pricing impact; pass `optOutOfModelImprovement: false` to `createDeepgramStt` to change it.

If a real provider fails, the result carries `ocr-failed` / `stt-failed`. It never falls back to mock text.

## Privacy behaviour

- Nothing is requested from the browser until in-app consent is given **and** start is
  pressed. Consent is a checkbox in the UI, or `session.grantConsent()` in code.
- **Pause** disables tracks and stops sampling and recording.
- **Stop** releases the device and keeps consent. Audio recorded so far is still transcribed.
- **Revoke** releases the device, withdraws consent, drops buffered audio and aborts
  in-flight requests. Browsers offer no API to drop a site permission, so the UI points
  users to site settings.
- Unmounting a capture panel, or switching tabs, releases the device.
- Media lives only in memory (canvas, Blob) for the duration of a call. Object URLs are
  revoked, the module never uses storage APIs, and results contain text only.

## Known limitations

- Claim and entity detection is rule-based (per-language cue lists), which is
  deterministic and offline. Expect misses and false positives on unusual phrasing.
  Weak signals are marked `uncertain` rather than dropped silently.
- Live audio is transcribed when capture stops, or every 5 minutes, not word by word.
  A sentence spanning a 5-minute boundary may be split.
- Frame sampling uses timers. Browsers throttle background tabs, so screen capture of
  another tab may sample less often than every 2 seconds.
- The Google Vision and Deepgram adapters are tested against documented response
  shapes with a stubbed `fetch`, not against the live services. The same applies to
  the free vision-model adapter. Its full path (upload → dev proxy → OpenAI-compatible
  server → claims) was run against a local stand-in model, not Gemini or OpenRouter.
- A vision model can misread or "tidy" text despite the prompt. Claim wording is
  verbatim relative to the model's transcription; nothing checks it against the pixels.
  Prefer Google Vision when wording fidelity matters.
- `gemini-flash-latest` and `openrouter/free` are moving aliases. If a provider renames
  or withdraws them, set `CAPTURE_VLM_MODEL`.
