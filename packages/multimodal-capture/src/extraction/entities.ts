import type { Certainty, EvidenceBasis, TextSpan } from "../types.js";
import type { QuoteSpan } from "./segment.js";

export interface Mention {
  value: string;
  span: TextSpan;
  certainty: Exclude<Certainty, "user-confirmed">;
  basis: EvidenceBasis;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Case-insensitive literal without the `i` flag, which would make \p{Lu} match lowercase too. */
const ci = (phrase: string) =>
  [...phrase]
    .map((c) => {
      if (/\s/u.test(c)) return "\\s+";
      const lower = c.toLowerCase();
      const upper = c.toUpperCase();
      return lower === upper || upper.length > 1 ? escape(c) : `[${lower}${upper}]`;
    })
    .join("");
const anyOf = (phrases: string[]) => `(?:${phrases.map(ci).join("|")})`;

const NOT_WORD = "(?<![\\p{L}\\p{N}])";
const SP = "[^\\S\\r\\n]+"; // horizontal whitespace: names never span lines
// A capitalised word, or a single-letter initial with its dot ("J."). Multi-letter
// words never take a trailing dot, so a name can't run past the end of a sentence.
const NAME_WORD = "(?:\\p{Lu}\\.|\\p{Lu}[\\p{L}\\p{M}'’\\-]*)";
const NAME = `${NAME_WORD}(?:${SP}${NAME_WORD}){0,3}`;
const HONORIFIC = `${NOT_WORD}(?:${[
  "Dr", "Dra", "Doctor", "Doctora", "Prof", "Professor", "Profesor", "Professeur", "Pr", "Mr", "Mrs", "Ms", "Mme",
  "Sr", "Sra", "BS", "ThS", "TS", "PGS", "GS", "Bác sĩ", "bác sĩ", "Giáo sư", "giáo sư", "Tiến sĩ", "tiến sĩ",
].map(escape).join("|")})\\.?`;
const TITLED_PERSON = `${HONORIFIC}${SP}${NAME}`;
const PERSON = `(?:${HONORIFIC}${SP})?${NAME}`;

const SPEECH_VERBS = anyOf([
  "says", "said", "claims", "claimed", "explains", "explained", "confirms", "recommends", "swears",
  "dice", "afirma", "asegura", "recomienda", "dit", "affirme", "recommande", "explique",
  "nói", "khẳng định", "cho biết", "chia sẻ", "khuyên dùng",
]);
const ENDORSED_BY = anyOf([
  "endorsed by", "promoted by", "recommended by", "presented by", "sponsored by", "backed by", "approved by",
  "formulated by", "developed by", "recomendado por", "promovido por", "respaldado por", "presentado por",
  "recommandé par", "approuvé par", "présenté par", "giới thiệu bởi", "được giới thiệu bởi",
]);
const PROMOTER_LABEL = anyOf(["promoter", "spokesperson", "presenter", "host", "người giới thiệu", "portavoz", "presentador"]);
const ACCORDING_TO = anyOf(["according to", "según", "selon", "theo"]);

const PRODUCT_LABEL = anyOf([
  "product name", "product", "brand", "producto", "marca", "produit", "marque", "tên sản phẩm", "sản phẩm",
  "thương hiệu", "产品", "產品", "品牌",
]);
const INGREDIENT_LABEL = anyOf([
  "active ingredients", "ingredients", "ingredient", "ingredientes", "ingrédients", "composition", "thành phần",
  "成分", "配料",
]);
const CALL_TO_ACTION = new Set(["try", "buy", "get", "use", "order", "introducing", "new", "mua", "thử", "compra", "prueba", "essayez", "achetez"]);
/** Sentence-initial words that are capitalised but never part of a product name. */
const DETERMINERS = new Set([
  "this", "that", "these", "those", "the", "a", "an", "our", "my", "your", "their", "his", "her", "its", "every", "any", "some", "each",
  "este", "esta", "nuestro", "nuestra", "ce", "cette", "notre", "votre",
]);

const PRODUCT_NOUN_AFTER =
  "(?:[Tt]ea|[Cc]apsules?|[Pp]ills?|[Ss]upplements?|[Ss]erum|[Oo]il|[Dd]rops|[Gg]ummies|[Pp]owder|[Cc]ream|[Tt]ablets?|[Jj]uice|[Ee]xtract|[Tt]onic|[Ss]yrup|[Bb]alm|[Pp]atch(?:es)?)";
const PRODUCT_NOUN_BEFORE = "(?:Trà|Viên uống|Viên|Thuốc|Cao|Té|Aceite|Crema|Cápsulas|Huile|Crème|Thé|Gélules|Sirop)";

const KNOWN_INGREDIENTS = new RegExp(
  `${NOT_WORD}(?:${[
    "green tea extract", "apple cider vinegar", "garcinia cambogia", "colloidal silver", "turmeric", "curcumin",
    "ginseng", "ginger", "cinnamon", "berberine", "moringa", "ashwagandha", "spirulina", "collagen", "cbd",
    "ivermectin", "omega-3", "vitamin [a-k]\\d{0,2}", "magnesium", "zinc", "elderberry", "đông trùng hạ thảo",
    "nhân sâm", "tam thất", "linh chi", "nghệ", "gừng", "cúrcuma", "jengibre", "canela", "colágeno",
    "curcuma", "gingembre", "cannelle", "collagène", "姜黄", "人参", "灵芝", "肉桂",
  ].join("|")})(?![\\p{L}\\p{N}])`,
  "giu",
);

/** Yields the `value` group of every match, with its offset in `text`. */
function* valuesOf(text: string, pattern: string, flags = "gu"): Generator<{ value: string; start: number }> {
  for (const m of text.matchAll(new RegExp(pattern, `${flags}d`))) {
    const value = m.groups?.["value"];
    const at = m.indices?.groups?.["value"];
    if (value !== undefined && at) yield { value, start: at[0] };
  }
}

function firstValue(text: string, pattern: string, offset: number) {
  const m = new RegExp(pattern, "ud").exec(text);
  const at = m?.indices?.groups?.["value"];
  return m?.groups?.["value"] !== undefined && at ? { value: m.groups["value"], start: offset + at[0] } : null;
}

/** Trims trailing punctuation (and optionally a leading call-to-action word) while staying inside the source. */
function mention(
  found: { value: string; start: number } | null,
  certainty: Mention["certainty"],
  basis: EvidenceBasis,
  stripCallToAction = false,
): Mention | null {
  if (!found) return null;
  let { value, start } = found;
  if (stripCallToAction) {
    // "Try our Zentra Tea" → "Zentra Tea"; "This tea" → nothing (a determiner isn't a name).
    for (let first = value.match(/^\p{L}+\s+/u); first; first = value.match(/^\p{L}+\s+/u)) {
      const word = first[0].trim().toLowerCase();
      if (!CALL_TO_ACTION.has(word) && !DETERMINERS.has(word)) break;
      start += first[0].length;
      value = value.slice(first[0].length);
    }
    if (basis === "product-noun" && !/\s/u.test(value.trim())) return null;
  }
  const leading = value.match(/^\s*/u)![0].length;
  start += leading;
  value = value.slice(leading).replace(/[\s,;:'’\-]+$/u, "");
  return value ? { value, span: { start, end: start + value.length }, certainty, basis } : null;
}

const notNull = <T>(x: T | null): x is T => x !== null;

export function findProducts(text: string): Mention[] {
  return [
    ...[...valuesOf(text, `${NOT_WORD}${PRODUCT_LABEL}\\s*[:：]\\s*(?<value>[^\\n.;!?。！？]+)`)].map((m) =>
      mention(m, "exact", "label"),
    ),
    ...[...valuesOf(text, `${NOT_WORD}(?<value>${NAME_WORD}(?:${SP}${NAME_WORD}){0,4})\\s*[™®]`)].map((m) =>
      mention(m, "exact", "trademark", true),
    ),
    ...[...valuesOf(text, `${NOT_WORD}(?<value>(?:${NAME_WORD}${SP}){1,3}${PRODUCT_NOUN_AFTER})(?![\\p{L}])`)].map((m) =>
      mention(m, "inferred", "product-noun", true),
    ),
    ...[...valuesOf(text, `${NOT_WORD}(?<value>${PRODUCT_NOUN_BEFORE}(?:${SP}${NAME_WORD}){1,4})`)].map((m) =>
      mention(m, "inferred", "product-noun"),
    ),
  ].filter(notNull);
}

export function findPromoters(text: string): Mention[] {
  return [
    ...[...valuesOf(text, `${ENDORSED_BY}${SP}(?<value>${PERSON})`)].map((m) => mention(m, "exact", "label")),
    ...[...valuesOf(text, `${NOT_WORD}${PROMOTER_LABEL}[^\\S\\r\\n]*[:：][^\\S\\r\\n]*(?<value>${PERSON})`)].map((m) =>
      mention(m, "exact", "label"),
    ),
    // "Dr. Lee says ..." or "Jane Smith claims ...": a title or a two-word name, so "Everyone says" is skipped.
    ...[
      ...valuesOf(text, `(?<value>${TITLED_PERSON}|${NOT_WORD}${NAME_WORD}${SP}${NAME_WORD})${SP}${SPEECH_VERBS}(?![\\p{L}])`),
    ].map((m) => mention(m, "exact", "attribution")),
    ...[...valuesOf(text, `^[^\\S\\r\\n]*(?<value>${TITLED_PERSON})[^\\S\\r\\n]*[:：]`, "gmu")].map((m) =>
      mention(m, "exact", "speaker-label"),
    ),
    ...[...valuesOf(text, `(?<value>${TITLED_PERSON})`)].map((m) => mention(m, "inferred", "honorific")),
    ...[...valuesOf(text, `(?<![\\p{L}\\p{N}_.@])(?<value>@[\\p{L}\\p{N}_.]{2,30})`)].map((m) =>
      mention(m, "inferred", "handle"),
    ),
  ].filter(notNull);
}

/** The speaker named right before or after a quotation, if any. */
export function attributionForQuote(text: string, quote: QuoteSpan): Mention | null {
  const lead = `^[^\\S\\r\\n]*[,，–—\\-]?[^\\S\\r\\n]*`;
  const article = `(?:(?:le|la|el|the)${SP})?`; // "…», affirme le Dr Martin"
  const afterStart = quote.outer.end;
  const after = text.slice(afterStart, afterStart + 80);
  const found =
    firstValue(after, `${lead}${SPEECH_VERBS}${SP}${article}(?<value>${PERSON})`, afterStart) ??
    firstValue(after, `${lead}${ACCORDING_TO}${SP}${article}(?<value>${PERSON})`, afterStart) ??
    firstValue(after, `${lead}(?<value>${PERSON})${SP}${SPEECH_VERBS}(?![\\p{L}])`, afterStart);
  if (found) return mention(found, "exact", "attribution");

  const beforeStart = Math.max(0, quote.outer.start - 80);
  const before = text.slice(beforeStart, quote.outer.start);
  const speaker =
    firstValue(before, `(?<value>${PERSON})${SP}${SPEECH_VERBS}[^\\S\\r\\n]*[:：,]?[^\\S\\r\\n]*$`, beforeStart) ??
    firstValue(before, `(?<value>${PERSON})[^\\S\\r\\n]*[:：][^\\S\\r\\n]*$`, beforeStart);
  return mention(speaker, "exact", "attribution");
}

export function findIngredients(text: string): Mention[] {
  const labelled: Mention[] = [];
  const list = `${NOT_WORD}${INGREDIENT_LABEL}\\s*[:：]\\s*(?<value>[^\\n!?。！？]+?)(?=\\.(?:\\s|$)|[\\n!?。！？]|$)`;
  for (const m of valuesOf(text, list)) {
    // "e" (pt/it "and") is left out: it would split "vitamin e and zinc".
    const separators = /\s*(?:[,;、，；]|\s(?:and|y|et|và|und)\s|和)\s*/giu;
    let cursor = 0;
    for (const sep of [...m.value.matchAll(separators), null]) {
      const end = sep ? sep.index : m.value.length;
      const item = mention({ value: m.value.slice(cursor, end), start: m.start + cursor }, "exact", "label");
      if (item) labelled.push(item);
      if (sep) cursor = sep.index + sep[0].length;
    }
  }
  if (labelled.length) return labelled;

  return [...text.matchAll(KNOWN_INGREDIENTS)].map((m) => ({
    value: m[0],
    span: { start: m.index, end: m.index + m[0].length },
    certainty: "inferred" as const,
    basis: "known-ingredient" as const,
  }));
}
