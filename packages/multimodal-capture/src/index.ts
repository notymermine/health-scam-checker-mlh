export type { CapturedClaim, SourceType } from "./contract.js";
export * from "./types.js";
export { CaptureError, type CaptureErrorCode } from "./errors.js";

export {
  CaptureSession,
  isActiveState,
  type CaptureKind,
  type CaptureSessionOptions,
  type CaptureSnapshot,
  type CaptureState,
  type MediaDevicesLike,
} from "./capture/session.js";
export { connectLiveProcessing, type LiveProcessing, type LiveProcessingOptions } from "./capture/live.js";
export {
  changedRatio,
  EMPTY_FRAME_STATS,
  fingerprintFromRgba,
  FrameDeduper,
  FrameSampler,
  isBlankFingerprint,
  type FrameOutcome,
  type FrameSource,
  type FrameStats,
  type SampledFrame,
} from "./capture/frames.js";
export { createStreamFrameSource, readVideoFrames, type VideoFrameReader } from "./capture/browser-frames.js";
export { createAudioSegmentRecorder, type AudioRecorder } from "./capture/audio-recorder.js";
export { DEFAULT_MAX_UPLOAD_BYTES, UPLOAD_ACCEPT, validateUpload, type UploadKind } from "./capture/upload.js";

export { createMockOcr, createMockStt, MOCK_OCR_TEXT, MOCK_STT_TEXT } from "./adapters/mock.js";
export { createGoogleVisionOcr } from "./adapters/google-vision.js";
export { createDeepgramStt } from "./adapters/deepgram.js";
export { createRemoteOcr, createRemoteStt } from "./adapters/remote.js";
export {
  createOcrFallback,
  createVlmOcr,
  parseVlmOutput,
  type OcrFallbackOptions,
  VLM_PRESETS,
  type VlmOcrOptions,
  type VlmPreset,
  type VlmPresetName,
} from "./adapters/vlm.js";
export { resolveAdapters, type CaptureEnv, type ResolvedAdapters } from "./adapters/resolve.js";
export { AdapterError } from "./adapters/http.js";

export { claimKey, extractClaims, ISSUE_MESSAGES, makeClaimId, type ExtractOptions } from "./extraction/extract.js";
export { detectLanguage } from "./extraction/language.js";
export { detectDeclaredCategory } from "./extraction/category.js";
export { createCapturePipeline, mergeResults, type CapturePipeline, type PipelineOptions } from "./pipeline.js";
export { acceptInferredField, ClaimCollector, toCapturedClaims } from "./claims.js";
// Plain text, no React: lets a server or native app show the same notice.
export { describeProcessing } from "./react/copy.js";
