import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isVeriHealthScan } from "../src/contract.ts";
import { checkComplaints } from "../src/engines/complaints.ts";
import { buildQueries, type Identification } from "../src/research/identify.ts";
import { researchProduct, withImageDoses, type Dossier, type IngredientFact } from "../src/research/index.ts";
import { findDrugListing, packCountFrom } from "../src/research/listing.ts";
import { fetchImage } from "../src/research/label.ts";
import { providersFromEnv } from "../src/research/llm.ts";
import { drugFactsActives, ruleFacts, splitIngredientList } from "../src/research/rules.ts";
import { addOfficialFooter } from "../src/research/footer.ts";
import { rankPages, type Page, type RankedPage } from "../src/research/search.ts";
import { productFromDossier, withDrugContext, withRegulatoryMentions } from "../src/research/summary.ts";
import { canonicalIngredient, verifyFacts } from "../src/research/verify.ts";
import { mergeExtractions } from "../src/research/extract.ts";
import { scanImage, type Research } from "../src/scan.ts";
import { captureWith, png, recordingEngines } from "./helpers.ts";

const id: Identification = {
  brand: "FERRIS WHEEL", productLine: "EUPHORIC PARTY BLEND", variant: "PINK STARDUST", form: "tablet", seller: "Ferris Wheel",
  otherVariants: ["CITRUS TWIST"], visibleText: "FERRIS\nWHEEL\nEUPHORIC\nPARTY BLEND", categoryGuess: "dietary_supplement", brandVisible: true, provider: "test",
};
const page = (url: string, text: string, title = ""): Page => ({ id: "", url, domain: new URL(url).hostname.replace(/^www\./, ""), title, text, imageLinks: [], query: "q" });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("queries and the relevance filter", () => {
  it("quotes the brand and pairs it with a product word", () => {
    const queries = buildQueries(id);
    assert.equal(queries[0], '"Ferris Wheel" Euphoric Party Blend Pink Stardust tablets');
    assert.ok(queries.every((q) => q.startsWith('"Ferris Wheel"')));
    assert.deepEqual(buildQueries({ ...id, brand: null }), []);
  });

  it("drops amusement rides, unrelated firms and off-topic regulator pages; trusts the brand's own domain", () => {
    const ranked = rankPages(
      [
        page("https://getferriswheel.com/products/pink-stardust", "Pink Stardust party tablets by Ferris Wheel."),
        page("https://shop.example/products/fw", "Ferris Wheel Euphoric Party Blend tablets, 2 count. Add to cart"),
        page("https://travel.example/london", "The London Eye is a giant Ferris wheel on the South Bank."),
        page("https://www.fda.gov/wl/treehouse", "Warning letter to TreeHouse Foods, Inc."),
        page("https://www.fda.gov/wl/housewares", "Recall notice for Tre Housewares Inc. kitchen products."),
        page("https://www.fda.gov/other", "Guidance on dietary supplements."),
      ],
      id,
      ["Tre House"],
    );
    const by = (host: string) => ranked.find((p) => p.url.includes(host))!;
    assert.equal(by("housewares").kept, false, "a name inside a longer word is not a match");
    assert.deepEqual([by("getferriswheel").cls, by("getferriswheel").kept], ["official", true]);
    assert.deepEqual([by("shop.example").cls, by("shop.example").kept], ["retailer", true]);
    assert.equal(by("london").kept, false);
    assert.match(by("london").reason, /no product anchor/);
    assert.equal(by("treehouse").kept, false, "TreeHouse Foods is not Tre House");
    assert.equal(by("fda.gov/other").kept, false);
  });
});

describe("verification and rules", () => {
  const official = { ...page("https://getferriswheel.com/products/x", "Active ingredients: Kanna Extract, Hydro Caffeine, Vitamins B1, B2, and B12.\nFerris Wheel is owned and operated by FW Wellness, Inc.\nFerris Wheel products are dietary supplements intended for adults."), id: "S1", cls: "official" as const, kept: true, reason: "" };
  const retailer = { ...page("https://shop.example/p", "Contains kanna extract and L-theanine."), id: "S2", cls: "retailer" as const, kept: true, reason: "" };
  const shown = new Map<string, string>();

  it("keeps only values whose quote is on the cited page and contains the value", () => {
    const { facts, rejected } = verifyFacts(
      mergeExtractions({
        active_ingredients: [
          { value: "Kanna Extract", source: "S1", quote: "Active ingredients: Kanna Extract, Hydro Caffeine" },
          { value: "Vitamin B12", source: "S1", quote: "Vitamins B1, B2, and B12" },
          { value: "L-theanine", source: "S2", quote: "kanna extract and L-theanine" },
          { value: "Ashwagandha", source: "S1", quote: "Active ingredients: Ashwagandha" },
          { value: "Mushroom", source: "S2", quote: "kanna extract and L-theanine" },
        ],
      }),
      [official, retailer],
      shown,
    );
    assert.deepEqual(facts.active_ingredients.map((f) => [f.value, f.confidence]), [
      ["Kanna Extract", "confirmed"],
      ["Vitamin B12", "confirmed"],
      ["L-theanine", "single-source"],
    ]);
    assert.deepEqual(rejected.map((r) => r.reason), ["quote not found in S1", "value not in its quote"]);
  });

  it("reads the maker and category from the brand's legal wording", () => {
    const legal = { ...page("https://getferriswheel.com/pages/privacy", "getferriswheel.com, FW Wellness, Inc and its wholly owned subsidiaries share information."), id: "S3", cls: "official" as const, kept: true, reason: "" };
    const { maker, category } = ruleFacts([official, legal]);
    assert.deepEqual(maker.map((m) => [m.value, m.role]), [["FW Wellness, Inc.", "owner"], ["FW Wellness, Inc", "owner"]]);
    assert.equal(category[0]?.value, "dietary_supplement");
    const { facts } = verifyFacts(mergeExtractions({ maker, category }), [official, legal], shown);
    assert.equal(facts.maker[0]?.confidence, "confirmed");
    assert.equal(facts.category[0]?.confidence, "confirmed");
  });

  it("treats a company with and without its suffix as one maker, keeping the fuller name", () => {
    const a = { ...page("https://prevagen.com/faq", "Prevagen is made by Quincy Bioscience in Madison."), id: "S1", cls: "official" as const, kept: true, reason: "" };
    const b = { ...page("https://prevagen.com/terms", "These terms are between you and Quincy Bioscience, LLC."), id: "S2", cls: "official" as const, kept: true, reason: "" };
    const { facts } = verifyFacts(
      mergeExtractions({ maker: [
        { value: "Quincy Bioscience", source: "S1", quote: "made by Quincy Bioscience" },
        { value: "Quincy Bioscience, LLC", source: "S2", quote: "you and Quincy Bioscience, LLC" },
      ] }),
      [a, b],
      new Map(),
    );
    assert.deepEqual(facts.maker.map((m) => [m.value, m.sources.length]), [["Quincy Bioscience, LLC", 2]]);
  });

  it("counts the FDA disclaimer as the supplement statement", () => {
    const disclaimer = { ...retailer, text: "*These statements have not been evaluated by the Food and Drug Administration." };
    const { facts } = verifyFacts(
      mergeExtractions({ category: [{ value: "dietary_supplement", source: "S2", quote: "These statements have not been evaluated by the Food and Drug Administration" }] }),
      [disclaimer],
      shown,
    );
    assert.equal(facts.category.length, 1);
  });

  it("gives ingredients the names the literature uses, and marks everyday nutrients", () => {
    assert.deepEqual(canonicalIngredient("Kanna Extract"), { key: "sceletium tortuosum", search: "Sceletium tortuosum", common: false, botanical: true });
    assert.equal(canonicalIngredient("Hydro Caffeine").search, "caffeine");
    assert.equal(canonicalIngredient("Hydro Caffeine").common, true);
    assert.equal(canonicalIngredient("Vitamin B12").common, true);
    assert.equal(canonicalIngredient("Vitamins B12").key, canonicalIngredient("Vitamin B12").key, "one vitamin, however the list phrased it");
  });
});

describe("ingredient lists and the official footer", () => {
  it("splits the brand's ingredient list word for word, expanding vitamin runs", () => {
    assert.deepEqual(
      splitIngredientList("Proprietary Adaptogenic-Nootropic Blend: Kanna Extract, Hydro Caffeine, L-Arginine, Choline, Vitamin A, Vitamins B1, B2, and B12."),
      ["Kanna Extract", "Hydro Caffeine", "L-Arginine", "Choline", "Vitamin A", "Vitamin B1", "Vitamin B2", "Vitamin B12"],
    );
  });

  it("reads active and other ingredient lists from official product pages and verifies each item", () => {
    const official = {
      ...page("https://getferriswheel.com/products/x", "Active ingredients: Proprietary Blend: Kanna Extract, Hydro Caffeine, Vitamins B1, B2, and B12.\nOther ingredients: Microcrystalline Cellulose, Silicon Dioxide."),
      id: "S1", cls: "official" as const, kept: true, reason: "",
    };
    const rules = ruleFacts([official]);
    const { facts, rejected } = verifyFacts(mergeExtractions(rules), [official], new Map());
    assert.deepEqual(facts.active_ingredients.map((f) => f.value), ["Kanna Extract", "Hydro Caffeine", "Vitamin B1", "Vitamin B2", "Vitamin B12"]);
    assert.deepEqual(facts.other_ingredients.map((f) => f.value), ["Microcrystalline Cellulose", "Silicon Dioxide"]);
    assert.deepEqual(rejected, []);
  });

  it("reads the footer through Firecrawl when keyed, and falls back to a direct read", async () => {
    const official = () => ({ ...page("https://getferriswheel.com/products/x", "Pink Stardust"), id: "S1", cls: "official" as const, kept: true, reason: "" });
    const footer = "Ferris Wheel products are dietary supplements.\nFerris Wheel is owned and operated by FW Wellness, Inc.\n[Shop](https://getferriswheel.com/shop)";
    const viaFirecrawl = (async (input: Parameters<typeof fetch>[0]) =>
      String(input).includes("firecrawl") ? json({ success: true, data: { markdown: footer } }) : new Response("no", { status: 429 })) as typeof fetch;
    const pages = [official()];
    assert.equal(await addOfficialFooter(pages, { firecrawlKey: "fc", fetch: viaFirecrawl }), "firecrawl");
    assert.match(pages[0]!.text, /owned and operated by FW Wellness, Inc\./);
    assert.deepEqual(ruleFacts(pages).maker.map((m) => m.value), ["FW Wellness, Inc."]);

    const refused = (async () => new Response("busy", { status: 429, headers: { "content-type": "text/html" } })) as unknown as typeof fetch;
    const untouched = [official()];
    assert.equal(await addOfficialFooter(untouched, { fetch: refused }), null);
    assert.equal(untouched[0]!.text, "Pink Stardust");
  });
});

describe("drugs: Drug Facts, doses on the image, and the FDA listing", () => {
  const official = (url: string, text: string, title = "") => ({ ...page(url, text, title), id: "S1", cls: "official" as const, kept: true, reason: "" });

  it("reads actives and strengths from a Drug Facts panel, in table and DailyMed layouts", () => {
    const table = official("https://www.tylenol.com/products/x", "Drug Facts\n| Active Ingredients (in each caplet) | Purpose |\n| --- | --- |\n| Acetaminophen 500 mg | Pain reliever/fever reducer |\n\nUses");
    const dailymed = official("https://dailymed.nlm.nih.gov/x", "Active ingredient (in each caplet)\n\nAcetaminophen 500 mg\nDiphenhydramine HCl 25 mg\n\nPurpose\n\nPain reliever\n\nUses");
    assert.deepEqual(drugFactsActives(table).map((c) => [c.value, c.amount, c.quote]), [["Acetaminophen", "500 mg", "Acetaminophen 500 mg"]]);
    assert.deepEqual(drugFactsActives(dailymed).map((c) => [c.value, c.amount]), [["Acetaminophen", "500 mg"], ["Diphenhydramine HCl", "25 mg"]]);
  });

  it("reads the maker from a site footer, and Drug Facts only from pages about the pictured variant", () => {
    const footer = "© Kenvue Brands LLC 2026. All rights reserved. This site is published by Kenvue Brands LLC., which is solely responsible for its contents.";
    const extra = official("https://www.tylenol.com/products/tylenol-extra-strength-caplets", `Active Ingredients (in each caplet) | Acetaminophen 500 mg | Uses\n${footer}`, "TYLENOL® Extra Strength Caplets");
    const regular = { ...official("https://www.tylenol.com/products/tylenol-regular-strength-tablets", "Active Ingredients (in each tablet) | Acetaminophen 325 mg | Uses", "Regular Strength TYLENOL® Tablets"), id: "S2" };
    const rules = ruleFacts([extra, regular], "Extra Strength");
    assert.deepEqual([...new Set(rules.maker.map((m) => m.value))], ["Kenvue Brands LLC"]);
    assert.deepEqual(rules.active_ingredients.map((a) => a.amount), ["500 mg"], "the Regular Strength page's 325 mg is not this product's");
  });

  it("takes the dose printed on the image over the pages'", () => {
    const fact = (value: string, amount?: string): IngredientFact => ({ value, ...(amount ? { amount } : {}), confidence: "confirmed", sources: [], searchName: value.toLowerCase(), common: false });
    assert.equal(withImageDoses([fact("Acetaminophen", "325 mg")], "225 count | 500mg Acetaminophen | Per Caplet")[0]!.amount, "500 mg");
    const pm = withImageDoses([fact("Acetaminophen"), fact("Diphenhydramine HCl")], "Acetaminophen 500 mg | Diphenhydramine HCl 25 mg");
    assert.deepEqual(pm.map((f) => f.amount), ["500 mg", "25 mg"]);
    assert.equal(packCountFrom("TYLENOL | 225 Caplets | 500 mg each"), 225);
  });

  it("finds the maker's listings that fit strength, form and pack, and only answers when they agree", async () => {
    const listing = (ndc: string, labeler: string, form: string, strength: string, pack: string, category = "OTC MONOGRAPH DRUG") => ({
      product_ndc: ndc, brand_name: "TYLENOL Extra Strength", labeler_name: labeler, dosage_form: form, marketing_category: category, application_number: "M013",
      product_type: "HUMAN OTC DRUG", active_ingredients: [{ name: "ACETAMINOPHEN", strength }], packaging: [{ description: `1 BOTTLE in 1 CARTON (${ndc}-01)  / ${pack} TABLET, COATED in 1 BOTTLE` }],
    });
    const records = [
      listing("50580-488", "Kenvue Brands LLC", "TABLET, COATED", "500 mg/1", "225"),
      listing("50580-451", "Kenvue Brands LLC", "TABLET, COATED", "500 mg/1", "100"),
      listing("50580-469", "Kenvue Brands LLC", "CAPSULE, LIQUID FILLED", "500 mg/1", "225"),
      listing("50090-1695", "A-S Medication Solutions", "TABLET, FILM COATED", "500 mg/1", "225"),
    ];
    const urls: string[] = [];
    const fetchNdc = (results: unknown[]) => (async (input: Parameters<typeof fetch>[0]) => (urls.push(String(input)), json({ results }))) as typeof fetch;
    const input = { brand: "Tylenol", variant: "Extra Strength", productLine: "Acetaminophen", makers: ["Kenvue Brands LLC"], actives: [{ name: "Acetaminophen", amount: "500 mg" }], form: "capsule", visibleText: "225 count | 500mg Acetaminophen | 225 Caplets" };

    const found = await findDrugListing(input, { fetch: fetchNdc(records) });
    assert.equal(new URL(urls[0]!).searchParams.get("search"), 'brand_name:"Tylenol Extra Strength"');
    assert.deepEqual([found?.productNdc, found?.matches, found?.packCount, found?.applicationNumber], ["50580-488", 1, 225, "M013"], "caplets printed on the box beat the model's 'capsule'; the repackager is not the maker");

    assert.equal(await findDrugListing({ ...input, makers: [] }, { fetch: fetchNdc(records) }), null, "without a confirmed maker, no listing is claimed");
    const conflicting = [...records, listing("50580-999", "Kenvue Brands LLC", "TABLET, COATED", "500 mg/1", "225", "NDA")];
    assert.equal(await findDrugListing(input, { fetch: fetchNdc(conflicting) }), null, "listings that disagree are left to the FDA check to report");
  });
});

describe("image download guard", () => {
  it("refuses non-https, IP-literal and local hosts before fetching", async () => {
    let called = false;
    const spy = (async () => ((called = true), new Response(""))) as unknown as typeof fetch;
    for (const url of ["http://cdn.example/a.jpg", "https://127.0.0.1/a.jpg", "https://[::1]/a.jpg", "https://localhost/a.jpg"]) {
      await assert.rejects(fetchImage(url, spy));
    }
    assert.equal(called, false);
  });
});

describe("the research agent end to end (faked services)", () => {
  const officialText = "Pink Stardust Kanna Tablets\nActive ingredients: Kanna Extract, Hydro Caffeine, Hydro L-Theanine.\nFlavors: Pink Stardust, Citrus Twist.";
  const legalText = "Privacy Policy. getferriswheel.com, FW Wellness, Inc and its wholly owned subsidiaries share and disclose information.\nFerris Wheel products are dietary supplements intended for use by healthy adults.";
  const fetchImpl = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = String(input);
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    if (url.includes("generativelanguage")) {
      return json({ choices: [{ message: { content: JSON.stringify({ brand: "FERRIS WHEEL", product_line: "EUPHORIC PARTY BLEND", variant: "PINK STARDUST", form: "tablet", other_variants: ["CITRUS TWIST"], visible_text: "FERRIS WHEEL\nEUPHORIC PARTY BLEND", category_guess: "dietary_supplement" }) } }] });
    }
    if (url.includes("api.exa.ai")) {
      if (body.includeDomains?.includes("fda.gov")) return json({ results: [{ url: "https://www.fda.gov/tree", title: "TreeHouse Foods warning letter", text: "Warning letter to TreeHouse Foods, Inc." }] });
      if (body.includeDomains?.includes("getferriswheel.com")) return json({ results: [{ url: "https://getferriswheel.com/pages/privacy-policy", title: "Privacy Policy", text: legalText }] });
      return json({ results: [
        { url: "https://getferriswheel.com/products/pink-stardust-kanna-tablets", title: "Pink Stardust Kanna Tablets | Ferris Wheel", text: officialText },
        { url: "https://shop.example/products/ferris-wheel-pink-stardust", title: "Ferris Wheel Pink Stardust Euphoric Party Blend Tablets", text: "Ferris Wheel Pink Stardust euphoric party blend tablets. Contains kanna extract and L-theanine. Add to cart" },
        { url: "https://travel.example/london-eye", title: "London Eye", text: "A giant Ferris wheel by the Thames." },
      ] });
    }
    if (url.includes("getferriswheel.com/products")) return new Response("busy", { status: 429, headers: { "content-type": "text/html" } });
    if (url.includes("api.groq.com")) {
      const prompt = String(body.messages?.[1]?.content ?? "");
      const content = prompt.includes('"active_ingredients"')
        ? { active_ingredients: [
              { value: "Kanna Extract", source: "S1", quote: "Active ingredients: Kanna Extract, Hydro Caffeine, Hydro L-Theanine." },
              { value: "Hydro Caffeine", source: "S1", quote: "Active ingredients: Kanna Extract, Hydro Caffeine, Hydro L-Theanine." },
              { value: "Hydro L-Theanine", source: "S1", quote: "Active ingredients: Kanna Extract, Hydro Caffeine, Hydro L-Theanine." },
              { value: "Ephedra", source: "S2", quote: "Contains ephedra" },
            ], variants: [{ value: "Citrus Twist", source: "S1", quote: "Flavors: Pink Stardust, Citrus Twist." }] }
        : { maker: [{ value: "Ferris Wheel", role: "owner", source: "S1", quote: "Pink Stardust Kanna Tablets" }] };
      return json({ choices: [{ message: { content: JSON.stringify(content) } }] });
    }
    return new Response("not found", { status: 404 });
  }) as typeof fetch;

  it("identifies, filters, verifies and hands the checks clean keys", async () => {
    const dossier = await researchProduct("data:image/png;base64,AAAA", {
      exaKey: "exa-test",
      providers: providersFromEnv({ GEMINI_API_KEYS: "g1", GROQ_API_KEYS: "q1" }),
      fetch: fetchImpl,
    });
    assert.equal(dossier.product?.brand, "Ferris Wheel");
    assert.deepEqual(dossier.makers.map((m) => [m.value, m.confidence]), [["FW Wellness, Inc", "confirmed"]]);
    assert.equal(dossier.category?.value, "dietary_supplement");
    assert.ok(!dossier.ingredients.active.some((i) => i.value === "Ephedra"), "an invented quote never becomes a fact");
    assert.ok(dossier.rejected.some((r) => r.value === "Ferris Wheel"), "the brand is not its own maker");
    assert.equal(dossier.sources.find((s) => s.url.includes("london-eye"))?.kept, false);
    assert.deepEqual(dossier.regulatoryMentions, [], "a TreeHouse Foods letter is not about this product");
    assert.deepEqual(dossier.keys, {
      regulatory: { productName: "Ferris Wheel", declaredCategory: "dietary_supplement" },
      complaints: { names: ["Ferris Wheel", "Ferris Wheel Euphoric Party Blend"], firms: ["FW Wellness"] },
      clinical: { ingredients: ["Sceletium tortuosum"] },
    });
  });
});

describe("research in the scan", () => {
  const dossier = (patch: Partial<Dossier> = {}): Dossier => ({
    identification: id,
    product: { brand: "Ferris Wheel", names: [], variant: "Pink Stardust" },
    makers: [{ value: "FW Wellness, Inc", role: "owner", confidence: "confirmed", sources: [] }],
    address: [], category: { value: "dietary_supplement", confidence: "confirmed", sources: [] },
    ingredients: { active: [], other: [] }, variants: [], warnings: [], regulatoryMentions: [], listing: null, label: null, sources: [], rejected: [],
    keys: {
      regulatory: { productName: "Ferris Wheel", declaredCategory: "dietary_supplement" },
      complaints: { names: ["Ferris Wheel", "Ferris Wheel Euphoric Party Blend"], firms: ["FW Wellness"] },
      clinical: { ingredients: ["Sceletium tortuosum"] },
    },
    stats: { ms: { total: 1 }, searches: 5, models: ["test"] },
    ...patch,
  });
  const research = (d: Dossier | Error): Research => ({ notice: "notice", run: async () => (d instanceof Error ? Promise.reject(d) : d) });

  it("passes the research keys to the checks and returns the research summary, with no claims", async () => {
    const { engines, calls } = recordingEngines();
    const outcome = await scanImage(png(), "screenshot", { capture: captureWith(), engines, research: research(dossier()) }, new AbortController().signal);
    assert.equal(outcome.status, 200);
    assert.ok(isVeriHealthScan(outcome.body));
    const scan = outcome.body as unknown as { capturedClaims: unknown[]; research: { keys: unknown }; product: { name: string } };
    assert.deepEqual(scan.capturedClaims, []);
    assert.equal(scan.product.name, "Ferris Wheel Euphoric Party Blend");
    assert.deepEqual(calls.complaints[0], { name: "Ferris Wheel", certainty: "exact", declaredCategory: "dietary_supplement", aliases: ["Ferris Wheel Euphoric Party Blend"], firms: ["FW Wellness"], anchors: ["euphoric party blend"] });
    assert.deepEqual(calls.clinical[0], { ingredients: ["Sceletium tortuosum"], productName: "Ferris Wheel" });
    assert.deepEqual(scan.research.keys, { productName: "Ferris Wheel", names: ["Ferris Wheel", "Ferris Wheel Euphoric Party Blend"], firms: ["FW Wellness"], ingredients: ["Sceletium tortuosum"] });
  });

  it("maps a model rate limit to 429 and other research failures to 502", async () => {
    const { LlmError } = await import("../src/research/llm.ts");
    const run = (error: Error) => scanImage(png(), "screenshot", { capture: captureWith(), engines: recordingEngines().engines, research: research(error) }, new AbortController().signal);
    assert.equal((await run(new LlmError("busy", 429))).status, 429);
    assert.equal((await run(new Error("search down"))).status, 502);
  });

  it("adds recent FTC or FDA enforcement to the complaints card as a concern, and older documents as history", () => {
    const none = { status: "not_verified" as const, summary: "No FDA recall records match.", evidence: [], limitations: [] };
    const doc = (year: number | null, url: string) => ({ value: "Order and Judgment", confidence: "confirmed" as const, sources: [{ id: "S9", url, cls: "regulator" as const, quote: "" }], year });
    const now = new Date("2026-11-08T00:00:00Z");
    const recent = withRegulatoryMentions(none, dossier({ regulatoryMentions: [doc(2024, "https://search.ftc.gov/system/files/quincy_order.pdf")] }), now);
    assert.equal(recent.status, "concern");
    assert.equal(recent.evidence[0]?.sourceUrl, "https://search.ftc.gov/system/files/quincy_order.pdf");
    assert.match(recent.summary, /^1 recent FTC or FDA enforcement document names this product or its maker\./);

    // McNeil's 2010 reply to a warning letter is history for a 2026 Tylenol box, not a current concern.
    const old = withRegulatoryMentions(none, dossier({ regulatoryMentions: [doc(2010, "https://www.fda.gov/files/McNeil-Response-to-Warning-Letter.pdf")] }), now);
    assert.equal(old.status, "not_verified");
    assert.match(old.summary, /^1 older or undated enforcement document \(latest 2010\) is listed as history\./);
    assert.equal(old.evidence[0]?.sourceId, "fda.gov document (2010)");
  });

  it("tells the checks about a listed drug: the FDA record to check, the brand for recalls, the pack size", () => {
    const listing = { brandName: "TYLENOL Extra Strength", labeler: "Kenvue Brands LLC", productNdc: "50580-108", marketingCategory: "OTC MONOGRAPH DRUG", applicationNumber: "M013", productType: "HUMAN OTC DRUG", actives: [{ name: "ACETAMINOPHEN", strength: "500 mg/1" }], matches: 8, packCount: 225, url: "https://api.fda.gov/drug/ndc.json" };
    const tylenol = dossier({
      identification: { ...id, brand: "TYLENOL", variant: "EXTRA STRENGTH", visibleText: "225 count | 500mg Acetaminophen | 225 Caplets" },
      product: { brand: "Tylenol", names: [], variant: "Extra Strength" },
      listing,
      ingredients: { active: [{ value: "Acetaminophen", amount: "500 mg", confidence: "confirmed", sources: [], searchName: "acetaminophen", common: false }], other: [] },
      keys: { regulatory: { productName: "TYLENOL Extra Strength", manufacturer: "Kenvue Brands LLC", productNdc: "50580-108" }, complaints: { names: ["Tylenol"], firms: ["Kenvue Brands"] }, clinical: { ingredients: ["acetaminophen"] } },
    });
    const product = productFromDossier(tylenol)!;
    assert.equal(product.name, "Tylenol", "recalls are searched by brand");
    assert.equal(product.packCount, 225);
    assert.deepEqual(product.fdaListing, { brandName: "TYLENOL Extra Strength", labeler: "Kenvue Brands LLC", productNdc: "50580-108", marketingCategory: "OTC MONOGRAPH DRUG", applicationNumber: "M013", matches: 8, packCount: 225 });

    const clinical = withDrugContext({ status: "insufficient_evidence", summary: "PubMed: 23 records.", evidence: [], limitations: [] }, tylenol);
    assert.equal(clinical.status, "insufficient_evidence", "the engine's status stands; nothing was appraised");
    assert.match(clinical.summary, /^Acetaminophen is covered by FDA's OTC monograph, which sets the doses and uses at which it is generally recognized as safe and effective\. PubMed/);
  });

  it("searches recall records by firm as well as by name", async () => {
    const urls: string[] = [];
    const fetchImpl = (async (input: Parameters<typeof fetch>[0]) => (urls.push(String(input)), json({}, 404))) as typeof fetch;
    await checkComplaints({ name: "Ferris Wheel", certainty: "exact", firms: ["FW Wellness"] }, { mode: "live", fetch: fetchImpl });
    const searches = urls.map((u) => new URL(u).searchParams.get("search"));
    assert.ok(searches.includes('recalling_firm:"FW Wellness"'));
    assert.ok(searches.includes('product_description:"Ferris Wheel"'));
  });
});

export type { RankedPage };
