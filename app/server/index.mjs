// Static file server + API boundary. All credentials stay server-side:
// OCR/STT provider keys and any live-lookup toggles are read only from this
// process's environment and are never sent to the client bundle.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyScan } from './verify.mjs';
import { isScanResult } from './contract-validate.mjs';
import { createAuth } from './auth.mjs';

const ROOT = fileURLToPath(new URL('../dist/client', import.meta.url));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.wasm': 'application/wasm', '.onnx': 'application/octet-stream', '.traineddata': 'application/octet-stream', '.gz': 'application/gzip' };

const CREDENTIAL_ENV = ['GOOGLE_VISION_API_KEY', 'DEEPGRAM_API_KEY', 'OPENEMR_BEARER_TOKEN'];

async function readBody(req, limit = 1_000_000) {
  let size = 0; const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Object.assign(new Error('request too large'), { statusCode: 413 });
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

function send(res, status, body, type = 'application/json') {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

export function createAppServer(env = process.env, authOptions = {}) {
  const auth = createAuth(env, authOptions);
  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (await auth.handle(req, res, url)) return;
      if (url.pathname.startsWith('/api/') && !auth.authorize(req, res)) return;
      if (req.method === 'POST' && url.pathname === '/api/verify') {
        const scan = await verifyScan(await readBody(req), env);
        if (!isScanResult(scan)) return send(res, 500, { error: 'internal contract violation' });
        return send(res, 200, scan);
      }
      if (url.pathname === '/api/capture/ocr' || url.pathname === '/api/capture/stt') {
        // Media processing proxy. Real provider calls require server-side
        // credentials; without them this refuses clearly. The client defaults
        // to on-device mock adapters and never calls these routes.
        const configured = CREDENTIAL_ENV.some(k => env[k]);
        return send(res, 501, { error: configured ? 'media proxy not implemented in this scaffold' : 'no media processing credentials configured on this server; capture uses on-device mock adapters' });
      }
      if (req.method === 'GET' && !url.pathname.startsWith('/api/')) {
        let rel;
        try {
          rel = normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, '');
        } catch {
          return send(res, 400, { error: 'bad path' });
        }
        const file = join(ROOT, rel === '' ? 'index.html' : rel);
        if (!file.startsWith(ROOT)) return send(res, 403, { error: 'forbidden' });
        try {
          const data = await readFile(file);
          return send(res, 200, data, MIME[extname(file)] ?? 'application/octet-stream');
        } catch {
          try {
            const data = await readFile(join(ROOT, 'index.html'));
            return send(res, 200, data, 'text/html');
          } catch {
            return send(res, 404, { error: 'not found' });
          }
        }
      }
      send(res, 404, { error: 'not found' });
    } catch (error) {
      send(res, error.statusCode ?? 500, { error: String(error.message ?? error).slice(0, 300) });
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT ?? 4173);
  createAppServer().listen(port, () => console.log(`health-scam-frontend listening on http://localhost:${port} (LIVE_LOOKUPS=${process.env.LIVE_LOOKUPS ?? 'unset'})`));
}

