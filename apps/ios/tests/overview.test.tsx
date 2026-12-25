import { render, screen } from "@testing-library/react-native";
import { TrustOverview } from "../src/components/TrustOverview";
import { EvidenceMetrics } from "../src/components/EvidenceMetrics";
import { sampleScan } from "../src/lib/sample";
it("does not invent a trust score or regulatory count for disconnected checks", async () => {
  const scan = sampleScan("screenshot");
  scan.regulatoryCheck = undefined;
  scan.complaintsCheck = undefined;
  scan.clinicalEvidenceCheck = undefined;
  scan.clinicalSummary = undefined;
  await render(
    <>
      <TrustOverview scan={scan} />
      <EvidenceMetrics scan={scan} />
    </>,
  );
  expect(screen.getByLabelText("Trust score unavailable")).toBeOnTheScreen();
  expect(screen.getByText("Not rated")).toBeOnTheScreen();
  expect(screen.getByText("Records not checked")).toBeOnTheScreen();
  expect(screen.getAllByText("Not assessed")).toHaveLength(2);
});
it("shows retrieved counts while keeping methodological appraisal distinct", async () => {
  const scan = sampleScan("screenshot");
  scan.clinicalSummary = { studiesFound: 12, humanTrials: 2, appraised: false };
  await render(<EvidenceMetrics scan={scan} />);
  expect(screen.getByText("12 studies found")).toBeOnTheScreen();
  expect(screen.getByText("2 human trials")).toBeOnTheScreen();
  expect(
    screen.getByText(/Methodology appraisal has not been completed/),
  ).toBeOnTheScreen();
});
