// Small OpenAI-compatible chat client for the research agent, with provider fallback.
// Key policy (same as capture): a spare key is tried only when a key is rejected
// (401/403); a rate limit or outage moves to the next provider instead.

export interface Provider {
  name: string;
  baseUrl: string;
  model: string;
  keys: string[];
  /** Groq accepts response_format json_object; others get JSON by instruction only. */
  jsonMode?: boolean;
}

export interface Providers {
  /** Reads images: identification and label panels. */
  vision: Provider[];
  /** Reads page text: fact extraction. */
  text: Provider[];
}

const list = (env: Record<string, string | undefined>, ...names: string[]) =>
  [...new Set(names.flatMap((n) => (env[n] ?? "").split(",")).map((k) => k.trim()).filter(Boolean))];

export function providersFromEnv(env: Record<string, string | undefined>): Providers {
  const gemini = list(env, "GEMINI_API_KEYS", "GEMINI_API_KEY");
  const groq = list(env, "GROQ_API_KEYS", "GROQ_API_KEY");
  const openrouter = list(env, "OPENROUTER_API_KEYS", "OPENROUTER_API_KEY");
  const geminiAt = (model: string): Provider => ({
    name: "gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    model,
    keys: gemini,
  });
  const vision: Provider[] = [];
  const text: Provider[] = [];
  if (gemini.length) vision.push(geminiAt(env["RESEARCH_VISION_MODEL"] ?? "gemini-flash-lite-latest"));
  if (openrouter.length) vision.push({ name: "openrouter", baseUrl: "https://openrouter.ai/api/v1", model: "openrouter/free", keys: openrouter });
  if (groq.length) {
    text.push({ name: "groq", baseUrl: "https://api.groq.com/openai/v1", model: env["RESEARCH_TEXT_MODEL"] ?? "openai/gpt-oss-120b", keys: groq, jsonMode: true });
  }
  if (gemini.length) text.push(geminiAt("gemini-flash-lite-latest"));
  return { vision, text };
}

export type Content = string | ({ type: "text"; text: string } | { type: "image_url"; image_url: { url: string } })[];

export interface ChatOptions {
  fetch?: typeof fetch;
  signal?: AbortSignal;
  timeoutMs?: number;
  /** Called when a provider fails and the next is tried. */
  onFallback?: (provider: string, reason: string) => void;
  /**
   * Cap on the answer's length. Groq's free tier counts the requested output against about
   * 8,000 tokens a minute; with no cap it reserves the model's whole output and refuses (429).
   */
  maxTokens?: number;
}

export class LlmError extends Error {
  readonly status: number | undefined;
  constructor(message: string, status?: number) {
    super(message);
    this.name = "LlmError";
    this.status = status;
  }
}

/** Sends one chat request down the provider list; returns parsed JSON and who answered. */
export async function chatJson<T>(
  providers: Provider[],
  messages: { role: "system" | "user"; content: Content }[],
  options: ChatOptions = {},
): Promise<{ data: T; provider: string }> {
  const fetchImpl = options.fetch ?? fetch;
  let rateLimited = false;
  let last: unknown = new LlmError("no model provider configured");
  for (const provider of providers) {
    for (const key of provider.keys) {
      options.signal?.throwIfAborted();
      try {
        const timeout = AbortSignal.timeout(options.timeoutMs ?? 30_000);
        const response = await fetchImpl(`${provider.baseUrl}/chat/completions`, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
          body: JSON.stringify({
            model: provider.model,
            temperature: 0,
            messages,
            max_tokens: options.maxTokens ?? 2_000,
            ...(provider.jsonMode ? { response_format: { type: "json_object" } } : {}),
          }),
          signal: options.signal ? AbortSignal.any([options.signal, timeout]) : timeout,
        });
        if (response.status === 401 || response.status === 403) {
          last = new LlmError(`${provider.name} rejected a key`, response.status);
          continue; // next key, same provider
        }
        if (!response.ok) throw new LlmError(`${provider.name} HTTP ${response.status}`, response.status);
        const body = (await response.json()) as { choices?: { message?: { content?: unknown } }[] };
        const data = parseJson<T>(body.choices?.[0]?.message?.content);
        if (data === null) throw new LlmError(`${provider.name} returned no JSON object`);
        return { data, provider: `${provider.name}:${provider.model}` };
      } catch (error) {
        if (options.signal?.aborted) throw error;
        if (error instanceof LlmError && error.status === 429) rateLimited = true;
        last = error;
        options.onFallback?.(provider.name, error instanceof Error ? error.message : "error");
        break; // next provider
      }
    }
  }
  if (rateLimited) throw new LlmError("every model provider is rate-limited", 429);
  throw last;
}

/** Accepts a JSON object, also inside a code fence or after a sentence. */
export function parseJson<T>(content: unknown): T | null {
  const text = typeof content === "string"
    ? content
    : Array.isArray(content)
      ? content.map((p) => (p && typeof p === "object" && typeof (p as { text?: unknown }).text === "string" ? (p as { text: string }).text : "")).join("")
      : "";
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    const value: unknown = JSON.parse(text.slice(start, end + 1));
    return value && typeof value === "object" && !Array.isArray(value) ? (value as T) : null;
  } catch {
    return null;
  }
}
