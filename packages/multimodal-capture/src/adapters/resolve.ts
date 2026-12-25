import type { OcrAdapter, SttAdapter } from "../types.js";
import { createDeepgramStt } from "./deepgram.js";
import { createGoogleVisionOcr } from "./google-vision.js";
import type { FetchLike } from "./http.js";
import { createMockOcr, createMockStt } from "./mock.js";
import { createRemoteOcr, createRemoteStt } from "./remote.js";
import { createOcrFallback, createVlmOcr, VLM_PRESETS, type OcrFallbackOptions, type VlmPresetName } from "./vlm.js";

/**
 * Recognised variables:
 * - `CAPTURE_OCR_ENDPOINT` / `CAPTURE_STT_ENDPOINT`: your server's proxy endpoints (browser or server)
 * - `GOOGLE_VISION_API_KEY` / `DEEPGRAM_API_KEY`: provider keys (server only)
 * - Vision-model OCR fallback chain (server only), used when there is no Google Vision key.
 *   Every provider with a key joins the chain, in the order gemini, openrouter, groq:
 *   `GEMINI_API_KEYS`, `OPENROUTER_API_KEYS`, `GROQ_API_KEYS` (comma-separated; the singular
 *   `*_API_KEY` names work too). `CAPTURE_VLM_PROVIDERS=groq,gemini` changes the order or the set,
 *   and `CAPTURE_VLM_MODEL_<PROVIDER>` (e.g. `CAPTURE_VLM_MODEL_GEMINI`) overrides a model.
 * - `CAPTURE_VLM_PROVIDER` (gemini | openrouter | groq | ollama | custom) uses exactly one provider;
 *   with it, `CAPTURE_VLM_MODEL`, `CAPTURE_VLM_BASE_URL` and `CAPTURE_VLM_API_KEY` override the preset.
 */
export type CaptureEnv = Record<string, string | undefined>;

export interface ResolvedAdapters {
  ocr: OcrAdapter;
  stt: SttAdapter;
  /** Human-readable notes about fallbacks, for logs or a dev banner. */
  warnings: string[];
}

export interface ResolveOptions {
  fetch?: FetchLike;
  /** Defaults to detecting a DOM. Provider keys are never used in a browser. */
  isBrowser?: boolean;
  /** Called when one vision-model provider fails and the next is tried. */
  onFallback?: OcrFallbackOptions["onFallback"];
}

const CHAIN_ORDER: readonly VlmPresetName[] = ["gemini", "openrouter", "groq"];
const VLM_VARS = [
  "CAPTURE_VLM_PROVIDER",
  "CAPTURE_VLM_PROVIDERS",
  "CAPTURE_VLM_API_KEY",
  ...Object.values(VLM_PRESETS).flatMap((p) => p.keyVars),
];

export function resolveAdapters(env: CaptureEnv, options: ResolveOptions = {}): ResolvedAdapters {
  const isBrowser = options.isBrowser ?? typeof document !== "undefined";
  const fetchOption = options.fetch ? { fetch: options.fetch } : {};
  const warnings: string[] = [];
  const read = (name: string) => env[name]?.trim() || undefined;
  const ignoredInBrowser = (name: string, endpointVar: string) =>
    warnings.push(`${name} is ignored in the browser so it can't leak; set ${endpointVar} to a server endpoint instead.`);
  const mockWarning = (label: string) =>
    warnings.push(`No ${label} credentials configured: using mock ${label} that returns hardcoded sample text.`);

  const resolveOcr = (): OcrAdapter => {
    const endpoint = read("CAPTURE_OCR_ENDPOINT");
    if (endpoint) return createRemoteOcr({ endpoint, ...fetchOption });
    const visionKey = read("GOOGLE_VISION_API_KEY");
    if (isBrowser) {
      for (const name of ["GOOGLE_VISION_API_KEY", ...VLM_VARS]) if (read(name)) ignoredInBrowser(name, "CAPTURE_OCR_ENDPOINT");
    } else {
      // Google Vision leads the chain when keyed; if it fails (billing off, outage, quota),
      // the free vision models take over instead of every read failing.
      const vision = visionKey ? createGoogleVisionOcr({ apiKey: visionKey, ...fetchOption }) : undefined;
      const ocr = resolveVlm(read, warnings, fetchOption, options.onFallback, vision);
      if (ocr) return ocr;
    }
    mockWarning("OCR");
    return createMockOcr();
  };

  const resolveStt = (): SttAdapter => {
    const endpoint = read("CAPTURE_STT_ENDPOINT");
    if (endpoint) return createRemoteStt({ endpoint, ...fetchOption });
    const apiKey = read("DEEPGRAM_API_KEY");
    if (apiKey && !isBrowser) return createDeepgramStt({ apiKey, ...fetchOption });
    if (apiKey) ignoredInBrowser("DEEPGRAM_API_KEY", "CAPTURE_STT_ENDPOINT");
    mockWarning("STT");
    return createMockStt();
  };

  return { ocr: resolveOcr(), stt: resolveStt(), warnings };
}

type Read = (name: string) => string | undefined;

/** Comma-separated key lists, so a file can hold several keys per provider. */
function keysFrom(read: Read, names: readonly string[]): string[] {
  const keys = names.flatMap((name) => (read(name) ?? "").split(",")).map((k) => k.trim()).filter(Boolean);
  return [...new Set(keys)];
}

function resolveVlm(
  read: Read,
  warnings: string[],
  fetchOption: { fetch?: FetchLike },
  onFallback: OcrFallbackOptions["onFallback"] | undefined,
  lead?: OcrAdapter,
): OcrAdapter | null {
  const fallbackOptions = onFallback ? { onFallback } : {};
  const single = read("CAPTURE_VLM_PROVIDER")?.toLowerCase();
  if (single) {
    const one = resolveSingle(single, read, warnings, fetchOption);
    return lead && one ? createOcrFallback([lead, one], fallbackOptions) : (lead ?? one);
  }

  const requested = read("CAPTURE_VLM_PROVIDERS");
  const order = requested
    ? requested.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean)
    : [...CHAIN_ORDER];
  const chain: OcrAdapter[] = [];
  const labels: string[] = [];
  for (const name of order) {
    if (!(name in VLM_PRESETS) || name === "ollama") {
      warnings.push(`CAPTURE_VLM_PROVIDERS: "${name}" isn't a hosted provider (use gemini, openrouter, groq); skipped.`);
      continue;
    }
    const preset = VLM_PRESETS[name as VlmPresetName];
    const apiKeys = keysFrom(read, preset.keyVars);
    if (apiKeys.length === 0) {
      if (requested) warnings.push(`CAPTURE_VLM_PROVIDERS lists ${name} but ${preset.keyVars[0]} is empty; skipped.`);
      continue;
    }
    const model = read(`CAPTURE_VLM_MODEL_${name.toUpperCase()}`) ?? preset.model;
    chain.push(
      createVlmOcr({
        provider: name,
        baseUrl: preset.baseUrl,
        model,
        apiKeys,
        offDevice: preset.offDevice,
        ...("maxImageBytes" in preset ? { maxImageBytes: preset.maxImageBytes } : {}),
        ...fetchOption,
      }),
    );
    labels.push(`${preset.label} (${model})`);
  }
  if (chain.length === 0) return lead ?? null;
  if (lead) {
    chain.unshift(lead);
    labels.unshift("Google Cloud Vision");
  }
  warnings.push(
    `Text recognition uses ${labels.join(", then ")}${chain.length > 1 ? " if the one before fails" : ""}. ` +
      "Free tiers may keep or review submitted images; use test screenshots, not private ones.",
  );
  return createOcrFallback(chain, fallbackOptions);
}

function resolveSingle(name: string, read: Read, warnings: string[], fetchOption: { fetch?: FetchLike }): OcrAdapter | null {
  const model = read("CAPTURE_VLM_MODEL");
  const baseUrl = read("CAPTURE_VLM_BASE_URL");
  const overrideKey = read("CAPTURE_VLM_API_KEY");
  if (name === "custom") {
    if (!baseUrl || !model) {
      warnings.push("CAPTURE_VLM_PROVIDER=custom needs CAPTURE_VLM_BASE_URL and CAPTURE_VLM_MODEL; vision-model OCR is off.");
      return null;
    }
    return createVlmOcr({ provider: "custom", baseUrl, model, ...(overrideKey ? { apiKey: overrideKey } : {}), ...fetchOption });
  }
  if (!(name in VLM_PRESETS)) {
    warnings.push(`Unknown CAPTURE_VLM_PROVIDER "${name}"; use gemini, openrouter, groq, ollama or custom. Vision-model OCR is off.`);
    return null;
  }
  const preset = VLM_PRESETS[name as VlmPresetName];
  const apiKeys = overrideKey ? [overrideKey] : keysFrom(read, preset.keyVars);
  if (preset.keyVars.length && apiKeys.length === 0) {
    warnings.push(`CAPTURE_VLM_PROVIDER=${name} needs ${preset.keyVars[0]} (or CAPTURE_VLM_API_KEY); vision-model OCR is off.`);
    return null;
  }
  if (preset.offDevice) {
    warnings.push(
      `Text recognition uses ${preset.label} (${model ?? preset.model}). Free tiers may keep or review submitted images; use test screenshots, not private ones.`,
    );
  }
  return createVlmOcr({
    provider: name,
    baseUrl: baseUrl ?? preset.baseUrl,
    model: model ?? preset.model,
    ...(apiKeys.length ? { apiKeys } : {}),
    ...(baseUrl ? {} : { offDevice: preset.offDevice }),
    ...("maxImageBytes" in preset ? { maxImageBytes: preset.maxImageBytes } : {}),
    ...fetchOption,
  });
}
