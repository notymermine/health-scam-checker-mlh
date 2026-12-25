import type { AdapterCallOptions, OcrAdapter, SttAdapter, Transcript } from "../types.js";

/**
 * Hardcoded sample text returned when no OCR/STT credentials are configured.
 * Every transcript is flagged `mock: true` so it can't pass for real output.
 * The product and person are fictional.
 */
export const MOCK_OCR_TEXT =
  '"ExampleSlim Tea cures type 2 diabetes in just 7 days," says Dr. Jordan Example.\n' +
  "Ingredients: green tea extract, turmeric, cinnamon.";

export const MOCK_STT_TEXT =
  "Hi everyone, Dr. Jordan Example here. ExampleSlim Tea lowers your blood sugar naturally, " +
  "with no side effects. It also boosts your energy.";

function mockTranscript(text: string, provider: string): Transcript {
  return { text, language: "en", languageConfidence: 1, confidence: 1, provider, mock: true };
}

async function settle(options?: AdapterCallOptions): Promise<void> {
  options?.signal?.throwIfAborted();
  await Promise.resolve();
  options?.signal?.throwIfAborted();
}

export function createMockOcr(text = MOCK_OCR_TEXT): OcrAdapter {
  return {
    id: "mock-ocr",
    mock: true,
    sendsMediaOffDevice: false,
    async recognize(_image, options) {
      await settle(options);
      return mockTranscript(text, "mock-ocr");
    },
  };
}

export function createMockStt(text = MOCK_STT_TEXT): SttAdapter {
  return {
    id: "mock-stt",
    mock: true,
    sendsMediaOffDevice: false,
    async transcribe(_media, options) {
      await settle(options);
      return mockTranscript(text, "mock-stt");
    },
  };
}
