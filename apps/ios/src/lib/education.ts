import type { EducationLink, VeriHealthScan } from "./types";

/**
 * Curated, official sources only (each returned HTTP 200 on 2026-11-07).
 * Links are chosen by rules, never generated.
 */
export const EDUCATION_LINKS = {
  supplementFraud: {
    id: "supplement-fraud",
    title: "Learn more about supplement fraud & FDA regulations",
    url: "https://www.fda.gov/consumers/consumer-updates/fda-101-dietary-supplements",
  },
  studyBias: {
    id: "study-bias",
    title: "Learn about clinical study bias & methodology",
    url: "https://clinicaltrials.gov/study-basics/learn-about-studies",
  },
  recalls: {
    id: "recalls",
    title: "Learn how FDA warning letters & recalls work",
    url: "https://www.fda.gov/inspections-compliance-enforcement-and-criminal-investigations/compliance-actions-and-activities/warning-letters",
  },
  natural: {
    id: "natural",
    title: "Learn why “natural” doesn’t mean safe or effective",
    url: "https://www.nccih.nih.gov/health/know-science/natural-doesnt-mean-better",
  },
  healthFraud: {
    id: "health-fraud",
    title: "Learn how to spot health fraud scams",
    url: "https://www.fda.gov/consumers/health-fraud-scams",
  },
} as const satisfies Record<string, EducationLink>;

const MAX_LINKS = 3;

export function educationFor(scan: VeriHealthScan): EducationLink[] {
  if (scan.education?.length) return scan.education.slice(0, MAX_LINKS);

  const links: EducationLink[] = [];
  const supplement =
    scan.product?.declaredCategory === "dietary_supplement" ||
    scan.regulatoryCheck?.details?.classification === "dietary_supplement";
  if (supplement || (scan.regulatoryCheck && scan.regulatoryCheck.status !== "verified")) {
    links.push(EDUCATION_LINKS.supplementFraud);
  }
  if (!scan.clinicalEvidenceCheck || scan.clinicalEvidenceCheck.status !== "verified") {
    links.push(EDUCATION_LINKS.studyBias);
  }
  const complaints = scan.complaintsCheck?.status;
  if (complaints === "concern" || complaints === "not_verified") links.push(EDUCATION_LINKS.recalls);
  if (scan.capturedClaims.some((c) => /\bnatural/i.test(c.text))) links.push(EDUCATION_LINKS.natural);
  if (links.length < MAX_LINKS) links.push(EDUCATION_LINKS.healthFraud);
  return links.slice(0, MAX_LINKS);
}
