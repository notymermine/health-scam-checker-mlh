// Step 4, the second post-check: rules decide what is kept, not the model.
// - The quote must be in the cited page, and the value must be in the quote.
// - A value is "confirmed" when the official site or a regulator states it, or 2+ domains agree.
// - Ingredient names are normalised, so the checks search by recognisable names.
import type { Cited, Extraction } from "./extract.ts";
import type { RankedPage, SourceClass } from "./search.ts";

export interface Fact {
  value: string;
  confidence: "confirmed" | "single-source";
  sources: { id: string; url: string; cls: SourceClass; quote: string }[];
  role?: string;
  amount?: string;
  /** Every distinct amount the sources gave, when they disagree ("250 mcg", "50 mcg"). */
  amounts?: string[];
}

export interface Rejection {
  field: string;
  value: string;
  reason: string;
}

const norm = (s: string) =>
  s.normalize("NFKC").toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-").replace(/\s+/g, " ").trim();

const CATEGORY_WORDS: Record<string, RegExp> = {
  // The DSHEA disclaimer is only required on dietary supplements, so it counts as the statement.
  dietary_supplement: /dietary supplement|supplement facts|not been evaluated by the (u\.?s\.? )?food (and|&) drug administration/,
  drug: /\bdrug\b|drug facts|\brx\b|prescription/,
  food: /\bfood\b|nutrition facts/,
  cannabis_hemp: /hemp|cannabis|\bthc\b|\bcbd\b/,
  cosmetic: /cosmetic/,
};

/** The value must be grounded in its quote (categories by their wording). */
function grounded(field: keyof Extraction, item: Cited): boolean {
  const quote = norm(item.quote);
  if (field === "category") return CATEGORY_WORDS[item.value]?.test(quote) ?? false;
  if (quote.includes(norm(item.value))) return true;
  // Split lists: "Vitamin B1" from "Vitamins B1, B2, and B12" — every word must be there.
  if (field.endsWith("ingredients") || field === "variants") {
    const words = norm(item.value).split(/[^\p{L}\p{N}-]+/u).filter((w) => w.length >= 2);
    return words.length > 0 && words.every((w) => quote.includes(w));
  }
  return false;
}

export function verifyFacts(
  extraction: Extraction,
  pages: RankedPage[],
  shown: Map<string, string>,
): { facts: Record<keyof Extraction, Fact[]>; rejected: Rejection[] } {
  const byId = new Map(pages.filter((p) => p.kept).map((p) => [p.id, p]));
  const rejected: Rejection[] = [];
  const facts = {} as Record<keyof Extraction, Fact[]>;
  for (const field of Object.keys(extraction) as (keyof Extraction)[]) {
    const merged = new Map<string, Fact>();
    for (const item of extraction[field]) {
      const page = byId.get(item.source);
      if (!page) {
        rejected.push({ field, value: item.value, reason: `cites unknown source ${item.source}` });
        continue;
      }
      // The model only saw the windowed text, but quoting the full page is fine too.
      const haystack = norm(`${shown.get(page.id) ?? ""}\n${page.text}`);
      if (!haystack.includes(norm(item.quote))) {
        rejected.push({ field, value: item.value, reason: `quote not found in ${page.id}` });
        continue;
      }
      if (!grounded(field, item)) {
        rejected.push({ field, value: item.value, reason: "value not in its quote" });
        continue;
      }
      const key = field.endsWith("ingredients")
        ? canonicalIngredient(item.value).key
        : field === "maker"
          ? norm(companyCore(item.value))
          : norm(item.value);
      const fact = merged.get(key) ?? { value: item.value, confidence: "single-source" as const, sources: [] };
      // "Quincy Bioscience" and "Quincy Bioscience, LLC" are one company; keep the fuller name.
      if (field === "maker" && item.value.length > fact.value.length) fact.value = item.value;
      // "Quincy Bioscience, LLC." at a sentence end: the period is the sentence's.
      if (field === "maker") fact.value = fact.value.replace(/\b(LLC|Ltd|PLC|GmbH)\.$/i, "$1");
      if (field.endsWith("ingredients") && /^vitamins\s/i.test(fact.value) && !/^vitamins\s/i.test(item.value)) fact.value = item.value;
      if (!fact.sources.some((s) => s.url === page.url)) fact.sources.push({ id: page.id, url: page.url, cls: page.cls, quote: item.quote });
      if (item.role && !fact.role) fact.role = item.role;
      if (item.amount && !fact.amount) fact.amount = item.amount;
      if (item.amount && field.endsWith("ingredients")) {
        const seen = fact.amounts ?? (fact.amount && fact.amount !== item.amount ? [fact.amount] : []);
        const same = (a: string) => a.replace(/\s+/g, "").toLowerCase() === item.amount!.replace(/\s+/g, "").toLowerCase();
        if (!seen.some(same)) seen.push(item.amount);
        if (seen.length > 1) fact.amounts = seen;
      }
      merged.set(key, fact);
    }
    facts[field] = [...merged.values()].map((fact) => {
      const domains = new Set(fact.sources.map((s) => new URL(s.url).hostname));
      const authoritative = fact.sources.some((s) => s.cls === "official" || s.cls === "regulator");
      return { ...fact, confidence: authoritative || domains.size >= 2 ? "confirmed" : "single-source" };
    });
  }
  return { facts, rejected };
}

/** "FW Wellness, Inc." → "FW Wellness". */
export const companyCore = (name: string) =>
  name.trim().replace(/[,.]?\s*\b(inc|llc|l\.l\.c|ltd|co|corp|corporation|company|limited)\b\.?$/i, "").trim();

// Common names → the name the literature uses. Extend as products come up.
/** Same ingredient, other names: "Vitamin D3" and "cholecalciferol" are vitamin D. */
const ALIASES: Record<string, string> = {
  "vitamin d3": "vitamin d",
  "vitamin d-3": "vitamin d",
  cholecalciferol: "vitamin d",
  "omega-3 acids": "omega-3 fatty acids",
  "omega 3 fatty acids": "omega-3 fatty acids",
  "omega-3": "omega-3 fatty acids",
  "omega 3": "omega-3 fatty acids",
  "black pepper": "black pepper extract",
};

const SCIENTIFIC: Record<string, string> = {
  kanna: "Sceletium tortuosum",
  "kanna extract": "Sceletium tortuosum",
  ashwagandha: "Withania somnifera",
  "lion's mane": "Hericium erinaceus",
  "lions mane": "Hericium erinaceus",
  kratom: "Mitragyna speciosa",
  kava: "Piper methysticum",
  "blue lotus": "Nymphaea caerulea",
  "amanita muscaria": "Amanita muscaria",
  turmeric: "Curcuma longa",
  ginger: "Zingiber officinale",
  "ginkgo biloba": "Ginkgo biloba",
  "bacopa monnieri": "Bacopa monnieri",
  "rhodiola rosea": "Rhodiola rosea",
  "black pepper extract": "piperine",
  "green tea extract": "Camellia sinensis",
};

/**
 * "Hydro Caffeine" → caffeine, "Kanna Extract" → Sceletium tortuosum. `common` marks
 * vitamins, minerals and other everyday nutrients, which make poor search keys.
 */
export function canonicalIngredient(name: string): { key: string; search: string; common: boolean; botanical: boolean } {
  let n = norm(name).replace(/\(.*?\)/g, "").replace(/\b(hydrous|hydro|anhydrous|natural|organic|pure|premium)\b/g, "").replace(/\s+/g, " ").trim();
  // "Acetaminophen 500 mg" is acetaminophen; the dose belongs in the amount.
  n = n.replace(/\s*\d+(?:\.\d+)?\s*(?:mg|mcg|µg|g|iu|ml|%)\b.*$/, "").trim();
  // "Vitamins B12" (from "Vitamins B1, B2, and B12") is the same item as "Vitamin B12".
  n = n.replace(/^vitamins\b/, "vitamin");
  // Form and processing words aren't the ingredient: "Turmeric Root" is turmeric, "Fish Oil
  // concentrate" and "Fish oil rich in omega-3 acids" are fish oil.
  n = n.replace(/\s+(rich in|with|from|providing)\s.*$/, "").replace(/^total\s+/, "");
  for (let i = 0; i < 3; i++) n = n.replace(/\s+(root|roots|powder|rhizome|concentrate|fruit|juice powder)$/, "").trim();
  n = ALIASES[n] ?? n;
  const scientific = SCIENTIFIC[n] ?? SCIENTIFIC[n.replace(/ extract$/, "")];
  if (!scientific) n = n.replace(/ extract$/, "");
  const search = scientific ?? n;
  const common = /^vitamin|^(vitamins|calcium|magnesium|zinc|iron|potassium|sodium|selenium|iodine|biotin|folate|folic acid|niacin|riboflavin|thiamine|choline|caffeine|l-arginine|beta-alanine|taurine|electrolytes)$/.test(n);
  return { key: search.toLowerCase(), search, common, botanical: Boolean(scientific) || /extract|root|leaf|herb|mushroom|seed|bark|flower/.test(norm(name)) };
}
