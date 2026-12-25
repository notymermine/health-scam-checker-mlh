# Google and Facebook sign-in / sign-out

Authentication runs in the existing Node backend (`server/auth.mjs`), with an
account panel wrapping the React app. Start with Node 24 LTS or later. No OAuth
secrets belong in the client bundle. This implements sign-in, not Google Drive,
Facebook posting, or access to private health records.

## Configure providers

Copy `app/.env.example` to `app/.env`. Set `AUTH_ORIGIN` to the exact public origin
used in the browser, with no path/query/fragment. Production requires HTTPS.
The server never trusts Host or forwarded headers to build callback URLs.

1. Create a Google OAuth **Web application** client in Google Cloud, configure
   its consent screen and test users as needed, and set `GOOGLE_CLIENT_ID` and
   `GOOGLE_CLIENT_SECRET`. Register the exact authorized redirect URI:
   `https://YOUR-HOST/api/auth/google/callback`.
2. Create a Meta app with Facebook Login for web. Configure its app domain,
   website URL, privacy policy and user-data deletion instructions, and set
   `FACEBOOK_CLIENT_ID` and `FACEBOOK_CLIENT_SECRET` from the app credentials.
   Select a supported Graph API version for your app and set
   `FACEBOOK_GRAPH_VERSION` accordingly. Register the exact valid OAuth redirect
   URI: `https://YOUR-HOST/api/auth/facebook/callback`. Development-mode access
   is limited to app roles/testers; finish Meta's required checks and switch to
   Live mode for general users. Do not assume version support from the example.
3. For local development replace `https://YOUR-HOST` with
   `http://localhost:4173` where the provider permits localhost callbacks. Use an
   HTTPS development domain when required by Meta. For Vite at port 5173, set
   `AUTH_ORIGIN=http://localhost:5173`, register that port's callback URLs, and
   keep the existing `/api` proxy to the backend at 4173.
4. Build and run from `app/`:

   ```sh
   npm ci
   npm run build
   node --env-file=.env server/index.mjs
   ```

Partial client credentials, a missing origin, an insecure production origin, or
a missing/invalid Facebook version cause startup to fail. Each fully configured
provider gets a visible login button. If no providers are configured the app
remains a guest demo and states this explicitly. Configuring either provider
requires sign-in by default. `AUTH_REQUIRED=1` gates even with no providers;
`AUTH_REQUIRED=0` is an explicit guest-access opt-out.

## Endpoints

- `GET /api/auth/session`: required flag, configured provider names, minimal
  current user, and per-session CSRF token. Always `Cache-Control: no-store`.
- `GET /api/auth/google/start`, `GET /api/auth/facebook/start`: begin redirect flow.
- `GET /api/auth/{provider}/callback`: consumes a browser-bound, single-use,
  ten-minute state transaction and exchanges the code server-side.
- `POST /api/auth/logout`: requires exact configured Origin and, for an active
  session, its `x-csrf-token`. Revokes the session server-side and clears cookies.
  GET does not sign users out. Logout ends this app session; it does not sign the
  user out of Google/Facebook or revoke their provider consent.

All other `/api/` routes enforce the configured authentication requirement.
Authenticated API mutations require the configured Origin. Static assets remain
public. Capture consent remains a separate, explicit step after sign-in.

## Session and privacy behavior

Google uses code flow with S256 PKCE; Facebook uses confidential code exchange
and app-secret proof for profile retrieval. Basic profiles are fetched over
authenticated HTTPS directly from the provider; unverified JWT payloads and
browser-submitted identities are never trusted. Only provider-qualified subject
ID, display name and provider name remain in server memory. Email is neither
requested nor used for automatic account linking. No tokens, raw media, claims
or patient information are stored in the auth module. Provider access tokens
are used for profile retrieval and then discarded.

Opaque 256-bit session tokens are stored only as hashes in the server map.
HTTPS cookies use `__Host-` names with Secure, HttpOnly, SameSite=Lax, Path=/,
and no Domain. HTTP loopback uses distinct development-only cookie names.
Sessions last eight hours, are rotated on login, and are revoked on logout.
Expired entries are pruned on access; maps are bounded (1,000 pending OAuth
transactions, 10,000 sessions). Restarting the process signs everyone out.
Deploy this implementation as a **single Node process**; multi-instance hosting
needs a shared expiring session/transaction store before enabling auth. Add edge
rate limits for auth endpoints appropriate to deployment traffic. Backend app
data authorization/scan ownership remains a separate concern; scan persistence
is currently unwired. Do not use provider login alone as authorization for future
company-wide database access.

The UI clears local capture/review/findings state on successful logout or account
change. It rechecks the session on focus and every minute while visible; server
authorization applies immediately on every API request. Provider failures and
denial show fixed messages. Proxy/access logs should omit OAuth callback queries
and cookies. Live provider sign-in requires real app credentials and registered
callbacks and has not been exercised by the automated mocked-provider tests.

## Validation

`npm run build` and `npm test` cover existing behavior plus both OAuth flows,
PKCE, cookie flags, state/cookie/provider binding, replay, expiry, session rotation,
CSRF logout, origin checks, upstream failures, API gating, and login/logout UI.

Official references:
- https://developers.google.com/identity/protocols/oauth2/web-server
- https://developers.google.com/identity/openid-connect/openid-connect
- https://developers.facebook.com/docs/facebook-login/guides/advanced/manual-flow/
- https://developers.facebook.com/docs/graph-api/guides/secure-requests/
