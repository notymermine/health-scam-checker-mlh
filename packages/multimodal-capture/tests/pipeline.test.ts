// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { createMockOcr, createMockStt } from "../src/adapters/mock.js";
import type { VideoFrameReader } from "../src/capture/browser-frames.js";
import { FINGERPRINT_HEIGHT, FINGERPRINT_WIDTH } from "../src/capture/frames.js";
import { acceptInferredField, ClaimCollector, toCapturedClaims } from "../src/claims.js";
import { CaptureError } from "../src/errors.js";
import { createCapturePipeline } from "../src/pipeline.js";
import type { OcrAdapter } from "../src/types.js";
import { findMedia, frame, texturedFingerprint } from "./helpers/fake-media.js";

const JPEG = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4])], { type: "image/jpeg" });
const MP4 = new Blob([new Uint8Array([0, 0, 0, 0x20, ...[..."ftypisom"].map((c) => c.charCodeAt(0)), 0, 0])], { type: "video/mp4" });
const blank = new Uint8Array(FINGERPRINT_WIDTH * FINGERPRINT_HEIGHT);

function framesOf(...fingerprints: Uint8Array[]): VideoFrameReader {
  return async function* () {
    for (const fp of fingerprints) yield frame(fp);
  };
}

function setup(readVideoFrames: VideoFrameReader = framesOf()) {
  const ocr = createMockOcr();
  const stt = createMockStt();
  const recognize = vi.spyOn(ocr, "recognize");
  const transcribe = vi.spyOn(stt, "transcribe");
  return { pipeline: createCapturePipeline({ ocr, stt, readVideoFrames }), recognize, transcribe };
}

describe("video processing", () => {
  it("transcribes the soundtrack and OCRs each distinct frame once", async () => {
    const a = texturedFingerprint(1);
    const b = texturedFingerprint(2);
    const { pipeline, recognize, transcribe } = setup(framesOf(a, a, b, blank, b));

    const result = await pipeline.processVideo(MP4);

    expect(transcribe).toHaveBeenCalledTimes(1);
    expect(recognize).toHaveBeenCalledTimes(2);
    expect(result.sourceType).toBe("video");
    expect(result.claims.every((c) => c.claim.sourceType === "video")).toBe(true);
    // Both frames read the same caption: it appears once.
    const ocrClaims = result.claims.filter((c) => c.transcript.provider === "mock-ocr");
    expect(ocrClaims).toHaveLength(1);
  });

  it("keeps the soundtrack's claims when frames can't be decoded", async () => {
    const { pipeline } = setup(async function* () {
      yield* [];
      throw new CaptureError("unsupported-format", "This browser can't decode the video.");
    });
    const result = await pipeline.processVideo(MP4);
    expect(result.issues.map((i) => i.code)).toEqual(["video-decode-failed"]);
    expect(result.claims.length).toBeGreaterThan(0);
  });

  it("stops when cancelled", async () => {
    const controller = new AbortController();
    const { pipeline, recognize } = setup(async function* () {
      yield frame(texturedFingerprint(1));
      controller.abort();
      yield frame(texturedFingerprint(2));
    });
    const result = await pipeline.processVideo(MP4, { signal: controller.signal });
    expect(recognize).toHaveBeenCalledTimes(1);
    expect(result.issues.map((i) => i.code)).toContain("aborted");
  });
});

describe("results", () => {
  it("never contain the media itself", async () => {
    const { pipeline } = setup(framesOf(texturedFingerprint(1)));
    const results = [await pipeline.processUpload(JPEG), await pipeline.processVideo(MP4), pipeline.processText("Cures gout.")];
    expect(findMedia(results)).toEqual([]);
  });

  it("tags typed text as a non-mock text source", () => {
    const { pipeline } = setup();
    const result = pipeline.processText("This oil cures arthritis.");
    expect(result).toMatchObject({ sourceType: "text", mock: false });
    expect(result.claims[0]!.claim).toMatchObject({ text: "This oil cures arthritis.", sourceType: "text" });
  });
});

describe("ClaimCollector and hand-off helpers", () => {
  const extract = (text: string, confidence?: number) =>
    createCapturePipeline({
      ocr: {
        ...createMockOcr(text),
        recognize: async () => ({ text, language: "en", provider: "t", mock: false, ...(confidence === undefined ? {} : { confidence }) }),
      } as OcrAdapter,
      stt: createMockStt(),
    }).processImage(JPEG);

  it("keeps one copy of a claim seen in many frames, upgrading to the better reading", async () => {
    const collector = new ClaimCollector();
    const blurry = await extract("Cures diabetes in 7 days!", 0.4);
    const sharp = await extract("Cures diabetes in 7 days!", 0.95);

    expect(collector.add(blurry.claims)).toHaveLength(1);
    expect(collector.add(blurry.claims)).toHaveLength(0);
    expect(collector.add(sharp.claims)).toHaveLength(1);
    expect(collector.size).toBe(1);
    expect(collector.list()[0]!.status).toBe("exact");
  });

  it("hands only exact claims to verification unless asked otherwise", async () => {
    const collector = new ClaimCollector();
    collector.add((await extract("Cures diabetes. Boosts your energy.")).claims);
    expect(toCapturedClaims(collector.list()).map((c) => c.text)).toEqual(["Cures diabetes."]);
    expect(toCapturedClaims(collector.list(), { includeUncertain: true })).toHaveLength(2);
  });

  it("hands over fresh objects with only contract keys", async () => {
    const { claims } = await extract("VitaSlim™ cures diabetes.");
    const [out] = toCapturedClaims(claims);
    expect(Object.keys(out!).sort()).toEqual(["claimId", "language", "productName", "sourceType", "text"]);
    expect(out).not.toBe(claims[0]!.claim);
  });

  it("moves an accepted inference into the contract object, marked as user-confirmed", async () => {
    const { claims } = await extract("Get ExampleSlim Tea now. It cures diabetes.");
    const item = claims[0]!;
    expect(item.claim).not.toHaveProperty("productName");

    const accepted = acceptInferredField(item, "productName");
    expect(accepted.claim.productName).toBe("ExampleSlim Tea");
    expect(accepted.fields.productName!.certainty).toBe("user-confirmed");
    expect(item.claim).not.toHaveProperty("productName");
  });
});
