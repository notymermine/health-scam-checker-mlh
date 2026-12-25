export interface AudioRecorder {
  start(): void;
  pause(): void;
  resume(): void;
  /** Stops recording and resolves once every recorded segment has been handed off. */
  finish(): Promise<void>;
  /** Stops recording and drops buffered audio without handing it off. */
  discard(): void;
}

type RecorderConstructor = new (stream: MediaStream, options?: MediaRecorderOptions) => MediaRecorder;

export interface AudioRecorderOptions {
  onSegment: (audio: Blob) => Promise<void>;
  /** Long captures are split so a single upload stays bounded (default 5 min). */
  maxSegmentMs?: number;
  Recorder?: RecorderConstructor;
  createStream?: (tracks: MediaStreamTrack[]) => MediaStream;
  onError?: (error: unknown) => void;
}

const PREFERRED_TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];

/**
 * Records the audio tracks of a live stream into self-contained segments
 * (each blob is a complete file an STT provider can decode). Audio is held
 * in memory only. Returns null when the stream has no audio.
 */
export function createAudioSegmentRecorder(stream: MediaStream, options: AudioRecorderOptions): AudioRecorder | null {
  const tracks = stream.getAudioTracks();
  const Recorder = options.Recorder ?? (globalThis.MediaRecorder as RecorderConstructor | undefined);
  if (tracks.length === 0 || !Recorder) return null;

  const audioStream = (options.createStream ?? ((t) => new MediaStream(t)))(tracks);
  const isTypeSupported = (Recorder as unknown as { isTypeSupported?: (t: string) => boolean }).isTypeSupported;
  const mimeType = PREFERRED_TYPES.find((t) => isTypeSupported?.(t));
  const maxSegmentMs = options.maxSegmentMs ?? 5 * 60_000;

  let recorder: MediaRecorder | null = null;
  let discarded = false;
  let rollover: ReturnType<typeof setInterval> | null = null;
  const handoffs: Promise<void>[] = [];

  const begin = () => {
    let next: MediaRecorder;
    try {
      next = new Recorder(audioStream, mimeType ? { mimeType } : undefined);
    } catch (error) {
      options.onError?.(error);
      return;
    }
    const chunks: Blob[] = [];
    let release!: () => void;
    handoffs.push(new Promise<void>((resolve) => (release = resolve)));
    next.ondataavailable = (event) => {
      if (event.data?.size) chunks.push(event.data);
    };
    next.onstop = () => {
      const audio = chunks.length ? new Blob(chunks, { type: next.mimeType || mimeType || "audio/webm" }) : null;
      chunks.length = 0;
      if (discarded || !audio) return release();
      options
        .onSegment(audio)
        .catch((error: unknown) => options.onError?.(error))
        .finally(release);
    };
    try {
      next.start();
      recorder = next;
    } catch (error) {
      // The tracks may have ended between segments.
      options.onError?.(error);
      release();
    }
  };

  const stopCurrent = () => {
    if (recorder && recorder.state !== "inactive") recorder.stop();
  };

  const clearRollover = () => {
    if (rollover !== null) clearInterval(rollover);
    rollover = null;
  };

  return {
    start() {
      if (recorder) return;
      begin();
      rollover = setInterval(() => {
        if (recorder?.state !== "recording") return;
        stopCurrent();
        begin();
      }, maxSegmentMs);
    },
    pause() {
      if (recorder?.state === "recording") recorder.pause();
    },
    resume() {
      if (recorder?.state === "paused") recorder.resume();
    },
    async finish() {
      clearRollover();
      stopCurrent();
      await Promise.all(handoffs);
    },
    discard() {
      discarded = true;
      clearRollover();
      stopCurrent();
    },
  };
}
