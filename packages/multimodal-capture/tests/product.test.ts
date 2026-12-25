// @vitest-environment node
import { describe, expect, it } from "vitest";
import { validateUpload } from "../src/capture/upload.js";
import { detectDeclaredCategory } from "../src/extraction/category.js";
import { extractClaims } from "../src/extraction/extract.js";

describe("declared product category", () => {
  it.each([
    ["Supplement Facts\nServing Size 1 capsule", "Supplement Facts"],
    ["A natural DIETARY SUPPLEMENT for focus", "DIETARY SUPPLEMENT"],
    [
      "*These statements have not been evaluated by the U.S. Food & Drug Administration.",
      "These statements have not been evaluated by the U.S. Food & Drug Administration",
    ],
  ])("finds the verbatim declaration in %j", (text, declared) => {
    expect(detectDeclaredCategory(text)).toEqual({
      value: "dietary_supplement",
      certainty: "exact",
      text: declared,
      span: { start: text.indexOf(declared), end: text.indexOf(declared) + declared.length },
    });
  });

  it.each(["Take one supplement daily", "FDA approved formula", "Clinically proven to support joints"])(
    "infers nothing from %j",
    (text) => {
      expect(detectDeclaredCategory(text)).toBeUndefined();
    },
  );
});

describe("product evidence from extraction", () => {
  it("lists exact names before inferred ones and keeps the source's spelling", () => {
    const text = "Try Zentrava today. Product: OmegaMax\nOmegaMax cures arthritis.";
    const { product } = extractClaims(
      { text, provider: "test", mock: false, productHints: ["ZENTRAVA"] },
      "image",
    );
    expect(product?.names.map((n) => [n.value, n.certainty, n.basis])).toEqual([
      ["OmegaMax", "exact", "label"],
      ["Zentrava", "inferred", "model-suggested"],
    ]);
  });

  it("drops a model suggestion that isn't in the text, or only appears inside another word", () => {
    const { product } = extractClaims(
      { text: "Megazentravax cures gout.", provider: "test", mock: false, productHints: ["Zentrava", "BrainBoost"] },
      "image",
    );
    expect(product?.names).toEqual([]);
  });

  it("doesn't mistake 'This tea' for a product name, but keeps the name after 'Try our'", () => {
    const names = (text: string) => extractClaims({ text, provider: "test", mock: false }, "image").product?.names.map((n) => n.value);
    expect(names("This tea cures diabetes in 7 days.")).toEqual([]);
    expect(names("Try our Zentra Tea today. It cures gout.")).toEqual(["Zentra Tea"]);
  });

  it("is absent when there is no text", () => {
    expect(extractClaims({ text: " ", provider: "test", mock: false }, "image").product).toBeUndefined();
  });
});

describe("HEIC photos", () => {
  const heic = new Uint8Array([0, 0, 0, 0x18, ...new TextEncoder().encode("ftypheic"), 0, 0, 0, 0]);

  it.each([
    ["declared as image/heic", new Blob([heic], { type: "image/heic" })],
    ["with no declared type", new Blob([heic])],
  ])("are rejected with a conversion hint when %s, not mistaken for video", async (_label, file) => {
    await expect(validateUpload(file)).rejects.toMatchObject({
      code: "unsupported-format",
      message: expect.stringContaining("Convert the photo to JPEG or PNG"),
    });
  });
});
