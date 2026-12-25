import type { AdapterCallOptions, OcrAdapter, SttAdapter, Transcript } from "../types.js";
import { AdapterError, finiteOrUndefined, postForJson, resolveFetch, type FetchLike } from "./http.js";

export interface RemoteAdapterOptions {
  /** Same-origin endpoint served by `createOcrHandler` / `createSttHandler` from `/server`. */
  endpoint: string;
  fetch?: FetchLike;
}

/**
 * Browser-side adapters that post media to your own server, which holds the
 * provider credentials. This keeps API keys out of the client bundle.
 */
export function createRemoteOcr({ endpoint, fetch }: RemoteAdapterOptions): OcrAdapter {
  const fetchImpl = resolveFetch(fetch);
  return {
    id: "remote-ocr",
    mock: false,
    sendsMediaOffDevice: true,
    recognize: (image, options) => post(fetchImpl, endpoint, image, options),
  };
}

export function createRemoteStt({ endpoint, fetch }: RemoteAdapterOptions): SttAdapter {
  const fetchImpl = resolveFetch(fetch);
  return {
    id: "remote-stt",
    mock: false,
    sendsMediaOffDevice: true,
    transcribe: (media, options) => post(fetchImpl, endpoint, media, options),
  };
}

async function post(fetchImpl: FetchLike, endpoint: string, media: Blob, options?: AdapterCallOptions) {
  const data = await postForJson(fetchImpl, "The capture server", endpoint, {
    headers: { "content-type": media.type || "application/octet-stream" },
    body: media,
    credentials: "same-origin",
    signal: options?.signal ?? null,
  });
  return parseTranscript(data);
}

export function parseTranscript(data: unknown): Transcript {
  const value = data as Partial<Record<keyof Transcript, unknown>> | null;
  if (!value || typeof value.text !== "string") {
    throw new AdapterError("The capture server returned an unexpected response.");
  }
  const hints = Array.isArray(value.productHints)
    ? value.productHints.filter((h): h is string => typeof h === "string").slice(0, 10)
    : [];
  return {
    text: value.text,
    language: typeof value.language === "string" && value.language ? value.language : undefined,
    languageConfidence: finiteOrUndefined(value.languageConfidence),
    confidence: finiteOrUndefined(value.confidence),
    provider: typeof value.provider === "string" ? value.provider : "remote",
    mock: value.mock === true,
    ...(hints.length ? { productHints: hints } : {}),
  };
}
