import { isAbortError } from "../errors.js";
import type { OcrAdapter } from "../types.js";
import { AdapterError, blobToBase64, postForJson, resolveFetch, type FetchLike } from "./http.js";

/**
 * Vision-language model OCR over the OpenAI-compatible chat completions API,
 * which free tiers from several providers expose. Used when no dedicated OCR
 * service is configured, so demos read real screenshots instead of sample text.
 */
export interface VlmPreset {
  label: string;
  baseUrl: string;
  model: string;
  /** Environment variables holding keys, list form first; empty when none is needed. */
  keyVars: readonly string[];
  /** Media leaves the machine (false for a model served on localhost). */
  offDevice: boolean;
  /** Provider-specific request fields. */
  extraBody?: Record<string, unknown>;
  /** Largest image the provider accepts inline. */
  maxImageBytes?: number;
}

export const VLM_PRESETS = {
  gemini: {
    label: "Google Gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    // Flash-Lite answers in about a second; the full Flash alias took minutes on the free tier.
    model: "gemini-flash-lite-latest",
    keyVars: ["GEMINI_API_KEYS", "GEMINI_API_KEY"],
    offDevice: true,
  },
  openrouter: {
    label: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    // Routes to whichever free model currently accepts images.
    model: "openrouter/free",
    keyVars: ["OPENROUTER_API_KEYS", "OPENROUTER_API_KEY"],
    offDevice: true,
  },
  groq: {
    label: "Groq",
    baseUrl: "https://api.groq.com/openai/v1",
    model: "qwen/qwen3.8-27b",
    keyVars: ["GROQ_API_KEYS", "GROQ_API_KEY"],
    offDevice: true,
    // Groq caps base64 images at 4 MB.
    maxImageBytes: 3 * 1024 * 1024,
  },
  ollama: {
    label: "Ollama (local)",
    baseUrl: "http://127.0.0.1:11434/v1",
    model: "qwen2.5vl",
    keyVars: [],
    offDevice: false,
  },
} as const satisfies Record<string, VlmPreset>;

export type VlmPresetName = keyof typeof VLM_PRESETS;

export interface VlmOcrOptions {
  /** Short name used in the adapter id, e.g. "gemini" → "vlm:gemini". */
  provider: string;
  baseUrl: string;
  model: string;
  apiKey?: string;
  /**
   * Alternative keys for the same account. The next one is tried only when a key
   * is rejected (HTTP 401/403), never to get around a rate limit.
   */
  apiKeys?: readonly string[];
  /** Defaults to true unless `baseUrl` is a loopback address. */
  offDevice?: boolean;
  /** Images above this are rejected before upload (default 10 MB; base64 adds a third). */
  maxImageBytes?: number;
  /** Gives up after this long so a fallback provider can answer (default 25 s). */
  timeoutMs?: number;
  extraBody?: Record<string, unknown>;
  fetch?: FetchLike;
}

export const VLM_SYSTEM_PROMPT = [
  "You are an OCR engine. Transcribe all visible text in the image exactly as written:",
  "keep the original language, spelling, capitalisation, punctuation, line breaks and mistakes.",
  "Do not translate, correct, summarise, explain or add anything.",
  "Skip only the phone's status bar (clock, battery, signal).",
].join(" ");

export const VLM_USER_PROMPT = [
  "Reply with only a JSON object, no code fence:",
  '{"text": "<all transcribed text, lines separated by \\n>",',
  '"products": ["<the name of each advertised product, copied exactly as it appears in the text;',
  'not account names, @handles or web addresses>"]}.',
  'If there is no text, reply {"text": "", "products": []}.',
].join(" ");

const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const REJECTED_KEY = new Set([401, 403]);

interface ChatCompletion {
  choices?: { message?: { content?: unknown } }[];
}

export function createVlmOcr(options: VlmOcrOptions): OcrAdapter {
  const fetchImpl = resolveFetch(options.fetch);
  const url = `${options.baseUrl.replace(/\/+$/, "")}/chat/completions`;
  const maxImageBytes = options.maxImageBytes ?? 10 * 1024 * 1024;
  const timeoutMs = options.timeoutMs ?? 25_000;
  const provider = `vlm:${options.provider}`;
  const keys = [...new Set([...(options.apiKeys ?? []), ...(options.apiKey ? [options.apiKey] : [])])];

  const call = async (body: string, apiKey: string | undefined, signal: AbortSignal | undefined) => {
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (apiKey) headers.authorization = `Bearer ${apiKey}`;
    const timeout = AbortSignal.timeout(timeoutMs);
    try {
      return (await postForJson(fetchImpl, "The vision model", url, {
        headers,
        body,
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      })) as ChatCompletion;
    } catch (error) {
      // A slow provider is a failure the next provider can cover; a user's cancel is not.
      if (timeout.aborted && !signal?.aborted) throw new AdapterError("The vision model timed out.", 504);
      throw error;
    }
  };

  return {
    id: provider,
    mock: false,
    sendsMediaOffDevice: options.offDevice ?? !isLoopback(options.baseUrl),
    async recognize(image, callOptions) {
      callOptions?.signal?.throwIfAborted();
      if (image.size > maxImageBytes) {
        throw new AdapterError(`The image is larger than ${Math.round(maxImageBytes / 1024 / 1024)} MB; downscale it first.`, 413);
      }
      const type = await imageType(image);
      const body = JSON.stringify({
        model: options.model,
        temperature: 0,
        max_tokens: 4096,
        ...options.extraBody,
        messages: [
          { role: "system", content: VLM_SYSTEM_PROMPT },
          {
            role: "user",
            content: [
              { type: "text", text: VLM_USER_PROMPT },
              { type: "image_url", image_url: { url: `data:${type};base64,${await blobToBase64(image)}` } },
            ],
          },
        ],
      });

      let data: ChatCompletion | undefined;
      let lastError: unknown;
      for (const apiKey of keys.length ? keys : [undefined]) {
        try {
          data = await call(body, apiKey, callOptions?.signal);
          break;
        } catch (error) {
          lastError = error;
          if (!(error instanceof AdapterError && error.status !== undefined && REJECTED_KEY.has(error.status))) throw error;
        }
      }
      if (!data) throw lastError;

      const content = messageText(data.choices?.[0]?.message?.content);
      if (content === undefined) throw new AdapterError("The vision model returned no message.");
      const parsed = parseVlmOutput(content);
      // Prose instead of the requested JSON is usually a description of the image,
      // and its wording isn't the source's, so it must not be treated as a transcript.
      if (!parsed) throw new AdapterError("The vision model didn't return a transcription in the expected format.");
      const { text, products } = parsed;
      return {
        text,
        provider,
        mock: false,
        ...(products.length ? { productHints: products } : {}),
      };
    },
  };
}

export interface OcrFallbackOptions {
  /** Called when a provider fails and the next one is tried (for logs). */
  onFallback?: (failed: OcrAdapter, error: unknown) => void;
}

/**
 * Tries each adapter in order until one answers. A cancelled request stops the
 * chain; any other failure (rate limit, outage, timeout, unusable reply) moves on.
 * It never falls back to mock text. When every provider fails, a rate limit is
 * reported if any provider was rate-limited, otherwise the last error.
 */
export function createOcrFallback(adapters: readonly OcrAdapter[], options: OcrFallbackOptions = {}): OcrAdapter {
  if (adapters.length === 0) throw new Error("createOcrFallback needs at least one adapter.");
  if (adapters.length === 1) return adapters[0]!;
  return {
    id: `vlm-chain:${adapters.map((a) => a.id.replace(/^vlm:/, "")).join(",")}`,
    mock: adapters.every((a) => a.mock),
    sendsMediaOffDevice: adapters.some((a) => a.sendsMediaOffDevice),
    async recognize(image, callOptions) {
      let rateLimited = false;
      let lastError: unknown;
      for (const adapter of adapters) {
        try {
          return await adapter.recognize(image, callOptions);
        } catch (error) {
          if (callOptions?.signal?.aborted || isAbortError(error)) throw error;
          if (error instanceof AdapterError && error.status === 429) rateLimited = true;
          lastError = error;
          options.onFallback?.(adapter, error);
        }
      }
      if (rateLimited) throw new AdapterError("Every recognition service is rate-limited right now.", 429);
      throw lastError;
    },
  };
}

/** The data URI needs the right type; files from disk or some uploads arrive without one. */
async function imageType(image: Blob): Promise<string> {
  if (IMAGE_TYPES.has(image.type)) return image.type;
  const b = new Uint8Array(await image.slice(0, 12).arrayBuffer());
  const ascii = (start: number, end: number) => String.fromCharCode(...b.subarray(start, end));
  if (b[0] === 0x89 && ascii(1, 4) === "PNG") return "image/png";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  return "image/jpeg";
}

/** Content is a string, or (for some providers) an array of typed parts. */
function messageText(content: unknown): string | undefined {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (part && typeof part === "object" && typeof part.text === "string" ? part.text : ""))
      .join("");
  }
  return undefined;
}

/**
 * Reads the requested JSON object, also when a model wraps it in a code fence
 * or a sentence. Returns null when there is no such object.
 */
export function parseVlmOutput(content: string): { text: string; products: string[] } | null {
  const start = content.indexOf("{");
  const end = content.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  let parsed: { text?: unknown; products?: unknown };
  try {
    parsed = JSON.parse(content.slice(start, end + 1)) as typeof parsed;
  } catch {
    return null;
  }
  if (!parsed || typeof parsed.text !== "string") return null;
  const products = Array.isArray(parsed.products)
    ? parsed.products.filter((p): p is string => typeof p === "string" && p.trim().length > 0)
    : [];
  return { text: parsed.text, products };
}

function isLoopback(baseUrl: string): boolean {
  try {
    const host = new URL(baseUrl).hostname;
    return host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host.endsWith(".localhost");
  } catch {
    return false;
  }
}
