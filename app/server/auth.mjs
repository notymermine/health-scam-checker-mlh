import { createHash, createHmac, randomBytes } from 'node:crypto';

const SESSION_MS = 8 * 60 * 60 * 1000;
const FLOW_MS = 10 * 60 * 1000;
const random = () => randomBytes(32).toString('base64url');
const hash = value => createHash('sha256').update(value).digest('base64url');

function cookies(req) {
  const result = new Map();
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const index = part.indexOf('=');
    if (index > 0) result.set(part.slice(0, index).trim(), part.slice(index + 1).trim());
  }
  return result;
}

function json(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' });
  res.end(JSON.stringify(body));
}

function redirect(res, location) {
  res.writeHead(303, { location, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' });
  res.end();
}

// Single-process, bounded, expiring server-side sessions. No provider tokens,
// emails, pictures, claim text, or passwords are retained in this store.
export function createAuth(env = process.env, { fetch: request = globalThis.fetch, now = Date.now } = {}) {
  const configured = {};
  for (const provider of ['google', 'facebook']) {
    const prefix = provider.toUpperCase();
    const id = env[`${prefix}_CLIENT_ID`];
    const secret = env[`${prefix}_CLIENT_SECRET`];
    if (Boolean(id) !== Boolean(secret)) throw new Error(`${prefix} requires both CLIENT_ID and CLIENT_SECRET`);
    if (id && secret) configured[provider] = { id, secret };
  }
  const required = env.AUTH_REQUIRED === '1' || (env.AUTH_REQUIRED !== '0' && Object.keys(configured).length > 0);
  if ((required || Object.keys(configured).length) && !env.AUTH_ORIGIN) throw new Error('AUTH_ORIGIN is required for authentication');
  const originURL = new URL(env.AUTH_ORIGIN ?? 'http://localhost:4173');
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(originURL.hostname);
  if (originURL.username || originURL.password || originURL.pathname !== '/' || originURL.search || originURL.hash ||
      (originURL.protocol !== 'https:' && !(originURL.protocol === 'http:' && local && env.NODE_ENV !== 'production'))) {
    throw new Error('AUTH_ORIGIN must be an HTTPS origin (HTTP loopback allowed only for development)');
  }
  const origin = originURL.origin;
  const secure = originURL.protocol === 'https:';
  const sessionName = secure ? '__Host-hsc_session' : 'hsc_session';
  const flowName = secure ? '__Host-hsc_oauth' : 'hsc_oauth';
  const version = env.FACEBOOK_GRAPH_VERSION;
  if (configured.facebook && !/^v\d+\.\d+$/.test(version ?? '')) throw new Error('FACEBOOK_GRAPH_VERSION must name a supported version, e.g. v24.0');
  const sessions = new Map();
  const flows = new Map();
  const prune = map => { for (const [key, value] of map) if (value.expires <= now()) map.delete(key); };
  const cookie = (name, value, seconds) => `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${secure ? '; Secure' : ''}`;
  const setCookies = (res, values) => res.setHeader('set-cookie', values);

  function session(req) {
    prune(sessions);
    const token = cookies(req).get(sessionName);
    return token ? sessions.get(hash(token)) : undefined;
  }

  async function providerJson(url, options = {}) {
    const response = await request(url, { ...options, signal: AbortSignal.timeout(10000), redirect: 'error' });
    if (!response.ok) throw new Error('Provider request failed');
    const data = await response.json();
    if (data.error) throw new Error('Provider returned an error');
    return data;
  }

  async function exchange(provider, code, flow) {
    const config = configured[provider];
    const callback = `${origin}/api/auth/${provider}/callback`;
    const tokenURL = provider === 'google' ? 'https://oauth2.googleapis.com/token' : `https://graph.facebook.com/${version}/oauth/access_token`;
    const body = new URLSearchParams({ client_id: config.id, client_secret: config.secret, code, redirect_uri: callback, grant_type: 'authorization_code' });
    if (provider === 'google') body.set('code_verifier', flow.verifier);
    const tokens = await providerJson(tokenURL, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body });
    if (typeof tokens.access_token !== 'string' || !tokens.access_token) throw new Error('Missing access token');
    // Identity comes from the provider over authenticated HTTPS, never from an
    // unverified decoded JWT or browser-submitted user profile.
    let profile;
    if (provider === 'google') {
      profile = await providerJson('https://openidconnect.googleapis.com/v1/userinfo', { headers: { authorization: `Bearer ${tokens.access_token}` } });
    } else {
      const profileURL = new URL(`https://graph.facebook.com/${version}/me`);
      profileURL.searchParams.set('fields', 'id,name');
      profileURL.searchParams.set('appsecret_proof', createHmac('sha256', config.secret).update(tokens.access_token).digest('hex'));
      profile = await providerJson(profileURL, { headers: { authorization: `Bearer ${tokens.access_token}` } });
    }
    const id = provider === 'google' ? profile.sub : profile.id;
    if (typeof id !== 'string' || !id || id.length > 256) throw new Error('Invalid provider identity');
    // Provider-qualified subject prevents automatic cross-provider account linking.
    return { id: `${provider}:${id}`, provider, name: typeof profile.name === 'string' ? profile.name.slice(0, 120) : `${provider === 'google' ? 'Google' : 'Facebook'} user` };
  }

  async function handle(req, res, url) {
    if (!url.pathname.startsWith('/api/auth/')) return false;
    if (url.pathname === '/api/auth/session') {
      if (req.method !== 'GET') { json(res, 405, { error: 'method not allowed' }); return true; }
      const current = session(req);
      json(res, 200, { required, providers: Object.keys(configured), user: current?.user ?? null, csrfToken: current?.csrfToken ?? null });
      return true;
    }
    if (url.pathname === '/api/auth/logout') {
      if (req.method !== 'POST') { json(res, 405, { error: 'method not allowed' }); return true; }
      const current = session(req);
      if (req.headers.origin !== origin || (current && req.headers['x-csrf-token'] !== current.csrfToken)) {
        json(res, 403, { error: 'invalid logout request' }); return true;
      }
      const token = cookies(req).get(sessionName);
      if (token) sessions.delete(hash(token));
      const flowToken = cookies(req).get(flowName);
      if (flowToken) flows.delete(hash(flowToken));
      setCookies(res, [cookie(sessionName, '', 0), cookie(flowName, '', 0)]);
      json(res, 200, { ok: true });
      return true;
    }
    const route = url.pathname.match(/^\/api\/auth\/(google|facebook)\/(start|callback)$/);
    if (!route) { json(res, 404, { error: 'auth route not found' }); return true; }
    if (req.method !== 'GET') { json(res, 405, { error: 'method not allowed' }); return true; }
    const [, provider, action] = route;
    if (!configured[provider]) { json(res, 503, { error: 'sign-in provider is not configured' }); return true; }
    prune(flows);
    if (action === 'start') {
      if (req.headers['sec-fetch-site'] === 'cross-site' || (req.headers.origin && req.headers.origin !== origin)) {
        json(res, 403, { error: 'invalid sign-in request' }); return true;
      }
      if (flows.size >= 1000) { json(res, 503, { error: 'sign-in temporarily busy' }); return true; }
      const browserToken = random();
      const previous = cookies(req).get(flowName);
      if (previous) flows.delete(hash(previous));
      const flow = { state: random(), verifier: random(), provider, expires: now() + FLOW_MS };
      flows.set(hash(browserToken), flow);
      const target = new URL(provider === 'google' ? 'https://accounts.google.com/o/oauth2/v2/auth' : `https://www.facebook.com/${version}/dialog/oauth`);
      target.search = new URLSearchParams({ client_id: configured[provider].id, redirect_uri: `${origin}/api/auth/${provider}/callback`, response_type: 'code', state: flow.state,
        scope: provider === 'google' ? 'openid profile' : 'public_profile' }).toString();
      if (provider === 'google') {
        target.searchParams.set('code_challenge_method', 'S256');
        target.searchParams.set('code_challenge', hash(flow.verifier));
        target.searchParams.set('prompt', 'select_account');
      }
      setCookies(res, [cookie(flowName, browserToken, FLOW_MS / 1000)]);
      redirect(res, target.toString());
      return true;
    }
    const browserToken = cookies(req).get(flowName);
    const key = browserToken && hash(browserToken);
    const flow = key && flows.get(key);
    if (key) flows.delete(key); // single-use, including denied or failed callbacks
    setCookies(res, [cookie(flowName, '', 0)]);
    if (!flow || flow.provider !== provider || !url.searchParams.get('state') || url.searchParams.get('state') !== flow.state ||
        url.searchParams.getAll('state').length !== 1 || url.searchParams.getAll('code').length > 1) {
      json(res, 400, { error: 'invalid or expired sign-in request; please try again' }); return true;
    }
    if (url.searchParams.has('error')) { redirect(res, `${origin}/?auth_error=denied`); return true; }
    const code = url.searchParams.get('code');
    if (!code || code.length > 4096) { json(res, 400, { error: 'missing authorization code' }); return true; }
    prune(sessions);
    if (sessions.size >= 10000) { json(res, 503, { error: 'sign-in temporarily busy' }); return true; }
    try {
      const user = await exchange(provider, code, flow);
      const old = cookies(req).get(sessionName);
      if (old) sessions.delete(hash(old));
      const token = random();
      sessions.set(hash(token), { user, csrfToken: random(), expires: now() + SESSION_MS });
      setCookies(res, [cookie(flowName, '', 0), cookie(sessionName, token, SESSION_MS / 1000)]);
      // Fixed redirect prevents user-controlled open redirects and removes codes.
      redirect(res, `${origin}/`);
    } catch {
      // Never expose token responses, provider errors, secrets, or codes.
      redirect(res, `${origin}/?auth_error=failed`);
    }
    return true;
  }

  function authorize(req, res) {
    const current = session(req);
    if (required && !current) { json(res, 401, { error: 'sign in to continue' }); return false; }
    if (current && !['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.headers.origin !== origin) {
      json(res, 403, { error: 'invalid request origin' }); return false;
    }
    return true;
  }
  return { handle, authorize };
}
