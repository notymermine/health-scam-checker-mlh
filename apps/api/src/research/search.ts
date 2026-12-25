// Step 2: web search through Exa, and the first post-check: a page is kept only if it
// is about this product, and every kept page is classified by how much it can be trusted.
import { anchorTerms, fold, type Identification } from "./identify.ts";

export interface Page {
  id: string;
  url: string;
  domain: string;
  title: string;
  text: string;
  imageLinks: string[];
  query: string;
}

export type SourceClass = "official" | "regulator" | "retailer" | "news" | "other";

export interface RankedPage extends Page {
  cls: SourceClass;
  kept: boolean;
  reason: string;
}

export interface SearchOptions {
  apiKey: string;
  fetch?: typeof fetch;
  signal?: AbortSignal;
  numResults?: number;
  includeDomains?: string[];
  maxCharacters?: number;
}

export async function exaSearch(query: string, options: SearchOptions): Promise<Page[]> {
  const response = await (options.fetch ?? fetch)("https://api.exa.ai/search", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": options.apiKey },
    body: JSON.stringify({
      query,
      type: "auto",
      numResults: options.numResults ?? 8,
      ...(options.includeDomains ? { includeDomains: options.includeDomains } : {}),
      contents: { text: { maxCharacters: options.maxCharacters ?? 8000 }, extras: { imageLinks: 8 } },
    }),
    signal: options.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(15_000)]) : AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`search HTTP ${response.status}`);
  const body = (await response.json()) as {
    results?: { url?: string; title?: string; text?: string; extras?: { imageLinks?: string[] } }[];
  };
  return (body.results ?? []).flatMap((r) => {
    if (typeof r.url !== "string" || !r.url.startsWith("https://")) return [];
    return [{
      id: "",
      url: r.url,
      domain: new URL(r.url).hostname.replace(/^www\./, ""),
      title: r.title ?? "",
      text: r.text ?? "",
      imageLinks: (r.extras?.imageLinks ?? []).filter((u) => typeof u === "string" && u.startsWith("https://")),
      query,
    }];
  });
}

const REGULATORS = ["fda.gov", "ftc.gov", "nih.gov", "cdc.gov", "justice.gov", "usda.gov", "cpsc.gov"];
const NEWS = ["nbcnews.com", "newsweek.com", "reuters.com", "apnews.com", "nytimes.com", "cnn.com", "fortune.com", "statnews.com"];

const slug = (s: string) => fold(s).replace(/\s+/g, "");

export function classify(page: Page, brand: string): SourceClass {
  if (REGULATORS.some((d) => page.domain === d || page.domain.endsWith(`.${d}`))) return "regulator";
  if (page.domain.replace(/[^a-z0-9]/g, "").includes(slug(brand))) return "official";
  if (NEWS.some((d) => page.domain.endsWith(d))) return "news";
  if (/\/products?\/|\/shop\/|\/item\//.test(new URL(page.url).pathname) || /add to cart|in stock|\$\d/i.test(page.text)) return "retailer";
  return "other";
}

/** True when the phrase occurs as whole words ("tre house" doesn't match "treehouse"). */
export const hasPhrase = (haystack: string, phrase: string) => {
  const p = fold(phrase);
  return p.length > 0 && ` ${fold(haystack)} `.includes(` ${p} `);
};

/**
 * Keeps a page only when it names the brand as whole words AND mentions a product anchor
 * (line, variant, form). Regulator pages must name the brand or a known maker exactly.
 * At most `perDomain` pages per domain survive, official pages first.
 */
export function rankPages(pages: Page[], id: Identification, makers: string[] = [], perDomain = 2): RankedPage[] {
  const brand = id.brand ?? "";
  const anchors = anchorTerms(id);
  const seen = new Map<string, Page>();
  for (const page of pages) if (!seen.has(page.url)) seen.set(page.url, page);
  const ranked = [...seen.values()].map((page): RankedPage => {
    const cls = classify(page, brand);
    const body = `${page.title}\n${page.text}`;
    const brandHit = hasPhrase(body, brand);
    const makerHit = makers.some((m) => hasPhrase(body, m));
    const anchorHits = anchors.filter((a) => hasPhrase(body, a)).length;
    if (cls === "regulator") {
      return brandHit || makerHit
        ? { ...page, cls, kept: true, reason: brandHit ? "names the brand" : "names the maker" }
        : { ...page, cls, kept: false, reason: "regulator page that names neither the brand nor the maker" };
    }
    if (!brandHit) return { ...page, cls, kept: false, reason: "brand not named as whole words" };
    if (cls !== "official" && anchorHits === 0) return { ...page, cls, kept: false, reason: "brand named but no product anchor" };
    return { ...page, cls, kept: true, reason: `brand + ${anchorHits} anchor(s)` };
  });
  const order: SourceClass[] = ["official", "regulator", "retailer", "news", "other"];
  ranked.sort((a, b) => order.indexOf(a.cls) - order.indexOf(b.cls));
  const perDomainCount = new Map<string, number>();
  let n = 0;
  for (const page of ranked) {
    if (!page.kept) continue;
    const count = perDomainCount.get(page.domain) ?? 0;
    if (count >= perDomain && page.cls !== "official") {
      page.kept = false;
      page.reason = `more than ${perDomain} pages from ${page.domain}`;
      continue;
    }
    perDomainCount.set(page.domain, count + 1);
    page.id = `S${++n}`;
  }
  return ranked;
}
