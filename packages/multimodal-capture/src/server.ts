/**
 * Fetch-standard request handlers (`(Request) => Promise<Response>`) that let
 * browsers use real OCR/STT providers without seeing the API keys. Mount them
 * in any framework that speaks Request/Response (Next.js route handlers, Hono,
 * Bun, Deno, Node 18+ adapters).
 *
 * Media is read into memory, sent to the provider and dropped; nothing is
 * logged or stored. Add authentication and rate limiting in front of these:
 * an open endpoint spends your provider quota.
 */
import { AdapterError } from "./adapters/http.js";
import { resolveAdapters, type CaptureEnv, type ResolveOptions } from "./adapters/resolve.js";
import type { OcrAdapter, SttAdapter, Transcript } from "./types.js";

export interface HandlerOptions {
  /** Default 20 MB. */
  maxBytes?: number;
  /** Accepted request content types (without parameters). */
  accept?: readonly string[];
}

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MEDIA_TYPES = [
  "audio/mpeg", "audio/mp3", "audio/mp4", "audio/x-m4a", "audio/wav", "audio/x-wav", "audio/wave", "audio/webm",
  "audio/ogg", "audio/flac", "audio/x-flac", "video/mp4", "video/webm", "video/quicktime",
];

export function createOcrHandler(adapter: OcrAdapter, options: HandlerOptions = {}) {
  return handler((media, signal) => adapter.recognize(media, { signal }), { accept: IMAGE_TYPES, ...options });
}

export function createSttHandler(adapter: SttAdapter, options: HandlerOptions = {}) {
  return handler((media, signal) => adapter.transcribe(media, { signal }), {
    accept: MEDIA_TYPES,
    maxBytes: 200 * 1024 * 1024,
    ...options,
  });
}

/** Builds both handlers from server environment variables (provider keys, or mock fallback). */
export function createCaptureHandlers(env: CaptureEnv, options: ResolveOptions & HandlerOptions = {}) {
  const { ocr, stt, warnings } = resolveAdapters(env, { ...options, isBrowser: false });
  return { ocr: createOcrHandler(ocr, options), stt: createSttHandler(stt, options), warnings };
}

function handler(run: (media: Blob, signal: AbortSignal) => Promise<Transcript>, options: HandlerOptions) {
  const maxBytes = options.maxBytes ?? 20 * 1024 * 1024;
  const accept = options.accept ?? [];
  return async (request: Request): Promise<Response> => {
    if (request.method !== "POST") return json({ error: "method-not-allowed" }, 405, { allow: "POST" });
    const type = (request.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
    if (!accept.includes(type)) return json({ error: "unsupported-media-type" }, 415);
    const declared = Number(request.headers.get("content-length") ?? "0");
    if (declared > maxBytes) return json({ error: "payload-too-large" }, 413);

    const media = await request.blob();
    if (media.size === 0) return json({ error: "empty-body" }, 400);
    if (media.size > maxBytes) return json({ error: "payload-too-large" }, 413);
    try {
      return json(await run(new Blob([media], { type }), request.signal), 200);
    } catch (error) {
      // Provider details stay server-side; they can include account information.
      // Only the fact of a rate limit is passed on, so clients can say "try again later".
      if (error instanceof AdapterError && error.status === 429) return json({ error: "rate-limited" }, 429);
      return json({ error: "provider-error" }, 502);
    }
  };
}

function json(body: unknown, status: number, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", ...headers },
  });
}
