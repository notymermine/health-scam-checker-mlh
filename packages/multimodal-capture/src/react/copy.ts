import type { FrameOutcome, FrameStats } from "../capture/frames.js";
import type { CaptureKind, CaptureState } from "../capture/session.js";
import type { OcrAdapter, SttAdapter, UncertaintyReason } from "../types.js";

const PROVIDERS: Record<string, string> = {
  "google-vision": "Google Cloud Vision",
  deepgram: "Deepgram",
  "remote-ocr": "your server",
  "remote-stt": "your server",
  "vlm:gemini": "Google Gemini",
  "vlm:openrouter": "OpenRouter",
  "vlm:groq": "Groq",
  "vlm:ollama": "Ollama",
};

/** Free tiers whose terms allow the provider to keep or review inputs. */
const FREE_TIER_IDS = new Set(["vlm:gemini", "vlm:openrouter", "vlm:groq"]);

const providerName = (id: string) => PROVIDERS[id] ?? id.replace(/^vlm:/, "");
const list = (names: string[]) =>
  names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}`;

/** Tells the user, before they consent, where their media will go. */
export function describeProcessing(adapters: readonly (OcrAdapter | SttAdapter)[]): string {
  const live = adapters.filter((a) => !a.mock);
  if (live.length === 0) {
    return "Demo mode: no recognition service is configured, so results are sample text rather than read from your media. Media stays in this tab.";
  }
  const remote = live.filter((a) => a.sendsMediaOffDevice);
  if (remote.length === 0) {
    return `Media is read by ${[...new Set(live.map((a) => providerName(a.id)))].join(" and ")} on this computer and isn't stored.`;
  }
  // A fallback chain ("vlm-chain:gemini,openrouter") names its providers in order.
  const ids = [
    ...new Set(
      remote.flatMap((a) =>
        a.id.startsWith("vlm-chain:") ? a.id.slice(10).split(",").map((p) => (PROVIDERS[`vlm:${p}`] ? `vlm:${p}` : p)) : [a.id],
      ),
    ),
  ];
  const [primary, ...backups] = ids.map(providerName);
  const parts = [
    `Media is sent to ${primary}${backups.length ? ` (or ${list(backups)} if it's unavailable)` : ""} for recognition. This app doesn't store it.`,
  ];
  const free = ids.filter((id) => FREE_TIER_IDS.has(id)).map(providerName);
  if (free.length) {
    parts.push(
      free.length === 1
        ? `${free[0]}'s free tier may keep or review what it receives, so use test screenshots.`
        : "Their free tiers may keep or review what they receive, so use test screenshots.",
    );
  }
  return parts.join(" ");
}

export const KIND_COPY: Record<CaptureKind, { title: string; consent: string; start: string; placeholder: string }> = {
  camera: {
    title: "Camera",
    consent: "I allow this page to use my camera to read product labels and packaging.",
    start: "Start camera",
    placeholder: "Camera is off",
  },
  screen: {
    title: "Screen",
    consent: "I allow this page to capture the screen, window or tab I choose, including its audio if I share it.",
    start: "Choose screen to share",
    placeholder: "Not sharing",
  },
};

export const REVOKED_NOTE =
  "Your browser may still remember the permission. To remove it completely, use the site settings next to the address bar.";

export function statusText(
  kind: CaptureKind,
  state: CaptureState,
  consented: boolean,
  stats: FrameStats,
  pending: number,
  lastFrame: FrameOutcome | null,
): string {
  const device = kind === "camera" ? "camera" : "screen";
  switch (state) {
    case "idle":
      return consented ? "Ready. Nothing is captured until you press start." : "Tick the box above to allow capture.";
    case "requesting":
      return kind === "screen" ? "Choose what to share in your browser's dialog." : "Allow camera access in your browser's prompt.";
    case "live": {
      const parts = [
        kind === "camera"
          ? "Camera on. Point it at the label and press Capture frame."
          : `Capturing: ${stats.accepted} frame(s) read, ${stats.duplicates} duplicate(s) skipped.`,
      ];
      if (lastFrame === "duplicate") parts.push("The last frame matched one already read, so it was skipped.");
      if (lastFrame === "blank") parts.push("The last frame was blank.");
      if (pending > 0) parts.push("Processing…");
      return parts.join(" ");
    }
    case "paused":
      return "Paused. Nothing is being captured or processed.";
    case "stopped":
      return pending > 0 ? `Stopped. Finishing what was already captured…` : `Stopped. The ${device} has been released.`;
    case "interrupted":
      return `The ${device} capture ended unexpectedly. Anything captured before that has been kept.`;
    case "revoked":
      return `Access revoked. The ${device} has been released and unprocessed media discarded.`;
    case "denied":
    case "failed":
      return "";
  }
}

export const REASON_TEXT: Record<UncertaintyReason, string> = {
  "weak-claim-signal": "Only vague health wording, so this may not be a claim.",
  "negated-or-disclaimer": "Reads like a denial or disclaimer.",
  "low-source-confidence": "Recognition confidence was low; check the wording.",
  "language-unsupported": "Claim detection doesn't cover this language: this is the full text.",
};
