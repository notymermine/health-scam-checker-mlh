// POST /api/scan: image → product research (or, without search keys, text reading) →
// three checks in parallel → VeriHealthScan.
import { randomUUID } from "node:crypto";
import { CaptureError, toCapturedClaims, validateUpload } from "../../../packages/multimodal-capture/dist/index.js";
import type { Capture } from "./capture.ts";
import { scanProblems } from "./contract.ts";
import type { CheckFinding, ClinicalSummary, ProductInput, RegulatoryFinding, ScanSource, VeriHealthScan } from "./types.ts";
import type { ClinicalInput } from "./engines/clinical.ts";
import type { Dossier } from "./research/index.ts";
import { LlmError } from "./research/llm.ts";
import { productFromDossier, summarize, withDrugContext, withRegulatoryMentions } from "./research/summary.ts";
import type { Reviewer } from "./review/index.ts";

/** The research agent, when configured: identifies the product and finds its facts online. */
export interface Research {
  run(imageDataUrl: string, signal: AbortSignal): Promise<Dossier>;
  /** Where the image and search terms go, shown before the first scan. */
  notice: string;
}

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

export interface Engines {
  regulatory(product: ProductInput | undefined, signal: AbortSignal): Promise<RegulatoryFinding>;
  complaints(product: ProductInput | undefined, signal: AbortSignal): Promise<CheckFinding>;
  clinical(input: ClinicalInput, signal: AbortSignal): Promise<{ finding: CheckFinding; summary: ClinicalSummary }>;
}

export type ScanOutcome =
  | { status: 200; body: VeriHealthScan; log: string }
  | { status: 400 | 413 | 415 | 429 | 499 | 500 | 502; body: { error: string; message?: string }; log: string };

/** Runs the three checks; one failing (or being cut off) never sinks the others or the scan. */
async function runChecks(engines: Engines, product: ProductInput | undefined, ingredients: string[], signal: AbortSignal) {
  const failed = (): CheckFinding => ({
    status: "insufficient_evidence",
    summary: "This check didn't complete, so nothing was concluded.",
    evidence: [],
    limitations: ["The check failed or was stopped; this says nothing about the product."],
  });
  const [regulatoryCheck, complaintsCheck, clinical] = await Promise.all([
    engines.regulatory(product, signal).catch((): RegulatoryFinding => failed()),
    engines.complaints(product, signal).catch(failed),
    engines
      .clinical({ ingredients, ...(product ? { productName: product.name } : {}) }, signal)
      .catch(() => ({ finding: failed(), summary: {} as ClinicalSummary })),
  ]);
  return { regulatoryCheck, complaintsCheck, clinicalEvidenceCheck: clinical.finding, clinicalSummary: clinical.summary };
}

export async function scanImage(
  image: Blob,
  source: ScanSource,
  deps: { capture: Capture; engines: Engines; research?: Research; reviewer?: Reviewer },
  signal: AbortSignal,
): Promise<ScanOutcome> {
  let mimeType: string;
  try {
    const checked = await validateUpload(image, { image: MAX_IMAGE_BYTES });
    if (checked.kind !== "image") return { status: 415, body: { error: "unsupported-image", message: "Send a screenshot or photo." }, log: "not an image" };
    mimeType = checked.mimeType;
  } catch (error) {
    if (!(error instanceof CaptureError)) throw error;
    const status = error.code === "file-too-large" ? 413 : error.code === "empty-file" ? 400 : 415;
    return { status, body: { error: error.code, message: error.message }, log: error.code };
  }
  if (deps.research) return researchScan(image, mimeType, source, { engines: deps.engines, research: deps.research, ...(deps.reviewer ? { reviewer: deps.reviewer } : {}) }, signal);

  const { capture, engines } = deps;
  const { result, fallbacks } = await capture.track(() =>
    capture.pipeline.processImage(image, { sourceType: source === "camera" ? "image" : "screen", signal }),
  );
  const issues = result.issues.map((i) => i.code);
  const ocr = result.claims[0]?.transcript.provider ?? (result.mock ? "mock-ocr" : capture.ocr.id);
  const trail = `ocr=${ocr}${fallbacks.length ? ` after ${fallbacks.join(",")} failed` : ""}`;
  if (signal.aborted) return { status: 499, body: { error: "cancelled" }, log: `cancelled ${trail}` };
  if (issues.includes("rate-limited")) return { status: 429, body: { error: "rate-limited" }, log: `rate-limited ${trail}` };
  if (issues.includes("ocr-failed")) return { status: 502, body: { error: "recognition-failed" }, log: `ocr-failed ${trail}` };

  // promoterName is dropped: the promoter check was removed, so names of people aren't kept.
  const capturedClaims = toCapturedClaims(result.claims, { includeUncertain: true }).map(({ promoterName: _, ...claim }) => claim);
  const first = result.product?.names[0];
  const product: ProductInput | undefined = first
    ? {
        name: first.value,
        certainty: first.certainty === "inferred" ? "inferred" : "exact",
        ...(result.product?.declaredCategory ? { declaredCategory: "dietary_supplement" as const } : {}),
      }
    : undefined;

  let scan: VeriHealthScan = {
    scanId: randomUUID(),
    createdAt: new Date().toISOString(),
    source,
    capturedClaims,
    claimStatus: Object.fromEntries(result.claims.map((c) => [c.claim.claimId, c.status])),
    ...(product ? { product } : {}),
    processing: { ocr, mock: result.mock, notice: capture.notice, issues, ...(fallbacks.length ? { fallbacks } : {}) },
  };

  // Sample text describes no real product, so real lookups on it would mislead.
  if (!result.mock) {
    const ingredients = [...new Set(capturedClaims.flatMap((c) => c.ingredientNames ?? []))];
    Object.assign(scan, await runChecks(engines, product, ingredients, signal));
  }
  if (signal.aborted) return { status: 499, body: { error: "cancelled" }, log: `cancelled ${trail}` };
  if (!result.mock && deps.reviewer) scan = await deps.reviewer.run(scan, { visibleText: result.claims.map((c) => c.transcript.text).join("\n") }, signal);

  const problems = scanProblems(scan);
  if (problems.length) return { status: 500, body: { error: "contract-violation" }, log: `contract violation: ${problems.join(", ")}` };
  const checks = [scan.regulatoryCheck, scan.complaintsCheck, scan.clinicalEvidenceCheck].map((f) => f?.status ?? "-").join("/");
  return { status: 200, body: scan, log: `${trail} claims=${capturedClaims.length} checks=${checks}` };
}

/**
 * The research path: the agent identifies the product and gathers its facts online; the
 * checks then search by the keys it confirmed (brand, firms, distinctive ingredients).
 */
async function researchScan(
  image: Blob,
  mimeType: string,
  source: ScanSource,
  deps: { engines: Engines; research: Research; reviewer?: Reviewer },
  signal: AbortSignal,
): Promise<ScanOutcome> {
  const dataUrl = `data:${mimeType};base64,${Buffer.from(await image.arrayBuffer()).toString("base64")}`;
  let dossier: Dossier;
  try {
    dossier = await deps.research.run(dataUrl, signal);
  } catch (error) {
    if (signal.aborted) return { status: 499, body: { error: "cancelled" }, log: "cancelled during research" };
    if (error instanceof LlmError && error.status === 429) return { status: 429, body: { error: "rate-limited" }, log: "research rate-limited" };
    return { status: 502, body: { error: "research-failed" }, log: `research failed: ${error instanceof Error ? error.name : "error"}` };
  }
  const product = productFromDossier(dossier);
  const research = summarize(dossier);
  let scan: VeriHealthScan = {
    scanId: randomUUID(),
    createdAt: new Date().toISOString(),
    source,
    // Health claims are no longer read off the image; the product is researched instead.
    capturedClaims: [],
    ...(product && research ? { product: { name: research.productName ?? product.name, certainty: product.certainty, ...(product.declaredCategory ? { declaredCategory: product.declaredCategory } : {}) } } : {}),
    ...(research ? { research } : {}),
    processing: {
      ocr: dossier.identification.provider,
      mock: false,
      notice: deps.research.notice,
      issues: product ? [] : ["product-not-identified"],
    },
  };
  const checks = await runChecks(deps.engines, product, dossier.keys.clinical.ingredients, signal);
  Object.assign(scan, {
    ...checks,
    complaintsCheck: withRegulatoryMentions(checks.complaintsCheck, dossier),
    clinicalEvidenceCheck: withDrugContext(checks.clinicalEvidenceCheck, dossier),
  });
  if (signal.aborted) return { status: 499, body: { error: "cancelled" }, log: "cancelled" };
  // The final review: checks the checks against the product, interprets and rewrites them.
  if (deps.reviewer) scan = await deps.reviewer.run(scan, { visibleText: dossier.identification.visibleText }, signal);
  if (signal.aborted) return { status: 499, body: { error: "cancelled" }, log: "cancelled" };

  const problems = scanProblems(scan);
  if (problems.length) return { status: 500, body: { error: "contract-violation" }, log: `contract violation: ${problems.join(", ")}` };
  const statuses = [scan.regulatoryCheck, scan.complaintsCheck, scan.clinicalEvidenceCheck].map((f) => f?.status ?? "-").join("/");
  const sources = research?.sources.length ?? 0;
  return {
    status: 200,
    body: scan,
    log: `review ${scan.review ? `${scan.review.origin}${scan.review.changes.length ? ` (${scan.review.changes.length} change)` : ""}${scan.review.rejected.length ? ` ${scan.review.rejected.length} rejected` : ""}` : "off"}; research ${dossier.stats.ms["total"] ?? 0} ms, ${dossier.stats.searches} searches, ${sources} sources, models=${dossier.stats.models.join(",")} checks=${statuses}`,
  };
}
