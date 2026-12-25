import type { ReviewCheckKey, VeriHealthScan } from "./types";

const NAMES: Record<ReviewCheckKey, string> = {
  regulatory: "FDA Approval Status",
  complaints: "Manufacturer Complaints",
  clinical: "Clinical Trials Quality",
};
const STATUS_WORDS: Record<string, string> = {
  verified: "verified",
  concern: "a concern",
  not_verified: "not verified",
  insufficient_evidence: "not enough evidence",
  not_applicable: "not applicable",
};

export interface ReviewSections {
  headline: string;
  context: string;
  alerts: { text: string; links: { label: string; url: string }[] }[];
  keyPoints: string[];
  checks: { name: string; meaning: string; problem?: string }[];
  questions: string[];
  /** Status changes and set-aside records, in words, so nothing changes silently. */
  adjustments: string[];
  origin: string;
}

/** The final review shaped for reading; undefined when the scan has none. */
export function reviewSections(scan: Pick<VeriHealthScan, "review">): ReviewSections | undefined {
  const r = scan.review;
  if (!r) return undefined;
  return {
    headline: r.headline,
    context: r.context,
    alerts: r.alerts.map((a) => ({
      text: a.text,
      links: (a.sources ?? []).filter((s) => s.sourceUrl && /^https:\/\//.test(s.sourceUrl)).map((s) => ({ label: s.sourceId, url: s.sourceUrl! })),
    })),
    keyPoints: r.keyPoints.map((p) => p.text),
    checks: (Object.keys(NAMES) as ReviewCheckKey[]).map((k) => ({
      name: NAMES[k],
      meaning: r.checks[k]?.meaning ?? "",
      ...(r.checks[k]?.reasonable === false && r.checks[k]?.problem ? { problem: r.checks[k]!.problem } : {}),
    })),
    questions: r.questions,
    adjustments: [
      ...r.changes.map((c) => `${NAMES[c.check]}: changed from ${STATUS_WORDS[c.from] ?? c.from} to ${STATUS_WORDS[c.to] ?? c.to}. ${c.why}`),
      ...r.setAside.map((x) => `${NAMES[x.check]}: set aside ${x.reference.sourceId}. ${x.reason}`),
    ],
    origin:
      r.origin === "ai"
        ? "Written by an AI model from the records above. Each sentence was checked: no verdicts, no personal advice, and only facts and numbers found in those records."
        : "AI review unavailable; shown as the checks reported it, with VeriHealth's fixed rules applied.",
  };
}
