import { describe, expect, it, vi } from "vitest";
import { createMockOcr, createMockStt } from "../src/adapters/mock.js";
import { createAudioSegmentRecorder } from "../src/capture/audio-recorder.js";
import { connectLiveProcessing } from "../src/capture/live.js";
import { CaptureSession } from "../src/capture/session.js";
import { createCapturePipeline } from "../src/pipeline.js";
import type { CaptureResult, OcrAdapter } from "../src/types.js";
import {
  asRecorderConstructor,
  deferred,
  devicesReturning,
  FakeMediaRecorder,
  fakeFrameSource,
  fakeStream,
  findMedia,
  texturedFingerprint,
} from "./helpers/fake-media.js";

interface SetupOptions {
  audio?: number;
  frames?: Uint8Array[];
  ocr?: OcrAdapter;
  start?: boolean;
}

async function setup({ audio = 0, frames = [texturedFingerprint(1)], ocr = createMockOcr(), start = true }: SetupOptions = {}) {
  vi.useFakeTimers();
  FakeMediaRecorder.instances = [];
  const stream = fakeStream({ video: 1, audio });
  const devices = devicesReturning(stream);
  const session = new CaptureSession({ kind: "screen", mediaDevices: devices.devices });
  const stt = createMockStt();
  const recognize = vi.spyOn(ocr, "recognize");
  const transcribe = vi.spyOn(stt, "transcribe");
  const source = fakeFrameSource(frames);
  const createFrameSource = vi.fn(() => source);
  const results: CaptureResult[] = [];
  const live = connectLiveProcessing({
    session,
    pipeline: createCapturePipeline({ ocr, stt }),
    intervalMs: 1000,
    onResult: (r) => results.push(r),
    createFrameSource,
    createAudioRecorder: (s, options) =>
      createAudioSegmentRecorder(s, { ...options, Recorder: asRecorderConstructor, createStream: () => s }),
  });
  if (start) {
    session.grantConsent();
    await session.start();
  }
  return { session, stream, devices, source, createFrameSource, results, live, recognize, transcribe };
}

describe("live processing", () => {
  it("does nothing until the user starts capture", async () => {
    const { devices, createFrameSource } = await setup({ start: false });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(devices.getDisplayMedia).not.toHaveBeenCalled();
    expect(createFrameSource).not.toHaveBeenCalled();
  });

  it("runs OCR on sampled screen frames and tags claims as screen captures", async () => {
    const { results, live } = await setup();
    await vi.advanceTimersByTimeAsync(1000);
    await live.whenIdle();
    expect(results).toHaveLength(1);
    expect(results[0]!.claims[0]!.claim).toMatchObject({ sourceType: "screen" });
    expect(results[0]!.mock).toBe(true);
  });

  it("sends a repeated frame to OCR only once", async () => {
    const same = texturedFingerprint(2);
    const { recognize, source, results, live } = await setup({ frames: [same, same, same, same, same] });
    await vi.advanceTimersByTimeAsync(5000);
    await live.whenIdle();
    expect(source.grabs).toBe(5);
    expect(recognize).toHaveBeenCalledTimes(1);
    expect(results).toHaveLength(1);
  });

  it("stops sampling and recording while paused", async () => {
    const { session, source } = await setup({ audio: 1, frames: [texturedFingerprint(1), texturedFingerprint(2)] });
    await vi.advanceTimersByTimeAsync(1000);
    session.pause();
    await vi.advanceTimersByTimeAsync(5000);
    expect(source.grabs).toBe(1);
    expect(FakeMediaRecorder.instances[0]!.state).toBe("paused");

    session.resume();
    await vi.advanceTimersByTimeAsync(1000);
    expect(source.grabs).toBe(2);
    expect(FakeMediaRecorder.instances[0]!.state).toBe("recording");
  });

  it("transcribes audio recorded so far when the user stops", async () => {
    const { session, transcribe, results, live } = await setup({ audio: 1 });
    session.stop();
    await live.whenIdle();
    expect(transcribe).toHaveBeenCalledTimes(1);
    expect(results.some((r) => r.claims.some((c) => c.transcript.provider === "mock-stt"))).toBe(true);
  });

  it("keeps what was captured and halts cleanly when the stream ends unexpectedly", async () => {
    const { stream, session, source, transcribe, results, live } = await setup({ audio: 1 });
    await vi.advanceTimersByTimeAsync(1000);

    stream.fakeTracks[0]!.endUnexpectedly(); // e.g. the user clicked the browser's "Stop sharing"
    await live.whenIdle();

    expect(session.getSnapshot().state).toBe("interrupted");
    expect(stream.fakeTracks.every((t) => t.readyState === "ended")).toBe(true);
    expect(source.disposed).toBe(true);
    // The frame captured before the interruption and the partial audio are both processed.
    expect(results.map((r) => r.claims[0]?.transcript.provider)).toEqual(["mock-ocr", "mock-stt"]);
    expect(transcribe).toHaveBeenCalledTimes(1);

    const grabs = source.grabs;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(source.grabs).toBe(grabs);
  });

  it("on revoke, drops buffered audio and discards results still in flight", async () => {
    const gate = deferred<void>();
    const slowOcr: OcrAdapter = {
      ...createMockOcr(),
      async recognize(_image, options) {
        await gate.promise;
        options?.signal?.throwIfAborted();
        return { text: "Cures diabetes.", provider: "slow", mock: false };
      },
    };
    const { session, transcribe, results, live } = await setup({ audio: 1, ocr: slowOcr });
    await vi.advanceTimersByTimeAsync(1000); // a frame is now waiting on OCR

    session.revoke();
    gate.resolve();
    await live.whenIdle();
    await vi.advanceTimersByTimeAsync(5000);

    expect(transcribe).not.toHaveBeenCalled();
    expect(results).toEqual([]);
    expect(session.getSnapshot()).toMatchObject({ state: "revoked", consented: false });
  });

  it("disconnecting stops everything without delivering more results", async () => {
    const { live, source, results } = await setup({ audio: 1 });
    live.disconnect();
    await vi.advanceTimersByTimeAsync(5000);
    await live.whenIdle();
    expect(source.disposed).toBe(true);
    expect(results).toEqual([]);
  });

  it("never writes media or results to browser storage, and results hold no media", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const createObjectURL = vi.fn();
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL }));
    const { session, results, live } = await setup({ audio: 1 });
    await vi.advanceTimersByTimeAsync(3000);
    session.stop();
    await live.whenIdle();

    expect(results.length).toBeGreaterThan(0);
    expect(setItem).not.toHaveBeenCalled();
    expect(createObjectURL).not.toHaveBeenCalled();
    expect(findMedia(results)).toEqual([]);
    vi.unstubAllGlobals();
  });
});

describe("audio segment recorder", () => {
  it("splits long recordings into self-contained segments", async () => {
    vi.useFakeTimers();
    FakeMediaRecorder.instances = [];
    const stream = fakeStream({ video: 0, audio: 1 });
    const onSegment = vi.fn(async () => undefined);
    const recorder = createAudioSegmentRecorder(stream, {
      onSegment,
      maxSegmentMs: 1000,
      Recorder: asRecorderConstructor,
      createStream: () => stream,
    })!;
    recorder.start();
    await vi.advanceTimersByTimeAsync(2500);
    await recorder.finish();
    expect(FakeMediaRecorder.instances).toHaveLength(3);
    expect(onSegment).toHaveBeenCalledTimes(3);
  });

  it("returns null for a stream without audio", () => {
    expect(createAudioSegmentRecorder(fakeStream(), { onSegment: async () => undefined, Recorder: asRecorderConstructor })).toBeNull();
  });

  it("discard drops the recording", async () => {
    const stream = fakeStream({ video: 0, audio: 1 });
    const onSegment = vi.fn(async () => undefined);
    const recorder = createAudioSegmentRecorder(stream, { onSegment, Recorder: asRecorderConstructor, createStream: () => stream })!;
    recorder.start();
    recorder.discard();
    await Promise.resolve();
    await Promise.resolve();
    expect(onSegment).not.toHaveBeenCalled();
  });
});
