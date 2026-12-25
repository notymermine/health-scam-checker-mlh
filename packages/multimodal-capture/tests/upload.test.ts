// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { createMockOcr, createMockStt } from "../src/adapters/mock.js";
import { validateUpload } from "../src/capture/upload.js";
import { CaptureError } from "../src/errors.js";
import { createCapturePipeline } from "../src/pipeline.js";

const bytes = (...parts: (number[] | string)[]) =>
  new Uint8Array(parts.flatMap((p) => (typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : p)));
const file = (content: Uint8Array, type: string, name = "upload") => new File([content as BlobPart], name, { type });

const JPEG = bytes([0xff, 0xd8, 0xff, 0xe0], "JFIF-padding");
const PNG = bytes([0x89], "PNG", [0x0d, 0x0a, 0x1a, 0x0a], "padding");
const WEBP = bytes("RIFF", [0, 0, 0, 0], "WEBPVP8 ");
const WAV = bytes("RIFF", [0, 0, 0, 0], "WAVEfmt ");
const MP3 = bytes("ID3", [4, 0, 0, 0, 0, 0, 0, 0]);
const OGG = bytes("OggS", [0, 2, 0, 0, 0, 0, 0, 0]);
const WEBM = bytes([0x1a, 0x45, 0xdf, 0xa3], "webm-padding");
const MP4 = bytes([0, 0, 0, 0x20], "ftypisom", [0, 0, 0, 0]);
const M4A = bytes([0, 0, 0, 0x20], "ftypM4A ", [0, 0, 0, 0]);
const MOV = bytes([0, 0, 0, 0x14], "ftypqt  ", [0, 0, 0, 0]);
const GIF = bytes("GIF89a", [1, 0, 1, 0]);
const PDF = bytes("%PDF-1.7", [0x0a]);
const EXE = bytes("MZ", [0x90, 0, 3, 0, 0, 0]);
const SVG = bytes('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

async function rejection(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(CaptureError);
    return error as CaptureError;
  }
  throw new Error("expected rejection");
}

describe("validateUpload: supported formats", () => {
  it.each([
    [JPEG, "image/jpeg", "image"],
    [PNG, "image/png", "image"],
    [WEBP, "image/webp", "image"],
    [MP3, "audio/mpeg", "audio"],
    [WAV, "audio/wav", "audio"],
    [OGG, "audio/ogg", "audio"],
    [M4A, "audio/x-m4a", "audio"],
    [WEBM, "audio/webm;codecs=opus", "audio"],
    [WEBM, "video/webm", "video"],
    [MP4, "video/mp4", "video"],
    [MOV, "video/quicktime", "video"],
  ])("accepts %#: %s", async (content, type, kind) => {
    expect((await validateUpload(file(content, type))).kind).toBe(kind);
  });

  it.each([
    [JPEG, "image/jpeg"],
    [M4A, "audio/mp4"],
    [MOV, "video/quicktime"],
    [MP4, "video/mp4"],
  ])("infers the type from the contents when none is declared (%s)", async (content, expected) => {
    expect((await validateUpload(file(content, ""))).mimeType).toBe(expected);
    expect((await validateUpload(file(content, "application/octet-stream"))).mimeType).toBe(expected);
  });
});

describe("validateUpload: unsupported formats", () => {
  it.each([
    [GIF, "image/gif"],
    [SVG, "image/svg+xml"],
    [PDF, "application/pdf"],
    [bytes("hello"), "text/plain"],
    [EXE, "application/x-msdownload"],
    [bytes("not really a video"), "video/x-msvideo"],
  ])("rejects %#: %s", async (content, type) => {
    expect((await rejection(validateUpload(file(content, type)))).code).toBe("unsupported-format");
  });

  it.each([
    ["an executable renamed to .png", EXE, "image/png"],
    ["an SVG labelled as PNG", SVG, "image/png"],
    ["a PNG labelled as audio", PNG, "audio/mpeg"],
    ["a GIF labelled as JPEG", GIF, "image/jpeg"],
  ])("rejects %s because the contents don't match", async (_label, content, type) => {
    const error = await rejection(validateUpload(file(content, type)));
    expect(error.code).toBe("unsupported-format");
  });

  it("rejects unknown content with no declared type", async () => {
    expect((await rejection(validateUpload(file(PDF, "")))).code).toBe("unsupported-format");
  });

  it("rejects an empty file", async () => {
    expect((await rejection(validateUpload(file(new Uint8Array(), "image/png")))).code).toBe("empty-file");
  });

  it("rejects a file over the size limit", async () => {
    const big = new Uint8Array(2048);
    big.set(JPEG);
    expect((await rejection(validateUpload(file(big, "image/jpeg"), { image: 1024 }))).code).toBe("file-too-large");
  });

  it("never sends a rejected upload to OCR or STT", async () => {
    const ocr = createMockOcr();
    const stt = createMockStt();
    const recognize = vi.spyOn(ocr, "recognize");
    const transcribe = vi.spyOn(stt, "transcribe");
    const pipeline = createCapturePipeline({ ocr, stt });

    await rejection(pipeline.processUpload(file(SVG, "image/png")));

    expect(recognize).not.toHaveBeenCalled();
    expect(transcribe).not.toHaveBeenCalled();
  });
});
