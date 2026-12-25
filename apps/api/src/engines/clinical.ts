// Clinical Trials Quality: Agent 01's medical module (root package, built to dist/medical).
// Retrieval only: without reviewer-curated extractions the module abstains, and no
// Garg appraisal is claimed.
import {
  assessClinicalEvidence,
  deduplicateStudies,
  retrieveClinicalTrials,
  retrievePubMed,
  type Study,
} from "../../../../dist/medical/index.js";
import type { CheckFinding, ClinicalSummary, EngineOptions } from "../types.ts";
import { abstain, reason } from "./common.ts";

export interface ClinicalInput {
  /** Exact ingredient names from the image; searched first. */
  ingredients: string[];
  productName?: string;
}

export interface ClinicalOptions extends EngineOptions {
  timeoutMs?: number;
}

const HUMAN_TRIALS = new Set(["rct", "cluster_rct", "prospective_controlled_trial"]);
const LABELS: Record<string, string> = {
  rct: "randomised trial",
  cluster_rct: "randomised trial",
  prospective_controlled_trial: "controlled trial",
  systematic_review: "review",
  meta_analysis: "review",
  narrative_review: "review",
  observational: "observational study",
  animal: "animal or lab study",
  in_vitro: "animal or lab study",
  case_report: "case report",
  unknown: "other record",
};

export function clinicalQuery(input: ClinicalInput): string | null {
  const ingredients = [...new Set(input.ingredients.map((i) => i.trim()).filter(Boolean))].slice(0, 5);
  if (ingredients.length) return ingredients.map((i) => `"${i.replaceAll('"', "")}"`).join(" OR ");
  const product = input.productName?.replace(/[™®©"“”]/gu, "").trim();
  return product ? `"${product}"` : null;
}

/**
 * The same search for PubMed, limited to papers about the ingredient: it is in the title, or it is
 * a major MeSH topic. `"acetaminophen"[tiab]` still returned liver-transplant papers that mention
 * it in passing; plants without a MeSH heading (Sceletium tortuosum) are still found by title.
 */
export function pubmedQuery(input: ClinicalInput): string | null {
  const ingredients = [...new Set(input.ingredients.map((i) => i.trim().replaceAll('"', "")).filter(Boolean))].slice(0, 5);
  return ingredients.length ? ingredients.map((i) => `"${i}"[ti] OR "${i}"[majr]`).join(" OR ") : null;
}

export async function checkClinical(
  input: ClinicalInput,
  options: ClinicalOptions,
): Promise<{ finding: CheckFinding; summary: ClinicalSummary }> {
  const query = clinicalQuery(input);
  if (!query) {
    return {
      finding: abstain("Nothing to search: no ingredient or product name was found in the image."),
      summary: {},
    };
  }
  if (options.mode === "off") {
    return {
      finding: abstain("The study search is switched off on this server.", ["Nothing was looked up; this says nothing about the claim."]),
      summary: {},
    };
  }
  const client = {
    timeoutMs: options.timeoutMs ?? 12_000,
    fetch: pacedForPubMed(options.fetch ?? fetch),
    ...(options.now ? { now: options.now } : {}),
  };
  try {
    // Sequential: PubMed allows about 3 requests a second without an API key. PubMed lists newest
    // first, so a common ingredient ("acetaminophen") would bring papers that merely mention it.
    const pubmed = pubmedQuery(input) ?? query;
    // Human studies only for the general list: "fish oil" also means aquaculture feed and bioinks.
    const general = await retrievePubMed(input.ingredients.length ? `(${pubmed}) AND humans[mh]` : pubmed, { ...client, limit: 15 });
    const trials = await retrievePubMed(
      `(${pubmed}) AND (randomized controlled trial[pt] OR controlled clinical trial[pt]) AND humans[mh]`,
      { ...client, limit: 10 },
    );
    const registry = await retrieveClinicalTrials(query, { ...client, limit: 10 });
    const literature = deduplicateStudies([...general.studies, ...trials.studies]);
    const humanTrials = literature.filter((s) => HUMAN_TRIALS.has(s.design)).length;
    const { finding } = assessClinicalEvidence(
      { intervention: query },
      [...literature, ...registry.studies],
      {},
      [...general.limitations, ...trials.limitations, ...registry.limitations],
    );
    const found = literature.length
      ? `PubMed: ${literature.length} record${literature.length === 1 ? "" : "s"} (${describeCounts(literature)}).`
      : "PubMed: no records.";
    const registered = `ClinicalTrials.gov: ${registry.studies.length} registered trial${registry.studies.length === 1 ? "" : "s"}.`;
    return {
      finding: {
        ...finding,
        summary: `${found} ${registered} No study has been appraised yet.`,
        // Every distinct limitation stays visible; per-study repeats are shown once.
        limitations: [
          ...new Set([
            `Searched PubMed and ClinicalTrials.gov for: ${query}.`,
            finding.summary,
            ...finding.limitations,
            "Garg appraisal: not performed (it needs reviewer input).",
          ]),
        ],
      },
      summary: { studiesFound: literature.length + registry.studies.length, humanTrials, appraised: false },
    };
  } catch (error) {
    return {
      finding: abstain("The study search didn't complete, so nothing was concluded.", [
        `Search failed (${reason(error)}); this does not mean no studies exist.`,
      ]),
      summary: {},
    };
  }
}

/**
 * NCBI allows about 3 requests a second without an API key, and a scan makes six
 * PubMed calls, so requests to eutils are spaced out. Other hosts pass straight through.
 */
const PUBMED_GAP_MS = 400;
let nextPubMedSlot = 0;
export function pacedForPubMed(fetchImpl: typeof fetch): typeof fetch {
  return (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.startsWith("https://eutils.ncbi.nlm.nih.gov/")) {
      const now = Date.now();
      const slot = Math.max(now, nextPubMedSlot);
      nextPubMedSlot = slot + PUBMED_GAP_MS;
      if (slot > now) await new Promise((resolve) => setTimeout(resolve, slot - now));
    }
    return fetchImpl(input, init);
  }) as typeof fetch;
}

const ORDER = ["randomised trial", "controlled trial", "review", "observational study", "animal or lab study", "case report", "other record"];

function describeCounts(studies: Study[]): string {
  const tally = new Map<string, number>();
  for (const study of studies) {
    const label = LABELS[study.design] ?? "other record";
    tally.set(label, (tally.get(label) ?? 0) + 1);
  }
  return ORDER.filter((label) => tally.has(label))
    .map((label) => `${tally.get(label)} ${tally.get(label) === 1 ? label : label.replace(/study$/, "studie")}${tally.get(label) === 1 ? "" : "s"}`)
    .join(", ");
}
