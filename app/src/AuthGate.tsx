import { useEffect, useState, type ReactNode } from 'react';

type Session = {
  required: boolean;
  providers: ('google' | 'facebook')[];
  user: { id: string; name: string; provider: 'google' | 'facebook' } | null;
  csrfToken: string | null;
};

export function AuthGate({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [loggingOut, setLoggingOut] = useState(false);
  const [generation, setGeneration] = useState(0);

  async function load() {
    setLoading(true); setError('');
    try {
      const response = await fetch('/api/auth/session', { credentials: 'same-origin', cache: 'no-store' });
      if (!response.ok) throw new Error('Could not check your sign-in status. Please retry.');
      setSession(await response.json());
    } catch {
      setError('Could not check your sign-in status. Please retry.');
    } finally { setLoading(false); }
  }

  useEffect(() => { void load(); }, []);
  useEffect(() => {
    const authError = new URL(location.href).searchParams.get('auth_error');
    if (authError) {
      const url = new URL(location.href);
      url.searchParams.delete('auth_error');
      history.replaceState(null, '', url.pathname + url.search + url.hash);
    }
  }, []);
  const [callbackError] = useState(() => {
    const code = new URL(location.href).searchParams.get('auth_error');
    return code === 'denied' ? 'Sign-in was canceled. You can try again.' : code ? 'Sign-in failed. Please try again.' : '';
  });

  // Handle expiration and sign-out from another tab without leaving a stale
  // authenticated app visible. Refreshes never write claim data.
  useEffect(() => {
    if (!session?.user) return;
    const refresh = () => { if (document.visibilityState === 'visible') void load(); };
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener('focus', refresh);
    return () => { clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, [session?.user?.id]);

  async function logout() {
    setLoggingOut(true); setError('');
    try {
      const response = await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin', headers: { 'x-csrf-token': session?.csrfToken ?? '' } });
      if (!response.ok) throw new Error('logout failed');
      setSession(previous => previous && { ...previous, user: null, csrfToken: null });
      setGeneration(value => value + 1); // discard capture, pending claims, and findings
    } catch { setError('Could not sign out. Please retry.'); }
    finally { setLoggingOut(false); }
  }

  if (!session && loading) return <main className="app"><p role="status">Checking sign-in…</p></main>;
  if (!session) return <main className="app"><p role="alert">{error}</p><button onClick={() => void load()}>Retry</button></main>;
  const allowed = !session.required || Boolean(session.user);
  return <>
    <section className="auth-panel" aria-label="Account">
      <div className="section-head">
        <div><h2>{session.user ? `Signed in as ${session.user.name}` : 'Welcome to Health Scam Checker'}</h2>
          <p>{session.user ? `Connected with ${session.user.provider === 'google' ? 'Google' : 'Facebook'}.` : session.required ? 'Sign in to check a health claim.' : 'You are using the guest demo.'}</p></div>
        {session.user && <button disabled={loggingOut} onClick={() => void logout()}>{loggingOut ? 'Signing out…' : 'Sign out'}</button>}
      </div>
      {!session.user && <div className="auth-actions">
        {session.providers.includes('google') && <a className="auth-button" href="/api/auth/google/start">Continue with Google</a>}
        {session.providers.includes('facebook') && <a className="auth-button auth-facebook" href="/api/auth/facebook/start">Continue with Facebook</a>}
      </div>}
      {!session.user && session.providers.length === 0 && <p>{session.required ? 'Sign-in is not configured. Contact the site administrator.' : 'Google and Facebook sign-in are not configured on this server.'}</p>}
      {(error || callbackError) && <p role="alert" className="error">{error || callbackError}</p>}
    </section>
    {allowed && <div key={`${session.user?.id ?? 'guest'}:${generation}`}>{children}</div>}
  </>;
}
