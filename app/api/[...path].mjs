// Vercel Node catch-all for /api/* (except /api/regulatory, a Python function).
// Reuses the exact audited request handler from server/index.mjs: auth
// session/logout routes, /api/verify with PHI screen and contract validation,
// and the deliberate 501 media-proxy refusals. Static files are served by
// Vercel from dist/client; this function never touches the filesystem.
import { createAppServer } from '../server/index.mjs';

const server = createAppServer(process.env);
export default server.listeners('request')[0];
