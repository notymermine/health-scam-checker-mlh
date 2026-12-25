// The shared contract is owned by the whole team; import it, never copy or edit it.
import type {
  CheckFinding,
  EvidenceReference,
  FindingStatus,
  ScanResult,
} from "../../../../src/shared/contract";

export type {
  CapturedClaim,
  CheckFinding,
  EvidenceReference,
  FindingStatus,
  ScanResult,
} from "../../../../src/shared/contract";

export type ScanSource = "screenshot" | "camera";

/** Agent 03's FDA finding adds `details`; the shared contract only guarantees CheckFinding. */
export type RegulatoryClassification =
  | "prescription_drug"
  | "otc_approved_drug"
  | "otc_monograph"
  | "dietary_supplement"
  | "unapproved_product"
  | "unknown";

export interface RegulatoryFinding extends CheckFinding {
  details?: {
    jurisdiction?: string;
    classification?: RegulatoryClassification;
    matchingUncertainty?: string;
  };
}

/** Objective counts from Agent 01's retrieval; `appraised` only when a Garg appraisal really ran. */
export interface ClinicalTakeaway {
  text: string;
  /** IDs of the returned records supporting this summary point. */
  sourceIds: string[];
}
export interface ClinicalSummary {
  studiesFound?: number;
  humanTrials?: number;
  appraised?: boolean;
  takeaways?: {
    origin: "ai";
    points: [ClinicalTakeaway, ClinicalTakeaway, ClinicalTakeaway];
  };
}

export interface EducationLink {
  id: string;
  title: string;
  url: string;
}

/**
 * What `POST /api/scan` returns (see .agent04-instructions.md). Everything
 * beyond ScanResult is app-level; `complaintsCheck` awaits a team decision on
 * adding it to the shared contract.
 */
export interface VeriHealthScan extends ScanResult {
  source: ScanSource;
  product?: {
    name: string;
    certainty: "exact" | "inferred";
    declaredCategory?: "dietary_supplement";
  };
  /** Exact-wording flag per claimId, so uncertain claims can be marked. */
  claimStatus?: Record<string, "exact" | "uncertain">;
  regulatoryCheck?: RegulatoryFinding;
  complaintsCheck?: CheckFinding;
  clinicalSummary?: ClinicalSummary;
  /** Engine-chosen links; when absent the app picks them (see education.ts). */
  education?: EducationLink[];
  /** What the research agent found about the product online (absent on the older text-reading path). */
  research?: ResearchSummary;
  /** The final review: checks the checks against the product, interprets and rewrites them (see ScanReview). */
  review?: ScanReview;
  /** `fallbacks`: text-reading providers that failed before `ocr` answered. */
  processing: {
    ocr: string;
    mock: boolean;
    notice: string;
    issues: string[];
    fallbacks?: string[];
  };
}

export type SourceKind =
  "official" | "regulator" | "retailer" | "news" | "other";
/** "confirmed" = stated by the brand's own site or a regulator, or by 2+ independent sites. */
export type FactConfidence = "confirmed" | "single-source";

/**
 * The research agent's dossier, trimmed for the app: who makes the product, what is in it,
 * which regulator documents name it, and the sources read. Every value was quoted from a source.
 */
export interface ResearchSummary {
  brand: string;
  productName?: string;
  variant?: string;
  makers: { name: string; role?: string; confidence: FactConfidence }[];
  category?: { value: string; confidence: FactConfidence };
  ingredients: {
    active: { name: string; amount?: string; confidence: FactConfidence }[];
    other: string[];
  };
  variants: string[];
  regulatoryMentions: { title: string; url: string }[];
  /** True when amounts came from the brand's own label image. */
  labelRead: boolean;
  sources: { id: string; url: string; kind: SourceKind }[];
  /** What each check searched for. */
  keys: {
    productName?: string;
    names: string[];
    firms: string[];
    ingredients: string[];
  };
  ms: number;
}

export type CheckId = "fda" | "complaints" | "clinical";

export const STATUSES: readonly FindingStatus[] = [
  "verified",
  "concern",
  "not_verified",
  "insufficient_evidence",
  "not_applicable",
];

export type ReviewCheckKey = "regulatory" | "complaints" | "clinical";

export interface ReviewPoint {
  text: string;
  /** Evidence sourceIds (or "product") the point rests on. */
  sourceIds: string[];
  /** A rule-based alert's own sources (an FDA or NIH page), when it isn't on a card. */
  sources?: EvidenceReference[];
}

/**
 * The final review layer's output. A model checked the three checks against the product,
 * interpreted them for its category and rewrote them in plain words; code verified every
 * sentence (no verdict, no personal advice, no link, no number missing from the inputs, citations
 * to supplied evidence only). The cards' summaries and limitations are the rewritten ones;
 * `original` keeps the engines' own. Status never moves to "verified"; every change is in `changes`.
 */
export interface ScanReview {
  /** "ai": a model wrote the text and code verified it; "rules": no model answered. */
  origin: "ai" | "rules";
  provider?: string;
  headline: string;
  context: string;
  keyPoints: ReviewPoint[];
  /** Disconnects and FDA ingredient alerts worth attention. */
  alerts: ReviewPoint[];
  /** General questions for a pharmacist or doctor; never personal advice. */
  questions: string[];
  checks: Record<ReviewCheckKey, { reasonable: boolean; problem?: string; meaning: string }>;
  /** Evidence judged to be about something else, moved off the card with the reason. */
  setAside: { check: ReviewCheckKey; reference: EvidenceReference; reason: string }[];
  changes: { check: ReviewCheckKey; from: string; to: string; why: string }[];
  original: Record<ReviewCheckKey, { summary: string; limitations: string[] }>;
  /** Model text that failed the guards and was not used. */
  rejected: string[];
}
