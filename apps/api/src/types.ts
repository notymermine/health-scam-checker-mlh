// The app's VeriHealthScan type is the source of truth (see .agent04-instructions.md §1);
// the API imports it rather than keeping a second copy. Type-only: erased at runtime.
export type {
  CapturedClaim,
  CheckFinding,
  ClinicalSummary,
  EvidenceReference,
  FindingStatus,
  RegulatoryFinding,
  ResearchSummary,
  ReviewPoint,
  ScanReview,
  ScanSource,
  VeriHealthScan,
} from "../../ios/src/lib/types.ts";

export type LookupMode = "live" | "off";

/** What the product checks know about the advertised product. */
export interface ProductInput {
  name: string;
  /** "inferred" = detected by a model or naming pattern, not confirmed. */
  certainty: "exact" | "inferred";
  declaredCategory?: "dietary_supplement";
  /** Other names to search recall records by ("Ferris Wheel Euphoric Party Blend"). */
  aliases?: string[];
  /** Companies behind the product, as recall records name them ("FW Wellness"). */
  firms?: string[];
  /**
   * Words that tie a record to this product rather than just its brand ("fish oil" for Kirkland
   * Signature Fish Oil). Set only for brands that sell many products.
   */
  anchors?: string[];
  /** Pack size shown in the image ("225 caplets"), to tell this pack's recalls from others'. */
  packCount?: number;
  /** The product's FDA drug listing, found by the research: the FDA check looks up this record. */
  fdaListing?: {
    brandName: string;
    labeler: string;
    productNdc: string;
    marketingCategory: string;
    applicationNumber: string | null;
    /** Listings by this labeler that fit the product; all share marketingCategory. */
    matches: number;
    packCount: number | null;
  };
}

export interface EngineOptions {
  mode: LookupMode;
  signal?: AbortSignal;
  fetch?: typeof fetch;
  now?: () => Date;
}
