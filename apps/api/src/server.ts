// VeriHealth API. Routes:
//   POST /api/scan          image bytes → VeriHealthScan (the iOS app)
//   GET  /api/health        which text reader and checks are active (no secrets)
//   POST /api/capture/ocr   image → transcript, for the capture package's web demo (`npm run dev` there)
// Images and text live in memory for one request; logs hold only codes and timings.
import { createServer, type IncomingMessage, type Server } from "node:http";
import { fileURLToPath } from "node:url";
import { createOcrHandler } from "../../../packages/multimodal-capture/dist/server.js";
import { createCapture, type Capture } from "./capture.ts";
import { checkClinical } from "./engines/clinical.ts";
import { checkComplaints } from "./engines/complaints.ts";
import { checkRegulatory } from "./engines/regulatory.ts";
import { summarizeClinicalTakeaways } from "./clinicalTakeaways.ts";
import { createRateLimiter } from "./rateLimit.ts";
import { researchProduct } from "./research/index.ts";
import { createReviewer, type Reviewer } from "./review/index.ts";
import { providersFromEnv } from "./research/llm.ts";
import { MAX_IMAGE_BYTES, scanImage, type Engines, type Research } from "./scan.ts";
import type { CheckFinding, ClinicalSummary, LookupMode } from "./types.ts";

export interface ApiConfig {
  token?: string;
  lookups: LookupMode;
  /** Scans per device per minute. */
  rateLimit: number;
  /** Whole-request budget, 60 s per the brief. */
  timeoutMs: number;
  log: (line: string) => void;
}

export function configFromEnv(env: Record<string, string | undefined>): ApiConfig {
  const token = env["VERIHEALTH_DEMO_TOKEN"]?.trim();
  return {
    ...(token ? { token } : {}),
    lookups: env["VERIHEALTH_LOOKUPS"] === "off" ? "off" : "live",
    rateLimit: Number(env["VERIHEALTH_RATE_LIMIT"] ?? 10) || 10,
    timeoutMs: 60_000,
    log: (line) => console.log(`[api] ${line}`),
  };
}

export function liveEngines(mode: LookupMode): Engines {
  return {
    regulatory: (product, signal) => checkRegulatory(product, { mode, signal }),
    complaints: (product, signal) => checkComplaints(product, { mode, signal }),
    clinical: (input, signal) => checkClinical(input, { mode, signal }),
  };
}

export type ClinicalSummarizer = (finding: CheckFinding, summary: ClinicalSummary, signal: AbortSignal) => Promise<ClinicalSummary["takeaways"]>;
export function liveClinicalSummarizer(env: Record<string, string | undefined>, mode: LookupMode): ClinicalSummarizer | undefined {
  const providers = providersFromEnv(env).text;
  return mode === "live" && providers.length ? (finding, summary, signal) => summarizeClinicalTakeaways(finding, summary, providers, { signal }) : undefined;
}

/**
 * The product research agent, when its keys are present and lookups are on: Gemini identifies
 * the product, Exa searches the web, and Groq (or Gemini) reads the pages found.
 */
export function liveResearch(env: Record<string, string | undefined>, mode: LookupMode): Research | undefined {
  const exaKey = env["EXA_API_KEY"]?.trim();
  const providers = providersFromEnv(env);
  if (mode === "off" || !exaKey || providers.vision.length === 0 || providers.text.length === 0) return undefined;
  return {
    notice:
      "Your image is sent to Google Gemini to identify the product. Its name is then searched on the web, the brand's own page is read, and the pages found are read by an AI model. Free tiers may keep or review what they receive, so use test screenshots.",
    run: (imageDataUrl, signal) => {
      const firecrawlKey = env["FIRECRAWL_API_KEY"]?.trim();
      return researchProduct(imageDataUrl, { exaKey, providers, signal, ...(firecrawlKey ? { firecrawlKey } : {}) });
    },
  };
}

/** The final review layer: needs a text model; without one, the scan keeps the engines' wording. */
export function liveReviewer(env: Record<string, string | undefined>, mode: LookupMode): Reviewer | undefined {
  const providers = providersFromEnv(env).text;
  return mode === "live" && providers.length ? createReviewer(providers) : undefined;
}

export function createApi({ capture, engines, research, reviewer, summarizeClinical, config }: { capture: Capture; engines: Engines; research?: Research; reviewer?: Reviewer; summarizeClinical?: ClinicalSummarizer; config: ApiConfig }): Server {
  const limiter = createRateLimiter({ limit: config.rateLimit, windowMs: 60_000 });
  const ocrHandler = createOcrHandler(capture.ocr, { maxBytes: MAX_IMAGE_BYTES });

  return createServer(async (req, res) => {
    const started = Date.now();
    const path = new URL(req.url ?? "/", "http://localhost").pathname;
    const send = (status: number, body: unknown, note = "", headers: Record<string, string> = {}) => {
      if (res.headersSent || res.destroyed) return;
      res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store", ...cors(req), ...headers });
      res.end(JSON.stringify(body));
      config.log(`${req.method} ${path} → ${status} in ${Date.now() - started} ms${note ? ` ${note}` : ""}`);
    };

    try {
      if (req.method === "OPTIONS") {
        res.writeHead(204, cors(req));
        return void res.end();
      }
      if (path === "/api/health" && req.method === "GET") {
        return send(200, {
          ok: true,
          ocr: capture.ocr.id,
          mock: capture.ocr.mock,
          // With research on, the image goes to the research models, so that's what to disclose.
          notice: research?.notice ?? capture.notice,
          checks: { regulatory: config.lookups, complaints: config.lookups, clinical: config.lookups },
          research: research ? "on" : "off",
          tokenRequired: Boolean(config.token),
        });
      }
      if (path !== "/api/scan" && path !== "/api/capture/ocr") return send(404, { error: "not-found" });
      if (req.method !== "POST") return send(405, { error: "method-not-allowed" }, "", { allow: "POST" });
      if (config.token && req.headers.authorization !== `Bearer ${config.token}`) return send(401, { error: "unauthorized" });

      const device = String(req.headers["x-device-id"] ?? req.socket.remoteAddress ?? "unknown").slice(0, 100);
      const wait = limiter.check(device);
      if (wait > 0) return send(429, { error: "too-many-requests" }, "rate limit", { "retry-after": String(wait) });
      if (Number(req.headers["content-length"] ?? 0) > MAX_IMAGE_BYTES) return send(413, { error: "too-large" });

      let body: Buffer;
      try {
        body = await readBody(req, MAX_IMAGE_BYTES);
      } catch {
        return send(413, { error: "too-large" });
      }
      const type = String(req.headers["content-type"] ?? "").split(";")[0]!.trim().toLowerCase();

      if (path === "/api/capture/ocr") {
        const response = await ocrHandler(new Request("http://localhost/api/capture/ocr", { method: "POST", headers: { "content-type": type }, body }));
        return send(response.status, await response.json());
      }

      // Stop work nobody is waiting for: client gone, or past the time budget.
      const abort = new AbortController();
      const timer = setTimeout(() => abort.abort(), config.timeoutMs);
      res.on("close", () => {
        if (!res.writableEnded) abort.abort();
      });
      const source = req.headers["x-scan-source"] === "camera" ? "camera" : "screenshot";
      try {
        const outcome = await scanImage(new Blob([body], { type }), source, { capture, engines, ...(research ? { research } : {}), ...(reviewer ? { reviewer } : {}) }, abort.signal);
        if (outcome.status === 499 && Date.now() - started >= config.timeoutMs) {
          return send(504, { error: "timeout", message: "The scan took longer than 60 seconds." }, outcome.log);
        }
        // Summarize the published finding, after the final review has finished rewriting it.
        if (outcome.status === 200 && summarizeClinical && !outcome.body.processing.mock && outcome.body.clinicalEvidenceCheck && !abort.signal.aborted) {
          const summary = outcome.body.clinicalSummary ?? {};
          const takeaways = await summarizeClinical(outcome.body.clinicalEvidenceCheck, summary, abort.signal).catch(() => undefined);
          if (takeaways && !abort.signal.aborted) outcome.body.clinicalSummary = { ...summary, takeaways };
        }
        const headers: Record<string, string> = outcome.status === 429 ? { "retry-after": "60" } : {};
        return send(outcome.status, outcome.body, outcome.log, headers);
      } finally {
        clearTimeout(timer);
      }
    } catch (error) {
      // Error text can quote inputs, so only its type is logged.
      send(500, { error: "internal" }, error instanceof Error ? error.name : "error");
    }
  });
}

function cors(req: IncomingMessage): Record<string, string> {
  const origin = req.headers.origin;
  // Web previews (Expo web, the capture demo) run on other localhost ports; native apps send no Origin.
  if (!origin || !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return {};
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "content-type, x-scan-source, x-device-id, authorization",
    vary: "origin",
  };
}

function readBody(req: IncomingMessage, limit: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error("too large"));
        req.destroy();
      } else chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const env = process.env;
  const config = configFromEnv(env);
  const capture = createCapture(env);
  for (const warning of capture.warnings) config.log(warning);
  const port = Number(env["VERIHEALTH_API_PORT"] ?? 8787);
  const host = env["VERIHEALTH_API_HOST"] ?? "127.0.0.1";
  const research = liveResearch(env, config.lookups);
  const reviewer = liveReviewer(env, config.lookups);
  const summarizeClinical = liveClinicalSummarizer(env, config.lookups);
  createApi({ capture, engines: liveEngines(config.lookups), ...(research ? { research } : {}), ...(reviewer ? { reviewer } : {}), ...(summarizeClinical ? { summarizeClinical } : {}), config }).listen(port, host, () => {
    config.log(`listening on http://${host}:${port}`);
    config.log(`text reader: ${capture.ocr.id}${capture.ocr.mock ? " (sample text: no OCR keys found)" : ""}`);
    config.log(`checks: FDA status, recalls and clinical studies with ${config.lookups} lookups${config.token ? "; token required" : ""}`);
    config.log(reviewer ? "final review: on (Groq/Gemini checks, interprets and rewrites the three checks)" : "final review: rules only (no Groq or Gemini keys)");
    config.log(research ? "product research: on (Gemini identifies, Exa searches, Groq/Gemini reads)" : "product research: off (needs EXA_API_KEY and Gemini/Groq keys); reading text off the image instead");
  });
}
