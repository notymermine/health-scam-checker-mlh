import type { TextSpan } from "../types.js";

const TERMINATOR = /[.!?…]+["'”’»)\]]*(?=\s|$)|[。！？؟۔]+["'”’」』）]*/gu;
const ENDS_COMPLETE = /[.!?…。！？؟۔:：]["'”’»)\]」』）]*$/u;

const ABBREVIATIONS = new Set([
  "dr", "dra", "mr", "mrs", "ms", "mme", "prof", "st", "sr", "sra", "jr", "vs", "etc", "inc", "ltd",
  "bs", "ths", "ts", "pgs", "gs",
]);

/** Short function words that signal an OCR line wrapped mid-sentence. */
const CONNECTORS = new Set([
  "in", "on", "for", "with", "without", "and", "or", "of", "to", "by", "from", "at", "the", "a", "an",
  "en", "de", "del", "para", "con", "sin", "y", "o", "à", "au", "aux", "dans", "pour", "avec", "sans", "et", "ou",
  "trong", "cho", "với", "và", "của", "không",
]);

const LEADING_JUNK = /^[\s•·▪●*>\-–—]+/u;

/** Shrinks a span to exclude surrounding whitespace and leading bullets. */
export function trimSpan(text: string, span: TextSpan): TextSpan {
  let { start, end } = span;
  const lead = LEADING_JUNK.exec(text.slice(start, end));
  if (lead) start += lead[0].length;
  while (end > start && /\s/u.test(text[end - 1]!)) end--;
  return { start, end };
}

export function overlaps(a: TextSpan, b: TextSpan): boolean {
  return a.start < b.end && b.start < a.end;
}

/**
 * Splits text into sentence spans that index into the original string, so
 * the wording is never altered. OCR line breaks are joined only when the
 * next line clearly continues the previous one.
 */
export function segmentSentences(text: string): TextSpan[] {
  const spans: TextSpan[] = [];
  const push = (span: TextSpan) => {
    const trimmed = trimSpan(text, span);
    if (trimmed.end > trimmed.start) spans.push(trimmed);
  };

  for (const block of blocks(text)) {
    const body = text.slice(block.start, block.end);
    let cursor = block.start;
    for (const match of body.matchAll(TERMINATOR)) {
      const at = block.start + match.index;
      if (match[0] === "." && isAbbreviationBefore(text, at)) continue;
      const end = at + match[0].length;
      push({ start: cursor, end });
      cursor = end;
    }
    push({ start: cursor, end: block.end });
  }
  return spans;
}

function blocks(text: string): TextSpan[] {
  const lines: TextSpan[] = [];
  let lineStart = 0;
  for (const match of text.matchAll(/\r\n|\r|\n/gu)) {
    lines.push({ start: lineStart, end: match.index });
    lineStart = match.index + match[0].length;
  }
  lines.push({ start: lineStart, end: text.length });

  const result: TextSpan[] = [];
  let current: TextSpan | null = null;
  for (const line of lines) {
    const content = text.slice(line.start, line.end);
    if (!content.trim()) {
      if (current) result.push(current);
      current = null;
      continue;
    }
    if (current && continues(text.slice(current.start, current.end), content)) {
      current = { start: current.start, end: line.end };
    } else {
      if (current) result.push(current);
      current = { ...line };
    }
  }
  if (current) result.push(current);
  return result;
}

function continues(previous: string, next: string): boolean {
  const prev = previous.trimEnd();
  const following = next.trimStart();
  if (ENDS_COMPLETE.test(prev)) return false;
  if (/^\p{Ll}/u.test(following)) return true;
  const lastWord = prev.match(/\p{L}+$/u)?.[0]?.toLowerCase();
  const firstWord = following.match(/^\p{L}+/u)?.[0]?.toLowerCase();
  return (lastWord !== undefined && CONNECTORS.has(lastWord)) || (firstWord !== undefined && CONNECTORS.has(firstWord));
}

function isAbbreviationBefore(text: string, dotIndex: number): boolean {
  const word = text.slice(Math.max(0, dotIndex - 12), dotIndex).match(/\p{L}+$/u)?.[0];
  if (!word) return false;
  return ABBREVIATIONS.has(word.toLowerCase()) || /^\p{Lu}$/u.test(word);
}

export interface QuoteSpan extends TextSpan {
  /** Span including the quotation marks. */
  outer: TextSpan;
}

const QUOTE_PATTERNS = [/“([^”]+)”/gu, /„([^”“]+)[”“]/gu, /«([^»]+)»/gu, /「([^」]+)」/gu, /『([^』]+)』/gu, /"([^"\n]+)"/gu];

/** Double-quoted passages. Single quotes are skipped because they collide with apostrophes. */
export function findQuotes(text: string): QuoteSpan[] {
  const quotes: QuoteSpan[] = [];
  for (const pattern of QUOTE_PATTERNS) {
    for (const match of text.matchAll(pattern)) {
      const innerStart = match.index + match[0].indexOf(match[1]!);
      const inner = trimSpan(text, { start: innerStart, end: innerStart + match[1]!.length });
      // A trailing comma before the closing mark is quoting punctuation ("…," she said), not wording.
      while (inner.end > inner.start && /[,，]/u.test(text[inner.end - 1]!)) inner.end--;
      if (inner.end <= inner.start) continue;
      quotes.push({ ...inner, outer: { start: match.index, end: match.index + match[0].length } });
    }
  }
  // Outermost first; drop quotes nested in (or overlapping) one already kept.
  quotes.sort((a, b) => a.outer.start - b.outer.start || b.outer.end - a.outer.end);
  const kept: QuoteSpan[] = [];
  for (const quote of quotes) {
    const last = kept.at(-1);
    if (!last || quote.outer.start >= last.outer.end) kept.push(quote);
  }
  return kept;
}
