import { vi } from "vitest";
import { FINGERPRINT_HEIGHT, FINGERPRINT_WIDTH, type FrameSource, type SampledFrame } from "../../src/capture/frames.js";
import type { MediaDevicesLike } from "../../src/capture/session.js";

export class FakeTrack extends EventTarget {
  enabled = true;
  readyState: "live" | "ended" = "live";
  stopCalls = 0;

  constructor(readonly kind: "video" | "audio") {
    super();
  }

  /** Like the real thing, stop() does NOT fire "ended". */
  stop() {
    this.stopCalls++;
    this.readyState = "ended";
    this.dispatchEvent(new Event("test:stopped"));
  }

  /** Simulates the browser ending the track: device unplugged, "Stop sharing" clicked, OS revoked access. */
  endUnexpectedly() {
    this.readyState = "ended";
    this.dispatchEvent(new Event("ended"));
  }
}

export interface FakeStream extends MediaStream {
  readonly fakeTracks: FakeTrack[];
}

export function fakeStream({ video = 1, audio = 0 }: { video?: number; audio?: number } = {}): FakeStream {
  const tracks = [
    ...Array.from({ length: video }, () => new FakeTrack("video")),
    ...Array.from({ length: audio }, () => new FakeTrack("audio")),
  ];
  return {
    fakeTracks: tracks,
    getTracks: () => [...tracks],
    getVideoTracks: () => tracks.filter((t) => t.kind === "video"),
    getAudioTracks: () => tracks.filter((t) => t.kind === "audio"),
  } as unknown as FakeStream;
}

export function mediaError(name: string): DOMException {
  return new DOMException(`${name} (simulated)`, name);
}

export function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

export function devicesReturning(stream: MediaStream | (() => Promise<MediaStream>)) {
  const get = typeof stream === "function" ? stream : () => Promise.resolve(stream);
  const getUserMedia = vi.fn((_constraints?: MediaStreamConstraints) => get());
  const getDisplayMedia = vi.fn((_options?: DisplayMediaStreamOptions) => get());
  return { devices: { getUserMedia, getDisplayMedia } as MediaDevicesLike, getUserMedia, getDisplayMedia };
}

export function devicesRejecting(name: string) {
  return devicesReturning(() => Promise.reject(mediaError(name)));
}

const CELLS = FINGERPRINT_WIDTH * FINGERPRINT_HEIGHT;

/** A textured frame: deterministic noise so it isn't "blank". */
export function texturedFingerprint(seed = 1): Uint8Array {
  const out = new Uint8Array(CELLS);
  let x = seed * 9973;
  for (let i = 0; i < CELLS; i++) {
    x = (x * 1103515245 + 12345) & 0x7fffffff;
    out[i] = 40 + (x % 160);
  }
  return out;
}

/** Same frame with a different subtitle line: only the bottom band of cells changes. */
export function withCaption(base: Uint8Array, shade: number): Uint8Array {
  const out = base.slice();
  const row = FINGERPRINT_HEIGHT - 3;
  for (let x = 16; x < 48; x++) out[row * FINGERPRINT_WIDTH + x] = shade;
  return out;
}

/** Re-encoding noise: every cell nudged by a few levels. */
export function withNoise(base: Uint8Array, amount = 5): Uint8Array {
  return base.map((v, i) => Math.max(0, Math.min(255, v + ((i % 3) - 1) * amount)));
}

export function frame(fingerprint: Uint8Array, label = "frame"): SampledFrame & { encode: ReturnType<typeof vi.fn> } {
  return {
    fingerprint,
    capturedAt: Date.now(),
    encode: vi.fn(async () => new Blob([label], { type: "image/jpeg" })),
  };
}

/** Yields the given frames in order, then keeps repeating the last one. */
export function fakeFrameSource(fingerprints: Uint8Array[]) {
  let i = 0;
  const source = {
    grabs: 0,
    disposed: false,
    frames: [] as ReturnType<typeof frame>[],
    async grab() {
      source.grabs++;
      if (source.disposed) return null;
      const f = frame(fingerprints[Math.min(i, fingerprints.length - 1)]!, `frame-${i}`);
      i++;
      source.frames.push(f);
      return f;
    },
    dispose() {
      source.disposed = true;
    },
  };
  return source satisfies FrameSource;
}

/**
 * MediaRecorder stand-in. Like Chrome, it stops by itself (firing
 * dataavailable then stop, asynchronously) once its tracks are stopped or end.
 */
export class FakeMediaRecorder {
  static instances: FakeMediaRecorder[] = [];
  static isTypeSupported = (type: string) => type.startsWith("audio/webm");

  state: "inactive" | "recording" | "paused" = "inactive";
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  readonly mimeType: string;

  constructor(
    readonly stream: MediaStream,
    options?: MediaRecorderOptions,
  ) {
    this.mimeType = options?.mimeType ?? "audio/webm";
    FakeMediaRecorder.instances.push(this);
    for (const track of stream.getTracks() as unknown as FakeTrack[]) {
      track.addEventListener("ended", () => this.#autoStop());
      track.addEventListener("test:stopped", () => this.#autoStop());
    }
  }

  start() {
    if (this.stream.getTracks().every((t) => t.readyState === "ended")) {
      throw new DOMException("No live tracks", "InvalidStateError");
    }
    this.state = "recording";
  }
  pause() {
    this.state = "paused";
  }
  resume() {
    this.state = "recording";
  }
  stop() {
    if (this.state === "inactive") throw new DOMException("Already stopped", "InvalidStateError");
    this.#finish();
  }

  #autoStop() {
    if (this.state !== "inactive") this.#finish();
  }

  #finish() {
    this.state = "inactive";
    queueMicrotask(() => {
      this.ondataavailable?.({ data: new Blob(["recorded-audio"], { type: this.mimeType }) });
      this.onstop?.();
    });
  }
}

export const asRecorderConstructor = FakeMediaRecorder as unknown as new (
  stream: MediaStream,
  options?: MediaRecorderOptions,
) => MediaRecorder;

/** Fails the test if any value reachable from `value` is media (Blob/File/ArrayBuffer/MediaStream). */
export function findMedia(value: unknown, path = "result", seen = new Set<unknown>()): string[] {
  if (value === null || typeof value !== "object" || seen.has(value)) return [];
  seen.add(value);
  if (value instanceof Blob || value instanceof ArrayBuffer || ArrayBuffer.isView(value)) return [path];
  if (typeof (value as { getTracks?: unknown }).getTracks === "function") return [path];
  return Object.entries(value).flatMap(([k, v]) => findMedia(v, `${path}.${k}`, seen));
}
