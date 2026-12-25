# @health-scam-checker/multimodal-capture

Captures health claims from camera, screen, image, audio, video and pasted text, and
emits them as `CapturedClaim` objects (the shared contract in `src/contract.ts`).

```
media ─► validate ─► OCR / STT adapter ─► extractClaims ─► ExtractedClaim[] ─► review ─► CapturedClaim[]
          (upload)   (mock if no creds)    (verbatim spans)   (claim + evidence)           (to Agent 04)
```

## Scripts

Requires Node 20+.

| | |
|---|---|
| `npm test` | Vitest (jsdom + node) |
| `npm run typecheck` | `tsc --noEmit` over src, tests and demo |
| `npm run build` | Emits `dist/` (ESM + `.d.ts`) |
| `npm run dev` | Demo page at http://localhost:5173 (mock adapters unless endpoints are set) |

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
then mock.

| Variable | Where | Effect |
|---|---|---|
| `CAPTURE_OCR_ENDPOINT`, `CAPTURE_STT_ENDPOINT` | browser or server | POST media to your server (`createRemoteOcr/Stt`) |
| `GOOGLE_VISION_API_KEY` | server | Google Cloud Vision `DOCUMENT_TEXT_DETECTION` |
| `DEEPGRAM_API_KEY` | server | Deepgram `nova-3-general`, with language detection |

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
  shapes with a stubbed `fetch`, not against the live services.
