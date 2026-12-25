import { fireEvent, render, screen } from "@testing-library/react-native";
import { ReviewAlerts, ReviewSummary } from "../src/components/ReviewSummary";
import { reviewSections } from "../src/lib/review";
import { sampleScan } from "../src/lib/sample";
import type { ScanReview, VeriHealthScan } from "../src/lib/types";

const nih = { sourceId: "NIH on vitamin D", sourceUrl: "https://ods.od.nih.gov/factsheets/VitaminD-Consumer/", excerpt: "…", retrievedAt: "2026-11-08T00:00:00Z" };
const review: ScanReview = {
  origin: "ai",
  headline: "Jupi Debloat & Hydration is a dietary supplement made by Jupiter Nutrition.",
  context: "FDA does not approve supplements before they are sold.",
  keyPoints: [{ text: "No FDA recall names Jupi or Jupiter Nutrition.", sourceIds: ["product"] }],
  alerts: [{ text: "The brand lists 250 mcg (10,000 IU) of vitamin D per serving.", sourceIds: [nih.sourceId], sources: [nih] }],
  questions: ["Could this supplement interact with my medicines?"],
  checks: {
    regulatory: { reasonable: true, meaning: "No FDA approval is expected for a supplement." },
    complaints: { reasonable: false, problem: "The only recall was for another brand's eggs.", meaning: "Recalls are the main public record of problems." },
    clinical: { reasonable: true, meaning: "Few trials means unproven, not fake." },
  },
  setAside: [{ check: "complaints", reference: { sourceId: "openFDA recall F-1", retrievedAt: "2026-11-08T00:00:00Z" }, reason: "A recall of eggs." }],
  changes: [{ check: "regulatory", from: "not_verified", to: "not_applicable", why: "Supplements don't need FDA approval." }],
  original: { regulatory: { summary: "", limitations: [] }, complaints: { summary: "", limitations: [] }, clinical: { summary: "", limitations: [] } },
  rejected: [],
};
const scan = (r?: ScanReview): VeriHealthScan => ({ ...sampleScan("screenshot"), ...(r ? { review: r } : {}) });

it("shapes the review for reading, spelling out every change it made", () => {
  const r = reviewSections(scan(review))!;
  expect(r.adjustments).toEqual([
    "FDA Approval Status: changed from not verified to not applicable. Supplements don't need FDA approval.",
    "Manufacturer Complaints: set aside openFDA recall F-1. A recall of eggs.",
  ]);
  expect(r.checks[1]).toEqual({ name: "Manufacturer Complaints", meaning: "Recalls are the main public record of problems.", problem: "The only recall was for another brand's eggs." });
  expect(r.alerts[0]!.links).toEqual([{ label: "NIH on vitamin D", url: "https://ods.od.nih.gov/factsheets/VitaminD-Consumer/" }]);
  expect(reviewSections(scan())).toBeUndefined();
});

it("leads the full report with the plain-language review and links each alert to its source", async () => {
  const opened: string[] = [];
  await render(<ReviewSummary scan={scan(review)} onOpenLink={(url) => opened.push(url)} />);
  expect(screen.getByText("In plain words")).toBeTruthy();
  expect(screen.getByText(review.headline)).toBeTruthy();
  expect(screen.getByText("Reviewer's note: The only recall was for another brand's eggs.")).toBeTruthy();
  await fireEvent.press(screen.getByLabelText("Read NIH on vitamin D"));
  expect(opened).toEqual(["https://ods.od.nih.gov/factsheets/VitaminD-Consumer/"]);
  expect(screen.getByText(/Written by an AI model/)).toBeTruthy();
});

it("shows alerts on the dashboard only when there are some", async () => {
  await render(<ReviewAlerts scan={scan(review)} />);
  expect(screen.getByTestId("review-alerts")).toBeTruthy();
  await render(<ReviewAlerts scan={scan({ ...review, alerts: [] })} />);
  expect(screen.queryByTestId("review-alerts")).toBeNull();
  await render(<ReviewSummary scan={scan()} onOpenLink={() => undefined} />);
  expect(screen.queryByText("In plain words")).toBeNull();
});
