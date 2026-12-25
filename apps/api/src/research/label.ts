// Step 5: the label panel. Brand sites often show Supplement Facts only as an image, so
// the amounts never reach a text search. We read that image from the official page.
import { isIP } from "node:net";
import { chatJson, type ChatOptions, type Provider } from "./llm.ts";
import type { RankedPage } from "./search.ts";

export interface LabelReading {
  imageUrl: string;
  pageUrl: string;
  servingSize: string | null;
  items: { name: string; amount: string | null }[];
  otherIngredients: string[];
  provider: string;
}

const LABEL_NAME = /ingredient|supplement[-_ ]?facts|nutrition|label|facts|panel/i;
const MAX_BYTES = 5 * 1024 * 1024;

/** Label-looking images on official pages, best first. */
export function labelCandidates(pages: RankedPage[]): { imageUrl: string; pageUrl: string }[] {
  const seen = new Set<string>();
  return pages
    .filter((p) => p.kept && p.cls === "official")
    .flatMap((p) => p.imageLinks.filter((u) => LABEL_NAME.test(new URL(u).pathname)).map((imageUrl) => ({ imageUrl, pageUrl: p.url })))
    .filter((c) => {
      const key = new URL(c.imageUrl).pathname;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

/** Downloads an image with SSRF guards: https, a public host name, an image type, a size cap. */
export async function fetchImage(url: string, fetchImpl: typeof fetch = fetch, signal?: AbortSignal): Promise<string> {
  const parsed = new URL(url);
  const host = parsed.hostname;
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) throw new Error("image URL must be plain https");
  if (isIP(host.replace(/^\[|\]$/g, "")) || host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new Error("image host must be a public name");
  }
  const timeout = AbortSignal.timeout(8_000);
  const response = await fetchImpl(parsed.href, { redirect: "error", signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
  const type = (response.headers.get("content-type") ?? "").split(";")[0]!.trim();
  if (!response.ok || !/^image\/(jpeg|png|webp)$/.test(type)) throw new Error(`image fetch failed (${response.status} ${type})`);
  if (Number(response.headers.get("content-length") ?? 0) > MAX_BYTES) throw new Error("image too large");
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length > MAX_BYTES) throw new Error("image too large");
  return `data:${type};base64,${Buffer.from(bytes).toString("base64")}`;
}

const PROMPT = `This image is from a product's own web page. If it shows a Supplement Facts, Nutrition Facts, Drug Facts or ingredient panel, transcribe it.
Return only JSON: {"is_label": true|false, "serving_size": string|null,
 "items": [{"name": ingredient as printed, "amount": amount with unit as printed, or null}],
 "other_ingredients": [as printed]}
Copy exactly; do not add anything that is not printed. If it is not a label panel, return {"is_label": false}.`;

export async function readLabel(
  candidates: { imageUrl: string; pageUrl: string }[],
  providers: Provider[],
  options: ChatOptions & { maxImages?: number } = {},
): Promise<LabelReading | null> {
  for (const candidate of candidates.slice(0, options.maxImages ?? 2)) {
    try {
      const dataUrl = await fetchImage(candidate.imageUrl, options.fetch, options.signal);
      const { data, provider } = await chatJson<{ is_label?: boolean; serving_size?: unknown; items?: unknown; other_ingredients?: unknown }>(
        providers,
        [{ role: "user", content: [{ type: "text", text: PROMPT }, { type: "image_url", image_url: { url: dataUrl } }] }],
        options,
      );
      const items = Array.isArray(data.items)
        ? data.items.flatMap((i) => {
            const r = i as { name?: unknown; amount?: unknown };
            return typeof r?.name === "string" && r.name.trim()
              ? [{ name: r.name.trim(), amount: typeof r.amount === "string" && r.amount.trim() ? r.amount.trim() : null }]
              : [];
          })
        : [];
      if (!data.is_label || items.length === 0) continue;
      return {
        ...candidate,
        servingSize: typeof data.serving_size === "string" ? data.serving_size : null,
        items,
        otherIngredients: Array.isArray(data.other_ingredients) ? data.other_ingredients.filter((o): o is string => typeof o === "string") : [],
        provider,
      };
    } catch (error) {
      if (options.signal?.aborted) throw error;
      // Try the next candidate.
    }
  }
  return null;
}
