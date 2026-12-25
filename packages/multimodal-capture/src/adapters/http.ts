export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export class AdapterError extends Error {
  readonly status: number | undefined;

  constructor(message: string, status?: number) {
    super(message);
    this.name = "AdapterError";
    this.status = status;
  }
}

/** Error messages carry the status only, never URLs, headers or keys. */
export async function postForJson(
  fetchImpl: FetchLike,
  provider: string,
  url: string,
  init: RequestInit,
): Promise<unknown> {
  const response = await fetchImpl(url, { ...init, method: "POST", cache: "no-store" });
  if (!response.ok) throw new AdapterError(`${provider} responded with HTTP ${response.status}.`, response.status);
  try {
    return await response.json();
  } catch {
    throw new AdapterError(`${provider} returned a response that isn't JSON.`);
  }
}

export async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function resolveFetch(fetchImpl?: FetchLike): FetchLike {
  if (fetchImpl) return fetchImpl;
  if (typeof globalThis.fetch !== "function") throw new AdapterError("fetch isn't available in this runtime.");
  return globalThis.fetch.bind(globalThis);
}

export function finiteOrUndefined(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}
