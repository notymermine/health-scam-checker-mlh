// Turns a research dossier into what the checks and the app need.
import type { CheckFinding, EvidenceReference, ProductInput, ResearchSummary } from "../types.ts";
import type { Dossier } from "./index.ts";
import { packCountFrom } from "./listing.ts";
import { productAnchors } from "./index.ts";

/** The product as the checks receive it: brand plus the search keys the research confirmed. */
export function productFromDossier(d: Dossier): ProductInput | undefined {
  if (!d.keys.regulatory || !d.product) return undefined;
  return {
    // Recalls are searched by brand ("Tylenol"): records list products loosely, and a listed
    // name ("TYLENOL Extra Strength") misses them. The FDA check uses fdaListing instead.
    name: d.keys.complaints?.names[0] ?? d.keys.regulatory.productName,
    certainty: d.identification.brandVisible ? "exact" : "inferred",
    ...(d.keys.regulatory.declaredCategory ? { declaredCategory: d.keys.regulatory.declaredCategory } : {}),
    ...(d.keys.complaints ? { aliases: d.keys.complaints.names.slice(1), firms: d.keys.complaints.firms } : {}),
    ...(productAnchors(d.identification, d.ingredients.active).length ? { anchors: productAnchors(d.identification, d.ingredients.active) } : {}),
    ...(packCountFrom(d.identification.visibleText) ? { packCount: packCountFrom(d.identification.visibleText)! } : {}),
    ...(d.listing
      ? {
          fdaListing: {
            brandName: d.listing.brandName,
            labeler: d.listing.labeler,
            productNdc: d.listing.productNdc,
            marketingCategory: d.listing.marketingCategory,
            applicationNumber: d.listing.applicationNumber,
            matches: d.listing.matches,
            packCount: d.listing.packCount,
          },
        }
      : {}),
  };
}

export function summarize(d: Dossier): ResearchSummary | undefined {
  if (!d.product) return undefined;
  const officialName = d.product.names.find((n) => n.confidence === "confirmed")?.value;
  // Ads print names in capitals; show "Euphoric Party Blend", not "EUPHORIC PARTY BLEND".
  const raw = d.identification.productLine;
  const line = raw && raw === raw.toUpperCase() ? raw.toLowerCase().replace(/\b\p{L}/gu, (c) => c.toUpperCase()) : raw;
  return {
    brand: d.product.brand,
    ...(officialName || line ? { productName: officialName ?? `${d.product.brand} ${line}` } : {}),
    ...(d.product.variant ? { variant: d.product.variant } : {}),
    makers: d.makers.map((m) => ({ name: m.value, ...(m.role ? { role: m.role } : {}), confidence: m.confidence })),
    ...(d.category ? { category: { value: d.category.value, confidence: d.category.confidence } } : {}),
    ingredients: {
      active: d.ingredients.active.map((i) => ({ name: i.value, ...(i.amount ? { amount: i.amount } : {}), confidence: i.confidence })),
      other: d.ingredients.other.map((i) => i.value),
    },
    variants: d.variants.map((v) => v.value),
    regulatoryMentions: d.regulatoryMentions.map((m) => ({ title: m.value, url: m.sources[0]?.url ?? "" })).filter((m) => m.url),
    labelRead: Boolean(d.label),
    sources: d.sources.filter((s) => s.kept).map((s) => ({ id: s.id, url: s.url, kind: s.cls })),
    keys: {
      ...(d.keys.regulatory ? { productName: d.keys.regulatory.productName } : {}),
      names: d.keys.complaints?.names ?? [],
      firms: d.keys.complaints?.firms ?? [],
      ingredients: d.keys.clinical.ingredients,
    },
    ms: d.stats.ms["total"] ?? 0,
  };
}

/** Enforcement older than this is history, shown but not raised. */
export const RECENT_YEARS = 5;

/**
 * Regulator enforcement documents the research found (FTC orders, FDA warning letters) belong
 * with the recall records: together they are the maker's complaint history. Only the research's
 * enforcement-kind documents arrive here (consumer tips and labels are filtered out). A recent one
 * raises the card to "concern"; an old or undated one is listed as history. Neither lowers it.
 */
export function withRegulatoryMentions(finding: CheckFinding, d: Dossier, now = new Date()): CheckFinding {
  const official = d.regulatoryMentions.filter((m) => m.sources.some((s) => s.cls === "regulator"));
  if (official.length === 0) return finding;
  const evidence: EvidenceReference[] = official.map((m) => ({
    sourceId: `${new URL(m.sources[0]!.url).hostname.replace(/^www\.|^search\./, "")} document${m.year ? ` (${m.year})` : ""}`,
    sourceUrl: m.sources[0]!.url,
    excerpt: m.value,
    retrievedAt: now.toISOString(),
  }));
  const recent = official.filter((m) => m.year !== null && m.year >= now.getFullYear() - RECENT_YEARS);
  const older = official.filter((m) => !recent.includes(m));
  const olderYears = older.map((m) => m.year).filter((y): y is number => y !== null);
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const note = [
    recent.length ? `${plural(recent.length, "recent FTC or FDA enforcement document names", "recent FTC or FDA enforcement documents name")} this product or its maker.` : "",
    older.length
      ? `${plural(older.length, "older or undated enforcement document", "older or undated enforcement documents")}${olderYears.length ? ` (latest ${Math.max(...olderYears)})` : ""} ${older.length === 1 ? "is" : "are"} listed as history.`
      : "",
  ].filter(Boolean).join(" ");
  return {
    status: recent.length && finding.status !== "concern" ? "concern" : finding.status,
    summary: `${note} ${finding.summary}`,
    evidence: [...finding.evidence, ...evidence],
    limitations: [
      ...finding.limitations,
      `Regulator documents were found by web search and matched on the product or maker name; read each one for what it decided and whom it covers. Only those from the last ${RECENT_YEARS} years raise this card.`,
    ],
  };
}

/**
 * For a listed drug, the study search is not the whole story: FDA has already judged its active
 * ingredient (an OTC monograph) or the product itself (an approved application). Says so, ahead
 * of the study counts; the status stays the clinical engine's, since nothing was appraised here.
 */
export function withDrugContext(finding: CheckFinding, d: Dossier): CheckFinding {
  const listing = d.listing;
  if (!listing) return finding;
  const actives = d.ingredients.active.filter((a) => a.confidence === "confirmed").map((a) => a.value);
  const what = actives.length ? actives.join(" and ") : listing.brandName;
  const context = /^OTC MONOGRAPH/i.test(listing.marketingCategory)
    ? `${what} is covered by FDA's OTC monograph, which sets the doses and uses at which it is generally recognized as safe and effective.`
    : /^(NDA|ANDA|BLA)/i.test(listing.marketingCategory)
      ? `${listing.brandName} is sold under an FDA-approved application (${listing.applicationNumber ?? listing.marketingCategory}); approval included FDA's review of its clinical evidence.`
      : "";
  if (!context) return finding;
  return {
    ...finding,
    summary: `${context} ${finding.summary}`,
    limitations: [...finding.limitations, "FDA's monograph or approval covers the labeled uses and doses only, not other uses an ad may suggest."],
  };
}
