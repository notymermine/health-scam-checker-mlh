import type { AdapterCallOptions, SttAdapter, Transcript } from '@health-scam-checker/multimodal-capture';

export interface WhisperSttOptions {
  /** transformers.js env.localModelPath; same-origin so no third party sees
   *  even model fetches. Files are placed by scripts/setup-stt-assets.mjs. */
  localModelPath?: string;
  /** Model directory under localModelPath. */
  modelId?: string;
}

export const SAME_ORIGIN_WHISPER: Required<WhisperSttOptions> = {
  localModelPath: '/stt/',
  modelId: 'onnx-community/whisper-tiny.en',
};

/** Whisper expects 16 kHz mono Float32 samples. */
export const WHISPER_SAMPLE_RATE = 16000;

type Transcriber = (audio: Float32Array) => Promise<{ text: string }>;

/**
 * Loads whisper-tiny.en (quantized, ~42 MB) through transformers.js with
 * remote models disabled: every file is served same-origin from the app's own
 * static assets. Audio is decoded and transcribed locally in WASM; the audio
 * itself never leaves the device and recognize has no upload path. Only the
 * extracted text the user reviews is sent to the server.
 *
 * whisper-tiny is a small model: expect solid transcription of clear speech
 * and weaker results on noisy or overlapping audio. Low-confidence or empty
 * results surface as less text to check - never as invented text.
 */
export interface WhisperSttAdapter extends SttAdapter {
  /** Transcribe 16 kHz mono PCM directly; the same path transcribe() uses
   *  after browser audio decoding. Exposed for non-DOM runtimes and tests. */
  transcribeSamples(samples: Float32Array, signal?: AbortSignal): Promise<Transcript>;
}

export function createWhisperStt(options: WhisperSttOptions = SAME_ORIGIN_WHISPER): WhisperSttAdapter {
  const { localModelPath, modelId } = { ...SAME_ORIGIN_WHISPER, ...options };
  let transcriberPromise: Promise<Transcriber> | null = null;
  const getTranscriber = (): Promise<Transcriber> => {
    transcriberPromise ??= (async () => {
      const { pipeline, env } = await import('@huggingface/transformers');
      env.allowRemoteModels = false;
      env.allowLocalModels = true;
      env.localModelPath = localModelPath;
      // onnxruntime-web otherwise fetches its WASM runtime from the jsdelivr CDN.
      // The setup script copies the runtime files next to the model so every
      // byte of the transcription path is served same-origin.
      const ortWasm = env.backends.onnx.wasm;
      if (ortWasm) ortWasm.wasmPaths = localModelPath + 'ort/';
      const fn = await pipeline('automatic-speech-recognition', modelId, { dtype: 'q8' });
      return fn as unknown as Transcriber;
    })();
    return transcriberPromise;
  };

  async function transcribeSamples(samples: Float32Array, signal?: AbortSignal): Promise<Transcript> {
    signal?.throwIfAborted();
    const transcribe = await getTranscriber();
    signal?.throwIfAborted();
    const out = await transcribe(samples);
    signal?.throwIfAborted();
    return {
      text: out.text.trim(),
      language: 'en',
      provider: 'whisper-tiny.en (on-device STT)',
      mock: false,
    };
  }

  return {
    id: 'whisper-on-device',
    mock: false,
    sendsMediaOffDevice: false,
    transcribeSamples,
    async transcribe(media: Blob, callOptions?: AdapterCallOptions): Promise<Transcript> {
      const samples = await decodeToMono16k(media);
      return transcribeSamples(samples, callOptions?.signal);
    },
  };
}

/** Browser-side decode of a recorded/uploaded audio Blob to 16 kHz mono PCM. */
async function decodeToMono16k(media: Blob): Promise<Float32Array> {
  if (typeof AudioContext === 'undefined') {
    throw new Error('audio decoding needs a browser AudioContext');
  }
  const bytes = await media.arrayBuffer();
  const ctx = new AudioContext();
  try {
    const decoded = await ctx.decodeAudioData(bytes);
    const mono = new Float32Array(decoded.length);
    for (let ch = 0; ch < decoded.numberOfChannels; ch++) {
      const data = decoded.getChannelData(ch);
      for (let i = 0; i < mono.length; i++) mono[i] += data[i] / decoded.numberOfChannels;
    }
    return resampleLinear(mono, decoded.sampleRate, WHISPER_SAMPLE_RATE);
  } finally {
    void ctx.close?.();
  }
}

export function resampleLinear(input: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (fromRate === toRate) return input;
  const ratio = fromRate / toRate;
  const out = new Float32Array(Math.floor(input.length / ratio));
  for (let i = 0; i < out.length; i++) out[i] = input[Math.floor(i * ratio)];
  return out;
}
