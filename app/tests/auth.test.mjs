// @vitest-environment node
import { describe, it, expect, afterEach, vi } from 'vitest';
import { createServer } from 'node:http';
import { createAuth } from '../server/auth.mjs';
import { createAppServer } from '../server/index.mjs';

const env = { AUTH_ORIGIN: 'https://checker.example', GOOGLE_CLIENT_ID: 'google-id', GOOGLE_CLIENT_SECRET: 'google-secret',
  FACEBOOK_CLIENT_ID: 'facebook-id', FACEBOOK_CLIENT_SECRET: 'facebook-secret', FACEBOOK_GRAPH_VERSION: 'v24.0' };
const servers = [];
afterEach(async () => { for (const s of servers.splice(0)) { s.closeAllConnections(); await new Promise(r => s.close(r)); } });
const cookieHeader = response => response.headers.getSetCookie().filter(x => !x.includes('Max-Age=0')).map(x => x.split(';')[0]).join('; ');

async function fixture(options = {}, settings = env) {
  const provider = vi.fn(async (input) => {
    const url = String(input);
    const body = url.includes('userinfo') ? { sub: 'google-sub', name: 'Google Tester' }
      : url.includes('/me?') ? { id: 'facebook-sub', name: 'Facebook Tester' } : { access_token: 'private-provider-token' };
    return new Response(JSON.stringify(body));
  });
  const auth = createAuth(settings, { fetch: provider, ...options });
  const server = createServer(async (req, res) => {
    try {
      if (await auth.handle(req, res, new URL(req.url, 'http://localhost'))) return;
      if (!auth.authorize(req, res)) return;
      res.end('protected');
    } catch { res.writeHead(500); res.end(); }
  });
  servers.push(server);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const request = (path, options) => fetch(base + path, { redirect: 'manual', ...options });
  async function begin(providerName = 'google') {
    const response = await request(`/api/auth/${providerName}/start`);
    const url = new URL(response.headers.get('location'));
    return { response, url, cookie: cookieHeader(response), state: url.searchParams.get('state') };
  }
  async function login(providerName = 'google', oldCookie = '') {
    const flow = await begin(providerName);
    const response = await request(`/api/auth/${providerName}/callback?state=${flow.state}&code=valid-code`, { headers: { cookie: `${flow.cookie}; ${oldCookie}` } });
    return { response, cookie: cookieHeader(response), flow };
  }
  return { request, provider, begin, login };
}

describe('OAuth sign-in and session boundary', () => {
  it('keeps the unconfigured guest demo available without claiming auth', async () => {
    const f = await fixture({}, {});
    const session = await (await f.request('/api/auth/session')).json();
    expect(session).toEqual({ required: false, providers: [], user: null, csrfToken: null });
    expect((await f.request('/api/auth/google/start')).status).toBe(503);
  });

  it('uses canonical callbacks, Google PKCE and HttpOnly Secure host-only cookies', async () => {
    const f = await fixture();
    const flow = await f.begin();
    expect(flow.url.origin).toBe('https://accounts.google.com');
    expect(flow.url.searchParams.get('redirect_uri')).toBe('https://checker.example/api/auth/google/callback');
    expect(flow.url.searchParams.get('code_challenge_method')).toBe('S256');
    const header = flow.response.headers.get('set-cookie');
    expect(header).toContain('__Host-hsc_oauth=');
    for (const term of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/']) expect(header).toContain(term);
    expect(header).not.toContain('Domain=');
  });

  for (const name of ['google', 'facebook']) {
    it(`signs in ${name} using server-exchanged identity and exposes no provider secrets`, async () => {
      const f = await fixture();
      const result = await f.login(name);
      expect(result.response.status).toBe(303);
      expect(result.response.headers.get('location')).toBe('https://checker.example/');
      const res = await f.request('/api/auth/session', { headers: { cookie: result.cookie } });
      const body = await res.text();
      expect(JSON.parse(body).user.provider).toBe(name);
      expect(JSON.parse(body).user.id).toBe(`${name}:${name}-sub`);
      for (const secret of ['private-provider-token', 'google-secret', 'facebook-secret', 'valid-code']) expect(body).not.toContain(secret);
      const [tokenUrl, tokenOptions] = f.provider.mock.calls[0];
      expect(String(tokenUrl)).toContain(name === 'google' ? 'oauth2.googleapis.com' : 'graph.facebook.com');
      expect(tokenOptions.method).toBe('POST');
      expect(tokenOptions.body.get('client_secret')).toBe(`${name}-secret`);
      if (name === 'google') expect(tokenOptions.body.get('code_verifier')).toBeTruthy();
      else expect(String(f.provider.mock.calls[1][0])).toContain('appsecret_proof=');
      expect((await f.request('/protected', { headers: { cookie: result.cookie } })).status).toBe(200);
    });
  }

  it('rejects absent browser binding, mismatched state, provider mismatch and callback replay', async () => {
    const f = await fixture();
    const flow = await f.begin();
    expect((await f.request(`/api/auth/google/callback?code=x&state=${flow.state}`)).status).toBe(400);
    expect((await f.request('/api/auth/google/callback?code=x&state=bad', { headers: { cookie: flow.cookie } })).status).toBe(400);
    const other = await f.begin();
    expect((await f.request(`/api/auth/facebook/callback?code=x&state=${other.state}`, { headers: { cookie: other.cookie } })).status).toBe(400);
    const valid = await f.login();
    expect((await f.request(`/api/auth/google/callback?code=x&state=${valid.flow.state}`, { headers: { cookie: valid.flow.cookie } })).status).toBe(400);
    expect(f.provider).toHaveBeenCalledTimes(2);
  });

  it('handles consent denial without exchanging a code', async () => {
    const f = await fixture();
    const flow = await f.begin();
    const response = await f.request(`/api/auth/google/callback?state=${flow.state}&error=access_denied`, { headers: { cookie: flow.cookie } });
    expect(response.headers.get('location')).toBe('https://checker.example/?auth_error=denied');
    expect(f.provider).not.toHaveBeenCalled();
  });

  it('hides provider failures and creates no session', async () => {
    const f = await fixture({ fetch: async () => { throw new Error('secret-token'); } });
    const result = await f.login();
    expect(result.response.headers.get('location')).toBe('https://checker.example/?auth_error=failed');
    expect(result.cookie).toBe('');
    expect(await result.response.text()).not.toContain('secret-token');
  });

  it('rejects malformed provider identity', async () => {
    const f = await fixture({ fetch: async () => new Response(JSON.stringify({ access_token: 'token', name: 'no subject' })) });
    expect((await f.login()).response.headers.get('location')).toContain('auth_error=failed');
  });

  it('expires pending OAuth requests and authenticated sessions', async () => {
    let clock = 1000;
    const f = await fixture({ now: () => clock });
    const flow = await f.begin();
    clock += 11 * 60_000;
    expect((await f.request(`/api/auth/google/callback?code=x&state=${flow.state}`, { headers: { cookie: flow.cookie } })).status).toBe(400);
    const login = await f.login();
    clock += 9 * 60 * 60_000;
    expect((await f.request('/protected', { headers: { cookie: login.cookie } })).status).toBe(401);
  });

  it('rotates sessions on login and revokes them on CSRF-protected logout', async () => {
    const f = await fixture();
    const first = await f.login();
    const second = await f.login('google', first.cookie);
    expect(second.cookie).not.toBe(first.cookie);
    expect((await f.request('/protected', { headers: { cookie: first.cookie } })).status).toBe(401);
    const session = await (await f.request('/api/auth/session', { headers: { cookie: second.cookie } })).json();
    expect((await f.request('/api/auth/logout', { method: 'GET' })).status).toBe(405);
    expect((await f.request('/api/auth/logout', { method: 'POST', headers: { cookie: second.cookie, origin: env.AUTH_ORIGIN } })).status).toBe(403);
    expect((await f.request('/api/auth/logout', { method: 'POST', headers: { cookie: second.cookie, origin: 'https://evil.example', 'x-csrf-token': session.csrfToken } })).status).toBe(403);
    const logout = await f.request('/api/auth/logout', { method: 'POST', headers: { cookie: second.cookie, origin: env.AUTH_ORIGIN, 'x-csrf-token': session.csrfToken } });
    expect(logout.status).toBe(200);
    expect(logout.headers.get('set-cookie')).toContain('Max-Age=0');
    expect((await f.request('/protected', { headers: { cookie: second.cookie } })).status).toBe(401);
  });

  it('rejects cross-origin sign-in initiation and authenticated mutations', async () => {
    const f = await fixture();
    expect((await f.request('/api/auth/google/start', { headers: { 'sec-fetch-site': 'cross-site' } })).status).toBe(403);
    const login = await f.login();
    expect((await f.request('/protected', { method: 'POST', headers: { cookie: login.cookie, origin: 'https://evil.example' } })).status).toBe(403);
  });

  it('fails startup on partial credentials, missing origin or insecure production origin', () => {
    expect(() => createAuth({ GOOGLE_CLIENT_ID: 'partial' })).toThrow();
    expect(() => createAuth({ ...env, AUTH_ORIGIN: '' })).toThrow();
    expect(() => createAuth({ ...env, AUTH_ORIGIN: 'http://localhost:4173', NODE_ENV: 'production' })).toThrow();
    expect(() => createAuth({ ...env, FACEBOOK_GRAPH_VERSION: 'unversioned' })).toThrow();
  });

  it('enforces authentication on the real verification and media API routes', async () => {
    const server = createAppServer(env);
    servers.push(server);
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    for (const path of ['/api/verify', '/api/capture/ocr', '/api/capture/stt']) {
      const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, { method: 'POST', body: '{}' });
      expect(response.status).toBe(401);
    }
  });
});
