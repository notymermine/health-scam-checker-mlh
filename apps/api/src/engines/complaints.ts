// Manufacturer Complaints: FDA recall (enforcement) records from openFDA.
// Dietary supplements are recalled under food, drugs under drug, so both are searched.
// FTC complaint data isn't public, so it is never counted or shown.
import type { CheckFinding, EngineOptions, EvidenceReference, ProductInput } from "../types.ts";
import { abstain, NO_PRODUCT, productCaveats, reason, searchableName } from "./common.ts";

const SOURCES = [
  { id: "food", label: "food and dietary supplement", url: "https://api.fda.gov/food/enforcement.json" },
  { id: "drug", label: "drug", url: "https://api.fda.gov/drug/enforcement.json" },
] as const;

const WARNING_LETTERS =
  "https://www.fda.gov/inspections-compliance-enforcement-and-criminal-investigations/compliance-actions-and-activities/warning-letters";

export const COMPLAINT_LIMITS = [
  "A name match isn't proof it's the same product; check the firm, product and dates in each record.",
  "Absence of recalls is not proof of safety.",
  `FTC complaint data isn't public, and FDA warning letters can't be searched through openFDA; check ${WARNING_LETTERS} by hand.`,
];

interface Recall {
  recall_number?: string;
  status?: string;
  reason_for_recall?: string;
  report_date?: string;
  classification?: string;
  recalling_firm?: string;
  product_description?: string;
}

const fold = (s: string) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const firmCore = (name: string) => fold(name.replace(/[,.]?\s*\b(inc|llc|l\.l\.c|ltd|co|corp|corporation|company|limited)\b\.?$/i, ""));

/** Pack sizes a recall names: "24 Caplets", "50CT" → {24, 50}. */
export function packCounts(description: string): Set<number> {
  const counts = new Set<number>();
  for (const m of description.matchAll(/\b(\d{1,4})\s*(?:-\s*)?(?:count|ct|caplets?|tablets?|capsules?|gelcaps?|softgels?|gummies)\b/gi)) counts.add(Number(m[1]));
  return counts;
}

/**
 * Whose recall it is, and whether it can be this pack:
 * - "maker": the product's maker recalled it (or the maker is unknown, so it can't be ruled out);
 * - "other-pack": the maker recalled a different pack size than the image shows;
 * - "other-firm": a distributor, wholesaler or store recalled its own stock that included the product.
 */
export type RecallScope = "maker" | "other-pack" | "other-product" | "other-firm";

export function recallScope(recall: Recall, product: { firms?: string[]; packCount?: number; anchors?: string[] }): RecallScope {
  // A store brand's name is on eggs and salmon too: a recall must name this product to count.
  const description = ` ${fold(recall.product_description ?? "")} `;
  if (product.anchors?.length && !product.anchors.some((a) => description.includes(` ${fold(a)} `))) return "other-product";
  const makers = (product.firms ?? []).map(firmCore).filter((f) => f.length >= 3);
  const firm = firmCore(recall.recalling_firm ?? "");
  if (makers.length && firm && !makers.some((m) => firm === m || firm.startsWith(`${m} `) || m.startsWith(`${firm} `))) return "other-firm";
  const counts = packCounts(recall.product_description ?? "");
  if (product.packCount && counts.size && !counts.has(product.packCount)) return "other-pack";
  return "maker";
}

export interface ComplaintsOptions extends EngineOptions {
  timeoutMs?: number;
}

export async function checkComplaints(product: ProductInput | undefined, options: ComplaintsOptions): Promise<CheckFinding> {
  if (!product) return abstain(NO_PRODUCT, ["The recall search needs a product name."]);
  if (options.mode === "off") {
    return abstain("The recall search is switched off on this server.", ["Nothing was looked up; this says nothing about the product."]);
  }
  const name = searchableName(product.name);
  const names = [...new Set([name, ...(product.aliases ?? []).map(searchableName)])].filter(Boolean).slice(0, 2);
  const firms = [...new Set((product.firms ?? []).map(searchableName))].filter((f) => f.length >= 3).slice(0, 2);
  const fetchImpl = options.fetch ?? fetch;
  const retrievedAt = (options.now?.() ?? new Date()).toISOString();
  // Each name against the product description, each firm against the recalling firm, in food and drug records.
  const queries = SOURCES.flatMap((source) => [
    ...names.map((n) => ({ source, search: `product_description:"${n}"` })),
    ...firms.map((f) => ({ source, search: `recalling_firm:"${f}"` })),
  ]);

  const results = await Promise.all(
    queries.map(async ({ source, search }) => {
      const url = `${source.url}?${new URLSearchParams({ search, limit: "10" })}`;
      try {
        const signals = [AbortSignal.timeout(options.timeoutMs ?? 10_000), ...(options.signal ? [options.signal] : [])];
        const response = await fetchImpl(url, {
          redirect: "error",
          headers: { accept: "application/json" },
          signal: AbortSignal.any(signals),
        });
        // openFDA answers 404 when nothing matches: that's a result, not a failure.
        if (response.status === 404) return { source, url, records: [] as Recall[] };
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const body = (await response.json()) as { results?: unknown };
        if (!Array.isArray(body.results)) throw new Error("unexpected response");
        return { source, url, records: body.results as Recall[] };
      } catch (error) {
        return { source, url, error: reason(error) };
      }
    }),
  );

  const failures = [...new Set(results.filter((r) => "error" in r).map((r) => `${r.source.label} recall search unavailable (${r.error})`))];
  if (results.every((r) => "error" in r)) {
    return abstain("The FDA recall search didn't complete, so nothing was concluded.", [...failures, ...productCaveats(product)]);
  }

  const byNumber = new Map<string, { recall: Recall; url: string }>();
  for (const result of results) {
    if (!("records" in result)) continue;
    for (const recall of result.records ?? []) {
      const key = recall.recall_number ?? `${result.source.id}-${byNumber.size}`;
      if (!byNumber.has(key)) byNumber.set(key, { recall, url: result.url });
    }
  }
  const scoped = [...byNumber.values()]
    .map((r) => ({ ...r, scope: recallScope(r.recall, product) }))
    .sort((a, b) => (b.recall.report_date ?? "").localeCompare(a.recall.report_date ?? ""));
  // The maker's recalls first, then other packs, then other firms' stock.
  const order = { maker: 0, "other-pack": 1, "other-firm": 2, "other-product": 3 } as const;
  const recalls = [...scoped].sort((a, b) => order[a.scope] - order[b.scope]);
  const mine = recalls.filter((r) => r.scope === "maker");
  const ongoing = mine.filter(({ recall }) => recall.status === "Ongoing");
  const evidence: EvidenceReference[] = recalls.slice(0, 10).map(({ recall, url, scope }) => ({
    sourceId: `openFDA recall ${recall.recall_number ?? "(no number)"}`,
    sourceUrl: url,
    excerpt: describe(recall, scope, names[0] ?? ""),
    retrievedAt,
  }));
  const labels = [...new Set(results.filter((r) => "records" in r).map((r) => r.source.label))];
  const target = `"${names.join('" or "')}"${firms.length ? ` and the firm${firms.length > 1 ? "s" : ""} "${firms.join('", "')}"` : ""}`;
  const searched = `Searched openFDA ${labels.join(" and ")} recall records for ${target}.`;
  const limitations = [searched, ...COMPLAINT_LIMITS, ...failures, ...productCaveats(product)];
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

  // What doesn't count against this product, said plainly so nobody has to read the records to know.
  const otherPacks = recalls.filter((r) => r.scope === "other-pack");
  const otherFirms = recalls.filter((r) => r.scope === "other-firm");
  const otherProducts = recalls.filter((r) => r.scope === "other-product");
  const asides = [
    otherPacks.length
      ? `${otherPacks[0]!.recall.recalling_firm ?? "The maker"} has ${otherPacks.length === 1 ? "a recall" : `${otherPacks.length} recalls`} for other pack sizes (${[...new Set(otherPacks.flatMap((r) => [...packCounts(r.recall.product_description ?? "")]))].join(", ")} count${otherPacks.some((r) => r.recall.status === "Ongoing") ? ", still open" : ""}), not the ${product.packCount}-count pack in the image.`
      : "",
    otherFirms.length
      ? `${plural(otherFirms.length, "recall")} naming it came from other firms (${[...new Set(otherFirms.map((r) => r.recall.recalling_firm ?? "unnamed"))].slice(0, 3).join("; ")}): distributors or stores recalling their own stock, not the maker.`
      : "",
    otherProducts.length
      ? `${plural(otherProducts.length, "recall")} under the same brand ${otherProducts.length === 1 ? "is" : "are"} for other products (${[...new Set(otherProducts.map((r) => shortProduct(r.recall.product_description ?? "")))].slice(0, 3).join("; ")}), not this one.`
      : "",
  ].filter(Boolean).join(" ");
  const tail = asides ? ` ${asides}` : "";

  if (ongoing.length > 0) {
    const closed = mine.length - ongoing.length;
    return {
      status: "concern",
      summary: `${plural(ongoing.length, "unresolved FDA recall")} by the maker ${ongoing.length === 1 ? "matches" : "match"} ${target}${closed ? `, plus ${closed} closed` : ""}.${tail}`,
      evidence,
      limitations,
    };
  }
  if (mine.length > 0) {
    return {
      status: "not_verified",
      summary: `${plural(mine.length, "past FDA recall")} by the maker ${mine.length === 1 ? "matches" : "match"} ${target}, all closed.${tail}`,
      evidence,
      limitations,
    };
  }
  return {
    status: "not_verified",
    summary: `${otherPacks.length ? `No FDA recall by the maker covers the ${product.packCount}-count pack.` : `No FDA recall by the maker matches ${target}.`}${tail}`,
    evidence,
    limitations,
  };
}

/** "Kirkland Signature Organic Pasture Raised 24-Count Eggs, …" → its first few words. */
function shortProduct(description: string): string {
  return description.replace(/\s+/g, " ").split(/[,;:(]/)[0]!.trim().split(" ").slice(0, 6).join(" ");
}

function describe(recall: Recall, scope: RecallScope, name: string): string {
  const date = recall.report_date?.replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3");
  const head = [recall.status, recall.classification, date && `reported ${date}`, recall.recalling_firm].filter(Boolean).join(" · ");
  const who = scope === "other-firm" ? " [another firm's stock]" : scope === "other-pack" ? " [a different pack size]" : scope === "other-product" ? " [a different product]" : "";
  // The part of the product list that names this product, so the record reads on its own.
  const description = (recall.product_description ?? "").replace(/\s+/g, " ");
  const at = name ? description.toLowerCase().indexOf(name.toLowerCase()) : -1;
  const product = description ? ` Product: ${description.slice(Math.max(0, at), Math.max(0, at) + 110).trim()}${description.length > Math.max(0, at) + 110 ? "…" : ""}` : "";
  return `${head}${who}: ${(recall.reason_for_recall ?? "reason not stated").replace(/\s+/g, " ").slice(0, 180)}.${product}`;
}
