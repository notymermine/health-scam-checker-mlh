import { fireEvent, render, screen } from "@testing-library/react-native";
import { EvidenceSource } from "../src/components/EvidenceSource";
import { KeyTakeaways } from "../src/components/KeyTakeaways";
import { sampleScan } from "../src/lib/sample";
import { clinicalTakeaways } from "../src/lib/clinicalTakeaways";
import { colors, toneColors } from "../src/theme";
import type { ClinicalSummary, CheckFinding } from "../src/lib/types";
const reference = {
  sourceId: "PMID:123",
  excerpt: "Original abstract with scientific methods and results.",
  retrievedAt: "2026-11-08",
  sourceUrl: "https://pubmed.ncbi.nlm.nih.gov/123/",
};
const finding: CheckFinding = {
  status: "insufficient_evidence",
  summary: "One study found.",
  evidence: [reference],
  limitations: ["Small study."],
};
it("hides original clinical text by default and exposes each expanded state", async () => {
  const open = jest.fn();
  await render(
    <EvidenceSource reference={reference} clinical onOpenLink={open} />,
  );
  expect(screen.queryByText(reference.excerpt)).toBeNull();
  expect(
    screen.getByRole("button", { name: "View Original Clinical Text" }).props
      .accessibilityState,
  ).toEqual({ expanded: false });
  await fireEvent.press(
    screen.getByRole("button", { name: "View Original Clinical Text" }),
  );
  expect(screen.getByText(reference.excerpt)).toHaveStyle({ fontSize: 18 });
  expect(
    screen.getByRole("button", { name: "Hide Original Clinical Text" }).props
      .accessibilityState,
  ).toEqual({ expanded: true });
  await fireEvent.press(
    screen.getByRole("button", { name: "Hide Original Clinical Text" }),
  );
  expect(screen.queryByText(reference.excerpt)).toBeNull();
  await fireEvent.press(
    screen.getByRole("link", { name: "Read source PMID:123" }),
  );
  expect(open).toHaveBeenCalledWith(reference.sourceUrl);
});
it("shows exactly three factual takeaways when no AI summary is available", async () => {
  await render(
    <KeyTakeaways
      finding={finding}
      summary={{ studiesFound: 1, humanTrials: 0, appraised: false }}
    />,
  );
  for (let i = 1; i <= 3; i++)
    expect(screen.getByTestId(`takeaway-${i}`)).toBeOnTheScreen();
  expect(screen.queryByTestId("takeaway-4")).toBeNull();
  expect(screen.getByText(/AI summary unavailable/)).toBeOnTheScreen();
  expect(screen.getByText(/Other studies may still exist/)).toBeOnTheScreen();
});
it("uses cited AI summaries and rejects unrecognized or missing source IDs", () => {
  const points = [
    { text: "The trial studied adults.", sourceIds: ["PMID:123"] },
    { text: "The result was uncertain.", sourceIds: ["PMID:123"] },
    { text: "The study was small.", sourceIds: ["PMID:123"] },
  ] as const;
  const takeaways = {
    origin: "ai" as const,
    points: points.map((p) => ({
      text: p.text,
      sourceIds: [...p.sourceIds],
    })) as NonNullable<ClinicalSummary["takeaways"]>["points"],
  };
  expect(clinicalTakeaways(finding, { takeaways }).origin).toBe("ai");
  const bad = structuredClone(takeaways);
  bad.points[0].sourceIds = ["invented"];
  expect(clinicalTakeaways(finding, { takeaways: bad }).origin).toBe("records");
});
function luminance(hex: string) {
  const values = hex
    .replace("#", "")
    .match(/../g)!
    .map((v) => parseInt(v, 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return values[0]! * 0.2126 + values[1]! * 0.7152 + values[2]! * 0.0722;
}
const contrast = (a: string, b: string) => {
  const x = luminance(a),
    y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
it("keeps reading text and every badge label above 7:1 contrast", () => {
  for (const foreground of [
    colors.text,
    colors.muted,
    colors.faint,
    colors.accent,
  ])
    for (const background of [colors.surface, colors.background, colors.pearl])
      expect(contrast(foreground, background)).toBeGreaterThanOrEqual(7);
  for (const tone of Object.values(toneColors))
    expect(contrast(tone.text, tone.tint)).toBeGreaterThanOrEqual(7);
});

it("labels the demonstration summaries as sample data", async () => {
  const scan = sampleScan("screenshot");
  await render(
    <KeyTakeaways
      finding={scan.clinicalEvidenceCheck}
      summary={scan.clinicalSummary}
      sample
    />,
  );
  expect(
    screen.getByText("Sample AI summary · Demonstration data only."),
  ).toBeOnTheScreen();
  expect(screen.getByTestId("takeaway-3")).toBeOnTheScreen();
  expect(screen.queryByText(/AI summary unavailable/)).toBeNull();
});
