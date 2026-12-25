import { describe, expect, it, vi } from "vitest";
import {
  changedRatio,
  FINGERPRINT_HEIGHT,
  FINGERPRINT_WIDTH,
  fingerprintFromRgba,
  FrameDeduper,
  FrameSampler,
  isBlankFingerprint,
} from "../src/capture/frames.js";
import { deferred, fakeFrameSource, texturedFingerprint, withCaption, withNoise } from "./helpers/fake-media.js";

const CELLS = FINGERPRINT_WIDTH * FINGERPRINT_HEIGHT;

describe("fingerprints", () => {
  it("converts RGBA to luminance", () => {
    const rgba = new Uint8ClampedArray(CELLS * 4);
    rgba.set([255, 255, 255, 255, 255, 0, 0, 255]);
    const fp = fingerprintFromRgba(rgba);
    expect(fp[0]).toBe(255);
    expect(fp[1]).toBe(76);
    expect(fp[2]).toBe(0);
  });

  it("rejects pixel data of the wrong size", () => {
    expect(() => fingerprintFromRgba(new Uint8ClampedArray(16))).toThrow(RangeError);
  });

  it("detects uniform (blank) frames", () => {
    expect(isBlankFingerprint(new Uint8Array(CELLS).fill(3))).toBe(true);
    expect(isBlankFingerprint(texturedFingerprint())).toBe(false);
  });
});

describe("FrameDeduper: repeated and duplicate frames", () => {
  const base = texturedFingerprint(7);

  it("treats an identical frame as a duplicate", () => {
    const dedupe = new FrameDeduper();
    dedupe.remember(base);
    expect(dedupe.isDuplicate(base.slice())).toBe(true);
  });

  it("treats a re-encoded copy (compression noise) as a duplicate", () => {
    const dedupe = new FrameDeduper();
    dedupe.remember(base);
    expect(changedRatio(base, withNoise(base))).toBe(0);
    expect(dedupe.isDuplicate(withNoise(base))).toBe(true);
  });

  it("does not treat a frame whose subtitle changed as a duplicate", () => {
    const dedupe = new FrameDeduper();
    const first = withCaption(base, 250);
    dedupe.remember(first);
    expect(dedupe.isDuplicate(withCaption(base, 20))).toBe(false);
  });

  it("recognises a frame seen a few frames ago (carousels, flicking back)", () => {
    const dedupe = new FrameDeduper({ window: 4 });
    const a = texturedFingerprint(1);
    const b = texturedFingerprint(2);
    dedupe.remember(a);
    dedupe.remember(b);
    expect(dedupe.isDuplicate(a)).toBe(true);
  });

  it("forgets after reset", () => {
    const dedupe = new FrameDeduper();
    dedupe.remember(base);
    dedupe.reset();
    expect(dedupe.isDuplicate(base)).toBe(false);
  });
});

describe("FrameSampler", () => {
  it("sends a repeated frame for processing only once", async () => {
    vi.useFakeTimers();
    const same = texturedFingerprint(3);
    const source = fakeFrameSource([same, same, same, same]);
    const onFrame = vi.fn(async () => undefined);
    const sampler = new FrameSampler({ source, onFrame, intervalMs: 1000 });
    sampler.start();

    await vi.advanceTimersByTimeAsync(4000);
    sampler.stop();

    expect(source.grabs).toBe(4);
    expect(onFrame).toHaveBeenCalledTimes(1);
    expect(sampler.stats).toEqual({ sampled: 4, accepted: 1, duplicates: 3, blank: 0 });
    // Duplicates are never encoded.
    expect(source.frames.filter((f) => f.encode.mock.calls.length > 0)).toHaveLength(1);
  });

  it("processes a new frame after a run of duplicates", async () => {
    vi.useFakeTimers();
    const a = texturedFingerprint(4);
    const b = texturedFingerprint(5);
    const source = fakeFrameSource([a, a, b, b]);
    const onFrame = vi.fn(async () => undefined);
    const sampler = new FrameSampler({ source, onFrame, intervalMs: 1000 });
    sampler.start();
    await vi.advanceTimersByTimeAsync(4000);
    sampler.stop();
    expect(onFrame).toHaveBeenCalledTimes(2);
  });

  it("skips blank frames", async () => {
    vi.useFakeTimers();
    const source = fakeFrameSource([new Uint8Array(CELLS)]);
    const onFrame = vi.fn(async () => undefined);
    const sampler = new FrameSampler({ source, onFrame, intervalMs: 1000 });
    sampler.start();
    await vi.advanceTimersByTimeAsync(2000);
    sampler.stop();
    expect(onFrame).not.toHaveBeenCalled();
    expect(sampler.stats.blank).toBe(2);
  });

  it("does not sample while paused or after stop", async () => {
    vi.useFakeTimers();
    const source = fakeFrameSource([texturedFingerprint(1), texturedFingerprint(2), texturedFingerprint(3)]);
    const sampler = new FrameSampler({ source, onFrame: async () => undefined, intervalMs: 1000 });
    sampler.start();
    await vi.advanceTimersByTimeAsync(1000);
    sampler.pause();
    await vi.advanceTimersByTimeAsync(5000);
    expect(source.grabs).toBe(1);
    expect(await sampler.captureNow()).toBe("unavailable");

    sampler.resume();
    await vi.advanceTimersByTimeAsync(1000);
    sampler.stop();
    await vi.advanceTimersByTimeAsync(5000);
    expect(source.grabs).toBe(2);
  });

  it("waits for a slow frame to finish before sampling the next", async () => {
    vi.useFakeTimers();
    const slow = deferred<void>();
    const source = fakeFrameSource([texturedFingerprint(1), texturedFingerprint(2)]);
    const onFrame = vi.fn(() => slow.promise);
    const sampler = new FrameSampler({ source, onFrame, intervalMs: 1000 });
    sampler.start();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(onFrame).toHaveBeenCalledTimes(1);
    slow.resolve();
    await vi.advanceTimersByTimeAsync(1000);
    sampler.stop();
    expect(onFrame).toHaveBeenCalledTimes(2);
  });

  it("supports manual capture only", async () => {
    vi.useFakeTimers();
    const same = texturedFingerprint(9);
    const source = fakeFrameSource([same]);
    const sampler = new FrameSampler({ source, onFrame: async () => undefined, intervalMs: null });
    sampler.start();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(source.grabs).toBe(0);
    expect(await sampler.captureNow()).toBe("accepted");
    expect(await sampler.captureNow()).toBe("duplicate");
  });

  it("drops a frame that finishes encoding after stop", async () => {
    const source = fakeFrameSource([texturedFingerprint(1)]);
    const onFrame = vi.fn(async () => undefined);
    const sampler = new FrameSampler({ source, onFrame, intervalMs: null });
    sampler.start();
    const pending = sampler.captureNow();
    sampler.stop();
    expect(await pending).toBe("unavailable");
    expect(onFrame).not.toHaveBeenCalled();
  });
});
