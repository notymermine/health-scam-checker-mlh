import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { Text } from "react-native";
import { Dashboard } from "../src/components/Dashboard";
import { ScanError, type ScanClient } from "../src/lib/api";
import { sampleScan } from "../src/lib/sample";
import type { VeriHealthScan } from "../src/lib/types";
import { ScanProvider, useScan } from "../src/state/ScanContext";

describe("Dashboard", () => {
  const renderDashboard = async (scan: VeriHealthScan = sampleScan("screenshot")) => {
    const onOpenCheck = jest.fn();
    const onOpenLink = jest.fn();
    await render(<Dashboard scan={scan} imageUri="file:///shot.jpg" onBack={jest.fn()} onOpenCheck={onOpenCheck} onOpenLink={onOpenLink} />);
    return { onOpenCheck, onOpenLink };
  };

  it("shows the import header, three check cards and Educate Yourself, with no promoter or EHR content", async () => {
    await renderDashboard();
    expect(screen.getByText("Screen Capture Analyzed")).toBeOnTheScreen();
    expect(screen.getByText("“Natural Wellness Supplement”")).toBeOnTheScreen();
    expect(screen.getByTestId("card-fda")).toBeOnTheScreen();
    expect(screen.getByTestId("card-complaints")).toBeOnTheScreen();
    expect(screen.getByTestId("card-clinical")).toBeOnTheScreen();
    expect(screen.getByText("Educate Yourself")).toBeOnTheScreen();
    expect(screen.queryByText(/promoter|credibility|EHR|patient|interaction timeline/i)).toBeNull();
  });

  it("labels sample data, and drops the label for real results", async () => {
    await renderDashboard();
    expect(screen.getByText(/Sample data/)).toBeOnTheScreen();
    await screen.unmount();
    const real = sampleScan("camera");
    await renderDashboard({ ...real, processing: { ...real.processing, mock: false } });
    expect(screen.queryByText(/Sample data/)).toBeNull();
    expect(screen.getByText("Photo Analyzed")).toBeOnTheScreen();
  });

  it("opens a card's details and the education links", async () => {
    const { onOpenCheck, onOpenLink } = await renderDashboard();
    await fireEvent.press(screen.getByTestId("card-clinical"));
    expect(onOpenCheck).toHaveBeenCalledWith("clinical");
    await fireEvent.press(screen.getByLabelText("Learn about clinical study bias & methodology"));
    expect(onOpenLink).toHaveBeenCalledWith("https://clinicaltrials.gov/study-basics/learn-about-studies");
  });

  it("shows a real read before the check engines are connected", async () => {
    const base = sampleScan("screenshot");
    await renderDashboard({
      ...base,
      capturedClaims: [{ ...base.capturedClaims[0]!, text: "Clinically proven to reverse memory\nloss in 14 days!" }],
      product: { name: "NeuroVive Focus", certainty: "inferred", declaredCategory: "dietary_supplement" },
      regulatoryCheck: undefined,
      complaintsCheck: undefined,
      clinicalEvidenceCheck: undefined,
      processing: { ocr: "vlm:gemini", mock: false, notice: "", issues: [] },
    });
    expect(screen.getByText("Read by Google Gemini · checks not connected yet")).toBeOnTheScreen();
    expect(screen.queryByText(/Sample data/)).toBeNull();
    expect(screen.getByText("Detected from the image, not confirmed")).toBeOnTheScreen();
    expect(screen.getByText(/“Clinically proven to reverse memory loss in 14 days!”/)).toBeOnTheScreen();
    expect(screen.getAllByText(/Not checked yet/)).toHaveLength(3);
  });

  it("says when no product or claim was found", async () => {
    await renderDashboard({ ...sampleScan("screenshot"), product: undefined, capturedClaims: [] });
    expect(screen.getByText("Product not identified")).toBeOnTheScreen();
    expect(screen.getByText("No health claim found in this image.")).toBeOnTheScreen();
  });
});

describe("scan state", () => {
  function Probe() {
    const { state, start, cancel, retry } = useScan();
    return (
      <>
        <Text testID="phase">{state.phase === "error" ? `error:${state.error.kind}` : state.phase}</Text>
        <Text onPress={() => start("file:///photo.heic", "camera")}>start</Text>
        <Text onPress={cancel}>cancel</Text>
        <Text onPress={retry}>retry</Text>
      </>
    );
  }

  const deferred = <T,>() => {
    let resolve!: (v: T) => void;
    let reject!: (e: unknown) => void;
    const promise = new Promise<T>((res, rej) => ((resolve = res), (reject = rej)));
    return { promise, resolve, reject };
  };

  it("prepares the image, scans it and shows the result", async () => {
    const prepare = jest.fn(async () => ({ uri: "file:///photo.jpg", mimeType: "image/jpeg" as const }));
    const client: ScanClient = { mode: "live", scan: jest.fn(async () => sampleScan("camera")) };
    await render(<ScanProvider client={client} prepare={prepare}><Probe /></ScanProvider>);
    await fireEvent.press(screen.getByText("start"));
    expect(prepare).toHaveBeenCalledWith("file:///photo.heic");
    expect(client.scan).toHaveBeenCalledWith({ uri: "file:///photo.jpg", mimeType: "image/jpeg" }, "camera", expect.any(AbortSignal));
    expect(screen.getByTestId("phase")).toHaveTextContent("done");
  });

  it("reports an image that can't be converted as unsupported", async () => {
    const client: ScanClient = { mode: "live", scan: jest.fn() };
    await render(<ScanProvider client={client} prepare={() => Promise.reject(new Error("decode"))}><Probe /></ScanProvider>);
    await fireEvent.press(screen.getByText("start"));
    expect(screen.getByTestId("phase")).toHaveTextContent("error:unsupported-image");
    expect(client.scan).not.toHaveBeenCalled();
  });

  it("shows a rate limit and can retry", async () => {
    const scan = jest.fn().mockRejectedValueOnce(new ScanError("rate-limited")).mockResolvedValueOnce(sampleScan("camera"));
    await render(
      <ScanProvider client={{ mode: "live", scan }} prepare={async (uri) => ({ uri, mimeType: "image/jpeg" })}>
        <Probe />
      </ScanProvider>,
    );
    await fireEvent.press(screen.getByText("start"));
    expect(screen.getByTestId("phase")).toHaveTextContent("error:rate-limited");
    await fireEvent.press(screen.getByText("retry"));
    expect(screen.getByTestId("phase")).toHaveTextContent("done");
  });

  it("ignores a result that arrives after the user cancelled", async () => {
    const pending = deferred<VeriHealthScan>();
    const scan = jest.fn((_image, _source, signal?: AbortSignal) => pending.promise.then((r) => (signal?.aborted ? Promise.reject(new ScanError("cancelled")) : r)));
    await render(
      <ScanProvider client={{ mode: "live", scan }} prepare={async (uri) => ({ uri, mimeType: "image/jpeg" })}>
        <Probe />
      </ScanProvider>,
    );
    await fireEvent.press(screen.getByText("start"));
    expect(screen.getByTestId("phase")).toHaveTextContent("scanning");
    await fireEvent.press(screen.getByText("cancel"));
    await act(async () => pending.resolve(sampleScan("camera")));
    expect(screen.getByTestId("phase")).toHaveTextContent("idle");
  });
});
