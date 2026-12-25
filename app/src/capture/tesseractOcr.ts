import { createWorker, OEM, type Worker } from 'tesseract.js';
import type { AdapterCallOptions, OcrAdapter, Transcript } from '@health-scam-checker/multimodal-capture';

export interface TesseractOcrPaths {
  /** Same-origin URL of the tesseract worker script (public/tesseract/worker.min.js). */
  workerPath?: string;
  /** Same-origin URL of the WASM core glue file; the .wasm sibling is fetched relative to it. */
  corePath?: string;
  /** Same-origin URL directory holding <lang>.traineddata.gz. */
  langPath?: string;
  /** True when the traineddata is served gzipped (the setup script copies the .gz). */
  gzip?: boolean;
}

/**
 * Every model asset is served same-origin from the app's own static files
 * (scripts/setup-tesseract-assets.mjs copies them out of node_modules into
 * public/tesseract/). This is what makes the privacy claim verifiable rather
 * than aspirational: tesseract.js v7's DEFAULTS fetch its worker, WASM core
 * and language data from cdn.jsdelivr.net; we override all three so no third
 * party sees even model fetches, and the image itself is only ever handed to
 * the local WASM worker - recognize() has no upload path. Nothing about the
 * captured image leaves the device; only the extracted text the user reviews
 * and confirms is sent to the server.
 */
export const SAME_ORIGIN_TESSERACT_PATHS: Required<TesseractOcrPaths> = {
  workerPath: '/tesseract/worker.min.js',
  corePath: '/tesseract/tesseract-core-lstm.wasm.js',
  langPath: '/tesseract/lang',
  gzip: true,
};

/**
 * Real on-device OCR adapter implementing the capture package's exported
 * OcrAdapter interface (the package itself is a vendored teammate module and
 * is not modified). mock is false and sendsMediaOffDevice is false: this
 * adapter genuinely reads the image, entirely in this browser/tab.
 *
 * Text extraction runs on the individual still image or sampled frame handed
 * to recognize(); it is not continuous real-time video analysis.
 */
export function createTesseractOcr(paths: TesseractOcrPaths = SAME_ORIGIN_TESSERACT_PATHS): OcrAdapter {
  // Lazily created on first use so constructing the pipeline never downloads
  // model files before the user actually captures something.
  let workerPromise: Promise<Worker> | null = null;
  const getWorker = () => {
    workerPromise ??= createWorker('eng', OEM.LSTM_ONLY, { ...paths, workerBlobURL: false });
    return workerPromise;
  };
  return {
    id: 'tesseract-on-device',
    mock: false,
    sendsMediaOffDevice: false,
    async recognize(image: Blob, options?: AdapterCallOptions): Promise<Transcript> {
      // tesseract.js has no AbortSignal for recognize(); we check before and
      // after so a cancelled capture never surfaces a stale transcript.
      options?.signal?.throwIfAborted();
      const worker = await getWorker();
      options?.signal?.throwIfAborted();
      const { data } = await worker.recognize(image);
      options?.signal?.throwIfAborted();
      const confidence = typeof data.confidence === 'number'
        ? Math.min(1, Math.max(0, data.confidence / 100))
        : undefined;
      return {
        text: data.text,
        language: 'en',
        confidence,
        provider: 'tesseract.js (on-device OCR)',
        mock: false,
      };
    },
  };
}
