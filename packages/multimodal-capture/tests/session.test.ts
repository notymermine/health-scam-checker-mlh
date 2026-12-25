import { describe, expect, it, vi } from "vitest";
import { CaptureSession } from "../src/capture/session.js";
import { CaptureError } from "../src/errors.js";
import { deferred, devicesRejecting, devicesReturning, fakeStream } from "./helpers/fake-media.js";

const rejection = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    return error as CaptureError;
  }
  throw new Error("expected the promise to reject");
};

describe("CaptureSession: permission", () => {
  it("never asks the browser for media before in-app consent", async () => {
    const { devices, getUserMedia } = devicesReturning(fakeStream());
    const session = new CaptureSession({ kind: "camera", mediaDevices: devices });

    const error = await rejection(session.start());

    expect(error.code).toBe("consent-required");
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(session.getSnapshot().state).toBe("idle");
  });

  it("asks only for video when using the camera", async () => {
    const { devices, getUserMedia } = devicesReturning(fakeStream());
    const session = new CaptureSession({ kind: "camera", mediaDevices: devices });
    session.grantConsent();
    await session.start();
    expect(getUserMedia.mock.calls[0]![0]).toMatchObject({ audio: false });
  });

  it.each([
    ["camera", "getUserMedia"],
    ["screen", "getDisplayMedia"],
  ] as const)("reports a denied %s permission without a stream", async (kind, method) => {
    const fake = devicesRejecting("NotAllowedError");
    const session = new CaptureSession({ kind, mediaDevices: fake.devices });
    session.grantConsent();

    const error = await rejection(session.start());

    expect(fake[method]).toHaveBeenCalledTimes(1);
    expect(error).toBeInstanceOf(CaptureError);
    expect(error.code).toBe("permission-denied");
    expect(session.getSnapshot()).toMatchObject({ state: "denied", stream: null, error: { code: "permission-denied" } });
  });

  it("lets the user retry after a denial", async () => {
    const stream = fakeStream();
    const getUserMedia = vi
      .fn<() => Promise<MediaStream>>()
      .mockRejectedValueOnce(new DOMException("denied", "NotAllowedError"))
      .mockResolvedValueOnce(stream);
    const session = new CaptureSession({ kind: "camera", mediaDevices: { getUserMedia } });
    session.grantConsent();

    await rejection(session.start());
    await session.start();

    expect(session.getSnapshot()).toMatchObject({ state: "live", stream, error: null });
  });

  it.each([
    ["NotFoundError", "device-not-found"],
    ["NotReadableError", "device-busy"],
    ["OverconstrainedError", "device-not-found"],
    ["SomethingNew", "capture-failed"],
  ])("maps %s to %s", async (name, code) => {
    const session = new CaptureSession({ kind: "camera", mediaDevices: devicesRejecting(name).devices });
    session.grantConsent();
    expect((await rejection(session.start())).code).toBe(code);
    expect(session.getSnapshot().state).toBe("failed");
  });

  it("reports missing screen-capture support (e.g. mobile browsers)", async () => {
    const session = new CaptureSession({ kind: "screen", mediaDevices: { getUserMedia: vi.fn() } });
    session.grantConsent();
    expect((await rejection(session.start())).code).toBe("unsupported");
  });
});

describe("CaptureSession: controls", () => {
  async function liveSession(stream = fakeStream({ video: 1, audio: 1 })) {
    const session = new CaptureSession({ kind: "screen", mediaDevices: devicesReturning(stream).devices });
    session.grantConsent();
    await session.start();
    return { session, stream };
  }

  it("pauses by disabling tracks and resumes by re-enabling them", async () => {
    const { session, stream } = await liveSession();
    session.pause();
    expect(session.getSnapshot().state).toBe("paused");
    expect(stream.fakeTracks.every((t) => !t.enabled)).toBe(true);
    session.resume();
    expect(session.getSnapshot().state).toBe("live");
    expect(stream.fakeTracks.every((t) => t.enabled)).toBe(true);
  });

  it("stop releases every track but keeps consent for a restart", async () => {
    const { session, stream } = await liveSession();
    session.stop();
    expect(stream.fakeTracks.every((t) => t.readyState === "ended")).toBe(true);
    expect(session.getSnapshot()).toMatchObject({ state: "stopped", consented: true, stream: null });
  });

  it("revoke releases every track and withdraws consent", async () => {
    const { session, stream } = await liveSession();
    session.revoke();
    expect(stream.fakeTracks.every((t) => t.readyState === "ended")).toBe(true);
    expect(session.getSnapshot()).toMatchObject({ state: "revoked", consented: false, stream: null });
    expect((await rejection(session.start())).code).toBe("consent-required");

    session.grantConsent();
    expect(session.getSnapshot().state).toBe("idle");
  });

  it("drops a stream granted after the user cancelled while the prompt was open", async () => {
    const pending = deferred<MediaStream>();
    const session = new CaptureSession({
      kind: "camera",
      mediaDevices: { getUserMedia: () => pending.promise },
    });
    session.grantConsent();
    const starting = session.start();
    expect(session.getSnapshot().state).toBe("requesting");

    session.revoke();
    const late = fakeStream();
    pending.resolve(late);

    expect((await rejection(starting)).code).toBe("aborted");
    expect(late.fakeTracks[0]!.stopCalls).toBe(1);
    expect(session.getSnapshot()).toMatchObject({ state: "revoked", stream: null });
  });

  it("refuses a second start while active, so only one prompt is shown", async () => {
    const fake = devicesReturning(fakeStream());
    const session = new CaptureSession({ kind: "camera", mediaDevices: fake.devices });
    session.grantConsent();
    const first = session.start();
    expect((await rejection(session.start())).code).toBe("invalid-state");
    await first;
    expect(fake.getUserMedia).toHaveBeenCalledTimes(1);
  });

  it("treats an empty stream as a failure", async () => {
    const session = new CaptureSession({ kind: "camera", mediaDevices: devicesReturning(fakeStream({ video: 0 })).devices });
    session.grantConsent();
    expect((await rejection(session.start())).code).toBe("capture-failed");
  });
});

describe("CaptureSession: unexpected termination", () => {
  it.each(["live", "paused"] as const)("moves to interrupted and stops remaining tracks when a track ends while %s", async (when) => {
    const stream = fakeStream({ video: 1, audio: 1 });
    const session = new CaptureSession({ kind: "screen", mediaDevices: devicesReturning(stream).devices });
    session.grantConsent();
    await session.start();
    if (when === "paused") session.pause();
    const states: string[] = [];
    session.subscribe(() => states.push(session.getSnapshot().state));

    stream.fakeTracks[0]!.endUnexpectedly(); // e.g. the browser's "Stop sharing" button

    expect(session.getSnapshot()).toMatchObject({ state: "interrupted", stream: null, error: { code: "stream-ended" } });
    expect(stream.fakeTracks[1]!.stopCalls).toBe(1);
    expect(states).toEqual(["interrupted"]);
  });

  it("ignores track events after a deliberate stop", async () => {
    const stream = fakeStream();
    const session = new CaptureSession({ kind: "camera", mediaDevices: devicesReturning(stream).devices });
    session.grantConsent();
    await session.start();
    session.stop();
    stream.fakeTracks[0]!.endUnexpectedly();
    expect(session.getSnapshot().state).toBe("stopped");
  });

  it("can start again after an interruption", async () => {
    const first = fakeStream();
    const second = fakeStream();
    const getUserMedia = vi.fn<() => Promise<MediaStream>>().mockResolvedValueOnce(first).mockResolvedValueOnce(second);
    const session = new CaptureSession({ kind: "camera", mediaDevices: { getUserMedia } });
    session.grantConsent();
    await session.start();
    first.fakeTracks[0]!.endUnexpectedly();
    await session.start();
    expect(session.getSnapshot()).toMatchObject({ state: "live", stream: second, error: null });
  });
});
