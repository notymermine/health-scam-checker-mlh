export type CaptureErrorCode =
  | "consent-required"
  | "permission-denied"
  | "device-not-found"
  | "device-busy"
  | "unsupported"
  | "insecure-context"
  | "invalid-state"
  | "stream-ended"
  | "aborted"
  | "capture-failed"
  | "unsupported-format"
  | "empty-file"
  | "file-too-large"
  | "processing-failed";

const DEFAULT_MESSAGES: Record<CaptureErrorCode, string> = {
  "consent-required": "Capture needs your explicit permission first.",
  "permission-denied":
    "Permission was denied. You can allow access again from your browser's site settings.",
  "device-not-found": "No matching camera or screen source was found.",
  "device-busy": "The device is in use by another application or could not be started.",
  unsupported: "This browser does not support this kind of capture.",
  "insecure-context": "Capture is only available on secure (https) pages.",
  "invalid-state": "That action isn't available right now.",
  "stream-ended": "The capture stream ended unexpectedly.",
  aborted: "The operation was cancelled.",
  "capture-failed": "Capture could not be started.",
  "unsupported-format": "This file type isn't supported.",
  "empty-file": "The file is empty.",
  "file-too-large": "The file is too large.",
  "processing-failed": "The media could not be processed.",
};

export class CaptureError extends Error {
  readonly code: CaptureErrorCode;

  constructor(code: CaptureErrorCode, message?: string, options?: { cause?: unknown }) {
    super(message ?? DEFAULT_MESSAGES[code], options);
    this.name = "CaptureError";
    this.code = code;
  }
}

/** Maps a getUserMedia / getDisplayMedia rejection to a CaptureError. */
export function fromMediaError(error: unknown): CaptureError {
  if (error instanceof CaptureError) return error;
  const name = (error as { name?: unknown } | null)?.name;
  const options = { cause: error };
  switch (name) {
    case "NotAllowedError":
    case "PermissionDeniedError":
    case "SecurityError":
      return new CaptureError("permission-denied", undefined, options);
    case "NotFoundError":
    case "DevicesNotFoundError":
    case "OverconstrainedError":
      return new CaptureError("device-not-found", undefined, options);
    case "NotReadableError":
    case "TrackStartError":
    case "AbortError":
      return new CaptureError("device-busy", undefined, options);
    case "NotSupportedError":
      return new CaptureError("unsupported", undefined, options);
    default:
      return new CaptureError("capture-failed", undefined, options);
  }
}

export function isAbortError(error: unknown): boolean {
  if (error instanceof CaptureError) return error.code === "aborted";
  return (error as { name?: unknown } | null)?.name === "AbortError";
}
