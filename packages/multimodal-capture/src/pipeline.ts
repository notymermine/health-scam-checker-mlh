import { readVideoFrames as browserReadVideoFrames, type VideoFrameReader } from "./capture/browser-frames.js";
import { FrameDeduper, isBlankFingerprint } from "./capture/frames.js";
import { validateUpload, type UploadKind } from "./capture/upload.js";
import type { SourceType } from "./contract.js";
import { AdapterError } from "./adapters/http.js";
import { isAbortError } from "./errors.js";
import { extractClaims, issue, type ExtractOptions } from "./extraction/extract.js";
import type {
  CaptureResult,
  ExtractedClaim,
  FieldEvidence,
  IssueCode,
  OcrAdapter,
  ProductEvidence,
  SttAdapter,
  Transcript,
} from "./types.js";

export interface PipelineOptions {
  ocr: OcrAdapter;
  stt: SttAdapter;
  extraction?: ExtractOptions;
  maxUploadBytes?: Partial<Record<UploadKind, number>>;
  /** Frame sampling for uploaded videos. */
  video?: { everyMs?: number; maxFrames?: number };
  /** Override for tests or non-DOM runtimes. */
  readVideoFrames?: VideoFrameReader;
}

export interface ProcessOptions {
  signal?: AbortSignal;
}

export interface CapturePipeline {
  readonly ocr: OcrAdapter;
  readonly stt: SttAdapter;
  processImage(image: Blob, options?: ProcessOptions & { sourceType?: "image" | "screen" }): Promise<CaptureResult>;
  processAudio(audio: Blob, options?: ProcessOptions & { sourceType?: "audio" | "video" | "screen" }): Promise<CaptureResult>;
  /** Speech-to-text on the soundtrack plus OCR on de-duplicated frames. */
  processVideo(video: Blob, options?: ProcessOptions): Promise<CaptureResult>;
  processText(text: string): CaptureResult;
  /** Validates the file first; throws a CaptureError for unsupported, empty or oversized files. */
  processUpload(file: Blob, options?: ProcessOptions): Promise<CaptureResult>;
}

/**
 * Media → OCR/STT → claim extraction. Media is only held for the duration of
 * a call: nothing is written to storage, and results contain text, never media.
 */
export function createCapturePipeline(options: PipelineOptions): CapturePipeline {
  const { ocr, stt, extraction } = options;
  const readFrames = options.readVideoFrames ?? browserReadVideoFrames;

  const recognise = async (
    adapter: OcrAdapter | SttAdapter,
    failure: IssueCode,
    sourceType: SourceType,
    run: () => Promise<Transcript>,
  ): Promise<CaptureResult> => {
    try {
      const transcript = await run();
      return { sourceType, ...extractClaims(transcript, sourceType, extraction), mock: transcript.mock };
    } catch (error) {
      // A live provider failing never falls back to mock text: that would invent claims.
      const code = isAbortError(error) ? "aborted" : isRateLimited(error) ? "rate-limited" : failure;
      return failed(sourceType, code, adapter.mock);
    }
  };

  const runOcr = (image: Blob, sourceType: SourceType, signal?: AbortSignal) =>
    recognise(ocr, "ocr-failed", sourceType, () => ocr.recognize(image, signal ? { signal } : {}));
  const runStt = (media: Blob, sourceType: SourceType, signal?: AbortSignal) =>
    recognise(stt, "stt-failed", sourceType, () => stt.transcribe(media, signal ? { signal } : {}));

  const processImage: CapturePipeline["processImage"] = (image, { signal, sourceType = "image" } = {}) =>
    runOcr(image, sourceType, signal);

  const processAudio: CapturePipeline["processAudio"] = (audio, { signal, sourceType = "audio" } = {}) =>
    runStt(audio, sourceType, signal);

  const processVideo: CapturePipeline["processVideo"] = async (video, { signal } = {}) => {
    const parts: CaptureResult[] = [await runStt(video, "video", signal)];
    const deduper = new FrameDeduper();
    try {
      for await (const frame of readFrames(video, { ...options.video, ...(signal ? { signal } : {}) })) {
        if (signal?.aborted) break;
        if (isBlankFingerprint(frame.fingerprint) || deduper.isDuplicate(frame.fingerprint)) continue;
        deduper.remember(frame.fingerprint);
        parts.push(await runOcr(await frame.encode(), "video", signal));
      }
      if (signal?.aborted) parts.push(failed("video", "aborted", ocr.mock));
    } catch (error) {
      parts.push(failed("video", isAbortError(error) ? "aborted" : "video-decode-failed", ocr.mock));
    }
    return mergeResults("video", parts);
  };

  const processText: CapturePipeline["processText"] = (text) => ({
    sourceType: "text",
    ...extractClaims({ text, provider: "user-input", mock: false }, "text", extraction),
    mock: false,
  });

  const processUpload: CapturePipeline["processUpload"] = async (file, processOptions = {}) => {
    const { kind } = await validateUpload(file, options.maxUploadBytes);
    if (kind === "image") return processImage(file, { ...processOptions, sourceType: "image" });
    if (kind === "audio") return processAudio(file, { ...processOptions, sourceType: "audio" });
    return processVideo(file, processOptions);
  };

  return { ocr, stt, processImage, processAudio, processVideo, processText, processUpload };
}

function failed(sourceType: SourceType, code: IssueCode, mock: boolean): CaptureResult {
  return { sourceType, claims: [], issues: [issue(code)], mock };
}

function isRateLimited(error: unknown): boolean {
  return error instanceof AdapterError && error.status === 429;
}

function mergeProducts(parts: readonly CaptureResult[]): ProductEvidence | undefined {
  const withProduct = parts.flatMap((p) => (p.product ? [p.product] : []));
  if (withProduct.length === 0) return undefined;
  const names = new Map<string, FieldEvidence>();
  for (const evidence of withProduct.flatMap((p) => p.names)) {
    const key = evidence.value.toLocaleLowerCase();
    const existing = names.get(key);
    if (!existing || (existing.certainty !== "exact" && evidence.certainty === "exact")) names.set(key, evidence);
  }
  const ranked = [...names.values()];
  const declaredCategory = withProduct.find((p) => p.declaredCategory)?.declaredCategory;
  const merged: ProductEvidence = {
    names: [...ranked.filter((e) => e.certainty === "exact"), ...ranked.filter((e) => e.certainty !== "exact")],
  };
  if (declaredCategory) merged.declaredCategory = declaredCategory;
  return merged;
}

/** Combines partial results, keeping one copy of each claim and each issue. */
export function mergeResults(sourceType: SourceType, parts: readonly CaptureResult[]): CaptureResult {
  const claims = new Map<string, ExtractedClaim>();
  for (const part of parts) {
    for (const item of part.claims) {
      const existing = claims.get(item.claim.claimId);
      if (!existing || (existing.status === "uncertain" && item.status === "exact")) claims.set(item.claim.claimId, item);
    }
  }
  const issues = new Map(parts.flatMap((p) => p.issues).map((i) => [i.code, i]));
  if (claims.size > 0) {
    issues.delete("no-claim-found");
    issues.delete("no-text");
  }
  const merged: CaptureResult = {
    sourceType,
    claims: [...claims.values()],
    issues: [...issues.values()],
    mock: parts.some((p) => p.mock),
  };
  const product = mergeProducts(parts);
  if (product) merged.product = product;
  return merged;
}
