import { sampleScan } from "./sample";
import type { ScanSource, VeriHealthScan } from "./types";

export type ScanErrorKind = "rate-limited" | "unsupported-image" | "too-large" | "offline" | "failed" | "cancelled";

export class ScanError extends Error {
  constructor(
    readonly kind: ScanErrorKind,
    message = SCAN_ERROR_TEXT[kind],
  ) {
    super(message);
    this.name = "ScanError";
  }
}

export const SCAN_ERROR_TEXT: Record<ScanErrorKind, string> = {
  "rate-limited": "The scanner is busy right now. Try again in a minute.",
  "unsupported-image": "This image type isn't supported. Try a screenshot or a JPEG photo.",
  "too-large": "This image is too large. Try a smaller screenshot or photo.",
  offline: "Couldn't reach VeriHealth. Check your connection and try again.",
  failed: "Something went wrong while checking this image. Try again.",
  cancelled: "Scan cancelled.",
};

export interface PreparedImage {
  uri: string;
  mimeType: "image/jpeg";
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface ScanClientOptions {
  /** `EXPO_PUBLIC_VERIHEALTH_API_URL`. Without it the client returns sample data. */
  baseUrl?: string;
  /** Shared demo token for the API gateway; not a provider key. */
  demoToken?: string;
  fetch?: FetchLike;
  sampleDelayMs?: number;
}

export interface ScanClient {
  readonly mode: "live" | "sample";
  scan(image: PreparedImage, source: ScanSource, signal?: AbortSignal): Promise<VeriHealthScan>;
}

export function createScanClient(options: ScanClientOptions = {}): ScanClient {
  const fetchImpl: FetchLike = options.fetch ?? ((input, init) => fetch(input, init));
  const baseUrl = options.baseUrl?.trim().replace(/\/+$/, "");

  if (!baseUrl) {
    return {
      mode: "sample",
      async scan(_image, source, signal) {
        await delay(options.sampleDelayMs ?? 1400, signal);
        return sampleScan(source);
      },
    };
  }

  return {
    mode: "live",
    async scan(image, source, signal) {
      let response: Response;
      try {
        const body = await (await fetchImpl(image.uri)).blob();
        response = await fetchImpl(`${baseUrl}/api/scan`, {
          method: "POST",
          headers: {
            "content-type": image.mimeType,
            "x-scan-source": source,
            ...(options.demoToken ? { authorization: `Bearer ${options.demoToken}` } : {}),
          },
          body,
          signal: signal ?? null,
        });
      } catch {
        if (signal?.aborted) throw new ScanError("cancelled");
        // In development the usual cause is the API not running.
        throw typeof __DEV__ !== "undefined" && __DEV__
          ? new ScanError("offline", `Couldn't reach the VeriHealth API at ${baseUrl}. Start it with \`npm run dev\` in apps/api.`)
          : new ScanError("offline");
      }
      if (!response.ok) throw new ScanError(errorKindFor(response.status));
      let data: unknown;
      try {
        data = await response.json();
      } catch {
        throw new ScanError("failed");
      }
      if (!isScan(data)) throw new ScanError("failed");
      return data;
    },
  };
}

function errorKindFor(status: number): ScanErrorKind {
  if (status === 429) return "rate-limited";
  if (status === 415 || status === 422) return "unsupported-image";
  if (status === 413) return "too-large";
  return "failed";
}

function isScan(value: unknown): value is VeriHealthScan {
  const scan = value as Partial<VeriHealthScan> | null;
  return Boolean(
    scan &&
      typeof scan.scanId === "string" &&
      Array.isArray(scan.capturedClaims) &&
      scan.processing &&
      typeof scan.processing.mock === "boolean" &&
      (scan.source === "screenshot" || scan.source === "camera"),
  );
}

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new ScanError("cancelled"));
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(new ScanError("cancelled"));
    });
  });
}

export const scanClient = createScanClient({
  baseUrl: process.env.EXPO_PUBLIC_VERIHEALTH_API_URL,
  demoToken: process.env.EXPO_PUBLIC_VERIHEALTH_DEMO_TOKEN,
});
