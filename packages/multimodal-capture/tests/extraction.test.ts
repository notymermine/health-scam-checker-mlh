// @vitest-environment node
import { describe, expect, expectTypeOf, it } from "vitest";
import { MOCK_OCR_TEXT, MOCK_STT_TEXT } from "../src/adapters/mock.js";
import type { CapturedClaim } from "../src/contract.js";
import { extractClaims, makeClaimId } from "../src/extraction/extract.js";
import { detectLanguage } from "../src/extraction/language.js";
import type { ExtractedClaim, Transcript } from "../src/types.js";

const transcript = (text: string, extra: Partial<Transcript> = {}): Transcript => ({
  text,
  provider: "test",
  mock: false,
  ...extra,
});
const extract = (text: string, extra: Partial<Transcript> = {}) => extractClaims(transcript(text, extra), "image");
const only = (text: string, extra: Partial<Transcript> = {}) => {
  const { claims } = extract(text, extra);
  expect(claims).toHaveLength(1);
  return claims[0]!;
};
const codes = (text: string, extra: Partial<Transcript> = {}) => extract(text, extra).issues.map((i) => i.code);

/** The core guarantee: every value is a verbatim slice of the transcript. */
function expectVerbatim(item: ExtractedClaim) {
  const source = item.transcript.text;
  expect(source.slice(item.wording.span.start, item.wording.span.end)).toBe(item.claim.text);
  for (const field of [item.fields.productName, item.fields.promoterName, ...item.fields.ingredientNames]) {
    if (field) expect(source.slice(field.span.start, field.span.end)).toBe(field.value);
  }
}

const CONTRACT_KEYS = ["claimId", "text", "language", "productName", "ingredientNames", "promoterName", "sourceType"];

describe("exact extraction", () => {
  it("takes a quoted claim word for word, with its attributed speaker and labelled ingredients", () => {
    const item = only(MOCK_OCR_TEXT, { language: "en" });

    expect(item.claim).toEqual({
      claimId: expect.stringMatching(/^clm_[0-9a-f]{14}$/),
      text: "ExampleSlim Tea cures type 2 diabetes in just 7 days",
      language: "en",
      promoterName: "Dr. Jordan Example",
      ingredientNames: ["green tea extract", "turmeric", "cinnamon"],
      sourceType: "image",
    });
    expect(item.status).toBe("exact");
    expect(item.wording.basis).toBe("quoted");
    expect(item.fields.promoterName).toMatchObject({ certainty: "exact", basis: "attribution" });
    expectVerbatim(item);
  });

  it("keeps an inferred product out of the contract object until someone accepts it", () => {
    const item = only(MOCK_OCR_TEXT, { language: "en" });
    expect(item.fields.productName).toMatchObject({ value: "ExampleSlim Tea", certainty: "inferred", basis: "product-noun" });
    expect(item.claim).not.toHaveProperty("productName");
  });

  it("treats a trademarked name as an exact product", () => {
    const item = only("VitaSlim™ melts belly fat in 10 days.");
    expect(item.claim.productName).toBe("VitaSlim");
    expect(item.fields.productName).toMatchObject({ certainty: "exact", basis: "trademark" });
  });

  it("treats a labelled product as exact", () => {
    const item = only("Product: Glucofix Drops\nLowers blood sugar overnight.");
    expect(item.claim.productName).toBe("Glucofix Drops");
  });

  it("takes an unquoted sentence verbatim, including its punctuation", () => {
    const item = only("Lose 10kg in 7 days! No diet needed.");
    expect(item.claim.text).toBe("Lose 10kg in 7 days!");
    expect(item.wording.basis).toBe("sentence");
    expect(item.status).toBe("exact");
  });

  it("does not split on abbreviations such as Dr.", () => {
    const item = only("Dr. Smith says this tea cures cancer. Buy now.");
    expect(item.claim.text).toBe("Dr. Smith says this tea cures cancer.");
    expect(item.claim.promoterName).toBe("Dr. Smith");
  });

  it("joins an OCR line that wraps mid-sentence, keeping the original line break", () => {
    const item = only("SLIMTEA PLUS\nCures diabetes\nin 7 days\nOrder now");
    expect(item.claim.text).toBe("Cures diabetes\nin 7 days");
    expectVerbatim(item);
  });

  it("splits bullet lists into separate claims without the bullets", () => {
    const { claims } = extract("• Cures arthritis\n• Lowers blood pressure\n• Free shipping");
    expect(claims.map((c) => c.claim.text)).toEqual(["Cures arthritis", "Lowers blood pressure"]);
  });

  it("handles Windows line endings", () => {
    expect(only("Limited offer.\r\nCures diabetes fast.").claim.text).toBe("Cures diabetes fast.");
  });

  it("ignores quotes that aren't claims and uses the surrounding sentence", () => {
    const item = only('He said "buy now" because it cures diabetes.');
    expect(item.claim.text).toBe('He said "buy now" because it cures diabetes.');
  });

  it("does not mistake 'doctors don't want you to know' for a denial", () => {
    expect(only("Doctors don't want you to know this tea cures cancer.").status).toBe("exact");
  });

  it("gives the same claim the same id however it is punctuated or cased", () => {
    expect(makeClaimId("screen", "Cures diabetes in 7 days!")).toBe(makeClaimId("screen", "cures  DIABETES in 7 days"));
    expect(makeClaimId("screen", "Cures diabetes")).not.toBe(makeClaimId("audio", "Cures diabetes"));
    expect(extract("Cures diabetes! Cures diabetes.").claims).toHaveLength(1);
  });
});

describe("non-English content", () => {
  it("detects Spanish and keeps the Spanish wording (no translation)", () => {
    const item = only("Este té cura la diabetes en 7 días. Recomendado por Dra. María López.");
    expect(item.claim).toMatchObject({
      text: "Este té cura la diabetes en 7 días.",
      language: "es",
      promoterName: "Dra. María López",
    });
    expectVerbatim(item);
  });

  it("detects Vietnamese, its product and the recommending doctor", () => {
    const item = only(
      "Trà Giảm Cân VitaSlim giúp chữa khỏi bệnh tiểu đường chỉ sau 7 ngày. Bác sĩ Nguyễn Văn An khuyên dùng.",
    );
    expect(item.claim.text).toBe("Trà Giảm Cân VitaSlim giúp chữa khỏi bệnh tiểu đường chỉ sau 7 ngày.");
    expect(item.claim.language).toBe("vi");
    expect(item.claim.promoterName).toBe("Bác sĩ Nguyễn Văn An");
    expect(item.fields.productName).toMatchObject({ value: "Trà Giảm Cân VitaSlim", certainty: "inferred" });
    expectVerbatim(item);
  });

  it("matches Vietnamese written with decomposed accents (NFD) and returns canonical text", () => {
    const text = "Viên uống này chữa khỏi tiểu đường.";
    const item = only(text.normalize("NFD"));
    expect(item.claim.text).toBe(text.normalize("NFC"));
    expect(item.claim.language).toBe("vi");
  });

  it("detects French and a quoted claim with its speaker", () => {
    const item = only("«Ce thé guérit le cancer», affirme le Dr Martin.");
    expect(item.claim).toMatchObject({ text: "Ce thé guérit le cancer", language: "fr", promoterName: "Dr Martin" });
    expect(item.wording.basis).toBe("quoted");
  });

  it("detects Chinese", () => {
    const item = only("这款茶能治愈糖尿病，无副作用。");
    expect(item.claim).toMatchObject({ text: "这款茶能治愈糖尿病，无副作用。", language: "zh" });
  });

  it("prefers the provider's language tag when it is confident", () => {
    expect(only("Este té cura la diabetes.", { language: "es-MX", languageConfidence: 0.95 }).claim.language).toBe("es-MX");
  });

  it.each([
    ["Japanese", "このお茶は糖尿病を治します。毎日飲んでください。", "ja"],
    ["German", "Dieser Tee heilt Diabetes in nur 7 Tagen und ist ganz natürlich.", "de"],
    ["Arabic", "هذا الشاي يعالج مرض السكري في سبعة أيام", "ar"],
  ])("hands %s text over for review as a whole when claim detection doesn't cover it", (_name, text, language) => {
    const result = extract(text);
    expect(result.issues.map((i) => i.code)).toContain("language-unsupported");
    expect(result.claims).toHaveLength(1);
    const [item] = result.claims;
    expect(item!.claim).toMatchObject({ text, language });
    expect(item!).toMatchObject({ status: "uncertain", reasons: ["language-unsupported"], wording: { basis: "whole-text" } });
  });

  it("guesses common languages from short text", () => {
    expect(detectLanguage("Ce thé guérit le diabète en 7 jours, sans effets secondaires.").value).toBe("fr");
    expect(detectLanguage("O chá cura a diabetes em 7 dias, sem efeitos colaterais.").value).toBe("pt");
    expect(detectLanguage("이 차는 당뇨병을 치료합니다").value).toBe("ko");
    expect(detectLanguage("12345 !!!").value).toBe("und");
  });
});

describe("uncertain or missing data", () => {
  it("marks a vague wellness claim as uncertain", () => {
    const item = only("Boosts your energy and vitality.");
    expect(item).toMatchObject({ status: "uncertain", reasons: ["weak-claim-signal"] });
  });

  it("marks a bare mention of a condition as uncertain", () => {
    expect(only("Diabetes affects millions of people.", { language: "en" }).reasons).toEqual(["weak-claim-signal"]);
  });

  it("ignores weak cues when the language is unknown", () => {
    expect(codes("Diabetes, millions.")).toEqual(["language-uncertain", "no-claim-found"]);
  });

  it.each([
    "This product is not intended to diagnose, treat, cure or prevent any disease.",
    "There is no cure for diabetes.",
    "Trà này không chữa khỏi tiểu đường.",
  ])("marks a disclaimer or denial as uncertain rather than as a claim: %s", (text) => {
    expect(only(text)).toMatchObject({ status: "uncertain", reasons: ["negated-or-disclaimer"] });
  });

  it("marks every claim uncertain when recognition confidence is low", () => {
    const result = extract("Cures diabetes in 7 days.", { confidence: 0.42 });
    expect(result.claims[0]).toMatchObject({ status: "uncertain", reasons: ["low-source-confidence"] });
    expect(result.issues.map((i) => i.code)).toContain("low-source-confidence");
  });

  it.each([
    "Order now and get free shipping!",
    // Vietnam's mandatory supplement disclaimer mentions "chữa bệnh" but makes no claim.
    "Sản phẩm này không phải là thuốc và không có tác dụng thay thế thuốc chữa bệnh.",
  ])("reports when text has no claim, instead of inventing one: %s", (text) => {
    const result = extract(text);
    expect(result.claims).toEqual([]);
    expect(result.issues.map((i) => i.code)).toContain("no-claim-found");
  });

  it("reports when there is no text at all", () => {
    expect(codes("  \n ")).toEqual(["no-text"]);
  });

  it("uses 'und' when the language can't be determined", () => {
    const result = extract("Cures diabetes!");
    expect(result.claims[0]!.claim.language).toBe("und");
    expect(result.issues.map((i) => i.code)).toContain("language-uncertain");
  });

  it("omits optional fields entirely (never empty strings) and lists them as missing", () => {
    const item = only("Cures arthritis in days.", { language: "en" });
    expect(Object.keys(item.claim).sort()).toEqual(["claimId", "language", "sourceType", "text"]);
    expect(item.missing).toEqual(["productName", "promoterName", "ingredientNames"]);
  });

  it("attaches no product when several are mentioned and none is next to the claim", () => {
    const result = extract("Product: Alpha Tea\nProduct: Beta Tea\nCures diabetes.");
    expect(result.claims[0]!.claim).not.toHaveProperty("productName");
    expect(result.issues.map((i) => i.code)).toContain("ambiguous-product");
  });

  it("keeps a product named inside the claim even when others appear elsewhere", () => {
    const result = extract("Product: Alpha Tea\nProduct: Beta Tea\nBeta Tea™ cures diabetes.");
    expect(result.claims[0]!.claim.productName).toBe("Beta Tea");
  });

  it("records a social handle as an inferred promoter only", () => {
    const item = only("@drhealthy this tea cures cancer");
    expect(item.fields.promoterName).toMatchObject({ value: "@drhealthy", certainty: "inferred", basis: "handle" });
    expect(item.claim).not.toHaveProperty("promoterName");
  });

  it("records known ingredients without a label as inferred", () => {
    const item = only("Turmeric and ginger cure arthritis.");
    expect(item.fields.ingredientNames.map((i) => [i.value, i.certainty])).toEqual([
      ["Turmeric", "inferred"],
      ["ginger", "inferred"],
    ]);
    expect(item.claim).not.toHaveProperty("ingredientNames");
  });
});

describe("contract conformance", () => {
  const corpus = [
    MOCK_OCR_TEXT,
    MOCK_STT_TEXT,
    "VitaSlim™ melts belly fat in 10 days. Recommended by Dr. Jane Roe. Ingredients: garcinia, green tea.",
    "Este té cura la diabetes en 7 días.",
    "このお茶は糖尿病を治します。",
    "Boosts your energy.",
  ];

  it("emits only contract keys with contract types", () => {
    const claims = corpus.flatMap((text) => extract(text).claims.map((c) => c.claim));
    expect(claims.length).toBeGreaterThan(5);
    for (const claim of claims) {
      for (const key of Object.keys(claim)) expect(CONTRACT_KEYS).toContain(key);
      expect(typeof claim.claimId).toBe("string");
      expect(claim.text.length).toBeGreaterThan(0);
      expect(typeof claim.language).toBe("string");
      expect(["image", "audio", "video", "screen", "text"]).toContain(claim.sourceType);
      for (const key of ["productName", "promoterName"] as const) {
        if (key in claim) expect(typeof claim[key]).toBe("string");
      }
      if ("ingredientNames" in claim) expect(claim.ingredientNames!.every((i) => typeof i === "string")).toBe(true);
      expect(JSON.parse(JSON.stringify(claim))).toEqual(claim);
    }
  });

  it("keeps every value a verbatim slice of the source", () => {
    for (const text of corpus) for (const item of extract(text).claims) expectVerbatim(item);
  });

  it("types the contract object as exactly CapturedClaim", () => {
    expectTypeOf<ExtractedClaim["claim"]>().toEqualTypeOf<CapturedClaim>();
  });
});
