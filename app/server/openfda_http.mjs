// Server-layer openFDA transport discipline. The vendored medical module's
// transport deliberately allows only PubMed/ClinicalTrials origins; openFDA
// calls are server-layer checks, so they get their own guard with the same
// posture: plain HTTPS GETs to api.fda.gov only, no credentials in URLs, no
// redirects, no ambient auth headers, bounded timeout. Returns the raw
// response so callers can distinguish 404 ("no records matched" is a valid
// answer, not an error) from real failures.
const ORIGIN = 'https://api.fda.gov';

export function assertOpenFdaUrl(value) {
  const url = new URL(value);
  if (url.username || url.password || url.hash || url.protocol !== 'https:' || url.origin !== ORIGIN) {
    throw new TypeError('Only plain HTTPS GETs to api.fda.gov are permitted here.');
  }
  return url;
}

export async function fetchOpenFda(value, options = {}) {
  const url = assertOpenFdaUrl(value);
  const fetcher = options.fetch ?? globalThis.fetch;
  return fetcher(url.href, {
    method: 'GET',
    redirect: 'error',
    credentials: 'omit',
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(options.timeoutMs ?? 10_000),
  });
}
