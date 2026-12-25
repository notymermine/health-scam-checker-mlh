import type { SttAdapter } from "../types.js";
import { finiteOrUndefined, postForJson, resolveFetch, type FetchLike } from "./http.js";

interface DeepgramResponse {
  results?: {
    channels?: {
      detected_language?: string;
      language_confidence?: number;
      alternatives?: { transcript?: string; confidence?: number }[];
    }[];
  };
}

export interface DeepgramOptions {
  apiKey: string;
  fetch?: FetchLike;
  model?: string;
  /**
   * Sends `mip_opt_out=true` so Deepgram doesn't keep audio for model
   * training. Deepgram documents a pricing impact for opting out.
   */
  optOutOfModelImprovement?: boolean;
}

/** Server-side speech-to-text via Deepgram pre-recorded transcription. Don't ship the key to browsers. */
export function createDeepgramStt({
  apiKey,
  fetch,
  model = "nova-3-general",
  optOutOfModelImprovement = true,
}: DeepgramOptions): SttAdapter {
  const fetchImpl = resolveFetch(fetch);
  const query = new URLSearchParams({ model, detect_language: "true", punctuate: "true" });
  if (optOutOfModelImprovement) query.set("mip_opt_out", "true");
  const url = `https://api.deepgram.com/v1/listen?${query}`;

  return {
    id: "deepgram",
    mock: false,
    sendsMediaOffDevice: true,
    async transcribe(media, options) {
      const data = (await postForJson(fetchImpl, "Deepgram", url, {
        headers: { authorization: `Token ${apiKey}`, "content-type": media.type || "application/octet-stream" },
        body: media,
        signal: options?.signal ?? null,
      })) as DeepgramResponse;

      const channel = data.results?.channels?.[0];
      const best = channel?.alternatives?.[0];
      return {
        text: best?.transcript ?? "",
        language: channel?.detected_language || undefined,
        languageConfidence: finiteOrUndefined(channel?.language_confidence),
        confidence: finiteOrUndefined(best?.confidence),
        provider: "deepgram",
        mock: false,
      };
    },
  };
}
