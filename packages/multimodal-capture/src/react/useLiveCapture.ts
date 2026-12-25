import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { EMPTY_FRAME_STATS, type FrameOutcome, type FrameStats } from "../capture/frames.js";
import { connectLiveProcessing, type LiveProcessing, type LiveProcessingOptions } from "../capture/live.js";
import { CaptureSession, type CaptureKind, type CaptureSnapshot, type MediaDevicesLike } from "../capture/session.js";
import type { CapturePipeline } from "../pipeline.js";
import type { CaptureResult } from "../types.js";

export interface LiveCaptureDeps {
  mediaDevices?: MediaDevicesLike;
  createFrameSource?: LiveProcessingOptions["createFrameSource"];
  createAudioRecorder?: LiveProcessingOptions["createAudioRecorder"];
}

export interface UseLiveCaptureOptions extends LiveCaptureDeps {
  kind: CaptureKind;
  /** Keep this stable (memoise it): a new pipeline restarts processing. */
  pipeline: CapturePipeline;
  onResult: (result: CaptureResult) => void;
  /** Automatic frame sampling; `null` = manual "Capture frame" only. */
  intervalMs?: number | null;
}

export interface LiveCaptureControls {
  snapshot: CaptureSnapshot;
  stats: FrameStats;
  pending: number;
  lastFrame: FrameOutcome | null;
  /** Call from a click handler: browsers require a user gesture for screen capture. */
  start(): void;
  pause(): void;
  resume(): void;
  stop(): void;
  revoke(): void;
  setConsent(consented: boolean): void;
  captureNow(): Promise<FrameOutcome>;
}

/**
 * React binding for a CaptureSession plus live OCR/STT. Never starts capture
 * on its own, and releases the device on unmount.
 */
export function useLiveCapture(options: UseLiveCaptureOptions): LiveCaptureControls {
  const { kind, pipeline, intervalMs } = options;
  const [session] = useState(
    () => new CaptureSession({ kind, ...(options.mediaDevices ? { mediaDevices: options.mediaDevices } : {}) }),
  );
  const snapshot = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot);
  const [stats, setStats] = useState<FrameStats>(EMPTY_FRAME_STATS);
  const [pending, setPending] = useState(0);
  const [lastFrame, setLastFrame] = useState<FrameOutcome | null>(null);
  const latest = useRef(options);
  const live = useRef<LiveProcessing | null>(null);

  useEffect(() => {
    latest.current = options;
  });

  useEffect(() => {
    const { createFrameSource, createAudioRecorder } = latest.current;
    const connection = connectLiveProcessing({
      session,
      pipeline,
      intervalMs: intervalMs === undefined ? 2000 : intervalMs,
      onResult: (result) => latest.current.onResult(result),
      onStats: setStats,
      onPendingChange: setPending,
      ...(createFrameSource ? { createFrameSource } : {}),
      ...(createAudioRecorder ? { createAudioRecorder } : {}),
    });
    live.current = connection;
    return () => {
      connection.disconnect();
      live.current = null;
      session.stop();
    };
  }, [session, pipeline, intervalMs]);

  const start = useCallback(() => {
    setLastFrame(null);
    // Failures are reflected in `snapshot.error`.
    session.start().catch(() => undefined);
  }, [session]);

  const captureNow = useCallback(async () => {
    const outcome = (await live.current?.captureNow()) ?? "unavailable";
    setLastFrame(outcome);
    return outcome;
  }, []);

  return {
    snapshot,
    stats,
    pending,
    lastFrame,
    start,
    pause: useCallback(() => session.pause(), [session]),
    resume: useCallback(() => session.resume(), [session]),
    stop: useCallback(() => session.stop(), [session]),
    revoke: useCallback(() => session.revoke(), [session]),
    setConsent: useCallback((consented: boolean) => (consented ? session.grantConsent() : session.revoke()), [session]),
    captureNow,
  };
}
