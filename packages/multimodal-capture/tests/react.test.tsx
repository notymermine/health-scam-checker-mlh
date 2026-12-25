import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { StrictMode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMockOcr, createMockStt } from "../src/adapters/mock.js";
import type { CapturedClaim } from "../src/contract.js";
import { createCapturePipeline } from "../src/pipeline.js";
import { MultimodalCapture } from "../src/react/MultimodalCapture.js";
import type { OcrAdapter } from "../src/types.js";
import { devicesRejecting, devicesReturning, fakeFrameSource, fakeStream, texturedFingerprint } from "./helpers/fake-media.js";

afterEach(cleanup);

const JPEG = () => new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4])], "label.jpg", { type: "image/jpeg" });
const GIF = () => new File([new TextEncoder().encode("GIF89a....")], "ad.gif", { type: "image/gif" });

function setup({ devices = devicesReturning(fakeStream({ video: 1, audio: 1 })), ocr = createMockOcr() } = {}) {
  const recognize = vi.spyOn(ocr, "recognize");
  const pipeline = createCapturePipeline({ ocr, stt: createMockStt() });
  const source = fakeFrameSource([texturedFingerprint(1), texturedFingerprint(2)]);
  const onClaims = vi.fn<(claims: CapturedClaim[]) => void>();
  // applyAccept: false lets a test pick a file the picker's filter would hide (as drag-and-drop can).
  const user = userEvent.setup({ applyAccept: false });
  render(
    <StrictMode>
      <MultimodalCapture
        pipeline={pipeline}
        onClaims={onClaims}
        live={{ mediaDevices: devices.devices, createFrameSource: () => source, createAudioRecorder: () => null }}
      />
    </StrictMode>,
  );
  return { user, devices, recognize, source, onClaims };
}

const tab = (name: string) => screen.getByRole("tab", { name });
const consent = () => screen.getByRole("checkbox", { name: /I allow this page/ });

describe("MultimodalCapture: permissions and controls", () => {
  it("doesn't touch the camera or screen on mount or when a tab is opened", async () => {
    const { user, devices } = setup();
    await user.click(tab("Camera"));
    await user.click(tab("Screen"));
    expect(devices.getUserMedia).not.toHaveBeenCalled();
    expect(devices.getDisplayMedia).not.toHaveBeenCalled();
  });

  it("keeps Start disabled until the user ticks the consent box", async () => {
    const { user, devices } = setup();
    await user.click(tab("Camera"));
    const start = screen.getByRole("button", { name: "Start camera" });
    expect(start).toBeDisabled();

    await user.click(consent());
    await user.click(start);
    expect(devices.getUserMedia).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole("button", { name: "Stop" })).toBeEnabled();
  });

  it("explains a denied permission", async () => {
    const { user } = setup({ devices: devicesRejecting("NotAllowedError") });
    await user.click(tab("Screen"));
    await user.click(consent());
    await user.click(screen.getByRole("button", { name: "Choose screen to share" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/Permission was denied/);
    expect(screen.getByRole("button", { name: "Choose screen to share" })).toBeEnabled();
  });

  it("pauses, resumes, and revokes, releasing the stream and clearing consent", async () => {
    const stream = fakeStream({ video: 1, audio: 1 });
    const { user } = setup({ devices: devicesReturning(stream) });
    await user.click(tab("Screen"));
    await user.click(consent());
    await user.click(screen.getByRole("button", { name: "Choose screen to share" }));

    await user.click(await screen.findByRole("button", { name: "Pause" }));
    expect(screen.getByText("Paused", { selector: ".mc-badge" })).toBeInTheDocument();
    expect(stream.fakeTracks.every((t) => !t.enabled)).toBe(true);
    await user.click(screen.getByRole("button", { name: "Resume" }));
    expect(stream.fakeTracks.every((t) => t.enabled)).toBe(true);

    await user.click(screen.getByRole("button", { name: "Revoke access" }));
    expect(stream.fakeTracks.every((t) => t.readyState === "ended")).toBe(true);
    expect(consent()).not.toBeChecked();
    expect(screen.getByRole("status")).toHaveTextContent(/Access revoked/);
  });

  it("tells the user when sharing ends unexpectedly", async () => {
    const stream = fakeStream({ video: 1, audio: 0 });
    const { user } = setup({ devices: devicesReturning(stream) });
    await user.click(tab("Screen"));
    await user.click(consent());
    await user.click(screen.getByRole("button", { name: "Choose screen to share" }));
    await screen.findByRole("button", { name: "Stop" });

    act(() => stream.fakeTracks[0]!.endUnexpectedly());

    expect(screen.getByRole("alert")).toHaveTextContent(/ended unexpectedly/);
    expect(screen.getByRole("button", { name: "Choose screen to share" })).toBeEnabled();
  });

  it("releases the camera when the user switches to another source", async () => {
    const stream = fakeStream();
    const { user } = setup({ devices: devicesReturning(stream) });
    await user.click(tab("Camera"));
    await user.click(consent());
    await user.click(screen.getByRole("button", { name: "Start camera" }));
    await screen.findByRole("button", { name: "Stop" });

    await user.click(tab("Upload"));
    expect(stream.fakeTracks[0]!.readyState).toBe("ended");
  });

  it("skips a camera frame identical to the last one", async () => {
    const same = texturedFingerprint(4);
    const devices = devicesReturning(fakeStream());
    const ocr = createMockOcr();
    const recognize = vi.spyOn(ocr, "recognize");
    const user = userEvent.setup();
    render(
      <MultimodalCapture
        pipeline={createCapturePipeline({ ocr, stt: createMockStt() })}
        live={{ mediaDevices: devices.devices, createFrameSource: () => fakeFrameSource([same]) }}
        sources={["camera"]}
      />,
    );
    await user.click(consent());
    await user.click(screen.getByRole("button", { name: "Start camera" }));
    await user.click(await screen.findByRole("button", { name: "Capture frame" }));
    await screen.findByText(/ExampleSlim Tea cures/);
    await user.click(screen.getByRole("button", { name: "Capture frame" }));

    expect(await screen.findByRole("status")).toHaveTextContent(/matched one already read/);
    expect(recognize).toHaveBeenCalledTimes(1);
  });
});

describe("MultimodalCapture: uploads and review", () => {
  it("rejects an unsupported file without processing it", async () => {
    const { user, recognize } = setup();
    await user.upload(screen.getByLabelText(/Upload an image/), GIF());
    expect(await screen.findByRole("alert")).toHaveTextContent(/image\/gif/);
    expect(recognize).not.toHaveBeenCalled();
  });

  it("shows the demo-mode banner and marks sample output", async () => {
    const { user } = setup();
    expect(screen.getByRole("note")).toHaveTextContent(/Demo mode/);
    await user.upload(screen.getByLabelText(/Upload an image/), JPEG());
    const claim = (await screen.findByText(/ExampleSlim Tea cures/)).closest("li")!;
    expect(within(claim).getByText("Sample text")).toBeInTheDocument();
    expect(within(claim).getByText("Exact quote")).toBeInTheDocument();
  });

  it("separates exact from inferred fields and lets the user accept an inference", async () => {
    const { user, onClaims } = setup();
    await user.upload(screen.getByLabelText(/Upload an image/), JPEG());
    const claim = (await screen.findByText(/ExampleSlim Tea cures/)).closest("li")!;
    expect(within(claim).getByText("Dr. Jordan Example").nextElementSibling).toHaveTextContent("exact");

    await user.click(screen.getByRole("button", { name: /Send to verification/ }));
    expect(onClaims.mock.calls[0]![0][0]).not.toHaveProperty("productName");

    await user.click(within(claim).getByRole("button", { name: "Accept inferred product" }));
    await user.click(screen.getByRole("button", { name: /Send to verification/ }));
    expect(onClaims.mock.calls[1]![0][0]).toMatchObject({ productName: "ExampleSlim Tea" });
  });

  it("leaves uncertain claims out of the hand-off unless the user includes them", async () => {
    const { user, onClaims } = setup();
    await user.click(tab("Text"));
    await user.type(screen.getByLabelText(/Paste the ad/), "This tea cures gout. Boosts your energy and your health.");
    await user.click(screen.getByRole("button", { name: "Extract claims" }));

    const uncertain = (await screen.findByText("Boosts your energy and your health.")).closest("li")!;
    expect(within(uncertain).getByText("Needs review")).toBeInTheDocument();
    expect(within(uncertain).getByRole("checkbox", { name: "Include" })).not.toBeChecked();

    await user.click(screen.getByRole("button", { name: "Send to verification (1)" }));
    expect(onClaims.mock.calls[0]![0].map((c) => c.text)).toEqual(["This tea cures gout."]);

    await user.click(within(uncertain).getByRole("checkbox", { name: "Include" }));
    await user.click(screen.getByRole("button", { name: "Send to verification (2)" }));
    expect(onClaims.mock.calls[1]![0]).toHaveLength(2);
  });

  it("shows non-English claims in their own language, tagged for screen readers", async () => {
    const { user } = setup();
    await user.click(tab("Text"));
    await user.type(screen.getByLabelText(/Paste the ad/), "Trà này chữa khỏi bệnh tiểu đường chỉ sau 7 ngày.");
    await user.click(screen.getByRole("button", { name: "Extract claims" }));
    const quote = await screen.findByText("Trà này chữa khỏi bệnh tiểu đường chỉ sau 7 ngày.", { selector: "blockquote" });
    expect(quote).toHaveAttribute("lang", "vi");
  });

  it("explains when nothing was found", async () => {
    const ocr: OcrAdapter = { ...createMockOcr(), recognize: async () => ({ text: "Free shipping today!", provider: "t", mock: false }) };
    const { user } = setup({ ocr });
    await user.upload(screen.getByLabelText(/Upload an image/), JPEG());
    await waitFor(() => expect(screen.getByLabelText("Latest capture")).toHaveTextContent(/no health claim was found/));
    expect(screen.getByText("No claims yet.")).toBeInTheDocument();
  });
});
