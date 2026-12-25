import type { LanguageEvidence, Transcript } from "../types.js";

export const UNDETERMINED = "und";

/** Below this, a guess is reported as "und" rather than a language. */
export const MIN_LANGUAGE_CONFIDENCE = 0.6;

const STOPWORDS: Record<string, ReadonlySet<string>> = Object.fromEntries(
  Object.entries({
    en:
      "the and is are this that with for you your of to it has was from will can not our its be have just all more " +
      "a in on at by or an we my does get now here says day days free only today what who how also up out",
    es: "el la los las de del que y en un una por con para es su se no más este esta sus muy días al lo como",
    fr: "le la les des du de et est un une pour dans que qui avec en ce cette vous votre jours sans au aux pas plus",
    pt: "o a os as de do da dos das que e em um uma para com por é não mais seu sua dias você ao pelo",
    de: "der die das und ist ein eine mit für von zu den dem nicht auf sie ihr in tagen wird auch sich",
    it: "il la le di che e un una per con del della è non più in giorni gli sono anche",
    id: "yang dan di dengan untuk ini itu dari pada dalam tidak akan hari bisa anda",
    vi: "và của là có cho trong với không này một các những được người ngày khỏi sau chỉ đã bạn",
  }).map(([lang, words]) => [lang, new Set(words.split(" "))]),
);

/** Letters that, between them, only Vietnamese uses. */
const VIETNAMESE_LETTERS = /[ăđơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉĩịọỏốồổỗộớờởỡợụủũứừửữựỳỵỷỹ]/giu;

const LETTER_HINTS: [RegExp, string][] = [
  [/[ñ¿¡]/giu, "es"],
  [/[çœ]/giu, "fr"],
  [/[ßäöü]/giu, "de"],
  [/[ãõ]/giu, "pt"],
];

const SCRIPTS: { pattern: RegExp; language: string; confidence: number }[] = [
  { pattern: /[\p{Script=Hiragana}\p{Script=Katakana}]/gu, language: "ja", confidence: 0.9 },
  { pattern: /\p{Script=Hangul}/gu, language: "ko", confidence: 0.9 },
  { pattern: /\p{Script=Han}/gu, language: "zh", confidence: 0.8 },
  { pattern: /\p{Script=Thai}/gu, language: "th", confidence: 0.9 },
  { pattern: /\p{Script=Arabic}/gu, language: "ar", confidence: 0.7 },
  { pattern: /\p{Script=Hebrew}/gu, language: "he", confidence: 0.9 },
  { pattern: /\p{Script=Devanagari}/gu, language: "hi", confidence: 0.7 },
  { pattern: /\p{Script=Greek}/gu, language: "el", confidence: 0.9 },
  { pattern: /\p{Script=Cyrillic}/gu, language: "ru", confidence: 0.6 },
];

const count = (text: string, pattern: RegExp) => text.match(pattern)?.length ?? 0;

/** Heuristic, dependency-free guess. Short or mixed text comes back as "und". */
export function detectLanguage(text: string): LanguageEvidence {
  const letters = count(text, /\p{L}/gu);
  if (letters === 0) return { value: UNDETERMINED, confidence: 0, method: "none" };

  const latin = count(text, /\p{Script=Latin}/gu);
  if (latin / letters < 0.7) {
    // Japanese mixes kana with Han, so kana anywhere decides it.
    const ranked = SCRIPTS.map((s) => ({ ...s, hits: count(text, s.pattern) }))
      .filter((s) => s.hits > 0)
      .sort((a, b) => (a.language === "ja" ? -1 : b.language === "ja" ? 1 : b.hits - a.hits));
    const top = ranked[0];
    if (top && top.hits / letters >= 0.3) return { value: top.language, confidence: top.confidence, method: "script" };
  }

  const vietnamese = count(text, VIETNAMESE_LETTERS);
  if (vietnamese >= 2 && vietnamese / letters >= 0.05) return { value: "vi", confidence: 0.9, method: "script" };

  const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
  const scores = Object.keys(STOPWORDS).map((language) => {
    let hits = 0;
    let weight = 0;
    for (const word of words) {
      if (!STOPWORDS[language]!.has(word)) continue;
      hits++;
      // "in" is English, German and Italian: it shouldn't decide between them.
      weight += 1 / SHARED_BY.get(word)!;
    }
    for (const [pattern, hinted] of LETTER_HINTS) {
      if (hinted !== language) continue;
      const n = Math.min(2, count(text, pattern));
      hits += n;
      weight += n;
    }
    return { language, hits, weight };
  });
  scores.sort((a, b) => b.weight - a.weight);
  const [top, second] = scores;
  const runnerUp = second?.weight ?? 0;
  if (!top || top.hits < 2 || top.weight < 2 * runnerUp) {
    return { value: UNDETERMINED, confidence: 0.2, method: "stopwords" };
  }
  // A clear winner on only a couple of words is still a guess.
  const confidence = Math.min(top.weight / (top.weight + runnerUp), 0.5 + top.hits * 0.1);
  return { value: top.language, confidence, method: "stopwords" };
}

const SHARED_BY = new Map<string, number>();
for (const list of Object.values(STOPWORDS)) for (const word of list) SHARED_BY.set(word, (SHARED_BY.get(word) ?? 0) + 1);

/** Prefers the provider's own detection when it's confident enough. */
export function resolveLanguage(transcript: Transcript): LanguageEvidence {
  const reported = canonical(transcript.language);
  const confidence = transcript.languageConfidence;
  if (reported && reported !== UNDETERMINED && (confidence === undefined || confidence >= 0.5)) {
    return { value: reported, confidence: confidence ?? 0.8, method: "provider" };
  }
  return detectLanguage(transcript.text);
}

export function primaryLanguage(tag: string): string {
  return tag.split("-")[0]!.toLowerCase();
}

function canonical(tag: string | undefined): string | undefined {
  if (!tag) return undefined;
  try {
    return Intl.getCanonicalLocales(tag)[0];
  } catch {
    return undefined;
  }
}
