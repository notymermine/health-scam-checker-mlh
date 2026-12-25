import type { CheckFinding, ClinicalSummary, ClinicalTakeaway } from "./types";

export function clinicalTakeaways(
  finding?: CheckFinding,
  summary: ClinicalSummary = {},
): {
  origin: "ai" | "records";
  points: [ClinicalTakeaway, ClinicalTakeaway, ClinicalTakeaway];
} {
  const ai = summary.takeaways;
  const ids = new Set(finding?.evidence.map((ref) => ref.sourceId) ?? []);
  if (
    ai?.origin === "ai" &&
    Array.isArray(ai.points) &&
    ai.points.length === 3 &&
    ai.points.every(
      (point) =>
        point &&
        typeof point.text === "string" &&
        point.text.trim().length > 0 &&
        point.text.length <= 180 &&
        point.text.trim().split(/\s+/).length <= 24 &&
        Array.isArray(point.sourceIds) &&
        point.sourceIds.length > 0 &&
        point.sourceIds.length <= 2 &&
        point.sourceIds.every((id) => ids.has(id)),
    ) &&
    new Set(ai.points.map((p) => p.text.trim().toLowerCase())).size === 3
  )
    return { origin: "ai", points: ai.points };
  const count = (n: unknown): n is number =>
    typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
  const first = !finding
    ? "The clinical evidence check has not run for this scan."
    : count(summary.studiesFound)
      ? `The search returned ${summary.studiesFound} study records. A record count does not measure study quality.`
      : "We could not confirm how many relevant studies were found.";
  const second = !finding
    ? "No conclusion about benefit or safety is available from this check."
    : finding.status === "concern"
      ? "The clinical check raised a concern about the claim. Read the sources to understand what it covers."
      : finding.status === "verified"
        ? "The check reported supporting evidence. Review which claim and group of people it covers."
        : count(summary.humanTrials)
          ? summary.humanTrials === 0
            ? "No human-trial records were identified in this search. Other studies may still exist."
            : `${summary.humanTrials} records were identified as human trials. This alone does not show whether the product works.`
          : "The available records do not establish that this product is effective or safe.";
  const third =
    summary.appraised === true
      ? "A study-quality appraisal was reported. Read its methods and limitations before drawing a conclusion."
      : "Study quality has not been appraised. Strong clinical support cannot be confirmed from search results alone.";
  return {
    origin: "records",
    points: [
      { text: first, sourceIds: [] },
      { text: second, sourceIds: [] },
      { text: third, sourceIds: [] },
    ],
  };
}
