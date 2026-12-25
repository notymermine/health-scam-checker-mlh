// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { createDeepgramStt } from "../src/adapters/deepgram.js";
import { createGoogleVisionOcr } from "../src/adapters/google-vision.js";
import { AdapterError, type FetchLike } from "../src/adapters/http.js";
import { createMockOcr, createMockStt } from "../src/adapters/mock.js";
import { createRemoteOcr } from "../src/adapters/remote.js";
import { resolveAdapters } from "../src/adapters/resolve.js";
import { createCapturePipeline } from "../src/pipeline.js";
import { createCaptureHandlers, createOcrHandler } from "../src/server.js";
import type { OcrAdapter } from "../src/types.js";

const KEY = "secret-key-123";
const image = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3])], { type: "image/jpeg" });
const audio = new Blob(["RIFF....WAVE"], { type: "audio/wav" });

function fetchReturning(body: unknown, status = 200) {
  return vi.fn<FetchLike>(async () => new Response(JSON.stringify(body), { status }));
}

describe("resolveAdapters", () => {
  it("falls back to clearly-labelled mocks when no credentials are present", () => {
    const { ocr, stt, warnings } = resolveAdapters({}, { isBrowser: false });
    expect([ocr.id, stt.id]).toEqual(["mock-ocr", "mock-stt"]);
    expect(ocr.mock && stt.mock).toBe(true);
    expect(warnings).toHaveLength(2);
  });

  it("treats blank values as missing", () => {
    expect(resolveAdapters({ GOOGLE_VISION_API_KEY: "  " }, { isBrowser: false }).ocr.id).toBe("mock-ocr");
  });

  it("uses the providers when keys are present on the server", () => {
    const { ocr, stt, warnings } = resolveAdapters({ GOOGLE_VISION_API_KEY: KEY, DEEPGRAM_API_KEY: KEY }, { isBrowser: false });
    expect([ocr.id, stt.id]).toEqual(["google-vision", "deepgram"]);
    expect(warnings).toEqual([]);
  });

  it("never uses provider keys in a browser, so they can't ship in a bundle", () => {
    const { ocr, warnings } = resolveAdapters({ GOOGLE_VISION_API_KEY: KEY }, { isBrowser: true });
    expect(ocr.id).toBe("mock-ocr");
    expect(warnings.join(" ")).toContain("ignored in the browser");
  });

  it("uses proxy endpoints when configured", () => {
    const { ocr, stt } = resolveAdapters(
      { CAPTURE_OCR_ENDPOINT: "/api/ocr", CAPTURE_STT_ENDPOINT: "/api/stt" },
      { isBrowser: true },
    );
    expect([ocr.id, stt.id]).toEqual(["remote-ocr", "remote-stt"]);
  });
});

describe("mock adapters", () => {
  it("flag their output as mock and never read the media", async () => {
    const media = new Blob(["x"]);
    const arrayBuffer = vi.spyOn(media, "arrayBuffer");
    expect(await createMockOcr().recognize(media)).toMatchObject({ mock: true, provider: "mock-ocr" });
    expect(await createMockStt().transcribe(media)).toMatchObject({ mock: true, provider: "mock-stt" });
    expect(arrayBuffer).not.toHaveBeenCalled();
  });

  it("respect cancellation", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(createMockOcr().recognize(image, { signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
  });
});

describe("Google Vision adapter", () => {
  it("sends the image as base64 with the key in a header, not the URL", async () => {
    const fetch = fetchReturning({ responses: [{ fullTextAnnotation: { text: "" } }] });
    await createGoogleVisionOcr({ apiKey: KEY, fetch }).recognize(image);

    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe("https://vision.googleapis.com/v1/images:annotate");
    expect(url).not.toContain(KEY);
    expect((init!.headers as Record<string, string>)["x-goog-api-key"]).toBe(KEY);
    expect(JSON.parse(init!.body as string)).toEqual({
      requests: [{ image: { content: "/9j/AQID" }, features: [{ type: "DOCUMENT_TEXT_DETECTION" }] }],
    });
  });

  it("parses text, block confidence and language", async () => {
    const fetch = fetchReturning({
      responses: [
        {
          fullTextAnnotation: {
            text: "Cura la diabetes\n",
            pages: [{ blocks: [{ confidence: 0.9 }, { confidence: 0.7 }], property: { detectedLanguages: [{ languageCode: "es", confidence: 0.98 }] } }],
          },
        },
      ],
    });
    expect(await createGoogleVisionOcr({ apiKey: KEY, fetch }).recognize(image)).toEqual({
      text: "Cura la diabetes\n",
      language: "es",
      languageConfidence: 0.98,
      confidence: expect.closeTo(0.8, 5),
      provider: "google-vision",
      mock: false,
    });
  });

  it("treats unset (zero) confidences as unknown rather than as zero", async () => {
    const fetch = fetchReturning({ responses: [{ fullTextAnnotation: { text: "x", pages: [{ blocks: [{ confidence: 0 }] }] } }] });
    expect((await createGoogleVisionOcr({ apiKey: KEY, fetch }).recognize(image)).confidence).toBeUndefined();
  });

  it("reports HTTP and per-image errors without leaking the key", async () => {
    const http = createGoogleVisionOcr({ apiKey: KEY, fetch: fetchReturning({ error: { message: `bad key ${KEY}` } }, 403) });
    const httpError = (await http.recognize(image).catch((e: unknown) => e)) as AdapterError;
    expect(httpError).toBeInstanceOf(AdapterError);
    expect(httpError.status).toBe(403);
    expect(httpError.message).not.toContain(KEY);

    const perImage = createGoogleVisionOcr({ apiKey: KEY, fetch: fetchReturning({ responses: [{ error: { code: 3 } }] }) });
    await expect(perImage.recognize(image)).rejects.toBeInstanceOf(AdapterError);
  });
});

describe("Deepgram adapter", () => {
  it("posts raw audio with language detection, punctuation and the training opt-out", async () => {
    const fetch = fetchReturning({ results: { channels: [] } });
    await createDeepgramStt({ apiKey: KEY, fetch }).transcribe(audio);

    const [url, init] = fetch.mock.calls[0]!;
    const params = new URL(url).searchParams;
    expect(new URL(url).origin + new URL(url).pathname).toBe("https://api.deepgram.com/v1/listen");
    expect(Object.fromEntries(params)).toEqual({
      model: "nova-3-general",
      detect_language: "true",
      punctuate: "true",
      mip_opt_out: "true",
    });
    expect(init!.headers).toMatchObject({ authorization: `Token ${KEY}`, "content-type": "audio/wav" });
    expect(init!.body).toBe(audio);
  });

  it("can leave the model-improvement programme enabled (it affects pricing)", async () => {
    const fetch = fetchReturning({ results: { channels: [] } });
    await createDeepgramStt({ apiKey: KEY, fetch, optOutOfModelImprovement: false }).transcribe(audio);
    expect(new URL(fetch.mock.calls[0]![0]).searchParams.has("mip_opt_out")).toBe(false);
  });

  it("parses transcript, confidence and detected language", async () => {
    const fetch = fetchReturning({
      results: {
        channels: [{ detected_language: "vi", language_confidence: 0.91, alternatives: [{ transcript: "Chữa khỏi tiểu đường.", confidence: 0.88 }] }],
      },
    });
    expect(await createDeepgramStt({ apiKey: KEY, fetch }).transcribe(audio)).toEqual({
      text: "Chữa khỏi tiểu đường.",
      language: "vi",
      languageConfidence: 0.91,
      confidence: 0.88,
      provider: "deepgram",
      mock: false,
    });
  });
});

describe("remote adapter", () => {
  it("posts media to the configured endpoint and validates the reply", async () => {
    const fetch = fetchReturning({ text: "hello", provider: "google-vision", mock: false, confidence: 0.9 });
    const transcript = await createRemoteOcr({ endpoint: "/api/capture/ocr", fetch }).recognize(image);
    expect(fetch.mock.calls[0]![0]).toBe("/api/capture/ocr");
    expect(fetch.mock.calls[0]![1]).toMatchObject({ method: "POST", body: image, credentials: "same-origin" });
    expect(transcript).toMatchObject({ text: "hello", provider: "google-vision", mock: false, confidence: 0.9 });

    const bad = createRemoteOcr({ endpoint: "/x", fetch: fetchReturning({ nope: true }) });
    await expect(bad.recognize(image)).rejects.toBeInstanceOf(AdapterError);
  });

  it("passes through a server-side mock flag so mock output is never shown as real", async () => {
    const fetch = fetchReturning({ text: "sample", provider: "mock-ocr", mock: true });
    expect((await createRemoteOcr({ endpoint: "/x", fetch }).recognize(image)).mock).toBe(true);
  });
});

describe("pipeline with a failing live provider", () => {
  it("reports the failure and does not fall back to mock text", async () => {
    const ocr: OcrAdapter = {
      id: "live",
      mock: false,
      sendsMediaOffDevice: true,
      recognize: vi.fn(async () => {
        throw new AdapterError("Google Vision responded with HTTP 500.", 500);
      }),
    };
    const result = await createCapturePipeline({ ocr, stt: createMockStt() }).processImage(image);
    expect(result).toEqual({ sourceType: "image", claims: [], issues: [expect.objectContaining({ code: "ocr-failed" })], mock: false });
  });
});

describe("server handlers", () => {
  const ok: OcrAdapter = {
    id: "fake",
    mock: false,
    sendsMediaOffDevice: true,
    recognize: vi.fn(async (blob: Blob) => ({ text: `got ${blob.size} bytes`, provider: "fake", mock: false })),
  };
  const post = (body: BodyInit | null, type = "image/jpeg", method = "POST") =>
    new Request("http://localhost/api/ocr", { method, body, headers: { "content-type": type } });

  it("returns the transcript as uncacheable JSON", async () => {
    const response = await createOcrHandler(ok)(post(image));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ text: "got 6 bytes", provider: "fake", mock: false });
  });

  it.each([
    ["a GET", post(null, "image/jpeg", "GET"), 405],
    ["an unsupported type", post("<svg/>", "image/svg+xml"), 415],
    ["an empty body", post(new Blob([]), "image/jpeg"), 400],
  ])("rejects %s", async (_label, request, status) => {
    expect((await createOcrHandler(ok)(request)).status).toBe(status);
  });

  it("rejects oversized bodies", async () => {
    expect((await createOcrHandler(ok, { maxBytes: 3 })(post(image))).status).toBe(413);
  });

  it("hides provider error details from the client", async () => {
    const failing: OcrAdapter = { ...ok, recognize: async () => Promise.reject(new Error(`quota exceeded for ${KEY}`)) };
    const response = await createOcrHandler(failing)(post(image));
    expect(response.status).toBe(502);
    expect(await response.text()).not.toContain(KEY);
  });

  it("builds both handlers from server env, with mock fallback", async () => {
    const { ocr, warnings } = createCaptureHandlers({});
    expect(warnings).toHaveLength(2);
    expect(await (await ocr(post(image))).json()).toMatchObject({ mock: true, provider: "mock-ocr" });
  });
});
