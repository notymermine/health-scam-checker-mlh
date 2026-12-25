import type { OcrAdapter, SttAdapter } from "../types.js";
import { createDeepgramStt } from "./deepgram.js";
import { createGoogleVisionOcr } from "./google-vision.js";
import type { FetchLike } from "./http.js";
import { createMockOcr, createMockStt } from "./mock.js";
import { createRemoteOcr, createRemoteStt } from "./remote.js";

/**
 * Recognised variables:
 * - `CAPTURE_OCR_ENDPOINT` / `CAPTURE_STT_ENDPOINT`: your server's proxy endpoints (browser or server)
 * - `GOOGLE_VISION_API_KEY` / `DEEPGRAM_API_KEY`: provider keys (server only)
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
}

export function resolveAdapters(env: CaptureEnv, options: ResolveOptions = {}): ResolvedAdapters {
  const isBrowser = options.isBrowser ?? typeof document !== "undefined";
  const { fetch } = options;
  const warnings: string[] = [];
  const read = (name: string) => env[name]?.trim() || undefined;

  const pick = <T>(
    label: string,
    endpointVar: string,
    keyVar: string,
    remote: (endpoint: string) => T,
    direct: (apiKey: string) => T,
    mock: () => T,
  ): T => {
    const endpoint = read(endpointVar);
    if (endpoint) return remote(endpoint);
    const apiKey = read(keyVar);
    if (apiKey && !isBrowser) return direct(apiKey);
    if (apiKey && isBrowser) {
      warnings.push(`${keyVar} is ignored in the browser so it can't leak; set ${endpointVar} to a server endpoint instead.`);
    }
    warnings.push(`No ${label} credentials configured: using mock ${label} that returns hardcoded sample text.`);
    return mock();
  };

  return {
    ocr: pick(
      "OCR",
      "CAPTURE_OCR_ENDPOINT",
      "GOOGLE_VISION_API_KEY",
      (endpoint) => createRemoteOcr({ endpoint, ...(fetch ? { fetch } : {}) }),
      (apiKey) => createGoogleVisionOcr({ apiKey, ...(fetch ? { fetch } : {}) }),
      createMockOcr,
    ),
    stt: pick(
      "STT",
      "CAPTURE_STT_ENDPOINT",
      "DEEPGRAM_API_KEY",
      (endpoint) => createRemoteStt({ endpoint, ...(fetch ? { fetch } : {}) }),
      (apiKey) => createDeepgramStt({ apiKey, ...(fetch ? { fetch } : {}) }),
      createMockStt,
    ),
    warnings,
  };
}
