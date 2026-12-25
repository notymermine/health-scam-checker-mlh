import type { CapturePipeline } from "../pipeline.js";
import type { CaptureResult } from "../types.js";
import { createAudioSegmentRecorder, type AudioRecorder, type AudioRecorderOptions } from "./audio-recorder.js";
import { createStreamFrameSource } from "./browser-frames.js";
import { EMPTY_FRAME_STATS, FrameDeduper, FrameSampler, type FrameOutcome, type FrameSource, type FrameStats } from "./frames.js";
import type { CaptureSession, CaptureState } from "./session.js";

export interface LiveProcessingOptions {
  session: CaptureSession;
  pipeline: CapturePipeline;
  /** Defaults to "screen" for screen sessions and "image" for camera stills. */
  sourceType?: "image" | "screen";
  /** Automatic frame sampling interval; `null` = only when `captureNow()` is called. */
  intervalMs?: number | null;
  onResult: (result: CaptureResult) => void;
  onStats?: (stats: FrameStats) => void;
  /** Number of frames/segments currently being processed. */
  onPendingChange?: (pending: number) => void;
  onError?: (error: unknown) => void;
  createFrameSource?: (stream: MediaStream) => FrameSource;
  createAudioRecorder?: (stream: MediaStream, options: AudioRecorderOptions) => AudioRecorder | null;
}

export interface LiveProcessing {
  captureNow(): Promise<FrameOutcome>;
  /** Resolves when every in-flight frame and audio segment has finished processing. */
  whenIdle(): Promise<void>;
  disconnect(): void;
}

/**
 * Runs OCR (sampled frames) and STT (audio segments) while a session is live.
 *
 * - pause: sampling and recording pause
 * - stop / unexpected end: sampling stops; audio recorded so far is still transcribed
 * - revoke / disconnect: everything stops, buffered audio is dropped and in-flight
 *   requests are aborted, so no results arrive afterwards
 */
export function connectLiveProcessing(options: LiveProcessingOptions): LiveProcessing {
  const { session, pipeline, onResult } = options;
  const sourceType = options.sourceType ?? (session.getSnapshot().kind === "screen" ? "screen" : "image");
  const intervalMs = options.intervalMs === undefined ? 2000 : options.intervalMs;
  const createFrameSource = options.createFrameSource ?? ((stream) => createStreamFrameSource(stream));
  const createRecorder = options.createAudioRecorder ?? createAudioSegmentRecorder;
  const deduper = new FrameDeduper();

  let sampler: FrameSampler | null = null;
  let source: FrameSource | null = null;
  let recorder: AudioRecorder | null = null;
  let abort = new AbortController();
  const inFlight = new Set<Promise<unknown>>();

  const track = <T>(work: Promise<T>): Promise<T> => {
    inFlight.add(work);
    options.onPendingChange?.(inFlight.size);
    void work.finally(() => {
      inFlight.delete(work);
      options.onPendingChange?.(inFlight.size);
    }).catch(() => undefined);
    return work;
  };

  const deliver = (signal: AbortSignal) => (result: CaptureResult) => {
    if (!signal.aborted) onResult(result);
  };

  const begin = (stream: MediaStream) => {
    abort = new AbortController();
    const { signal } = abort;
    deduper.reset();
    source = createFrameSource(stream);
    sampler = new FrameSampler({
      source,
      intervalMs,
      deduper,
      onFrame: (image) => track(pipeline.processImage(image, { sourceType, signal }).then(deliver(signal))),
      onStats: options.onStats ?? (() => undefined),
      onError: options.onError ?? (() => undefined),
    });
    sampler.start();
    options.onStats?.(EMPTY_FRAME_STATS);
    const audioSourceType = sourceType === "screen" ? "screen" : "audio";
    recorder = createRecorder(stream, {
      onSegment: (audio) =>
        track(pipeline.processAudio(audio, { sourceType: audioSourceType, signal }).then(deliver(signal))),
      ...(options.onError ? { onError: options.onError } : {}),
    });
    recorder?.start();
  };

  const halt = (discard: boolean) => {
    sampler?.stop();
    source?.dispose();
    sampler = null;
    source = null;
    if (discard) {
      recorder?.discard();
      abort.abort();
    } else if (recorder) {
      void track(recorder.finish());
    }
    recorder = null;
  };

  const pause = () => {
    sampler?.pause();
    recorder?.pause();
  };

  let previous: CaptureState = session.getSnapshot().state;
  const onChange = () => {
    const { state, stream } = session.getSnapshot();
    if (state === previous) return;
    const before = previous;
    previous = state;
    if (state === "live" && before === "paused") {
      sampler?.resume();
      recorder?.resume();
    } else if (state === "live" && stream) {
      begin(stream);
    } else if (state === "paused") {
      pause();
    } else if (before === "live" || before === "paused") {
      halt(state === "revoked");
    } else if (state === "revoked") {
      abort.abort();
    }
  };
  const unsubscribe = session.subscribe(onChange);

  // Connecting to a session that is already running (e.g. after a hot reload).
  const initial = session.getSnapshot();
  if ((initial.state === "live" || initial.state === "paused") && initial.stream) begin(initial.stream);
  if (initial.state === "paused") pause();

  return {
    captureNow: () => sampler?.captureNow() ?? Promise.resolve("unavailable"),
    async whenIdle() {
      while (inFlight.size) await Promise.allSettled([...inFlight]);
    },
    disconnect() {
      unsubscribe();
      halt(true);
    },
  };
}
