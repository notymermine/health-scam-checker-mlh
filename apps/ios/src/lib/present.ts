import type { Tone } from "../theme";
import type { CheckFinding, CheckId, ClinicalSummary, FindingStatus, RegulatoryFinding, VeriHealthScan } from "./types";

export type BadgeIcon = "warning" | "close-circle" | "checkmark-circle" | "remove-circle" | "time";

export interface Badge {
  label: string;
  tone: Tone;
  icon: BadgeIcon;
}

export interface CardModel {
  id: CheckId;
  /** Full check name, for the detail screen and screen readers. */
  name: string;
  /** Short word on the card's badge row, as in the mockups ("Status", "History"). */
  heading: string;
  /** Long headings go before the badges; short ones sit between them. */
  layout: "badge-first" | "heading-first";
  icon: "shield-checkmark" | "storefront" | "flask";
  status: Badge;
  qualifier?: Badge;
  title: string;
  /** Second line of the title, e.g. how the result was reached. */
  subtitle?: string;
  description: string;
  tone: Tone;
  finding?: CheckFinding;
}

const STATUS_BADGES: Record<FindingStatus, Badge> = {
  verified: { label: "Verified", tone: "success", icon: "checkmark-circle" },
  concern: { label: "Concern", tone: "danger", icon: "close-circle" },
  not_verified: { label: "Unverified", tone: "warning", icon: "warning" },
  insufficient_evidence: { label: "Insufficient data", tone: "warning", icon: "warning" },
  not_applicable: { label: "Not applicable", tone: "neutral", icon: "remove-circle" },
};

const PENDING: Badge = { label: "Not checked", tone: "neutral", icon: "time" };

export function statusBadge(finding: CheckFinding | undefined): Badge {
  return finding ? STATUS_BADGES[finding.status] : PENDING;
}

const pending = (what: string) => `The ${what} check hasn't run for this scan.`;

/** FDA Approval Status: the label comes from Agent 03's classification, the colour from the finding's status. */
export function fdaCard(finding: RegulatoryFinding | undefined): CardModel {
  const base = {
    id: "fda" as const,
    name: "FDA Approval Status",
    heading: "Status",
    layout: "badge-first" as const,
    icon: "shield-checkmark" as const,
    finding,
  };
  if (!finding) {
    return { ...base, status: PENDING, title: "FDA Status: Not checked yet", description: pending("FDA"), tone: "neutral" };
  }
  const status = statusBadge(finding);
  const classification = finding.details?.classification ?? "unknown";
  const tone = (fallback: Tone): Tone => (finding.status === "concern" ? "danger" : fallback);
  switch (classification) {
    case "dietary_supplement":
      return {
        ...base,
        status: { label: "Unapproved", tone: tone("warning"), icon: finding.status === "concern" ? "close-circle" : "warning" },
        qualifier: { label: "Not Evaluated", tone: tone("warning"), icon: "close-circle" },
        title: "FDA Status: Not Approved (Supplement)",
        description: finding.summary || "Dietary supplement. FDA does not approve supplements before they are sold.",
        tone: tone("warning"),
      };
    case "prescription_drug":
    case "otc_approved_drug":
      if (finding.status === "verified") {
        return {
          ...base,
          status: { label: "Approved", tone: "success", icon: "checkmark-circle" },
          qualifier: { label: classification === "prescription_drug" ? "Rx Drug" : "OTC Drug", tone: "success", icon: "checkmark-circle" },
          title: "FDA Status: Approved Drug",
          description: finding.summary,
          tone: "success",
        };
      }
      break;
    case "otc_monograph":
      return {
        ...base,
        status: { label: "Monograph", tone: tone("neutral"), icon: "remove-circle" },
        title: "FDA Status: OTC Monograph (not individually approved)",
        description: finding.summary,
        tone: tone("neutral"),
      };
    case "unapproved_product":
      return {
        ...base,
        status: { label: "Unapproved", tone: "danger", icon: "close-circle" },
        qualifier: status.label === "Concern" ? undefined : status,
        title: "FDA Status: Not Approved",
        description: finding.summary,
        tone: "danger",
      };
  }
  return { ...base, status, title: "FDA Status: Couldn't confirm", description: finding.summary, tone: status.tone };
}

/**
 * Manufacturer Complaints: only records the engine actually retrieved are counted.
 * There is no public source of FTC complaint counts, so none is ever shown.
 */
/** Recall records the API marks as not this product: another pack size, or another firm's stock. */
const OTHERS = /\[(another firm's stock|a different pack size|a different product)\]/;

export function complaintsCard(finding: CheckFinding | undefined): CardModel {
  const base = {
    id: "complaints" as const,
    name: "Manufacturer Complaints",
    heading: "History",
    layout: "badge-first" as const,
    icon: "storefront" as const,
    finding,
  };
  if (!finding) {
    return { ...base, status: PENDING, title: "Manufacturer: Not checked yet", description: pending("manufacturer"), tone: "neutral" };
  }
  const records = finding.evidence.length;
  const count = `${records} FDA record${records === 1 ? "" : "s"}`;
  switch (finding.status) {
    case "concern":
      return {
        ...base,
        status: { label: "Flagged", tone: "danger", icon: "warning" },
        qualifier: { label: "Concerns", tone: "danger", icon: "warning" },
        title: `Manufacturer: ${count} on file`,
        description: finding.summary,
        tone: "danger",
      };
    case "not_verified": {
      // Only the maker's recalls of this product count on the card's face. The API marks recalls of
      // other pack sizes and other firms' stock (a wholesaler's warehouse recall that included it);
      // regulator documents on a not_verified card are history (recent ones would have raised it).
      const related = finding.evidence.filter((e) => !e.sourceId.startsWith("openFDA recall") || OTHERS.test(e.excerpt ?? "")).length;
      const own = records - related;
      if (!own && related) {
        return {
          ...base,
          status: { label: "No recalls", tone: "warning", icon: "warning" },
          title: `Manufacturer: No recalls of this product (${related} related record${related === 1 ? "" : "s"})`,
          description: finding.summary,
          tone: "warning",
        };
      }
      return {
        ...base,
        status: { label: records ? "Records" : "No records", tone: "warning", icon: "warning" },
        title: records ? `Manufacturer: ${count} found` : "Manufacturer: No FDA records found",
        description: finding.summary || "No recall or enforcement records found. That isn't proof of safety.",
        tone: "warning",
      };
    }
    case "insufficient_evidence":
      return {
        ...base,
        status: { label: "Unidentified", tone: "warning", icon: "warning" },
        title: "Manufacturer: Not identified",
        description: finding.summary,
        tone: "warning",
      };
    default: {
      const status = statusBadge(finding);
      return { ...base, status, title: `Manufacturer: ${count}`, description: finding.summary, tone: status.tone };
    }
  }
}

export function clinicalCard(finding: CheckFinding | undefined, summary: ClinicalSummary = {}): CardModel {
  const base = {
    id: "clinical" as const,
    name: "Clinical Trials Quality",
    heading: "Clinical Trials Quality",
    layout: "heading-first" as const,
    icon: "flask" as const,
    finding,
  };
  if (!finding) {
    return { ...base, status: PENDING, title: "Clinical Trials: Not checked yet", description: pending("clinical"), tone: "neutral" };
  }
  const method = summary.appraised ? "(Based on Garg criteria appraisal)" : "(PubMed search · Garg appraisal pending)";
  const noHumanData = summary.humanTrials === 0;
  // Trials that exist but haven't been appraised are a gap in review, not a lack of data.
  const trialsFound = (summary.humanTrials ?? 0) > 0 ? summary.humanTrials! : 0;
  const status: Badge =
    finding.status === "verified"
      ? { label: "Supported", tone: "success", icon: "checkmark-circle" }
      : finding.status === "concern"
        ? { label: "Contradicted", tone: "danger", icon: "close-circle" }
        : finding.status === "not_applicable"
          ? STATUS_BADGES.not_applicable
          : trialsFound
            ? { label: "Insufficient", tone: "warning", icon: "warning" }
            : { label: "Insufficient", tone: "danger", icon: "close-circle" };
  const qualifier: Badge | undefined = noHumanData
    ? { label: "No Data", tone: "danger", icon: "close-circle" }
    : summary.appraised === false || summary.appraised === undefined
      ? { label: "Not appraised", tone: "warning", icon: "warning" }
      : undefined;
  const headline =
    finding.status === "verified"
      ? "Supporting human data found"
      : finding.status === "concern"
        ? "Evidence contradicts the claim"
        : finding.status === "not_applicable"
          ? "Not applicable"
          : trialsFound
            ? `${trialsFound}${trialsFound >= 10 ? "+" : ""} human trial${trialsFound === 1 ? "" : "s"} found, not yet appraised`
            : "Insufficient human data";
  return {
    ...base,
    status,
    ...(qualifier ? { qualifier } : {}),
    title: `Clinical Trials: ${headline}`,
    subtitle: method,
    description: finding.summary,
    tone: status.tone,
  };
}

export function dashboardCards(scan: VeriHealthScan): CardModel[] {
  return [
    fdaCard(scan.regulatoryCheck),
    complaintsCard(scan.complaintsCheck),
    clinicalCard(scan.clinicalEvidenceCheck, scan.clinicalSummary),
  ];
}

const OCR_LABELS: Record<string, string> = {
  "vlm:gemini": "Google Gemini",
  "vlm:openrouter": "OpenRouter",
  "vlm:groq": "Groq",
  "vlm:ollama": "a local model",
  "google-vision": "Google Cloud Vision",
};

/** Which service read the image, for the dashboard banner. */
export function ocrLabel(id: string): string {
  return OCR_LABELS[id] ?? (id.startsWith("vlm-chain:") ? "a free AI model" : "the text reader");
}

/** True when no check engine contributed to this scan yet. */
export function checksConnected(scan: Pick<VeriHealthScan, "regulatoryCheck" | "complaintsCheck" | "clinicalEvidenceCheck">): boolean {
  return Boolean(scan.regulatoryCheck || scan.complaintsCheck || scan.clinicalEvidenceCheck);
}

/** Claims keep the source's line breaks; on screen they read as one sentence. */
export function displayClaim(text: string): string {
  return text.replace(/\s+/gu, " ").trim();
}

export function importLabel(scan: Pick<VeriHealthScan, "source">): string {
  return scan.source === "screenshot" ? "Screen Capture Analyzed" : "Photo Analyzed";
}

/**
 * One line on what the product research found, shown in place of a claim when research ran:
 * "Made by FW Wellness, Inc · Dietary supplement · 12 active ingredients · 21 sources checked".
 */
const CATEGORY_LABELS: Record<string, string> = {
  dietary_supplement: "Dietary supplement",
  otc_drug: "OTC drug",
  prescription_drug: "Prescription drug",
};

export function researchLine(scan: Pick<VeriHealthScan, "research">): string | null {
  const r = scan.research;
  if (!r) return null;
  const maker = r.makers.find((m) => m.confidence === "confirmed" && m.role !== "distributor") ?? r.makers[0];
  const parts = [
    maker ? `Made by ${maker.name}` : "Maker not found",
    r.category?.value ? (CATEGORY_LABELS[r.category.value] ?? r.category.value.replace(/_/g, " ")) : null,
    r.ingredients.active.length ? `${r.ingredients.active.length} active ingredient${r.ingredients.active.length === 1 ? "" : "s"}` : "Ingredients not found",
    `${r.sources.length} source${r.sources.length === 1 ? "" : "s"} checked`,
  ];
  return parts.filter(Boolean).join(" · ");
}

export function productLabel(scan: Pick<VeriHealthScan, "product">): { name: string | null; note: string | null } {
  if (!scan.product) return { name: null, note: "Product not identified" };
  return {
    name: scan.product.name,
    note: scan.product.certainty === "inferred" ? "Detected from the image, not confirmed" : null,
  };
}
