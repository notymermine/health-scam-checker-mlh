// The product research agent: image → identify → search → filter → extract → verify →
// label read → clean search keys for the FDA, recall and clinical checks.
import { buildQueries, fold, identifyProduct, type Identification } from "./identify.ts";
import { extractFacts, FOCUS, mergeExtractions } from "./extract.ts";
import { ruleFacts } from "./rules.ts";
import { addOfficialFooter } from "./footer.ts";
import { labelCandidates, readLabel, type LabelReading } from "./label.ts";
import { findDrugListing, type DrugListing } from "./listing.ts";
import type { Providers } from "./llm.ts";
import { exaSearch, hasPhrase, rankPages, type Page, type RankedPage, type SourceClass } from "./search.ts";
import { canonicalIngredient, companyCore, verifyFacts, type Fact, type Rejection } from "./verify.ts";

export interface IngredientFact extends Fact {
  /** Name the literature and databases use ("Sceletium tortuosum" for kanna). */
  searchName: string;
  common: boolean;
}

export interface SearchKeys {
  /** With a drug listing, the FDA check gets the listed name, labeler and one listing's NDC. */
  regulatory: { productName: string; declaredCategory?: "dietary_supplement"; manufacturer?: string; productNdc?: string } | null;
  complaints: { names: string[]; firms: string[] } | null;
  clinical: { ingredients: string[] };
}

export interface Dossier {
  identification: Identification;
  product: { brand: string; names: Fact[]; variant: string | null } | null;
  makers: Fact[];
  address: Fact[];
  category: Fact | null;
  ingredients: { active: IngredientFact[]; other: Fact[] };
  variants: Fact[];
  warnings: Fact[];
  /** Regulator documents of an enforcement kind (orders, warning letters) naming the brand or maker. */
  regulatoryMentions: RegulatoryMention[];
  /** The product's FDA drug listing, when it is a listed drug. */
  listing: DrugListing | null;
  label: LabelReading | null;
  sources: { id: string; url: string; cls: SourceClass; kept: boolean; reason: string }[];
  rejected: Rejection[];
  keys: SearchKeys;
  /** footer: how the official page's footer was read, if at all. */
  stats: { ms: Record<string, number>; searches: number; models: string[]; footer?: "firecrawl" | "direct" | null };
}

export interface RegulatoryMention extends Fact {
  /** The latest year the document mentions (its date, as near as the text shows). */
  year: number | null;
}

export interface ResearchDeps {
  exaKey: string;
  /** Optional: reads the official page whole (footer included) when search text strips it. */
  firecrawlKey?: string;
  providers: Providers;
  fetch?: typeof fetch;
  signal?: AbortSignal;
}

const REGULATOR_DOMAINS = ["fda.gov", "ftc.gov"];
const titleCase = (s: string) => (s === s.toUpperCase() ? s.toLowerCase().replace(/\b\p{L}/gu, (c) => c.toUpperCase()) : s);
/** "FW Wellness, Inc." → "FW Wellness": recall records rarely spell the suffix the same way. */
export const firmCore = companyCore;

export async function researchProduct(imageDataUrl: string, deps: ResearchDeps): Promise<Dossier> {
  const ms: Record<string, number> = {};
  const models: string[] = [];
  const opts = { ...(deps.fetch ? { fetch: deps.fetch } : {}), ...(deps.signal ? { signal: deps.signal } : {}) };
  let t = Date.now();
  const lap = (name: string) => {
    ms[name] = Date.now() - t;
    t = Date.now();
  };

  const id = await identifyProduct(imageDataUrl, deps.providers.vision, opts);
  models.push(id.provider);
  lap("identify");
  const empty: Dossier = {
    identification: id, product: null, makers: [], address: [], category: null, ingredients: { active: [], other: [] },
    variants: [], warnings: [], regulatoryMentions: [], listing: null, label: null, sources: [], rejected: [],
    keys: { regulatory: null, complaints: null, clinical: { ingredients: [] } }, stats: { ms, searches: 0, models },
  };
  if (!id.brand) return empty;
  const brand = titleCase(id.brand);

  // Product searches and one regulator search, in parallel.
  const queries = buildQueries(id);
  const search = (query: string, extra: { includeDomains?: string[]; numResults?: number } = {}) =>
    exaSearch(query, { apiKey: deps.exaKey, ...opts, ...extra }).catch(() => [] as Page[]);
  const [productPages, regulatorPages] = await Promise.all([
    Promise.all(queries.map((q) => search(q))).then((r) => r.flat()),
    search(`"${brand}" recall OR "warning letter" OR "consumer warning"`, { includeDomains: REGULATOR_DOMAINS, numResults: 6 }),
  ]);
  lap("search");

  const ranked = rankPages(productPages, id);
  // Formulas differ by country (Kirkland's Canadian fish oil is not the US one): another
  // country's listing is read only when too few pages are left without it.
  const local = ranked.filter((p) => p.kept && !foreignListing(p));
  if (local.length >= 3) {
    for (const p of ranked.filter((r) => r.kept && foreignListing(r))) {
      p.kept = false;
      p.reason = "another country's listing; formulas differ by country";
    }
  }
  const kept = ranked.filter((p) => p.kept).slice(0, 8);
  // Relevant pages past the reading budget are reported as such, not as read.
  for (const page of ranked.filter((p) => p.kept && !kept.includes(p))) {
    page.kept = false;
    page.reason = "relevant, but beyond the 8-page reading budget";
  }
  // Search engines strip footers, where the legal entity and category usually sit. Two ways back:
  // the official site's own legal pages (terms, privacy) through search, and a whole-page read of
  // the product page (Firecrawl when keyed, else direct; skipped when the site refuses).
  const domain = kept.find((p) => p.cls === "official")?.domain;
  // The brand's own ingredient page is the best source for amounts; search engines don't always
  // rank it, so the official site is searched for it directly.
  const [legalPages, footerRead, factPages] = await Promise.all([
    domain
      ? search("terms of service privacy policy company legal entity owned and operated by", { includeDomains: [domain], numResults: 4 })
      : Promise.resolve([] as Page[]),
    addOfficialFooter(kept, {
      ...(deps.firecrawlKey ? { firecrawlKey: deps.firecrawlKey } : {}),
      ...(deps.fetch ? { fetch: deps.fetch } : {}),
      ...(deps.signal ? { signal: deps.signal } : {}),
    }),
    domain
      ? search(`${brand} supplement facts ingredients amount per serving`, { includeDomains: [domain], numResults: 3 })
      : Promise.resolve([] as Page[]),
  ]);
  let next = Math.max(0, ...ranked.map((p) => Number(p.id.slice(1)) || 0));
  for (const page of legalPages) {
    if (kept.some((k) => k.url === page.url)) continue;
    // The site search also returns blog posts and product pages; only legal pages are wanted here.
    if (!/legal|terms|privacy|polic|about|contact|notice|imprint|company|rules/i.test(`${page.url} ${page.title}`)) continue;
    const legal: RankedPage = { ...page, id: `S${++next}`, cls: "official", kept: true, reason: "legal page of the official site" };
    kept.push(legal);
    ranked.push(legal);
  }
  for (const page of factPages) {
    if (kept.some((k) => k.url === page.url) || !/ingredient|supplement facts|nutrition facts|per serving|\b\d+\s?(mg|mcg)\b/i.test(page.text)) continue;
    const facts: RankedPage = { ...page, id: `S${++next}`, cls: "official", kept: true, reason: "ingredient page of the official site" };
    kept.push(facts);
    ranked.push(facts);
  }
  lap("legal");

  // Extraction (text model) and the label read (vision model) run side by side.
  // Identity (official + legal pages) and composition (product listings) are read in parallel,
  // beside the label image. Rules add the maker and category where legal text states them.
  const identityPages = [...kept.filter((p) => p.cls === "official"), ...kept.filter((p) => p.cls === "retailer").slice(0, 2)];
  const compositionPages = [
    ...kept.filter((p) => p.cls === "official" && !/polic|terms|privacy|about|contact/i.test(p.url)),
    ...kept.filter((p) => p.cls !== "official"),
  ].slice(0, 7);
  const failedPass = (error: unknown) => ({ extraction: mergeExtractions(), provider: `failed: ${(error as Error).message}`, shown: new Map<string, string>() });
  const [identity, composition, label] = await Promise.all([
    extractFacts(id, identityPages, deps.providers.text, opts, FOCUS.identity).catch(failedPass),
    extractFacts(id, compositionPages, deps.providers.text, opts, FOCUS.composition).catch(failedPass),
    readLabel(labelCandidates(kept), deps.providers.vision, opts).catch(() => null),
  ]);
  models.push(identity.provider, composition.provider, ...(label ? [label.provider] : []));
  lap("extract+label");

  // Rules cost nothing, so they also read the brand's relevant pages past the model's reading
  // budget: a landing page can list different amounts from the product page (Jupi: 250 vs 50 mcg).
  const extra = ranked.filter((p) => !p.kept && p.cls === "official" && /reading budget/.test(p.reason));
  for (const p of extra) p.kept = true;
  const rulePages = [...kept, ...extra];
  // Extra pages give ingredient lists only: a passing "dietary supplement" on some other page of
  // a drug brand's site must not set the category, nor a footer the maker.
  const fromKept = ruleFacts(kept, id.variant);
  const fromExtra = ruleFacts(extra, id.variant);
  const rules = {
    ...fromKept,
    active_ingredients: [...fromKept.active_ingredients, ...fromExtra.active_ingredients],
    other_ingredients: [...fromKept.other_ingredients, ...fromExtra.other_ingredients],
  };
  const shown = new Map([...identity.shown, ...composition.shown]);
  const { facts, rejected } = verifyFacts(mergeExtractions(rules, identity.extraction, composition.extraction), rulePages, shown);
  // The brand itself isn't a maker unless it carries a company suffix ("Ferris Wheel" vs "FW Wellness, Inc.").
  facts.maker = facts.maker.filter((m) => {
    const isBrand = fold(firmCore(m.value)) === fold(brand) && firmCore(m.value) === m.value.trim();
    if (isBrand) rejected.push({ field: "maker", value: m.value, reason: "the brand name, not a company" });
    return !isBrand;
  });
  const makers = facts.maker.filter((m) => m.confidence === "confirmed");

  // Regulator pages count only when they name the brand or a confirmed maker as whole words, and
  // only enforcement documents are complaints: a consumer tip or a product label is not.
  const regulatorRanked = rankPages(regulatorPages, id, makers.map((m) => firmCore(m.value)));
  for (const p of regulatorRanked) p.id = `S${++next}`;
  // A store brand's regulator pages are mostly about its other products (Kirkland eggs, salmon).
  const anchors = productAnchors(id, facts.active_ingredients);
  for (const p of regulatorRanked.filter((r) => r.kept && !mentionsProduct(r, anchors))) {
    p.kept = false;
    p.reason = "names the brand, but about another of its products";
  }
  const regulatoryMentions: RegulatoryMention[] = regulatorRanked
    .filter((p) => p.kept && p.cls === "regulator" && isEnforcement(p))
    .map((p) => {
      // PDFs and data files often come back untitled: name FDA adverse-event data files plainly,
      // else fall back to the document's first line, then its file name.
      const firstLine = p.text.split("\n").find((l) => l.trim().length > 12)?.trim() ?? "";
      const title = p.title.trim()
        || (/caers/i.test(firstLine) ? "FDA adverse event reports (CAERS data file)" : "")
        || (/^[^,]+(,[^,]+){4,}$/.test(firstLine) ? `${p.domain} data file` : firstLine.slice(0, 120))
        || decodeURIComponent(new URL(p.url).pathname.split("/").filter(Boolean).at(-1) ?? p.url);
      return { value: title, confidence: "confirmed" as const, sources: [{ id: p.id, url: p.url, cls: p.cls, quote: title }], year: latestYear(`${p.title} ${p.url} ${p.text.slice(0, 4000)}`) };
    });

  const active = withImageDoses(mergeLabel(facts.active_ingredients, label), id.visibleText);
  // A listed drug: its FDA listing settles the category and gives the FDA check an exact record.
  // A label that calls itself a dietary supplement is not looked up as a drug: a store brand
  // ("Kirkland Signature") also sells drugs, and the brand alone would find them.
  const labelSaysSupplement = SUPPLEMENT_WORDS.test(id.visibleText);
  const listing = labelSaysSupplement ? null : await findDrugListing(
    {
      anchors: productAnchors(id, facts.active_ingredients),
      brand,
      variant: id.variant ? titleCase(id.variant) : null,
      productLine: id.productLine ? titleCase(id.productLine) : null,
      makers: makers.map((m) => m.value),
      actives: active.filter((a) => a.confidence === "confirmed" || a.sources.some((s) => s.id === "label")).map((a) => ({ name: a.value, ...(a.amount ? { amount: a.amount } : {}) })),
      form: id.form,
      visibleText: id.visibleText,
    },
    opts,
  );
  lap("listing");
  // The listing is FDA's own record of the actives: it fills in when the pages read gave none.
  if (listing && !active.some((a) => a.confidence === "confirmed")) {
    for (const a of listing.actives) {
      const value = titleCase(a.name);
      const amount = a.strength.split("/")[0]!.trim();
      const c = canonicalIngredient(value);
      active.push({ value, ...(amount ? { amount } : {}), confidence: "confirmed", sources: [{ id: "FDA listing", url: listing.url, cls: "regulator", quote: `${a.name} ${a.strength}` }], searchName: c.search, common: c.common });
    }
  }
  let category = pickCategory(facts.category);
  // The label in the image is the product speaking for itself: "Dietary Supplement" printed on it
  // settles the category. So does a label in NIH's Dietary Supplement Label Database.
  const printed = SUPPLEMENT_WORDS.exec(id.visibleText);
  const dsld = kept.find((p) => /(^|\.)dsld\.od\.nih\.gov$/.test(p.domain));
  if (!(category?.value === "dietary_supplement" && category.confidence === "confirmed") && !listing && (printed || dsld)) {
    category = printed
      ? { value: "dietary_supplement", confidence: "confirmed", sources: [{ id: "image", url: "", cls: "official", quote: printed[0] }] }
      : { value: "dietary_supplement", confidence: "confirmed", sources: [{ id: dsld!.id, url: dsld!.url, cls: "regulator", quote: "NIH Dietary Supplement Label Database" }] };
  }
  // FDA's own drug listing outranks any page's wording about the category.
  if (listing) {
    const value = /PRESCRIPTION/i.test(listing.productType) ? "prescription_drug" : "otc_drug";
    category = { value, confidence: "confirmed", sources: [{ id: "FDA listing", url: listing.url, cls: "regulator", quote: listing.marketingCategory }] };
  }
  const dossier: Dossier = {
    identification: id,
    product: { brand, names: byImageFit(withPageTitles(facts.product_name, kept, brand), id), variant: id.variant ? titleCase(id.variant) : null },
    makers: facts.maker,
    address: facts.address,
    category,
    ingredients: { active, other: facts.other_ingredients },
    variants: facts.variants,
    warnings: facts.warnings,
    regulatoryMentions: [...regulatoryMentions, ...facts.regulatory_actions.map((f) => ({ ...f, year: latestYear(f.sources.map((s) => s.quote).join(" ")) }))],
    listing,
    label,
    sources: [...ranked, ...regulatorRanked.filter((p) => p.cls === "regulator")].map(({ id: sid, url, cls, kept: k, reason }) => ({ id: sid, url, cls, kept: k, reason })),
    rejected,
    keys: { regulatory: null, complaints: null, clinical: { ingredients: [] } },
    stats: { ms, searches: queries.length + 1 + (domain ? 2 : 0), models, footer: footerRead },
  };
  dossier.keys = deriveKeys(dossier);
  ms["total"] = Object.values(ms).reduce((a, b) => a + b, 0);
  return dossier;
}

const SUPPLEMENT_WORDS = /dietary supplement|supplement facts|these statements have not been evaluated by the (?:u\.?s\.? )?food (?:and|&) drug administration/i;

/** "500 mg" → 500, "250 mcg" → 0.25, "1 g" → 1000; null when there is no dose. */
export function doseMg(amount: string | undefined): number | null {
  const m = /(\d+(?:\.\d+)?)\s*(mcg|µg|mg|g)\b/i.exec(amount ?? "");
  if (!m) return null;
  const n = Number(m[1]);
  return /^(mcg|µg)$/i.test(m[2]!) ? n / 1000 : /^g$/i.test(m[2]!) ? n * 1000 : n;
}

/** A shop or listing in another country (".com.au", ".ca", desertcart.*). */
export function foreignListing(p: { domain: string; cls: string }): boolean {
  if (p.cls === "official" || p.cls === "regulator") return false;
  // Country-code domains (".co" is left out: US startups use it).
  return /\.(au|ca|uk|nz|lk|th|za|uy|pl|cy|ae|in|sg|my|ph|de|fr|es|it|mx|br|ie|jp|kr|nl|se|tw|hk|cn|ru|tr|id|vn|ar|cl|il|gr|pt|at|ch|be|dk|no|fi|cz|hu|ro|sa|qa|kw|pk|bd|ng|ke|eg)$/.test(p.domain) || /^desertcart\./.test(p.domain);
}

/** Words that tie a document to this product, not only to its brand: the line and the actives. */
export function productAnchors(id: Identification, actives: Fact[]): string[] {
  if (!id.productLine || fold(id.productLine) === fold(id.brand ?? "")) return []; // one-product brand: the brand is the product
  return [...new Set([id.productLine, ...actives.filter((a) => a.confidence === "confirmed").map((a) => canonicalIngredient(a.value).key)])]
    .map((a) => fold(a)).filter((a) => a.length >= 3);
}

function mentionsProduct(p: RankedPage, anchors: string[]): boolean {
  if (!anchors.length) return true;
  const text = ` ${fold(`${p.title} ${p.url.replace(/[-_/]/g, " ")} ${p.text}`)} `;
  return anchors.some((a) => text.includes(` ${a} `));
}

const ENFORCEMENT = /warning[- ]letter|\border\b|judg(e)?ment|complaint|consent decree|settlement|injunction|recall|lawsuit|enforcement|seiz|import alert|untitled letter/i;

function isEnforcement(p: RankedPage): boolean {
  if (/\/consumers?\/|drugsatfda_docs\/label|\/label\/|dailymed/i.test(p.url)) return false;
  return ENFORCEMENT.test(`${p.title} ${p.url}`);
}

/** The latest plausible year a document mentions; its date, near enough. */
export function latestYear(text: string, now = new Date()): number | null {
  const years = [...text.matchAll(/\b(19[89]\d|20\d\d)\b/g)].map((m) => Number(m[1])).filter((y) => y <= now.getFullYear());
  return years.length ? Math.max(...years) : null;
}

/**
 * The brand's own product pages name its products in their titles ("TYLENOL® Extra Strength
 * Caplets | TYLENOL®"). Extraction names one product; the titles give the siblings to choose from.
 */
function withPageTitles(names: Fact[], pages: RankedPage[], brand: string): Fact[] {
  const out = [...names];
  for (const p of pages) {
    if (p.cls !== "official" || !/\/products?\//i.test(p.url)) continue;
    const title = p.title.split(/\s[|–—-]\s/)[0]!.trim();
    if (title.length < 4 || title.length > 90 || !hasPhrase(title, brand)) continue;
    if (out.some((n) => fold(n.value) === fold(title))) continue;
    out.push({ value: title, confidence: "confirmed", sources: [{ id: p.id, url: p.url, cls: p.cls, quote: p.title }] });
  }
  return out;
}

/** Names that match what the image shows come first: "Caplets" on the box beats "Coated Tablets". */
function byImageFit(names: Fact[], id: Identification): Fact[] {
  // The printed words only: the model's own "form" label ("tablet") would favour the wrong sibling.
  const shown = new Set(fold(`${id.visibleText} ${id.variant ?? ""}`).split(" ").filter((w) => w.length > 2));
  const score = (f: Fact) => fold(f.value).split(" ").filter((w) => shown.has(w) || shown.has(w.replace(/s$/, ""))).length - (f.confidence === "confirmed" ? 0 : 0.5);
  return [...names].sort((a, b) => score(b) - score(a));
}

function pickCategory(categories: Fact[]): Fact | null {
  const confirmed = categories.filter((c) => c.confidence === "confirmed");
  return confirmed.find((c) => c.sources.some((s) => s.cls === "official")) ?? confirmed[0] ?? categories[0] ?? null;
}

/**
 * A dose printed on the image ("500mg Acetaminophen") is the pictured product's: it overrides
 * whatever the pages said, since a brand's pages cover sibling strengths too.
 */
export function withImageDoses(active: IngredientFact[], visibleText: string): IngredientFact[] {
  const text = visibleText.replace(/\s+/g, " ");
  const dose = String.raw`(\d+(?:\.\d+)?)\s*(mcg|mg|g)\b`;
  const all = [...new Set([...text.matchAll(new RegExp(dose, "gi"))].map((m) => `${Number(m[1])} ${m[2]!.toLowerCase()}`))];
  for (const a of active) {
    // "Fish Oil concentrate" on a page is "FISH OIL 1000 mg" on the bottle.
    const names = [...new Set([a.value, canonicalIngredient(a.value).key])].map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    // Name then dose first, across label separators ("FISH OIL | 1000 mg"); dose then name only
    // with plain spaces ("500mg Acetaminophen"), so "500 mg | Diphenhydramine" isn't misread.
    const near = names.flatMap((name) => [
      new RegExp(`${name}[\\s|:,–-]*${dose}`, "i").exec(text),
      new RegExp(`${dose} ?(?:of )?${name}`, "i").exec(text),
    ]).find(Boolean);
    const amount = near
      ? `${Number(near[1])} ${near[2]!.toLowerCase()}`
      : active.length === 1 && all.length === 1 ? all[0]! : null;
    if (amount) {
      a.amount = amount;
      delete a.amounts;
    } else if (a.amounts && a.amounts.length > 1) {
      // Pages for different versions disagree and the image doesn't settle it: say so.
      a.amount = `${a.amounts.join(" or ")} (the brand's pages differ)`;
    }
  }
  return active;
}

/** Attaches label amounts to text-found ingredients; label-only items are added as label facts. */
function mergeLabel(facts: Fact[], label: LabelReading | null): IngredientFact[] {
  const out: IngredientFact[] = facts.map((f) => {
    // "Acetaminophen 500 mg" → Acetaminophen, amount 500 mg.
    const dose = /^(.*?\p{L}.*?)\s+(\d+(?:\.\d+)?\s*(?:mg|mcg|µg|g|iu|ml|%))(?:\s|$)/iu.exec(f.value);
    const value = dose ? dose[1]!.trim() : f.value;
    const c = canonicalIngredient(value);
    return { ...f, value, ...(dose && !f.amount ? { amount: dose[2]! } : {}), searchName: c.search, common: c.common };
  });
  if (!label) return out;
  for (const item of label.items) {
    const c = canonicalIngredient(item.name);
    const existing = out.find((f) => canonicalIngredient(f.value).key === c.key);
    const source = { id: "label", url: label.imageUrl, cls: "official" as const, quote: `${item.name}${item.amount ? ` ${item.amount}` : ""}` };
    if (existing) {
      if (item.amount && !existing.amount) existing.amount = item.amount;
      existing.sources.push(source);
    } else if (!/proprietary|blend|total|calories|serving/i.test(item.name)) {
      out.push({ value: item.name, ...(item.amount ? { amount: item.amount } : {}), confidence: "single-source", sources: [source], searchName: c.search, common: c.common });
    }
  }
  return out;
}

/** The search keys each check receives: confirmed values only, in the form each source expects. */
export function deriveKeys(d: Dossier): SearchKeys {
  if (!d.product) return { regulatory: null, complaints: null, clinical: { ingredients: [] } };
  const brand = d.product.brand;
  const supplement = d.category?.value === "dietary_supplement" && d.category.confidence === "confirmed";
  // A distributor stands in when no owner or manufacturer is known: for a store brand
  // ("Distributed by Costco Wholesale Corporation"), it is the company behind the product.
  const confirmedMakers = d.makers.filter((m) => m.confidence === "confirmed");
  const owners = confirmedMakers.filter((m) => m.role !== "distributor");
  const firms = [...new Set((owners.length ? owners : confirmedMakers).map((m) => firmCore(m.value)).filter((f) => f.length >= 3))].slice(0, 2);
  const line = d.identification.productLine ? titleCase(d.identification.productLine) : null;
  const names = [brand, ...(line && !hasPhrase(line, brand) ? [`${brand} ${line}`] : [])];
  // The search should be about what makes the product what it is: its botanical actives when it
  // has any (kanna), else its other non-everyday actives (apoaequorin), and nutrients only as a
  // last resort. Mixing in well-studied extras (L-theanine) floods the results with their trials.
  const confirmed = d.ingredients.active.filter((i) => i.confidence === "confirmed" || i.sources.some((s) => s.id === "label"));
  const botanical = confirmed.filter((i) => canonicalIngredient(i.value).botanical);
  const distinctive = confirmed.filter((i) => !i.common);
  // Largest dose first, and only the two main ones when doses are known: a 5 mg pinch of black
  // pepper extract would otherwise fill the study search with piperine papers.
  const pool = (botanical.length ? botanical : distinctive.length ? distinctive : confirmed)
    .map((i) => ({ i, mg: doseMg(i.amount) }))
    .sort((a, b) => (b.mg ?? -1) - (a.mg ?? -1));
  const chosen = pool.slice(0, pool.some((x) => x.mg !== null) ? 2 : 3).map((x) => x.i.searchName);
  const listing = d.listing;
  return {
    regulatory: listing
      ? { productName: listing.brandName, manufacturer: listing.labeler, productNdc: listing.productNdc }
      : { productName: brand, ...(supplement ? { declaredCategory: "dietary_supplement" as const } : {}) },
    complaints: { names: [...new Set(names)], firms },
    clinical: { ingredients: [...new Set(chosen.map((n) => fold(n) === n.toLowerCase() ? n : n))].slice(0, 3) },
  };
}
