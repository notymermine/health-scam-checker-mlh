// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { AdapterError, type FetchLike } from "../src/adapters/http.js";
import { createRemoteOcr } from "../src/adapters/remote.js";
import { resolveAdapters } from "../src/adapters/resolve.js";
import { createOcrFallback, createVlmOcr, parseVlmOutput, VLM_PRESETS, VLM_SYSTEM_PROMPT } from "../src/adapters/vlm.js";
import { createMockStt } from "../src/adapters/mock.js";
import { toCapturedClaims } from "../src/claims.js";
import { createCapturePipeline } from "../src/pipeline.js";
import { describeProcessing } from "../src/react/copy.js";
import { createOcrHandler } from "../src/server.js";
import type { OcrAdapter } from "../src/types.js";

const KEY = "free-tier-key-456";
const image = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3])], { type: "image/jpeg" });

function completion(content: unknown, status = 200) {
  const body = status === 200 ? { choices: [{ message: { role: "assistant", content } }] } : { error: { message: `bad ${KEY}` } };
  return vi.fn<FetchLike>(async () => new Response(JSON.stringify(body), { status }));
}

const gemini = (fetch: FetchLike) =>
  createVlmOcr({ provider: "gemini", ...VLM_PRESETS.gemini, apiKey: KEY, fetch });

describe("vision-model OCR adapter", () => {
  it("posts an OpenAI-compatible chat request with the image as a data URI and the key in a header", async () => {
    const fetch = completion('{"text": "", "products": []}');
    await gemini(fetch).recognize(image);

    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/openai/chat/completions");
    expect(url).not.toContain(KEY);
    expect(init!.headers).toMatchObject({ authorization: `Bearer ${KEY}`, "content-type": "application/json" });
    const body = JSON.parse(init!.body as string);
    expect(body).toMatchObject({ model: "gemini-flash-lite-latest", temperature: 0 });
    expect(body.messages[0]).toEqual({ role: "system", content: VLM_SYSTEM_PROMPT });
    expect(body.messages[1].content[1]).toEqual({ type: "image_url", image_url: { url: "data:image/jpeg;base64,/9j/AQID" } });
  });

  it("labels an untyped PNG correctly in the data URI", async () => {
    const fetch = completion('{"text": ""}');
    await gemini(fetch).recognize(new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])]));
    const body = JSON.parse(fetch.mock.calls[0]![1]!.body as string);
    expect(body.messages[1].content[1].image_url.url).toMatch(/^data:image\/png;base64,/);
  });

  it("returns the transcription and the product names the model reported", async () => {
    const fetch = completion('{"text": "Zentrava\\nCures arthritis in 3 days.", "products": ["Zentrava", 42, ""]}');
    expect(await gemini(fetch).recognize(image)).toEqual({
      text: "Zentrava\nCures arthritis in 3 days.",
      provider: "vlm:gemini",
      mock: false,
      productHints: ["Zentrava"],
    });
  });

  it("accepts JSON wrapped in a code fence or split into content parts", async () => {
    const fenced = completion('```json\n{"text": "Cures gout.", "products": []}\n```');
    expect((await gemini(fenced).recognize(image)).text).toBe("Cures gout.");

    const parts = completion([{ type: "text", text: '{"text": "Cures' }, { type: "text", text: ' gout."}' }]);
    expect((await gemini(parts).recognize(image)).text).toBe("Cures gout.");
  });

  it("rejects prose instead of a transcription, so a model's description is never treated as the ad's wording", async () => {
    const prose = completion("This advertisement claims that the tea cures diabetes.");
    await expect(gemini(prose).recognize(image)).rejects.toBeInstanceOf(AdapterError);
    expect(parseVlmOutput('{"products": ["x"]}')).toBeNull();
    expect(parseVlmOutput("{not json}")).toBeNull();
  });

  it("refuses oversized images before sending anything", async () => {
    const fetch = completion('{"text": ""}');
    const adapter = createVlmOcr({ provider: "gemini", ...VLM_PRESETS.gemini, apiKey: KEY, fetch, maxImageBytes: 3 });
    await expect(adapter.recognize(image)).rejects.toBeInstanceOf(AdapterError);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("talks to a local Ollama model without a key and says media stays on the machine", async () => {
    const fetch = completion('{"text": ""}');
    const adapter = createVlmOcr({ provider: "ollama", ...VLM_PRESETS.ollama, fetch });
    await adapter.recognize(image);
    expect(fetch.mock.calls[0]![0]).toBe("http://127.0.0.1:11434/v1/chat/completions");
    expect(fetch.mock.calls[0]![1]!.headers).not.toHaveProperty("authorization");
    expect(adapter.sendsMediaOffDevice).toBe(false);
    expect(createVlmOcr({ provider: "x", baseUrl: "https://example.test/v1", model: "m", fetch }).sendsMediaOffDevice).toBe(true);
  });
});

describe("resolveAdapters with a free vision model", () => {
  const server = { isBrowser: false };

  it("uses Gemini when GEMINI_API_KEY is set, and warns that free tiers may keep images", () => {
    const { ocr, warnings } = resolveAdapters({ GEMINI_API_KEY: KEY }, server);
    expect(ocr).toMatchObject({ id: "vlm:gemini", mock: false, sendsMediaOffDevice: true });
    expect(warnings.join(" ")).toContain("may keep or review submitted images");
  });

  it("puts Google Vision first when both are configured, and falls through when Vision fails", async () => {
    const fetch = vi.fn<FetchLike>(async (url) =>
      String(url).includes("vision.googleapis.com")
        ? new Response(JSON.stringify({ error: { message: "billing required" } }), { status: 403 })
        : new Response(JSON.stringify({ choices: [{ message: { content: '{"text": "Cures gout.", "products": []}' } }] })),
    );
    const { ocr, warnings } = resolveAdapters({ GOOGLE_VISION_API_KEY: KEY, GEMINI_API_KEY: KEY }, { ...server, fetch });
    expect(ocr.id).toBe("vlm-chain:google-vision,gemini");
    expect(warnings.join(" ")).toContain("Google Cloud Vision, then Google Gemini");
    expect(await ocr.recognize(image)).toMatchObject({ text: "Cures gout.", provider: "vlm:gemini" });
    expect(describeProcessing([ocr])).toMatch(/^Media is sent to Google Cloud Vision \(or Google Gemini if it's unavailable\)/);
  });

  it("supports OpenRouter, Ollama and a custom OpenAI-compatible server", () => {
    expect(resolveAdapters({ OPENROUTER_API_KEY: KEY }, server).ocr.id).toBe("vlm:openrouter");
    expect(resolveAdapters({ CAPTURE_VLM_PROVIDER: "ollama" }, server).ocr).toMatchObject({ id: "vlm:ollama", sendsMediaOffDevice: false });
    expect(
      resolveAdapters(
        { CAPTURE_VLM_PROVIDER: "custom", CAPTURE_VLM_BASE_URL: "https://llm.example.test/v1", CAPTURE_VLM_MODEL: "vision-1" },
        server,
      ).ocr.id,
    ).toBe("vlm:custom");
  });

  it("applies a model override", async () => {
    const fetch = completion('{"text": ""}');
    const { ocr } = resolveAdapters({ GEMINI_API_KEY: KEY, CAPTURE_VLM_MODEL_GEMINI: "gemini-other" }, { ...server, fetch });
    await ocr.recognize(image);
    expect(JSON.parse(fetch.mock.calls[0]![1]!.body as string).model).toBe("gemini-other");
  });

  it.each([
    [{ CAPTURE_VLM_PROVIDER: "custom", CAPTURE_VLM_MODEL: "m" }, "needs CAPTURE_VLM_BASE_URL"],
    [{ CAPTURE_VLM_PROVIDER: "gemini" }, "needs GEMINI_API_KEY"],
    [{ CAPTURE_VLM_PROVIDER: "nope", GEMINI_API_KEY: KEY }, "Unknown CAPTURE_VLM_PROVIDER"],
  ])("falls back to the mock with a reason when the configuration is incomplete (%o)", (env, reason) => {
    const { ocr, warnings } = resolveAdapters(env, server);
    expect(ocr.id).toBe("mock-ocr");
    expect(warnings.join(" ")).toContain(reason);
  });

  it("never uses vision-model keys in a browser", () => {
    const { ocr, warnings } = resolveAdapters({ GEMINI_API_KEY: KEY }, { isBrowser: true });
    expect(ocr.id).toBe("mock-ocr");
    expect(warnings.join(" ")).toContain("GEMINI_API_KEY is ignored in the browser");
  });
});

describe("pipeline with the vision model", () => {
  const pipelineWith = (fetch: FetchLike) => createCapturePipeline({ ocr: gemini(fetch), stt: createMockStt() });

  it("keeps only product names that appear verbatim, as inferred, and finds the supplement label", async () => {
    const text = [
      "Zentrava",
      "Cures arthritis in 3 days.",
      "*These statements have not been evaluated by the Food and Drug Administration.",
    ].join("\n");
    const fetch = completion(JSON.stringify({ text, products: ["zentrava", "BrainBoost Max"] }));
    const result = await pipelineWith(fetch).processImage(image, { sourceType: "screen" });

    expect(result.product?.names).toEqual([
      { value: "Zentrava", certainty: "inferred", basis: "model-suggested", span: { start: 0, end: 8 } },
    ]);
    expect(result.product?.declaredCategory).toMatchObject({ value: "dietary_supplement", certainty: "exact" });

    const [claim] = result.claims;
    expect(claim!.claim).toMatchObject({ text: "Cures arthritis in 3 days.", sourceType: "screen" });
    expect(claim!.fields.productName).toMatchObject({ value: "Zentrava", certainty: "inferred" });
    // The contract object carries exact values only; a model's suggestion needs confirming first.
    expect(toCapturedClaims(result.claims)[0]).not.toHaveProperty("productName");
  });

  it("still reports the product when no claim is found", async () => {
    const fetch = completion(JSON.stringify({ text: "Supplement Facts\nServing size 2 capsules", products: [] }));
    const result = await pipelineWith(fetch).processImage(image);
    expect(result.claims).toEqual([]);
    expect(result.product?.declaredCategory?.text).toBe("Supplement Facts");
  });

  it("reports a rate limit distinctly and without leaking the key", async () => {
    const result = await pipelineWith(completion(null, 429)).processImage(image);
    expect(result.issues).toEqual([expect.objectContaining({ code: "rate-limited" })]);
    expect(JSON.stringify(result)).not.toContain(KEY);
  });
});

describe("server handler and remote adapter with the vision model", () => {
  it("passes a rate limit through as HTTP 429 and hides provider details", async () => {
    const response = await createOcrHandler(gemini(completion(null, 429)))(
      new Request("http://localhost/api/ocr", { method: "POST", body: image, headers: { "content-type": "image/jpeg" } }),
    );
    expect(response.status).toBe(429);
    expect(await response.text()).not.toContain(KEY);
  });

  it("carries product hints from the server to the browser", async () => {
    const fetch = vi.fn<FetchLike>(
      async () => new Response(JSON.stringify({ text: "x", provider: "vlm:gemini", mock: false, productHints: ["X", 3] })),
    );
    expect((await createRemoteOcr({ endpoint: "/api/ocr", fetch }).recognize(image)).productHints).toEqual(["X"]);
  });
});

describe("fallback chain across providers", () => {
  const ok = (text: string) => completion(JSON.stringify({ text, products: [] }));
  const adapter = (provider: string, fetch: FetchLike, extra: Partial<Parameters<typeof createVlmOcr>[0]> = {}) =>
    createVlmOcr({ provider, baseUrl: `https://${provider}.example.test/v1`, model: "m", apiKey: KEY, fetch, ...extra });

  it("builds the chain from key lists in the order gemini, openrouter, groq", () => {
    const { ocr, warnings } = resolveAdapters(
      { GROQ_API_KEYS: "g1, g2", GEMINI_API_KEYS: "a, b ,c", OPENROUTER_API_KEY: "o" },
      { isBrowser: false },
    );
    expect(ocr).toMatchObject({ id: "vlm-chain:gemini,openrouter,groq", mock: false, sendsMediaOffDevice: true });
    expect(warnings.join(" ")).toContain("Google Gemini (gemini-flash-lite-latest), then OpenRouter (openrouter/free), then Groq");
  });

  it("follows CAPTURE_VLM_PROVIDERS and per-provider model overrides", async () => {
    const fetch = ok("x");
    const { ocr } = resolveAdapters(
      { GEMINI_API_KEYS: "a", GROQ_API_KEYS: "g", CAPTURE_VLM_PROVIDERS: "groq,gemini", CAPTURE_VLM_MODEL_GROQ: "groq-vision" },
      { isBrowser: false, fetch },
    );
    expect(ocr.id).toBe("vlm-chain:groq,gemini");
    await ocr.recognize(image);
    expect(fetch.mock.calls[0]![0]).toBe("https://api.groq.com/openai/v1/chat/completions");
    expect(JSON.parse(fetch.mock.calls[0]![1]!.body as string).model).toBe("groq-vision");
  });

  it("moves to the next provider when one is rate-limited or down, and says which answered", async () => {
    const onFallback = vi.fn();
    const first = completion(null, 429);
    const second = completion(null, 503);
    const third = ok("Cures gout.");
    const chain = createOcrFallback([adapter("gemini", first), adapter("openrouter", second), adapter("groq", third)], { onFallback });
    const transcript = await chain.recognize(image);
    expect(transcript).toMatchObject({ text: "Cures gout.", provider: "vlm:groq" });
    expect(onFallback.mock.calls.map(([a]) => a.id)).toEqual(["vlm:gemini", "vlm:openrouter"]);
  });

  it("reports a rate limit only when every provider failed and one was rate-limited", async () => {
    const limited = createOcrFallback([adapter("gemini", completion(null, 429)), adapter("groq", completion(null, 500))]);
    const result = await createCapturePipeline({ ocr: limited, stt: createMockStt() }).processImage(image);
    expect(result.issues.map((i) => i.code)).toEqual(["rate-limited"]);

    const down = createOcrFallback([adapter("gemini", completion(null, 500)), adapter("groq", completion(null, 502))]);
    await expect(down.recognize(image)).rejects.toMatchObject({ status: 502 });
  });

  it("stops when the user cancels instead of trying the next provider", async () => {
    const controller = new AbortController();
    const hanging = vi.fn<FetchLike>(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          const abort = () => reject(new DOMException("Aborted", "AbortError"));
          if (init!.signal!.aborted) abort();
          init!.signal!.addEventListener("abort", abort);
        }),
    );
    // A provider that ignores the signal, so only the chain itself can stop it being called.
    const next: OcrAdapter = {
      id: "vlm:other",
      mock: false,
      sendsMediaOffDevice: true,
      recognize: vi.fn(async () => ({ text: "never", provider: "vlm:other", mock: false })),
    };
    const pending = createOcrFallback([adapter("gemini", hanging), next]).recognize(image, { signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(next.recognize).not.toHaveBeenCalled();
  });

  it("gives up on a slow provider so the next one can answer", async () => {
    const hanging = vi.fn<FetchLike>(
      (_url, init) =>
        new Promise((_resolve, reject) => init!.signal!.addEventListener("abort", () => reject(new DOMException("Timed out", "TimeoutError")))),
    );
    const chain = createOcrFallback([adapter("gemini", hanging, { timeoutMs: 20 }), adapter("groq", ok("Cures gout."))]);
    expect((await chain.recognize(image)).provider).toBe("vlm:groq");
  });

  it("tries a provider's next key only when a key is rejected, never to get around a rate limit", async () => {
    const byKey = (statuses: Record<string, number>) =>
      vi.fn<FetchLike>(async (_url, init) => {
        const key = ((init!.headers as Record<string, string>).authorization ?? "").replace("Bearer ", "");
        const status = statuses[key] ?? 200;
        return new Response(JSON.stringify(status === 200 ? { choices: [{ message: { content: '{"text": "ok"}' } }] } : {}), { status });
      });

    const revoked = byKey({ k1: 401 });
    expect((await adapter("gemini", revoked, { apiKey: undefined, apiKeys: ["k1", "k2"] }).recognize(image)).text).toBe("ok");
    expect(revoked).toHaveBeenCalledTimes(2);

    const limited = byKey({ k1: 429 });
    await expect(adapter("gemini", limited, { apiKey: undefined, apiKeys: ["k1", "k2"] }).recognize(image)).rejects.toMatchObject({
      status: 429,
    });
    expect(limited).toHaveBeenCalledTimes(1);
  });
});

describe("model product suggestions", () => {
  it("drops account handles and web addresses, and keeps the most specific name", async () => {
    const text = "neurovive.official · Sponsored\nNeuroVive Focus\nNeuroVive\n60 caps\nShop at neurovive.com\nCures memory loss in 14 days.";
    const products = ["neurovive.official", "NeuroVive Focus", "NeuroVive", "NeuroVive 60 caps", "neurovive.com", "@neurovive"];
    const fetch = completion(JSON.stringify({ text, products }));
    const result = await createCapturePipeline({ ocr: gemini(fetch), stt: createMockStt() }).processImage(image);
    expect(result.product?.names.map((n) => n.value)).toEqual(["NeuroVive Focus"]);
  });
});

describe("processing notice", () => {
  const adapter = (id: string, sendsMediaOffDevice: boolean) => ({ id, mock: false, sendsMediaOffDevice });

  it("names the free tier and its data use", () => {
    expect(describeProcessing([adapter("vlm:gemini", true) as never])).toBe(
      "Media is sent to Google Gemini for recognition. This app doesn't store it. Google Gemini's free tier may keep or review what it receives, so use test screenshots.",
    );
  });

  it("names every provider in a fallback chain, in order", () => {
    expect(describeProcessing([adapter("vlm-chain:gemini,openrouter,groq", true) as never])).toBe(
      "Media is sent to Google Gemini (or OpenRouter or Groq if it's unavailable) for recognition. This app doesn't store it. " +
        "Their free tiers may keep or review what they receive, so use test screenshots.",
    );
  });

  it("says when media stays on the machine", () => {
    expect(describeProcessing([adapter("vlm:ollama", false) as never])).toBe(
      "Media is read by Ollama on this computer and isn't stored.",
    );
  });
});
