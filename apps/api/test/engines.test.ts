import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { isCheckFinding } from "../src/contract.ts";
import { checkClinical, clinicalQuery, pubmedQuery } from "../src/engines/clinical.ts";
import { NO_PRODUCT } from "../src/engines/common.ts";
import { checkComplaints } from "../src/engines/complaints.ts";
import { checkRegulatory } from "../src/engines/regulatory.ts";
import type { ProductInput } from "../src/types.ts";

const product: ProductInput = { name: "NeuroVive Focus™", certainty: "exact", declaredCategory: "dietary_supplement" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function fakeFetch(route: (url: string) => Response | Promise<Response>) {
  const urls: string[] = [];
  const fetchImpl = (async (input: Parameters<typeof fetch>[0]) => {
    const url = String(input instanceof Request ? input.url : input);
    urls.push(url);
    return route(url);
  }) as typeof fetch;
  return { fetch: fetchImpl, urls };
}

describe("Manufacturer Complaints (openFDA recalls)", () => {
  it("searches both food (supplements) and drug recalls by product name, without the ™", async () => {
    const { fetch, urls } = fakeFetch(() => json({ error: { code: "NOT_FOUND" } }, 404));
    await checkComplaints(product, { mode: "live", fetch });
    assert.deepEqual(
      urls.map((u) => new URL(u).pathname),
      ["/food/enforcement.json", "/drug/enforcement.json"],
    );
    assert.equal(new URL(urls[0]!).searchParams.get("search"), 'product_description:"NeuroVive Focus"');
  });

  it("treats no records as unverified, never a clean pass", async () => {
    const { fetch } = fakeFetch(() => json({ error: { code: "NOT_FOUND" } }, 404));
    const finding = await checkComplaints(product, { mode: "live", fetch });
    assert.equal(finding.status, "not_verified");
    assert.deepEqual(finding.evidence, []);
    assert.ok(finding.limitations.includes("Absence of recalls is not proof of safety."));
    assert.ok(isCheckFinding(finding));
  });

  it("counts only the maker's recalls of this pack; other packs and other firms' stock are explained, not flagged", async () => {
    const { fetch } = fakeFetch((url) =>
      url.includes("/drug/")
        ? json({
            results: [
              { recall_number: "D-0121-2026", status: "Ongoing", classification: "Class II", report_date: "20251105", recalling_firm: "Kenvue Brands LLC", reason_for_recall: "Defective Container", product_description: "TYLENOL, Acetaminophen, Extra Strength, 24 Caplets, 500mg each" },
              { recall_number: "D-0277-2026", status: "Ongoing", classification: "Class II", report_date: "20260121", recalling_firm: "GOLD STAR DISTRIBUTION INC", reason_for_recall: "CGMP Deviations: rodent activity in their distribution center.", product_description: "TYLENOL a) 500 MG., 2'S DISPLAY, 50CT" },
            ],
          })
        : json({}, 404),
    );
    const tylenol: ProductInput = { name: "Tylenol", certainty: "exact", firms: ["Kenvue Brands"], packCount: 225 };
    const finding = await checkComplaints(tylenol, { mode: "live", fetch });
    assert.equal(finding.status, "not_verified");
    assert.match(finding.summary, /^No FDA recall by the maker covers the 225-count pack\. Kenvue Brands LLC has a recall for other pack sizes \(24 count, still open\), not the 225-count pack in the image\. 1 recall naming it came from other firms \(GOLD STAR DISTRIBUTION INC\): distributors or stores recalling their own stock, not the maker\.$/);
    assert.deepEqual(finding.evidence.map((e) => e.sourceId), ["openFDA recall D-0121-2026", "openFDA recall D-0277-2026"]);
    assert.match(finding.evidence[1]?.excerpt ?? "", /\[another firm's stock\].*Product: TYLENOL a\) 500 MG/);

    const samePack = await checkComplaints({ ...tylenol, packCount: 24 }, { mode: "live", fetch });
    assert.equal(samePack.status, "concern", "the maker's open recall of the pictured pack is a concern");
  });

  it("flags an ongoing recall as a concern and cites the record", async () => {
    const { fetch } = fakeFetch((url) =>
      url.includes("/food/")
        ? json({
            results: [
              { recall_number: "F-0001-2026", status: "Ongoing", classification: "Class II", report_date: "20260901", recalling_firm: "Demo Labs", reason_for_recall: "Undeclared sibutramine." },
              { recall_number: "F-0002-2024", status: "Terminated", report_date: "20240101", reason_for_recall: "Labeling." },
            ],
          })
        : json({}, 404),
    );
    const finding = await checkComplaints(product, { mode: "live", fetch });
    assert.equal(finding.status, "concern");
    assert.match(finding.summary, /1 unresolved FDA recall by the maker matches "NeuroVive Focus", plus 1 closed/);
    assert.equal(finding.evidence[0]?.sourceId, "openFDA recall F-0001-2026");
    assert.match(finding.evidence[0]?.excerpt ?? "", /Ongoing · Class II · reported 2026-09-01 · Demo Labs: Undeclared sibutramine/);
  });

  it("reports closed recalls without calling them resolved concerns, and never counts FTC complaints", async () => {
    const { fetch } = fakeFetch((url) => (url.includes("/drug/") ? json({ results: [{ recall_number: "D-1", status: "Completed" }] }) : json({}, 404)));
    const finding = await checkComplaints(product, { mode: "live", fetch });
    assert.equal(finding.status, "not_verified");
    assert.match(finding.summary, /1 past FDA recall by the maker matches .* all closed/);
    assert.doesNotMatch(finding.summary, /FTC/);
  });

  it("abstains when both searches fail, when there's no product, and when lookups are off", async () => {
    const { fetch } = fakeFetch(() => json({}, 500));
    assert.equal((await checkComplaints(product, { mode: "live", fetch })).status, "insufficient_evidence");
    const missing = await checkComplaints(undefined, { mode: "live", fetch });
    assert.deepEqual([missing.status, missing.summary], ["insufficient_evidence", NO_PRODUCT]);
    assert.equal((await checkComplaints(product, { mode: "off", fetch })).status, "insufficient_evidence");
  });

  it("notes when the product name was only detected, not confirmed", async () => {
    const { fetch } = fakeFetch(() => json({}, 404));
    const finding = await checkComplaints({ name: "NeuroVive", certainty: "inferred" }, { mode: "live", fetch });
    assert.ok(finding.limitations.some((l) => l.includes("detected from the image, not confirmed")));
  });
});

describe("FDA Approval Status (Agent 03 bridge)", () => {
  it("runs Agent 03's real module through the bridge and keeps its classification", async () => {
    // Lookups off: the module abstains on the FDA records but still reports the declared category.
    const finding = await checkRegulatory(product, { mode: "off" });
    assert.ok(isCheckFinding(finding));
    assert.equal(finding.details?.classification, "dietary_supplement");
    assert.equal(finding.status, "not_verified");
    assert.ok(finding.limitations.some((l) => l.includes("caller-declared")));
  });

  it("checks the product's own FDA listing when the research found one, and says what it means", async () => {
    // A stand-in bridge that answers like Agent 03 does for a monograph listing, and echoes the query.
    const dir = mkdtempSync(join(tmpdir(), "bridge-"));
    const echo = join(dir, "echo.py");
    writeFileSync(echo, [
      "import json, sys",
      "q = json.load(sys.stdin)['query']",
      "json.dump({'status': 'not_verified', 'summary': 'Listing reports an OTC monograph pathway; compliance has not been verified.', 'evidence': [], 'limitations': [json.dumps(q, sort_keys=True)], 'details': {'jurisdiction': 'US', 'classification': 'otc_monograph'}}, sys.stdout)",
    ].join("\n"));
    const finding = await checkRegulatory(
      {
        name: "Tylenol",
        certainty: "exact",
        fdaListing: { brandName: "TYLENOL Extra Strength", labeler: "Kenvue Brands LLC", productNdc: "50580-108", marketingCategory: "OTC MONOGRAPH DRUG", applicationNumber: "M013", matches: 8, packCount: 225 },
      },
      { mode: "off", bridge: echo },
    );
    assert.deepEqual(JSON.parse(finding.limitations[0]!), { manufacturer: "Kenvue Brands LLC", productName: "TYLENOL Extra Strength", productNdc: "50580-108" });
    assert.match(finding.summary, /^Kenvue Brands LLC lists TYLENOL Extra Strength with FDA as an over-the-counter drug sold under FDA's OTC monograph M013\. Monograph drugs don't need individual approval/);
    assert.ok(finding.limitations.includes("Kenvue Brands LLC has 8 FDA listings for TYLENOL Extra Strength in 225-count packs, all OTC MONOGRAPH DRUG M013. NDC 50580-108 was checked for them; an image can't tell which one this box is."));
  });

  it("says the product wasn't identified when there's no name", async () => {
    const finding = await checkRegulatory(undefined, { mode: "off" });
    assert.deepEqual([finding.status, finding.summary], ["insufficient_evidence", NO_PRODUCT]);
  });

  it("degrades to insufficient evidence when the bridge fails or times out, without crashing", async () => {
    const missingPython = await checkRegulatory(product, { mode: "off", python: "/nonexistent/python3" });
    assert.equal(missingPython.status, "insufficient_evidence");
    assert.equal(missingPython.details?.classification, "unknown");

    const dir = mkdtempSync(join(tmpdir(), "bridge-"));
    const slow = join(dir, "slow.py");
    writeFileSync(slow, "import time\ntime.sleep(5)\n");
    const started = Date.now();
    const timedOut = await checkRegulatory(product, { mode: "off", bridge: slow, timeoutMs: 200 });
    assert.equal(timedOut.status, "insufficient_evidence");
    assert.match(timedOut.limitations[0] ?? "", /timed out/);
    assert.ok(Date.now() - started < 3000);
  });
});

describe("Clinical Trials Quality (Agent 01 module)", () => {
  it("searches PubMed for papers about the ingredient, by title or major topic", () => {
    assert.equal(pubmedQuery({ ingredients: ["acetaminophen", "Sceletium tortuosum"] }), '"acetaminophen"[ti] OR "acetaminophen"[majr] OR "Sceletium tortuosum"[ti] OR "Sceletium tortuosum"[majr]');
    assert.equal(pubmedQuery({ ingredients: [], productName: "Tylenol" }), null);
  });

  const pubmedXml = (id: string, type: string) =>
    `<PubmedArticleSet><PubmedArticle><MedlineCitation><PMID>${id}</PMID><Article><ArticleTitle>Trial ${id}</ArticleTitle>` +
    `<Abstract><AbstractText>Ginkgo improved recall.</AbstractText></Abstract><PublicationTypeList><PublicationType>${type}</PublicationType></PublicationTypeList></Article>` +
    `<MeshHeadingList><MeshHeading><DescriptorName>Humans</DescriptorName></MeshHeading></MeshHeadingList></MedlineCitation></PubmedArticle></PubmedArticleSet>`;
  const route = (url: string) => {
    const u = new URL(url);
    if (u.pathname.endsWith("esearch.fcgi")) {
      const trials = u.searchParams.get("term")?.includes("randomized");
      return json({ esearchresult: { idlist: [trials ? "222" : "111"], count: "1" } });
    }
    if (u.pathname.endsWith("esummary.fcgi")) return json({ result: {} });
    if (u.pathname.endsWith("efetch.fcgi")) {
      const id = u.searchParams.get("id")!;
      return new Response(pubmedXml(id, id === "222" ? "Randomized Controlled Trial" : "Review"));
    }
    if (u.hostname === "clinicaltrials.gov") {
      return json({ studies: [{ protocolSection: { identificationModule: { nctId: "NCT01234567", briefTitle: "Ginkgo trial" } } }] });
    }
    return json({}, 404);
  };

  it("searches ingredients first, then the product name", () => {
    assert.equal(clinicalQuery({ ingredients: ["ginkgo biloba", "turmeric"], productName: "X" }), '"ginkgo biloba" OR "turmeric"');
    assert.equal(clinicalQuery({ ingredients: [], productName: "NeuroVive™" }), '"NeuroVive"');
    assert.equal(clinicalQuery({ ingredients: [] }), null);
  });

  it("reports what was found, abstains, and never claims a Garg appraisal", async () => {
    const { fetch } = fakeFetch(route);
    const { finding, summary } = await checkClinical({ ingredients: ["ginkgo biloba"] }, { mode: "live", fetch });
    assert.equal(finding.status, "insufficient_evidence");
    assert.match(finding.summary, /PubMed: 2 records \(1 randomised trial, 1 review\)\. ClinicalTrials.gov: 1 registered trial\./);
    assert.deepEqual(summary, { studiesFound: 3, humanTrials: 1, appraised: false });
    assert.ok(finding.limitations.includes("Garg appraisal: not performed (it needs reviewer input)."));
    assert.doesNotMatch(JSON.stringify(finding), /Based on Garg/);
    assert.equal(new Set(finding.limitations).size, finding.limitations.length);
    assert.ok(isCheckFinding(finding));
  });

  it("abstains without input, with lookups off, and when the search fails", async () => {
    assert.equal((await checkClinical({ ingredients: [] }, { mode: "live" })).finding.status, "insufficient_evidence");
    assert.equal((await checkClinical({ ingredients: ["x"] }, { mode: "off" })).finding.status, "insufficient_evidence");
    const { fetch } = fakeFetch(() => json({}, 500));
    const failed = await checkClinical({ ingredients: ["x"] }, { mode: "live", fetch });
    assert.equal(failed.finding.status, "insufficient_evidence");
    assert.equal(failed.summary.appraised ?? false, false);
  });
});
