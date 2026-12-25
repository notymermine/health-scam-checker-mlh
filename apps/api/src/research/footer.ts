// Search engines strip page footers, but that's where brands put the legal entity
// ("owned and operated by …"), the address and the "dietary supplement" statement.
// So the official page is fetched once, and its legal lines are added to its text.
import { isIP } from "node:net";
import type { RankedPage } from "./search.ts";

const LEGAL =
  /owned and operated|operated by|manufactured (?:for|by)|distributed by|packed for|\binc\b\.?|\bllc\b|\bltd\b|\bcorp\b|©|copyright|dietary supplements?|not been evaluated by the food and drug administration|\bsuite\b|\bblvd\b|\bstreet\b|\bavenue\b/i;
const MAX_BYTES = 3 * 1024 * 1024;

export async function fetchPageText(url: string, fetchImpl: typeof fetch = fetch, signal?: AbortSignal): Promise<string> {
  const parsed = new URL(url);
  const host = parsed.hostname;
  if (parsed.protocol !== "https:" || parsed.username || isIP(host.replace(/^\[|\]$/g, "")) || host === "localhost" || host.endsWith(".local")) {
    throw new Error("page URL must be public https");
  }
  const timeout = AbortSignal.timeout(8_000);
  const response = await fetchImpl(parsed.href, {
    redirect: "error",
    // An honest bot name: when a site refuses automated reads, the step is skipped, not disguised.
    headers: { accept: "text/html", "user-agent": "VeriHealthResearch/0.1 (product safety research)" },
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!response.ok || !(response.headers.get("content-type") ?? "").includes("text/html")) throw new Error(`page fetch failed (${response.status})`);
  const html = await response.text();
  if (html.length > MAX_BYTES) throw new Error("page too large");
  return htmlToText(html);
}

export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|noscript|svg|template)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>|<\/(p|div|li|h\d|tr|section|footer|header)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&rsquo;|&lsquo;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
}

/** Legal lines from a page's text: short lines that name a company, an address or the category. */
export function legalLines(text: string): string[] {
  const lines = text.split("\n").map((l) => l.trim()).filter((l) => l.length >= 8 && l.length <= 300);
  return [...new Set(lines.filter((l) => LEGAL.test(l)))].slice(0, 25);
}

/**
 * The whole rendered page through Firecrawl (its normal mode, no anti-bot "stealth"), as
 * markdown with the footer kept.
 */
export async function firecrawlPage(url: string, apiKey: string, fetchImpl: typeof fetch = fetch, signal?: AbortSignal): Promise<string> {
  const timeout = AbortSignal.timeout(20_000);
  const response = await fetchImpl("https://api.firecrawl.dev/v2/scrape", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ url, formats: ["markdown"], onlyMainContent: false }),
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!response.ok) throw new Error(`firecrawl HTTP ${response.status}`);
  const body = (await response.json()) as { data?: { markdown?: unknown } };
  if (typeof body.data?.markdown !== "string") throw new Error("firecrawl returned no markdown");
  // Markdown links and emphasis would break exact quotes; keep the words.
  return body.data.markdown.replace(/!\[[^\]]*\]\([^)]*\)/g, " ").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_#>`]+/g, "");
}

/**
 * Adds the official page's legal lines (maker, address, category statement) to its text, so
 * extraction and the rules can quote them. Firecrawl first when keyed, else a direct read;
 * a site that refuses automated reads is skipped, never disguised.
 */
export async function addOfficialFooter(
  pages: RankedPage[],
  options: { firecrawlKey?: string; fetch?: typeof fetch; signal?: AbortSignal } = {},
): Promise<"firecrawl" | "direct" | null> {
  const official = pages.find((p) => p.kept && p.cls === "official" && /\/products?\//.test(p.url)) ?? pages.find((p) => p.kept && p.cls === "official");
  if (!official) return null;
  const attempts: ["firecrawl" | "direct", () => Promise<string>][] = [
    ...(options.firecrawlKey ? [["firecrawl", () => firecrawlPage(official.url, options.firecrawlKey!, options.fetch, options.signal)] as ["firecrawl", () => Promise<string>]] : []),
    ["direct", () => fetchPageText(official.url, options.fetch, options.signal)],
  ];
  for (const [how, read] of attempts) {
    try {
      const lines = legalLines(await read());
      if (!lines.length) continue;
      official.text = `${official.text}\n${lines.join("\n")}`;
      return how;
    } catch {
      // Try the next way, or give up quietly.
    }
  }
  return null;
}
