import { createScanClient, ScanError } from "../src/lib/api";
import { sampleScan } from "../src/lib/sample";
import { redirectSystemPath } from "../src/app/+native-intent";

const image = { uri: "file:///tmp/scan.jpg", mimeType: "image/jpeg" as const };

function fakeFetch(response: Response | Error) {
  return jest.fn(async (input: string, _init?: RequestInit) => {
    if (input === image.uri) return new Response(new Blob(["jpeg-bytes"]));
    if (response instanceof Error) throw response;
    return response;
  });
}

describe("scan client", () => {
  it("returns labelled sample data when no API is configured", async () => {
    const client = createScanClient({ sampleDelayMs: 0 });
    expect(client.mode).toBe("sample");
    const scan = await client.scan(image, "camera");
    expect(scan).toMatchObject({ source: "camera", processing: { mock: true } });
  });

  it("posts the JPEG with its source and the demo token, and returns the scan", async () => {
    const fetch = fakeFetch(new Response(JSON.stringify({ ...sampleScan("screenshot"), processing: { ocr: "x", mock: false, notice: "", issues: [] } })));
    const client = createScanClient({ baseUrl: "https://api.example.test/", demoToken: "demo-123", fetch });
    const scan = await client.scan(image, "screenshot");

    const [url, init] = fetch.mock.calls[1]!;
    expect(url).toBe("https://api.example.test/api/scan");
    expect(init).toMatchObject({
      method: "POST",
      headers: { "content-type": "image/jpeg", "x-scan-source": "screenshot", authorization: "Bearer demo-123" },
    });
    expect(scan.processing.mock).toBe(false);
  });

  it.each([
    [429, "rate-limited"],
    [415, "unsupported-image"],
    [413, "too-large"],
    [502, "failed"],
  ])("maps HTTP %i to %s", async (status, kind) => {
    const client = createScanClient({ baseUrl: "https://api.example.test", fetch: fakeFetch(new Response("{}", { status })) });
    await expect(client.scan(image, "camera")).rejects.toMatchObject({ kind });
  });

  it("reports a network failure as offline and a malformed reply as failed", async () => {
    const offline = createScanClient({ baseUrl: "https://api.example.test", fetch: fakeFetch(new TypeError("Network request failed")) });
    await expect(offline.scan(image, "camera")).rejects.toMatchObject({ kind: "offline" });
    const malformed = createScanClient({ baseUrl: "https://api.example.test", fetch: fakeFetch(new Response('{"nope":1}')) });
    await expect(malformed.scan(image, "camera")).rejects.toMatchObject({ kind: "failed" });
  });

  it("can be cancelled", async () => {
    const controller = new AbortController();
    const pending = createScanClient({ sampleDelayMs: 5000 }).scan(image, "camera", controller.signal);
    controller.abort();
    await expect(pending).rejects.toEqual(new ScanError("cancelled"));
  });
});

describe("share-sheet deep link", () => {
  it("sends the share extension's URL to the home screen, which starts the scan", () => {
    expect(redirectSystemPath({ path: "verihealth://dataUrl=verihealthShareKey#media", initial: true })).toBe("/");
    expect(redirectSystemPath({ path: "/check/fda", initial: false })).toBe("/check/fda");
  });
});
