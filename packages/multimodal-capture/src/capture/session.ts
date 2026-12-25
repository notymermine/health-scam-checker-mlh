import { CaptureError, fromMediaError } from "../errors.js";

export type CaptureKind = "camera" | "screen";

export type CaptureState =
  | "idle"
  | "requesting"
  | "live"
  | "paused"
  | "stopped"
  | "interrupted"
  | "denied"
  | "failed"
  | "revoked";

export interface CaptureSnapshot {
  readonly kind: CaptureKind;
  readonly state: CaptureState;
  /** In-app consent. Required before the browser is ever asked for media. */
  readonly consented: boolean;
  readonly stream: MediaStream | null;
  readonly error: CaptureError | null;
}

export type MediaDevicesLike = Partial<Pick<MediaDevices, "getUserMedia" | "getDisplayMedia">>;

export interface CaptureSessionOptions {
  kind: CaptureKind;
  /** Defaults to `navigator.mediaDevices`. */
  mediaDevices?: MediaDevicesLike;
  constraints?: MediaStreamConstraints | DisplayMediaStreamOptions;
}

const DEFAULT_CONSTRAINTS: Record<CaptureKind, MediaStreamConstraints | DisplayMediaStreamOptions> = {
  // Least privilege: the camera is for reading labels and packaging, so no microphone.
  camera: { video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 } }, audio: false },
  // The browser's picker lets the user decide whether to share tab audio.
  screen: { video: true, audio: true },
};

const ACTIVE: ReadonlySet<CaptureState> = new Set(["requesting", "live", "paused"]);

export function isActiveState(state: CaptureState): boolean {
  return ACTIVE.has(state);
}

/**
 * Owns one camera or screen MediaStream and its lifecycle.
 *
 * Nothing is requested from the browser until `grantConsent()` and then
 * `start()` are called. `revoke()` releases every track and clears consent,
 * so the next capture needs a fresh grant.
 */
export class CaptureSession {
  readonly #devices: MediaDevicesLike | undefined;
  readonly #constraints: MediaStreamConstraints | DisplayMediaStreamOptions;
  readonly #listeners = new Set<() => void>();
  #snapshot: CaptureSnapshot;
  #attempt = 0;
  #detachTracks: (() => void) | null = null;

  constructor(options: CaptureSessionOptions) {
    this.#devices = options.mediaDevices;
    this.#constraints = options.constraints ?? DEFAULT_CONSTRAINTS[options.kind];
    this.#snapshot = { kind: options.kind, state: "idle", consented: false, stream: null, error: null };
  }

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  getSnapshot = (): CaptureSnapshot => this.#snapshot;

  grantConsent(): void {
    if (this.#snapshot.consented) return;
    const fromRevoked = this.#snapshot.state === "revoked";
    this.#set({ consented: true, ...(fromRevoked ? { state: "idle" as const, error: null } : {}) });
  }

  async start(): Promise<MediaStream> {
    const { consented, state } = this.#snapshot;
    if (!consented) throw new CaptureError("consent-required");
    if (isActiveState(state)) throw new CaptureError("invalid-state", "Capture is already active.");

    const attempt = ++this.#attempt;
    this.#set({ state: "requesting", error: null });

    let stream: MediaStream;
    try {
      stream = await this.#request();
    } catch (cause) {
      const error = fromMediaError(cause);
      if (attempt === this.#attempt) {
        this.#set({ state: error.code === "permission-denied" ? "denied" : "failed", error });
      }
      throw error;
    }

    if (attempt !== this.#attempt) {
      // stop() or revoke() ran while the browser prompt was open: never go live.
      stopTracks(stream);
      throw new CaptureError("aborted", "Capture was cancelled before it started.");
    }
    if (stream.getTracks().length === 0) {
      const error = new CaptureError("capture-failed", "The browser returned an empty stream.");
      this.#set({ state: "failed", error });
      throw error;
    }

    this.#watchTracks(stream);
    this.#set({ state: "live", stream, error: null });
    return stream;
  }

  pause(): void {
    if (this.#snapshot.state !== "live") return;
    setEnabled(this.#snapshot.stream, false);
    this.#set({ state: "paused" });
  }

  resume(): void {
    if (this.#snapshot.state !== "paused") return;
    setEnabled(this.#snapshot.stream, true);
    this.#set({ state: "live" });
  }

  /** Releases the stream but keeps consent, so the user can start again. */
  stop(): void {
    if (!isActiveState(this.#snapshot.state)) return;
    this.#attempt++;
    this.#release();
    this.#set({ state: "stopped", stream: null, error: null });
  }

  /** Releases the stream and withdraws consent. */
  revoke(): void {
    this.#attempt++;
    this.#release();
    this.#set({ state: "revoked", stream: null, error: null, consented: false });
  }

  async #request(): Promise<MediaStream> {
    const devices = this.#devices ?? globalThis.navigator?.mediaDevices;
    if (!devices) {
      throw new CaptureError(globalThis.isSecureContext === false ? "insecure-context" : "unsupported");
    }
    if (this.#snapshot.kind === "screen") {
      if (!devices.getDisplayMedia) throw new CaptureError("unsupported", "Screen capture isn't supported here.");
      return devices.getDisplayMedia(this.#constraints as DisplayMediaStreamOptions);
    }
    if (!devices.getUserMedia) throw new CaptureError("unsupported", "Camera capture isn't supported here.");
    return devices.getUserMedia(this.#constraints as MediaStreamConstraints);
  }

  #watchTracks(stream: MediaStream): void {
    const onEnded = () => {
      if (this.#snapshot.state !== "live" && this.#snapshot.state !== "paused") return;
      // Any ended track (device unplugged, "Stop sharing" clicked, OS revoked access)
      // stops the whole capture, so nothing keeps recording half-announced.
      this.#release();
      this.#set({ state: "interrupted", stream: null, error: new CaptureError("stream-ended") });
    };
    const tracks = stream.getTracks();
    for (const track of tracks) track.addEventListener("ended", onEnded);
    this.#detachTracks = () => {
      for (const track of tracks) track.removeEventListener("ended", onEnded);
    };
  }

  #release(): void {
    this.#detachTracks?.();
    this.#detachTracks = null;
    stopTracks(this.#snapshot.stream);
  }

  #set(patch: Partial<CaptureSnapshot>): void {
    this.#snapshot = { ...this.#snapshot, ...patch };
    for (const listener of [...this.#listeners]) listener();
  }
}

function stopTracks(stream: MediaStream | null): void {
  for (const track of stream?.getTracks() ?? []) track.stop();
}

function setEnabled(stream: MediaStream | null, enabled: boolean): void {
  for (const track of stream?.getTracks() ?? []) track.enabled = enabled;
}
