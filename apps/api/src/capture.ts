// Agent 02's capture package (built dist), configured once from the environment:
// Google Vision if keyed, else the free vision-model chain (Gemini → OpenRouter → Groq), else mock.
import { AsyncLocalStorage } from "node:async_hooks";
import {
  createCapturePipeline,
  describeProcessing,
  resolveAdapters,
  type CapturePipeline,
  type OcrAdapter,
} from "../../../packages/multimodal-capture/dist/index.js";

/** Providers that failed during the current request, before one answered. */
const fallbacks = new AsyncLocalStorage<string[]>();

export interface Capture {
  pipeline: CapturePipeline;
  ocr: OcrAdapter;
  notice: string;
  warnings: string[];
  /** Runs `work` while recording which providers failed over. */
  track<T>(work: () => Promise<T>): Promise<{ result: T; fallbacks: string[] }>;
}

export function createCapture(env: Record<string, string | undefined>): Capture {
  const { ocr, stt, warnings } = resolveAdapters(env, {
    isBrowser: false,
    onFallback: (adapter) => fallbacks.getStore()?.push(adapter.id),
  });
  return {
    pipeline: createCapturePipeline({ ocr, stt }),
    ocr,
    notice: describeProcessing([ocr]),
    // Audio isn't part of VeriHealth, so speech-to-text warnings are noise here.
    warnings: warnings.filter((w) => !w.includes("STT")),
    async track(work) {
      const failed: string[] = [];
      const result = await fallbacks.run(failed, work);
      return { result, fallbacks: failed };
    },
  };
}
