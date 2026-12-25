// Vercel Node router for /api/* (except /api/regulatory, a Python function).
// The [...path] catch-all only receives single-segment paths on this
// platform, so vercel.json rewrites deeper /api/* paths here with the
// original suffix in ?path=. This wrapper restores req.url and hands off to
// the exact audited request handler from server/index.mjs: auth
// session/logout routes, /api/verify with PHI screen and contract
// validation, and the deliberate 501 media-proxy refusals.
import { createAppServer } from '../server/index.mjs';


const server = createAppServer(process.env);
const handler = server.listeners('request')[0];


export default function router(req, res) {
  const u = new URL(req.url, 'http://localhost');
  const p = u.searchParams.get('path');
  if (p !== null) req.url = '/api/' + p;
  return handler(req, res);
}
