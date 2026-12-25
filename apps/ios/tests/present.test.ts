import { EDUCATION_LINKS, educationFor } from "../src/lib/education";
import { clinicalCard, complaintsCard, dashboardCards, fdaCard, productLabel, researchLine, statusBadge } from "../src/lib/present";
import { sampleScan } from "../src/lib/sample";
import { STATUSES, type CheckFinding, type RegulatoryFinding, type VeriHealthScan } from "../src/lib/types";

const finding = (status: CheckFinding["status"], extra: Partial<CheckFinding> = {}): CheckFinding => ({
  status,
  summary: "Summary.",
  evidence: [],
  limitations: [],
  ...extra,
});
const regulatory = (status: CheckFinding["status"], classification?: NonNullable<RegulatoryFinding["details"]>["classification"]) =>
  ({ ...finding(status), ...(classification ? { details: { classification } } : {}) }) as RegulatoryFinding;

describe("status badges", () => {
  it.each(STATUSES)("maps %s to a badge with a tone", (status) => {
    expect(statusBadge(finding(status))).toEqual(expect.objectContaining({ label: expect.any(String), tone: expect.any(String) }));
  });

  it("never shows green for anything but verified", () => {
    for (const status of STATUSES) {
      if (status !== "verified") expect(statusBadge(finding(status)).tone).not.toBe("success");
    }
  });

  it("marks a check that didn't run as not checked, not as passed", () => {
    expect(statusBadge(undefined)).toMatchObject({ label: "Not checked", tone: "neutral" });
    expect(dashboardCards({ ...sampleScan("camera"), regulatoryCheck: undefined })[0]).toMatchObject({
      title: "FDA Status: Not checked yet",
      tone: "neutral",
    });
  });
});

describe("FDA card", () => {
  it("labels supplements as not FDA-approved, without calling them approved or green", () => {
    for (const status of ["verified", "not_verified", "concern"] as const) {
      const card = fdaCard(regulatory(status, "dietary_supplement"));
      expect(card.title).toBe("FDA Status: Not Approved (Supplement)");
      expect(card.tone).not.toBe("success");
    }
    expect(fdaCard(regulatory("concern", "dietary_supplement")).tone).toBe("danger");
  });

  it("only says 'Approved Drug' when the drug match is verified", () => {
    expect(fdaCard(regulatory("verified", "prescription_drug")).title).toBe("FDA Status: Approved Drug");
    expect(fdaCard(regulatory("not_verified", "prescription_drug")).title).toBe("FDA Status: Couldn't confirm");
  });

  it.each([
    ["otc_monograph", "FDA Status: OTC Monograph (not individually approved)"],
    ["unapproved_product", "FDA Status: Not Approved"],
    ["unknown", "FDA Status: Couldn't confirm"],
  ] as const)("describes %s", (classification, title) => {
    expect(fdaCard(regulatory("not_verified", classification)).title).toBe(title);
  });
});

describe("manufacturer card", () => {
  const evidence = [{ sourceId: "openfda:F-1", retrievedAt: "2026-11-07T00:00:00Z" }];

  it("counts only retrieved records and never mentions FTC", () => {
    const card = complaintsCard(finding("concern", { evidence: [...evidence, ...evidence] }));
    expect(card.title).toBe("Manufacturer: 2 FDA records on file");
    expect(JSON.stringify(card)).not.toMatch(/FTC/);
  });

  it("doesn't count other packs, other firms' stock or old documents as the maker's records", () => {
    const at = "2026-11-08T00:00:00Z";
    const card = complaintsCard(
      finding("not_verified", {
        summary: "No FDA recall by the maker covers the 225-count pack.",
        evidence: [
          { sourceId: "openFDA recall D-0121-2026", sourceUrl: "https://api.fda.gov/drug/enforcement.json", excerpt: "Ongoing · Kenvue Brands LLC [a different pack size]: Defective Container.", retrievedAt: at },
          { sourceId: "openFDA recall D-0277-2026", sourceUrl: "https://api.fda.gov/drug/enforcement.json", excerpt: "Ongoing · GOLD STAR DISTRIBUTION INC [another firm's stock]: rodents.", retrievedAt: at },
          { sourceId: "fda.gov document (2010)", sourceUrl: "https://www.fda.gov/files/x.pdf", excerpt: "WL Response McNeil 2010", retrievedAt: at },
        ],
      }),
    );
    expect(card.status.label).toBe("No recalls");
    expect(card.title).toBe("Manufacturer: No recalls of this product (3 related records)");
  });

  it("treats no records as unverified, never as a clean result", () => {
    const card = complaintsCard(finding("not_verified", { summary: "" }));
    expect(card).toMatchObject({ title: "Manufacturer: No FDA records found", tone: "warning" });
    expect(card.description).toMatch(/isn't proof of safety/);
  });
});

describe("clinical card", () => {
  it("never claims a Garg appraisal that didn't happen", () => {
    expect(clinicalCard(finding("insufficient_evidence"), { humanTrials: 0, appraised: false }).subtitle).toBe(
      "(PubMed search · Garg appraisal pending)",
    );
    expect(clinicalCard(finding("insufficient_evidence")).subtitle).not.toMatch(/Based on Garg/);
    expect(clinicalCard(finding("verified"), { humanTrials: 3, appraised: true }).subtitle).toBe("(Based on Garg criteria appraisal)");
  });

  it("doesn't call it 'insufficient human data' when trials were found but not yet appraised", () => {
    const card = clinicalCard(finding("insufficient_evidence"), { studiesFound: 35, humanTrials: 10, appraised: false });
    expect(card.title).toBe("Clinical Trials: 10+ human trials found, not yet appraised");
    expect(card).toMatchObject({ tone: "warning", qualifier: { label: "Not appraised" } });
    expect(clinicalCard(finding("insufficient_evidence"), { humanTrials: 1 }).title).toBe(
      "Clinical Trials: 1 human trial found, not yet appraised",
    );
  });

  it("shows No Data when no human trials were found", () => {
    expect(clinicalCard(finding("insufficient_evidence"), { humanTrials: 0 }).qualifier?.label).toBe("No Data");
  });
});

describe("dashboard content", () => {
  it("has exactly the three checks: no promoter card", () => {
    expect(dashboardCards(sampleScan("screenshot")).map((c) => c.name)).toEqual([
      "FDA Approval Status",
      "Manufacturer Complaints",
      "Clinical Trials Quality",
    ]);
  });

  it("summarises the product research in one line, preferring a confirmed owner over a distributor", () => {
    const research = {
      brand: "Ferris Wheel",
      makers: [
        { name: "Tre House", role: "distributor", confidence: "single-source" as const },
        { name: "FW Wellness, Inc", role: "owner", confidence: "confirmed" as const },
      ],
      category: { value: "dietary_supplement", confidence: "confirmed" as const },
      ingredients: { active: [{ name: "Kanna Extract", confidence: "confirmed" as const }], other: [] },
      variants: [],
      regulatoryMentions: [],
      labelRead: false,
      sources: [{ id: "S1", url: "https://getferriswheel.com/", kind: "official" as const }],
      keys: { names: [], firms: [], ingredients: [] },
      ms: 1,
    };
    expect(researchLine({ research })).toBe("Made by FW Wellness, Inc · Dietary supplement · 1 active ingredient · 1 source checked");
    expect(researchLine({})).toBeNull();
  });

  it("marks an inferred product name as unconfirmed", () => {
    expect(productLabel({ product: { name: "Zentrava", certainty: "inferred" } })).toEqual({
      name: "Zentrava",
      note: "Detected from the image, not confirmed",
    });
    expect(productLabel({})).toEqual({ name: null, note: "Product not identified" });
  });
});

describe("Educate Yourself links", () => {
  const scan = (patch: Partial<VeriHealthScan>): VeriHealthScan => ({ ...sampleScan("screenshot"), ...patch });

  it("picks supplement and study-bias links for a supplement with weak evidence", () => {
    expect(educationFor(scan({})).map((l) => l.id)).toEqual(["supplement-fraud", "study-bias", "recalls"]);
  });

  it("adds the 'natural' link when a claim says natural, capped at three", () => {
    const links = educationFor(
      scan({
        complaintsCheck: finding("verified"),
        capturedClaims: [{ claimId: "c", text: "All-natural cure", language: "en", sourceType: "screen" }],
      }),
    );
    expect(links.map((l) => l.id)).toEqual(["supplement-fraud", "study-bias", "natural"]);
  });

  it("falls back to the general fraud link and uses engine-provided links when present", () => {
    const verified = finding("verified");
    expect(
      educationFor(
        scan({
          product: undefined,
          regulatoryCheck: { ...verified, details: { classification: "prescription_drug" } },
          complaintsCheck: verified,
          clinicalEvidenceCheck: verified,
        }),
      ).map((l) => l.id),
    ).toEqual(["health-fraud"]);
    const custom = [{ id: "x", title: "X", url: "https://www.fda.gov/x" }];
    expect(educationFor(scan({ education: custom }))).toEqual(custom);
  });

  it("only links to official https sources", () => {
    for (const link of Object.values(EDUCATION_LINKS)) {
      expect(link.url).toMatch(/^https:\/\/(www\.fda\.gov|clinicaltrials\.gov|www\.nccih\.nih\.gov)\//);
    }
  });
});
