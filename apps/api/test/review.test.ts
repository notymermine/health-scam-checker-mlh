import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isVeriHealthScan } from "../src/contract.ts";
import { recallScope } from "../src/engines/complaints.ts";
import { foreignListing, withImageDoses, type IngredientFact } from "../src/research/index.ts";
import { findDrugListing } from "../src/research/listing.ts";
import { providersFromEnv } from "../src/research/llm.ts";
import { ruleFacts } from "../src/research/rules.ts";
import { canonicalIngredient } from "../src/research/verify.ts";
import { createReviewer, reviewScan } from "../src/review/index.ts";
import { guardProblem, nutrientAlerts } from "../src/review/rules.ts";
import type { CheckFinding, VeriHealthScan } from "../src/types.ts";

const at = "2026-11-08T00:00:00.000Z";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const groq = providersFromEnv({ GROQ_API_KEYS: "test-key" }).text;
/** A model that answers with `content`, recording what it was sent. */
const model = (content: unknown) => {
  const sent: string[] = [];
  const fetchImpl = (async (_url: unknown, init?: RequestInit) => {
    sent.push(String(init?.body));
    return json({ choices: [{ message: { content: JSON.stringify(content) } }] });
  }) as typeof fetch;
  return { fetchImpl, sent };
};

function scan(patch: Partial<VeriHealthScan> = {}, research: Partial<NonNullable<VeriHealthScan["research"]>> = {}): VeriHealthScan {
  const finding = (status: CheckFinding["status"], summary: string, evidence: CheckFinding["evidence"] = []): CheckFinding => ({ status, summary, evidence, limitations: ["Absence of recalls is not proof of safety."] });
  return {
    scanId: "s1", createdAt: at, source: "screenshot", capturedClaims: [],
    product: { name: "Jupi Debloat & Hydration", certainty: "exact" },
    research: {
      brand: "Jupi", makers: [{ name: "Jupiter Nutrition", role: "owner", confidence: "confirmed" }],
      category: { value: "dietary_supplement", confidence: "confirmed" },
      ingredients: { active: [{ name: "Organic Turmeric Root", amount: "500 mg", confidence: "confirmed" }], other: [] },
      variants: [], regulatoryMentions: [], labelRead: false, sources: [], keys: { names: ["Jupi"], firms: [], ingredients: ["Curcuma longa"] }, ms: 1,
      ...research,
    },
    regulatoryCheck: { ...finding("not_verified", "Product authorization was not uniquely established.", [{ sourceId: "openFDA-ndc", sourceUrl: "https://api.fda.gov/drug/ndc.json", excerpt: "Retrieved 0 candidate records.", retrievedAt: at }]), limitations: ["Missing records do not establish fraud; dataset coverage and freshness are limited."], details: { jurisdiction: "US", classification: "unknown" } },
    complaintsCheck: finding("concern", "1 unresolved FDA recall by the maker matches \"Jupi\".", [
      { sourceId: "openFDA recall F-1", sourceUrl: "https://api.fda.gov/food/enforcement.json", excerpt: "Ongoing · Kirkland Signature eggs: Salmonella.", retrievedAt: at },
    ]),
    clinicalEvidenceCheck: finding("insufficient_evidence", "PubMed: 2 records. No study has been appraised yet.", [
      { sourceId: "PMID:1", sourceUrl: "https://pubmed.ncbi.nlm.nih.gov/1/", excerpt: "Turmeric (Curcuma longa) in adults.", retrievedAt: at },
      { sourceId: "PMID:2", sourceUrl: "https://pubmed.ncbi.nlm.nih.gov/2/", excerpt: "Silica scaling in geothermal brines.", retrievedAt: at },
    ]),
    processing: { ocr: "test", mock: false, notice: "notice", issues: [] },
    ...patch,
  } as VeriHealthScan;
}

describe("the review layer's fixed rules (no model)", () => {
  it("reads a supplement's missing FDA approval as normal, not a failed check", async () => {
    const out = await reviewScan(scan(), {}, []);
    assert.equal(out.review?.origin, "rules");
    assert.equal(out.regulatoryCheck?.status, "not_applicable");
    assert.equal(out.regulatoryCheck?.details?.classification, "dietary_supplement");
    assert.deepEqual(out.review?.changes[0], { check: "regulatory", from: "not_verified", to: "not_applicable", why: "Dietary supplements don't need FDA approval, so no drug approval record is expected." });
    assert.match(out.review!.context, /FDA does not approve supplements before they are sold/);
    assert.ok(isVeriHealthScan(out));
  });

  it("raises the FDA card for an ingredient FDA has acted against, citing FDA, whatever the recalls say", async () => {
    const out = await reviewScan(scan({}, { ingredients: { active: [{ name: "1,3-Dimethylamylamine (DMAA)", confidence: "confirmed" }], other: [] } }), {}, []);
    assert.equal(out.regulatoryCheck?.status, "concern");
    assert.equal(out.regulatoryCheck?.evidence[0]?.sourceUrl, "https://www.fda.gov/food/dietary-supplement-ingredient-directory/dmaa-products-marketed-dietary-supplements");
    assert.match(out.review!.alerts[0]!.text, /It lists DMAA\. FDA says DMAA is not a lawful dietary ingredient/);
  });

  it("flags an amount above NIH's adult upper limit, with its source, without changing any status", async () => {
    const out = await reviewScan(scan({}, { ingredients: { active: [{ name: "Vitamin D (as Cholecalciferol)", amount: "250 mcg (10,000 IU)", confidence: "confirmed" }], other: [] } }), {}, []);
    const alert = out.review!.alerts[0]!;
    assert.equal(alert.text, "The brand lists 250 mcg (10,000 IU) of vitamin D per serving. That is about 2.5 times the 100 mcg (4,000 IU) daily upper limit NIH sets for adults, counting all sources.");
    assert.equal(alert.sources?.[0]?.sourceUrl, "https://ods.od.nih.gov/factsheets/VitaminD-Consumer/");
    assert.equal(out.complaintsCheck?.status, "concern", "an alert is shown, not turned into a status");
    assert.deepEqual(nutrientAlerts([{ name: "Zinc", key: "zinc", amount: "2 mg" }]), []);
  });
});

describe("the review layer with a model", () => {
  const good = {
    headline: "Jupi Debloat & Hydration is a powdered dietary supplement made by Jupiter Nutrition.",
    context: "It is sold as a dietary supplement, so no FDA approval is expected.",
    checks: {
      regulatory: { reasonable: true, problem: null, summary: "No FDA drug approval record was found. That is normal for a supplement.", limitations: ["Missing records do not establish fraud."], setAside: [{ id: "E3", reason: "A study from another card, which this card can't remove." }] },
      complaints: { reasonable: false, problem: "The only recall is for Kirkland eggs, not this product.", summary: "This product is safe.", limitations: [], setAside: [{ id: "E2", reason: "A recall of eggs from another brand." }] },
      clinical: { reasonable: true, problem: null, summary: "PubMed lists 2 records; see https://pubmed.gov for 99 more.", limitations: [], setAside: [{ id: "E4", reason: "About geothermal brines, not turmeric." }] },
    },
    keyPoints: [
      { text: "Studies on turmeric exist, but none tested this product.", evidence: ["E3"] },
      { text: "The recall found was about eggs, not this product.", evidence: ["E2"] },
      { text: "A point citing nothing real.", evidence: ["E99"] },
    ],
    alerts: [],
    questions: ["Could this supplement interact with my medicines?", "Take two scoops daily."],
  };

  it("uses the rewritten text that passes the guards, keeps the engine's where it doesn't, and sets aside off-topic evidence", async () => {
    const { fetchImpl, sent } = model(good);
    const out = await reviewScan(scan(), { visibleText: "Jupi | SAME ROUTINE, ZERO" }, groq, { fetch: fetchImpl });
    const v = out.review!;
    assert.equal(v.origin, "ai");
    assert.match(sent[0]!, /"max_tokens":2200/, "an output cap keeps free tiers from refusing");
    assert.equal(out.regulatoryCheck?.summary, "No FDA drug approval record was found. That is normal for a supplement.");
    assert.deepEqual(out.regulatoryCheck?.limitations, ["Missing records do not establish fraud."], "the engines' own negated phrase is not a verdict");
    // "This product is safe." is a verdict: the engine's summary stays.
    assert.equal(out.complaintsCheck?.summary, "1 unresolved FDA recall by the maker matches \"Jupi\".");
    // A link and an invented number: the engine's summary stays.
    assert.equal(out.clinicalEvidenceCheck?.summary, "PubMed: 2 records. No study has been appraised yet.");
    assert.deepEqual(v.rejected, ["complaints summary: gives a verdict", "clinical summary: contains a link", "key point 3: cites evidence that wasn't supplied", "question 2: gives personal advice"]);
    // Every record behind the concern was set aside: concern drops to not_verified, never to verified.
    assert.equal(out.complaintsCheck?.status, "not_verified");
    assert.deepEqual(v.changes.map((c) => `${c.check}:${c.from}->${c.to}`), ["regulatory:not_verified->not_applicable", "complaints:concern->not_verified"]);
    assert.deepEqual(v.setAside.map((x) => [x.check, x.reference.sourceId]), [["complaints", "openFDA recall F-1"], ["clinical", "PMID:2"]]);
    assert.deepEqual(out.clinicalEvidenceCheck?.evidence.map((e) => e.sourceId), ["PMID:1"]);
    assert.deepEqual(out.regulatoryCheck?.evidence.map((e) => e.sourceId), ["openFDA-ndc"], "a card can only set aside its own evidence");
    // Citing set-aside evidence still resolves (this crashed a scan once).
    assert.deepEqual(v.keyPoints.map((p) => p.sourceIds), [["PMID:1"], ["openFDA recall F-1"]]);
    assert.deepEqual(v.checks.complaints, { reasonable: false, problem: "The only recall is for Kirkland eggs, not this product.", meaning: v.checks.complaints.meaning });
    assert.deepEqual(v.questions, ["Could this supplement interact with my medicines?"]);
    assert.deepEqual(v.original.complaints.summary, "1 unresolved FDA recall by the maker matches \"Jupi\".");
    assert.ok(isVeriHealthScan(out));
  });

  it("never marks anything verified, whatever the model says", async () => {
    const { fetchImpl } = model({ ...good, checks: { ...good.checks, regulatory: { ...good.checks.regulatory, status: "verified" } } });
    const out = await reviewScan(scan(), {}, groq, { fetch: fetchImpl });
    assert.ok(![out.regulatoryCheck, out.complaintsCheck, out.clinicalEvidenceCheck].some((f) => f?.status === "verified"));
  });

  it("falls back to the rules when the model fails, and never sinks the scan", async () => {
    const down = (async () => json({ error: "down" }, 500)) as typeof fetch;
    const out = await reviewScan(scan(), {}, groq, { fetch: down });
    assert.equal(out.review?.origin, "rules");
    assert.equal(out.complaintsCheck?.summary, "1 unresolved FDA recall by the maker matches \"Jupi\".");
    const broken = { ...scan(), regulatoryCheck: undefined, research: null } as unknown as VeriHealthScan;
    const kept = await createReviewer(groq).run(broken, {}, new AbortController().signal);
    assert.ok(kept, "a reviewer error returns the scan rather than throwing");
  });

  it("blocks verdicts, advice, links and invented numbers, but allows the checks' own phrases", () => {
    const inputs = JSON.stringify({ limitations: ["Missing records do not establish fraud."], count: "25 records" });
    assert.equal(guardProblem("This supplement is a scam.", inputs), "gives a verdict");
    assert.equal(guardProblem("You should take two a day.", inputs), "gives personal advice");
    assert.equal(guardProblem("PubMed lists 25 records.", inputs), null);
    assert.equal(guardProblem("PubMed lists 40 records.", inputs), "uses numbers not in the inputs (40)");
    assert.equal(guardProblem("Missing records do not establish fraud.", inputs), null);
  });
});

describe("research fixes from the Jupi and Kirkland tests", () => {
  it("names ingredients the way labels and studies do", () => {
    assert.equal(canonicalIngredient("Organic Turmeric Root").search, "Curcuma longa");
    assert.equal(canonicalIngredient("Organic Ginger Root Powder").search, "Zingiber officinale");
    assert.equal(canonicalIngredient("Vitamin D3").key, canonicalIngredient("Vitamin D (as Cholecalciferol)").key);
    assert.equal(canonicalIngredient("Fish oil rich in omega-3 acids").key, "fish oil");
    assert.equal(canonicalIngredient("Total Omega-3 Fatty Acids").key, "omega-3 fatty acids");
  });

  it("takes the bottle's dose by plain name, and says so when the brand's pages disagree", () => {
    const fact = (value: string, amount: string, amounts?: string[]): IngredientFact => ({ value, amount, ...(amounts ? { amounts } : {}), confidence: "confirmed", sources: [], searchName: value, common: false });
    assert.equal(withImageDoses([fact("Fish Oil concentrate", "2000 mg")], "FISH OIL | 1000 mg | Provides 300 mg of")[0]!.amount, "1000 mg");
    assert.equal(withImageDoses([fact("Vitamin D", "250 mcg", ["250 mcg", "50 mcg"]), fact("Zinc", "2 mg")], "Jupi")[0]!.amount, "250 mcg or 50 mcg (the brand's pages differ)");
  });

  it("doesn't count a store brand's other products against this one", () => {
    const eggs = { recall_number: "F-0314-2025", status: "Ongoing", recalling_firm: "Handsome Brook Farms, LLC", product_description: "Kirkland Signature Organic Pasture Raised 24-Count Eggs" };
    const oil = { ...eggs, product_description: "Kirkland Signature Fish Oil 1000 mg softgels" };
    assert.equal(recallScope(eggs, { anchors: ["fish oil"] }), "other-product");
    assert.equal(recallScope(oil, { anchors: ["fish oil"] }), "maker");
  });

  it("doesn't take a store brand's drug listing for a supplement", async () => {
    const urls: string[] = [];
    const lansoprazole = { product_ndc: "63981-001", brand_name: "Kirkland Signature Lansoprazole", labeler_name: "Costco Wholesale Company", dosage_form: "CAPSULE", marketing_category: "ANDA", product_type: "HUMAN OTC DRUG", active_ingredients: [{ name: "LANSOPRAZOLE", strength: "15 mg/1" }], packaging: [] };
    const fetchImpl = (async (url: unknown) => (urls.push(String(url)), json({ results: [lansoprazole] }))) as typeof fetch;
    const found = await findDrugListing({ anchors: ["fish oil"], brand: "Kirkland Signature", variant: null, productLine: "Fish Oil", makers: ["Costco Wholesale Corp"], actives: [], form: "softgel", visibleText: "FISH OIL" }, { fetch: fetchImpl });
    assert.equal(found, null);
    assert.ok(!urls.some((u) => new URL(u).searchParams.get("search") === 'brand_name:"Kirkland Signature"'), "the bare store brand is never searched");
  });

  it("reads another country's listing only when needed, and a maker from a plain copyright line", () => {
    assert.equal(foreignListing({ domain: "costco.com.tw", cls: "retailer" }), true);
    assert.equal(foreignListing({ domain: "costco.com", cls: "retailer" }), false);
    const page = { id: "S1", url: "https://drinkjupi.com/en-us", domain: "drinkjupi.com", title: "", text: "© Copyright 2026 Jupiter Nutrition - Making Wellness Easy - All Rights Reserved.", imageLinks: [], query: "q", cls: "official" as const, kept: true, reason: "" };
    assert.deepEqual(ruleFacts([page]).maker.map((m) => m.value), ["Jupiter Nutrition"]);
  });
});
