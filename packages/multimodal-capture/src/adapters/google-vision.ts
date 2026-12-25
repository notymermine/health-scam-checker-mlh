import type { OcrAdapter } from "../types.js";
import { AdapterError, blobToBase64, finiteOrUndefined, postForJson, resolveFetch, type FetchLike } from "./http.js";

const ENDPOINT = "https://vision.googleapis.com/v1/images:annotate";

interface VisionBlock {
  confidence?: number;
}
interface VisionPage {
  confidence?: number;
  blocks?: VisionBlock[];
  property?: { detectedLanguages?: { languageCode?: string; confidence?: number }[] };
}
interface VisionResponse {
  responses?: {
    error?: { code?: number };
    fullTextAnnotation?: { text?: string; pages?: VisionPage[] };
  }[];
}

export interface GoogleVisionOptions {
  apiKey: string;
  fetch?: FetchLike;
}

/** Server-side OCR via Google Cloud Vision DOCUMENT_TEXT_DETECTION. Don't ship the key to browsers. */
export function createGoogleVisionOcr({ apiKey, fetch }: GoogleVisionOptions): OcrAdapter {
  const fetchImpl = resolveFetch(fetch);
  return {
    id: "google-vision",
    mock: false,
    sendsMediaOffDevice: true,
    async recognize(image, options) {
      const body = JSON.stringify({
        requests: [{ image: { content: await blobToBase64(image) }, features: [{ type: "DOCUMENT_TEXT_DETECTION" }] }],
      });
      const data = (await postForJson(fetchImpl, "Google Vision", ENDPOINT, {
        // Header rather than ?key= so the key can't leak through logged URLs.
        headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
        body,
        signal: options?.signal ?? null,
      })) as VisionResponse;

      const result = data.responses?.[0];
      if (result?.error) throw new AdapterError(`Google Vision rejected the image (code ${result.error.code ?? "unknown"}).`);
      const pages = result?.fullTextAnnotation?.pages ?? [];
      const language = pages[0]?.property?.detectedLanguages?.[0];
      return {
        text: result?.fullTextAnnotation?.text ?? "",
        language: language?.languageCode || undefined,
        languageConfidence: positive(language?.confidence),
        confidence: mean(pages.flatMap((p) => p.blocks ?? []).map((b) => positive(b.confidence))),
        provider: "google-vision",
        mock: false,
      };
    },
  };
}

/** Proto3 omits unset numbers or sends 0, so 0 means "not reported", not "no confidence". */
function positive(value: unknown): number | undefined {
  const n = finiteOrUndefined(value);
  return n !== undefined && n > 0 ? n : undefined;
}

function mean(values: (number | undefined)[]): number | undefined {
  const known = values.filter((v): v is number => v !== undefined);
  return known.length ? known.reduce((a, b) => a + b, 0) / known.length : undefined;
}
