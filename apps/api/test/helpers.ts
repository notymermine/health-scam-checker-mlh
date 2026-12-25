import { createCapturePipeline, createMockOcr, createMockStt, type OcrAdapter } from "../../../packages/multimodal-capture/dist/index.js";
import type { Capture } from "../src/capture.ts";
import type { Engines } from "../src/scan.ts";
import type { ProductInput } from "../src/types.ts";

export const AD_TEXT = [
  "neurovive.official · Sponsored",
  "NeuroVive Focus",
  '"NeuroVive cures memory loss in 14 days," says Dr. Alex Example.',
  "Ingredients: ginkgo biloba, turmeric.",
  "Supplement Facts",
].join("\n");

/** A PNG signature is all validateUpload needs to accept an image. */
export const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
export const png = () => new Blob([PNG], { type: "image/png" });

export function textOcr(text = AD_TEXT, products = ["NeuroVive Focus"]): OcrAdapter {
  return {
    id: "vlm:test",
    mock: false,
    sendsMediaOffDevice: true,
    recognize: async () => ({ text, provider: "vlm:test", mock: false, productHints: products }),
  };
}

export function captureWith(ocr: OcrAdapter = textOcr()): Capture {
  return {
    pipeline: createCapturePipeline({ ocr, stt: createMockStt() }),
    ocr,
    notice: "notice",
    warnings: [],
    async track(work) {
      return { result: await work(), fallbacks: [] };
    },
  };
}

export const mockCapture = () => captureWith(createMockOcr());

export function recordingEngines() {
  const calls: { regulatory: (ProductInput | undefined)[]; complaints: (ProductInput | undefined)[]; clinical: unknown[] } = {
    regulatory: [],
    complaints: [],
    clinical: [],
  };
  const engines: Engines = {
    regulatory: async (product) => {
      calls.regulatory.push(product);
      return { status: "not_applicable", summary: "Supplement.", evidence: [], limitations: [], details: { classification: "dietary_supplement" } };
    },
    complaints: async (product) => {
      calls.complaints.push(product);
      return { status: "not_verified", summary: "No recalls.", evidence: [], limitations: ["Absence of recalls is not proof of safety."] };
    },
    clinical: async (input) => {
      calls.clinical.push(input);
      return {
        finding: { status: "insufficient_evidence", summary: "PubMed: 2 records.", evidence: [], limitations: [] },
        summary: { studiesFound: 2, humanTrials: 1, appraised: false },
      };
    },
  };
  return { engines, calls };
}
