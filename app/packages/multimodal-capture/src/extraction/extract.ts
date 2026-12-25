import type { CapturedClaim, SourceType } from "../contract.js";
import type {
  ExtractedClaim,
  ExtractionIssue,
  FieldEvidence,
  IssueCode,
  LanguageEvidence,
  OptionalClaimField,
  TextSpan,
  Transcript,
  UncertaintyReason,
} from "../types.js";
import { attributionForQuote, findIngredients, findProducts, findPromoters, type Mention } from "./entities.js";
import { detectLanguage, MIN_LANGUAGE_CONFIDENCE, primaryLanguage, resolveLanguage, UNDETERMINED } from "./language.js";
import { classifyAnyLanguage, classifySentence, LEXICONS, type ClaimSignal } from "./lexicon.js";
import { findQuotes, overlaps, segmentSentences, trimSpan } from "./segment.js";

export interface ExtractOptions {
  /** Provider confidence below this marks every claim from the transcript uncertain. Default 0.7. */
  lowConfidenceThreshold?: number;
}

export interface ExtractionOutcome {
  claims: ExtractedClaim[];
  issues: ExtractionIssue[];
}

export const ISSUE_MESSAGES: Record<IssueCode, string> = {
  "no-text": "No text was recognised.",
  "no-claim-found": "Text was recognised, but no health claim was found in it.",
  "language-uncertain": "The language couldn't be determined reliably.",
  "language-unsupported": "Claim detection doesn't cover this language yet, so the text needs manual review.",
  "low-source-confidence": "Recognition confidence was low, so the wording may contain errors.",
  "ambiguous-product": "Several products are mentioned, so none was attached.",
  "ambiguous-promoter": "Several people are mentioned, so none was attached.",
  "ocr-failed": "Text recognition failed.",
  "stt-failed": "Speech transcription failed.",
  "video-decode-failed": "Frames couldn't be read from the video.",
  aborted: "Processing was cancelled.",
};

export function issue(code: IssueCode, message = ISSUE_MESSAGES[code]): ExtractionIssue {
  return { code, message };
}

interface Candidate {
  span: TextSpan;
  basis: ExtractedClaim["wording"]["basis"];
  signal: ClaimSignal;
  language: LanguageEvidence;
  /** Sentence(s) around the claim, used to associate nearby products and people. */
  context: TextSpan;
  speaker: Mention | null;
}

/**
 * Pulls health claims out of OCR/STT text.
 *
 * Wording is never rewritten: every claim's `text` is a slice of the
 * (NFC-normalised) transcript, recorded in `wording.span`.
 */
export function extractClaims(input: Transcript, sourceType: SourceType, options: ExtractOptions = {}): ExtractionOutcome {
  // NFC is canonically equivalent (same characters), and lets the cue
  // patterns match text from engines that emit decomposed accents.
  const transcript: Transcript = { ...input, text: input.text.normalize("NFC") };
  const { text } = transcript;
  if (!text.trim()) return { claims: [], issues: [issue("no-text")] };

  const issues = new Map<IssueCode, ExtractionIssue>();
  const flag = (code: IssueCode) => issues.has(code) || issues.set(code, issue(code));

  const docLanguage = resolveLanguage(transcript);
  if (docLanguage.value === UNDETERMINED) flag("language-uncertain");

  let unsupported = false;
  const classify = (span: TextSpan): { language: LanguageEvidence; signal: ClaimSignal } => {
    const snippet = text.slice(span.start, span.end);
    // A sentence in a different language from the rest (an English slogan in a
    // Spanish ad) gets its own tag; otherwise keep the document's, which may be
    // more specific ("es-MX") and provider-backed.
    const own = detectLanguage(snippet);
    const differs =
      own.value !== UNDETERMINED &&
      own.confidence >= MIN_LANGUAGE_CONFIDENCE &&
      primaryLanguage(own.value) !== primaryLanguage(docLanguage.value);
    const language = differs ? own : docLanguage;
    const primary = primaryLanguage(language.value);
    if (primary === UNDETERMINED) return { language, signal: classifyAnyLanguage(snippet) };
    const lexicon = LEXICONS[primary];
    if (!lexicon) {
      unsupported = true;
      return { language, signal: "none" };
    }
    return { language, signal: classifySentence(snippet, lexicon) };
  };

  const sentences = segmentSentences(text);
  const contextOf = (span: TextSpan): TextSpan =>
    sentences
      .filter((s) => overlaps(s, span))
      .reduce((acc, s) => ({ start: Math.min(acc.start, s.start), end: Math.max(acc.end, s.end) }), span);

  const candidates: Candidate[] = [];
  for (const quote of findQuotes(text)) {
    const { language, signal } = classify(quote);
    if (signal === "none") continue;
    const span = { start: quote.start, end: quote.end };
    candidates.push({ span, basis: "quoted", signal, language, context: contextOf(quote.outer), speaker: attributionForQuote(text, quote) });
  }
  for (const sentence of sentences) {
    if (candidates.some((c) => c.basis === "quoted" && overlaps(c.context, sentence))) continue;
    const { language, signal } = classify(sentence);
    if (signal === "none") continue;
    candidates.push({ span: sentence, basis: "sentence", signal, language, context: sentence, speaker: null });
  }

  if (unsupported) flag("language-unsupported");
  if (candidates.length === 0 && unsupported) {
    // No cues for this language: hand the whole text over for review instead of guessing.
    const whole = trimSpan(text, { start: 0, end: text.length });
    candidates.push({ span: whole, basis: "whole-text", signal: "none", language: docLanguage, context: whole, speaker: null });
  }
  if (candidates.length === 0) {
    flag("no-claim-found");
    return { claims: [], issues: [...issues.values()] };
  }

  const threshold = options.lowConfidenceThreshold ?? 0.7;
  const lowConfidence = transcript.confidence !== undefined && transcript.confidence < threshold;
  if (lowConfidence) flag("low-source-confidence");

  const products = findProducts(text);
  const promoters = findPromoters(text);
  const ingredients = dedupeMentions(findIngredients(text));

  const claims: ExtractedClaim[] = [];
  const seen = new Set<string>();
  for (const candidate of candidates) {
    const wording = text.slice(candidate.span.start, candidate.span.end);
    const claimId = makeClaimId(sourceType, wording);
    if (seen.has(claimId)) continue;
    seen.add(claimId);

    const product = pick(products, candidate.context);
    if (product.ambiguous) flag("ambiguous-product");
    const promoter = candidate.speaker ? { chosen: candidate.speaker, ambiguous: false } : pick(promoters, candidate.context);
    if (promoter.ambiguous) flag("ambiguous-promoter");

    const reasons: UncertaintyReason[] = [];
    if (candidate.signal === "weak") reasons.push("weak-claim-signal");
    if (candidate.signal === "negated") reasons.push("negated-or-disclaimer");
    if (candidate.basis === "whole-text") reasons.push("language-unsupported");
    if (lowConfidence) reasons.push("low-source-confidence");

    const fields: ExtractedClaim["fields"] = { ingredientNames: ingredients.map(toEvidence) };
    if (product.chosen) fields.productName = toEvidence(product.chosen);
    if (promoter.chosen) fields.promoterName = toEvidence(promoter.chosen);

    const missing: OptionalClaimField[] = [];
    if (!fields.productName) missing.push("productName");
    if (!fields.promoterName) missing.push("promoterName");
    if (fields.ingredientNames.length === 0) missing.push("ingredientNames");

    claims.push({
      claim: buildContractClaim({ claimId, text: wording, language: candidate.language.value, sourceType }, fields),
      status: reasons.length ? "uncertain" : "exact",
      reasons,
      wording: { basis: candidate.basis, span: candidate.span },
      fields,
      language: candidate.language,
      missing,
      transcript,
    });
  }
  return { claims, issues: [...issues.values()] };
}

/** Copies only exact or user-confirmed values into the contract object; optional keys are omitted, never empty. */
export function buildContractClaim(
  base: Pick<CapturedClaim, "claimId" | "text" | "language" | "sourceType">,
  fields: ExtractedClaim["fields"],
): CapturedClaim {
  const claim: CapturedClaim = { claimId: base.claimId, text: base.text, language: base.language, sourceType: base.sourceType };
  const trusted = (e: FieldEvidence | undefined) => e && e.certainty !== "inferred";
  if (trusted(fields.productName)) claim.productName = fields.productName!.value;
  if (trusted(fields.promoterName)) claim.promoterName = fields.promoterName!.value;
  const ingredients = fields.ingredientNames.filter(trusted).map((e) => e.value);
  if (ingredients.length) claim.ingredientNames = ingredients;
  return claim;
}

function toEvidence(m: Mention): FieldEvidence {
  return { value: m.value, certainty: m.certainty, span: m.span, basis: m.basis };
}

const valueKey = (m: Mention) => m.value.toLocaleLowerCase();

function dedupeMentions(mentions: Mention[]): Mention[] {
  const byValue = new Map<string, Mention>();
  for (const m of mentions) {
    const existing = byValue.get(valueKey(m));
    if (!existing || (existing.certainty === "inferred" && m.certainty === "exact")) byValue.set(valueKey(m), m);
  }
  return [...byValue.values()].sort((a, b) => a.span.start - b.span.start);
}

/** Nearest unambiguous mention: in-context exact, in-context any, document exact, document any. */
function pick(mentions: Mention[], context: TextSpan): { chosen?: Mention; ambiguous: boolean } {
  const inside = mentions.filter((m) => overlaps(m.span, context));
  const exact = (list: Mention[]) => list.filter((m) => m.certainty === "exact");
  for (const pool of [exact(inside), inside, exact(mentions), mentions]) {
    const distinct = dedupeMentions(pool);
    if (distinct.length === 1) return { chosen: distinct[0]!, ambiguous: false };
    if (distinct.length > 1) return { ambiguous: true };
  }
  return { ambiguous: false };
}

/** Case, punctuation and spacing differences between frames map to the same key. */
export function claimKey(text: string): string {
  return text
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replace(/[\p{P}\p{S}\s]+/gu, " ")
    .trim();
}

/** Deterministic, so the same claim seen in several frames gets one id. */
export function makeClaimId(sourceType: SourceType, text: string): string {
  return `clm_${cyrb53(`${sourceType}|${claimKey(text)}`).toString(16).padStart(14, "0")}`;
}

/** 53-bit non-cryptographic string hash (cyrb53, public domain). */
function cyrb53(input: string, seed = 0): number {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}
