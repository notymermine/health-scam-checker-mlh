// FDA Approval Status: Agent 03's Python module via bridge/regulatory.py.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { isCheckFinding } from "../contract.ts";
import type { EngineOptions, ProductInput, RegulatoryFinding } from "../types.ts";
import { NO_PRODUCT, productCaveats, reason, searchableName } from "./common.ts";

const BRIDGE = fileURLToPath(new URL("../../bridge/regulatory.py", import.meta.url));

export interface RegulatoryOptions extends EngineOptions {
  python?: string;
  /** Default 15 s, per the brief. */
  timeoutMs?: number;
  bridge?: string;
}

function unknown(summary: string, limitations: string[]): RegulatoryFinding {
  return {
    status: "insufficient_evidence",
    summary,
    evidence: [],
    limitations,
    details: { jurisdiction: "US", classification: "unknown" },
  };
}

export async function checkRegulatory(product: ProductInput | undefined, options: RegulatoryOptions): Promise<RegulatoryFinding> {
  if (!product) return unknown(NO_PRODUCT, ["The FDA lookup needs a product name."]);
  const listing = product.fdaListing;
  // With the product's own listing, Agent 03 checks that exact record instead of every product
  // sharing the brand ("Tylenol" alone matches 100+ listings and can't be concluded).
  const query = listing
    ? { productName: searchableName(listing.brandName), manufacturer: listing.labeler, productNdc: listing.productNdc }
    : { productName: searchableName(product.name), ...(product.declaredCategory ? { declaredCategory: product.declaredCategory } : {}) };
  try {
    const finding = await runBridge({ query, mode: options.mode }, options);
    if (!isCheckFinding(finding)) throw new Error("the bridge returned an invalid finding");
    const result = finding as RegulatoryFinding;
    const notes = listing ? listingNotes(listing, result) : { lead: "", limitation: [] };
    return {
      ...result,
      summary: `${notes.lead}${result.summary}`,
      limitations: [...result.limitations, ...notes.limitation, ...productCaveats(product)],
    };
  } catch (error) {
    return unknown("The FDA product lookup didn't complete, so nothing was concluded.", [
      `Lookup failed (${reason(error)}); this says nothing about the product.`,
      ...productCaveats(product),
    ]);
  }
}

/** Plain words for what the listing means, and how far one checked record speaks for the rest. */
function listingNotes(listing: NonNullable<ProductInput["fdaListing"]>, result: RegulatoryFinding): { lead: string; limitation: string[] } {
  const monograph = /^OTC MONOGRAPH/i.test(listing.marketingCategory);
  const code = listing.applicationNumber ?? /\bM\d{3}\b/.exec(listing.marketingCategory)?.[0];
  const lead = monograph && result.details?.classification === "otc_monograph"
    ? `${listing.labeler} lists ${listing.brandName} with FDA as an over-the-counter drug sold under FDA's OTC monograph${code ? ` ${code}` : ""}. Monograph drugs don't need individual approval: FDA sets the ingredients, doses and label wording they must follow. `
    : "";
  const pack = listing.packCount ? ` in ${listing.packCount}-count packs` : "";
  const limitation = listing.matches > 1
    ? [`${listing.labeler} has ${listing.matches} FDA listings for ${listing.brandName}${pack}, all ${listing.marketingCategory}${listing.applicationNumber ? ` ${listing.applicationNumber}` : ""}. NDC ${listing.productNdc} was checked for them; an image can't tell which one this box is.`]
    : [`Checked FDA listing NDC ${listing.productNdc} (${listing.labeler}).`];
  return { lead, limitation };
}

function runBridge(request: unknown, options: RegulatoryOptions): Promise<unknown> {
  return new Promise((resolve, reject) => {
    // PYTHONDONTWRITEBYTECODE keeps __pycache__ out of Agent 03's folder.
    const child = spawn(options.python ?? process.env["VERIHEALTH_PYTHON"] ?? "python3", [options.bridge ?? BRIDGE], {
      stdio: ["pipe", "pipe", "pipe"],
      env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" },
    });
    let stdout = "";
    let stderr = "";
    const finish = (fn: () => void) => {
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", onAbort);
      fn();
    };
    const kill = (error: Error) => {
      child.kill("SIGKILL");
      finish(() => reject(error));
    };
    const onAbort = () => kill(Object.assign(new Error("cancelled"), { name: "AbortError" }));
    const timer = setTimeout(() => kill(Object.assign(new Error("timed out"), { name: "TimeoutError" })), options.timeoutMs ?? 15_000);
    options.signal?.addEventListener("abort", onAbort, { once: true });
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.on("error", (error) => finish(() => reject(error)));
    child.on("close", (code) => {
      if (code !== 0) {
        // Only the exception type, never the input (it contains the product name).
        const type = /(\w+Error)\b/.exec(stderr.split("\n").filter(Boolean).at(-1) ?? "")?.[1] ?? `exit ${code}`;
        return finish(() => reject(new Error(`bridge ${type}`)));
      }
      try {
        const parsed: unknown = JSON.parse(stdout);
        finish(() => resolve(parsed));
      } catch {
        finish(() => reject(new Error("bridge returned invalid JSON")));
      }
    });
    child.stdin.end(JSON.stringify(request));
  });
}
