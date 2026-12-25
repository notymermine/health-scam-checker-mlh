/**
 * Frame fingerprinting, duplicate detection and interval sampling.
 *
 * A fingerprint is a small grayscale thumbnail. It is fine enough that a
 * changed subtitle line registers as a new frame (a coarse perceptual hash
 * would miss it), and coarse enough that video compression noise doesn't.
 */
export const FINGERPRINT_WIDTH = 64;
export const FINGERPRINT_HEIGHT = 36;
const CELLS = FINGERPRINT_WIDTH * FINGERPRINT_HEIGHT;

export function fingerprintFromRgba(rgba: ArrayLike<number>): Uint8Array {
  if (rgba.length !== CELLS * 4) {
    throw new RangeError(`Expected ${CELLS * 4} RGBA values, got ${rgba.length}.`);
  }
  const out = new Uint8Array(CELLS);
  for (let i = 0; i < CELLS; i++) {
    const o = i * 4;
    out[i] = Math.round(0.299 * rgba[o]! + 0.587 * rgba[o + 1]! + 0.114 * rgba[o + 2]!);
  }
  return out;
}

/** Fraction of cells whose brightness differs by more than `tolerance`. */
export function changedRatio(a: Uint8Array, b: Uint8Array, tolerance = 12): number {
  if (a.length !== b.length) return 1;
  let changed = 0;
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i]! - b[i]!) > tolerance) changed++;
  return changed / a.length;
}

/** Uniform frames (black screen, lens cap, DRM-blanked video) carry no text. */
export function isBlankFingerprint(fingerprint: Uint8Array, minRange = 10): boolean {
  let min = 255;
  let max = 0;
  for (const v of fingerprint) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  return max - min < minRange;
}

export interface FrameDeduperOptions {
  tolerance?: number;
  /** Frames with at most this fraction of changed cells count as duplicates. */
  maxChangedRatio?: number;
  /** How many recently accepted frames to compare against (catches A/B/A carousels). */
  window?: number;
}

export class FrameDeduper {
  readonly #tolerance: number;
  readonly #maxChangedRatio: number;
  readonly #window: number;
  #recent: Uint8Array[] = [];

  constructor(options: FrameDeduperOptions = {}) {
    this.#tolerance = options.tolerance ?? 12;
    this.#maxChangedRatio = options.maxChangedRatio ?? 0.002;
    this.#window = options.window ?? 8;
  }

  isDuplicate(fingerprint: Uint8Array): boolean {
    return this.#recent.some((seen) => changedRatio(seen, fingerprint, this.#tolerance) <= this.#maxChangedRatio);
  }

  remember(fingerprint: Uint8Array): void {
    this.#recent.push(fingerprint);
    if (this.#recent.length > this.#window) this.#recent.shift();
  }

  reset(): void {
    this.#recent = [];
  }
}

export interface SampledFrame {
  fingerprint: Uint8Array;
  capturedAt: number;
  /** Encodes the frame as an image. Only called for frames that will be processed. */
  encode(): Promise<Blob>;
}

export interface FrameSource {
  grab(): Promise<SampledFrame | null>;
  dispose(): void;
}

export type FrameOutcome = "accepted" | "duplicate" | "blank" | "unavailable" | "busy";

export interface FrameStats {
  sampled: number;
  accepted: number;
  duplicates: number;
  blank: number;
}

export const EMPTY_FRAME_STATS: FrameStats = Object.freeze({ sampled: 0, accepted: 0, duplicates: 0, blank: 0 });

export interface FrameSamplerOptions {
  source: FrameSource;
  onFrame: (image: Blob, frame: SampledFrame) => Promise<void>;
  /** Automatic sampling interval; `null` samples only on `captureNow()`. */
  intervalMs: number | null;
  deduper?: FrameDeduper;
  onStats?: (stats: FrameStats) => void;
  onError?: (error: unknown) => void;
}

/**
 * Pulls frames from a source on an interval, skipping blank and duplicate
 * frames. The next sample is scheduled only after the previous frame has been
 * processed, so a slow OCR provider can't pile up requests.
 */
export class FrameSampler {
  readonly #options: FrameSamplerOptions;
  readonly #deduper: FrameDeduper;
  #stats: FrameStats = { ...EMPTY_FRAME_STATS };
  #running = false;
  #paused = false;
  #busy = false;
  #timer: ReturnType<typeof setTimeout> | null = null;

  constructor(options: FrameSamplerOptions) {
    this.#options = options;
    this.#deduper = options.deduper ?? new FrameDeduper();
  }

  get stats(): FrameStats {
    return { ...this.#stats };
  }

  start(): void {
    if (this.#running) return;
    this.#running = true;
    this.#paused = false;
    this.#schedule();
  }

  pause(): void {
    this.#paused = true;
  }

  resume(): void {
    this.#paused = false;
  }

  stop(): void {
    this.#running = false;
    if (this.#timer !== null) clearTimeout(this.#timer);
    this.#timer = null;
  }

  async captureNow(): Promise<FrameOutcome> {
    if (!this.#running || this.#paused) return "unavailable";
    if (this.#busy) return "busy";
    this.#busy = true;
    try {
      const frame = await this.#options.source.grab();
      if (!frame || !this.#running || this.#paused) return "unavailable";
      this.#stats.sampled++;
      if (isBlankFingerprint(frame.fingerprint)) {
        this.#stats.blank++;
        return "blank";
      }
      if (this.#deduper.isDuplicate(frame.fingerprint)) {
        this.#stats.duplicates++;
        return "duplicate";
      }
      this.#deduper.remember(frame.fingerprint);
      this.#stats.accepted++;
      const image = await frame.encode();
      if (!this.#running) return "unavailable";
      await this.#options.onFrame(image, frame);
      return "accepted";
    } finally {
      this.#busy = false;
      this.#options.onStats?.(this.stats);
    }
  }

  #schedule(): void {
    const { intervalMs } = this.#options;
    if (!this.#running || intervalMs === null) return;
    this.#timer = setTimeout(async () => {
      this.#timer = null;
      if (!this.#paused) {
        try {
          await this.captureNow();
        } catch (error) {
          this.#options.onError?.(error);
        }
      }
      this.#schedule();
    }, intervalMs);
  }
}
