import type { CapturedClaim, SourceType } from "./contract.js";

/** Text recognised from one piece of media by an OCR or STT adapter. */
export interface Transcript {
  text: string;
  /** BCP-47 tag reported by the provider, if any. */
  language?: string;
  languageConfidence?: number;
  /** Provider's recognition confidence in [0, 1], if reported. */
  confidence?: number;
  provider: string;
  /** True when the text is hardcoded sample output rather than read from the media. */
  mock: boolean;
  /**
   * Product or brand names a vision model reported seeing. Extraction keeps only
   * names that appear verbatim in `text`, and always as `inferred`.
   */
  productHints?: string[];
}

export interface AdapterCallOptions {
  signal?: AbortSignal;
}

interface AdapterInfo {
  readonly id: string;
  /** True for the hardcoded fallback used when no credentials are configured. */
  readonly mock: boolean;
  /** True when media bytes leave the device (shown to the user before capture starts). */
  readonly sendsMediaOffDevice: boolean;
}

export interface OcrAdapter extends AdapterInfo {
  recognize(image: Blob, options?: AdapterCallOptions): Promise<Transcript>;
}

export interface SttAdapter extends AdapterInfo {
  transcribe(media: Blob, options?: AdapterCallOptions): Promise<Transcript>;
}

/** Character offsets into `Transcript.text`; `text.slice(start, end)` is the exact value. */
export interface TextSpan {
  start: number;
  end: number;
}

/**
 * - `exact`: the value appears verbatim and was marked explicitly in the source
 *   (a label such as "Ingredients:", a quote attribution, a ™ mark).
 * - `inferred`: the value appears verbatim but its role was guessed from context.
 * - `user-confirmed`: an inferred value a person accepted during review.
 */
export type Certainty = "exact" | "inferred" | "user-confirmed";

export type EvidenceBasis =
  | "label"
  | "trademark"
  | "attribution"
  | "speaker-label"
  | "product-noun"
  | "honorific"
  | "handle"
  | "known-ingredient"
  /** Named by the vision model and found verbatim in the text; never `exact`. */
  | "model-suggested";

export interface FieldEvidence {
  value: string;
  certainty: Certainty;
  span: TextSpan;
  basis: EvidenceBasis;
}

export type UncertaintyReason =
  | "weak-claim-signal"
  | "negated-or-disclaimer"
  | "low-source-confidence"
  | "language-unsupported";

export type OptionalClaimField = "productName" | "promoterName" | "ingredientNames";

export interface LanguageEvidence {
  /** BCP-47 tag, or "und" when it couldn't be determined. */
  value: string;
  confidence: number;
  method: "provider" | "script" | "stopwords" | "none";
}

/**
 * A claim in the shared contract shape, plus the evidence behind it.
 *
 * `claim` holds only exact (or user-confirmed) values. Inferred values are
 * kept in `fields` until someone accepts them.
 */
export interface ExtractedClaim {
  claim: CapturedClaim;
  /** `exact` = verbatim wording with a clear claim signal from a trustworthy source. */
  status: "exact" | "uncertain";
  reasons: UncertaintyReason[];
  wording: {
    /** `quoted` = taken from inside quotation marks. */
    basis: "quoted" | "sentence" | "whole-text";
    span: TextSpan;
  };
  fields: {
    productName?: FieldEvidence;
    promoterName?: FieldEvidence;
    ingredientNames: FieldEvidence[];
  };
  language: LanguageEvidence;
  /** Optional contract fields with no evidence at all in the source. */
  missing: OptionalClaimField[];
  /** The text the spans point into (NFC-normalised). Never contains raw media. */
  transcript: Transcript;
}

export type IssueCode =
  | "no-text"
  | "no-claim-found"
  | "language-uncertain"
  | "language-unsupported"
  | "low-source-confidence"
  | "ambiguous-product"
  | "ambiguous-promoter"
  | "ocr-failed"
  | "stt-failed"
  | "rate-limited"
  | "video-decode-failed"
  | "aborted";

export interface ExtractionIssue {
  code: IssueCode;
  message: string;
}

/**
 * A product category the source declares about itself, e.g. a "Supplement Facts"
 * panel. `text` is the verbatim phrase that declared it.
 */
export interface CategoryEvidence {
  value: "dietary_supplement";
  certainty: "exact";
  text: string;
  span: TextSpan;
}

/**
 * What the media says about the product as a whole, independent of any claim.
 * Present whenever text was recognised, even if no claim was found, so product
 * checks can still run. Spans point into that result's recognised text.
 */
export interface ProductEvidence {
  /** Distinct product names, exact before inferred, in reading order. */
  names: FieldEvidence[];
  declaredCategory?: CategoryEvidence;
}

export interface CaptureResult {
  sourceType: SourceType;
  claims: ExtractedClaim[];
  issues: ExtractionIssue[];
  /** True if any text in this result came from a mock adapter. */
  mock: boolean;
  product?: ProductEvidence;
}
