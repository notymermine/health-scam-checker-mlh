import { CaptureError } from "../errors.js";
import {
  FINGERPRINT_HEIGHT,
  FINGERPRINT_WIDTH,
  fingerprintFromRgba,
  type FrameSource,
  type SampledFrame,
} from "./frames.js";

/** Frames stay in canvas memory; nothing is written to storage. */
function createFrameCanvas(maxDimension: number) {
  const full = document.createElement("canvas");
  const small = document.createElement("canvas");
  small.width = FINGERPRINT_WIDTH;
  small.height = FINGERPRINT_HEIGHT;
  const fullCtx = full.getContext("2d");
  const smallCtx = small.getContext("2d", { willReadFrequently: true });
  if (!fullCtx || !smallCtx) throw new CaptureError("unsupported", "Canvas 2D isn't available.");
  smallCtx.imageSmoothingQuality = "high";

  return {
    draw(video: HTMLVideoElement): SampledFrame | null {
      const { videoWidth: w, videoHeight: h } = video;
      if (!w || !h) return null;
      const scale = Math.min(1, maxDimension / Math.max(w, h));
      const width = Math.round(w * scale);
      const height = Math.round(h * scale);
      if (full.width !== width || full.height !== height) {
        full.width = width;
        full.height = height;
      }
      fullCtx.drawImage(video, 0, 0, width, height);
      smallCtx.drawImage(full, 0, 0, FINGERPRINT_WIDTH, FINGERPRINT_HEIGHT);
      const fingerprint = fingerprintFromRgba(
        smallCtx.getImageData(0, 0, FINGERPRINT_WIDTH, FINGERPRINT_HEIGHT).data,
      );
      return {
        fingerprint,
        capturedAt: Date.now(),
        encode: () =>
          new Promise<Blob>((resolve, reject) =>
            full.toBlob(
              (blob) => (blob ? resolve(blob) : reject(new CaptureError("processing-failed"))),
              "image/jpeg",
              0.92,
            ),
          ),
      };
    },
    clear() {
      full.width = 0;
      full.height = 0;
      small.width = 0;
      small.height = 0;
    },
  };
}

export interface StreamFrameSourceOptions {
  /** Longest edge of frames sent to OCR. */
  maxDimension?: number;
}

/** Reads frames from a live camera or screen MediaStream. */
export function createStreamFrameSource(stream: MediaStream, options: StreamFrameSourceOptions = {}): FrameSource {
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.srcObject = stream;
  // play() returns undefined in some older engines, so wrap it.
  const ready = Promise.resolve()
    .then(() => video.play())
    .catch(() => undefined);
  const canvas = createFrameCanvas(options.maxDimension ?? 1920);
  let disposed = false;

  return {
    async grab() {
      await ready;
      if (disposed || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return null;
      return canvas.draw(video);
    },
    dispose() {
      disposed = true;
      video.pause();
      video.srcObject = null;
      canvas.clear();
    },
  };
}

export interface VideoFrameReadOptions {
  everyMs?: number;
  maxFrames?: number;
  maxDimension?: number;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export type VideoFrameReader = (video: Blob, options?: VideoFrameReadOptions) => AsyncIterable<SampledFrame>;

/**
 * Seeks through an uploaded video and yields frames. The object URL is
 * revoked and the element emptied when iteration ends, including on error.
 */
export const readVideoFrames: VideoFrameReader = async function* (video, options = {}) {
  const { everyMs = 2000, maxFrames = 60, maxDimension = 1920, signal, timeoutMs = 10_000 } = options;
  const url = URL.createObjectURL(video);
  const el = document.createElement("video");
  el.muted = true;
  el.playsInline = true;
  el.preload = "auto";
  const canvas = createFrameCanvas(maxDimension);
  try {
    const loaded = waitFor(el, "loadedmetadata", timeoutMs);
    el.src = url;
    await loaded;
    let duration = el.duration;
    if (!Number.isFinite(duration)) {
      // MediaRecorder output often has no duration header until you seek to the end.
      const seeked = waitFor(el, "seeked", timeoutMs);
      el.currentTime = 1e7;
      await seeked;
      duration = el.duration;
    }
    if (!Number.isFinite(duration) || duration <= 0) return;

    const step = Math.max(everyMs / 1000, duration / maxFrames);
    // Start just past 0: assigning the current position may not fire "seeked".
    for (let t = Math.min(0.05, duration / 2), n = 0; t < duration && n < maxFrames; t += step, n++) {
      signal?.throwIfAborted();
      const seeked = waitFor(el, "seeked", timeoutMs);
      el.currentTime = t;
      await seeked;
      const frame = canvas.draw(el);
      if (frame) yield frame;
    }
  } finally {
    el.removeAttribute("src");
    el.load();
    URL.revokeObjectURL(url);
    canvas.clear();
  }
};

function waitFor(el: HTMLMediaElement, event: string, timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const done = (fn: () => void) => {
      clearTimeout(timer);
      el.removeEventListener(event, onEvent);
      el.removeEventListener("error", onError);
      fn();
    };
    const onEvent = () => done(resolve);
    const onError = () =>
      done(() => reject(new CaptureError("unsupported-format", "This browser can't decode the video.")));
    const timer = setTimeout(
      () => done(() => reject(new CaptureError("processing-failed", `Timed out waiting for "${event}".`))),
      timeoutMs,
    );
    el.addEventListener(event, onEvent);
    el.addEventListener("error", onError);
  });
}
