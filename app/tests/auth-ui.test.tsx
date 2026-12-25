// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { AuthGate } from '../src/AuthGate';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const guest = { required: true, providers: ['google', 'facebook'], user: null, csrfToken: null };

describe('sign-in UI', () => {
  it('gates the app and presents both provider links', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(guest))));
    render(<AuthGate><p>Private capture</p></AuthGate>);
    expect(await screen.findByRole('link', { name: 'Continue with Google' })).toHaveAttribute('href', '/api/auth/google/start');
    expect(screen.getByRole('link', { name: 'Continue with Facebook' })).toHaveAttribute('href', '/api/auth/facebook/start');
    expect(screen.queryByText('Private capture')).not.toBeInTheDocument();
  });

  it('shows signed-in content and clears it after logout', async () => {
    const mock = vi.fn(async (path: string) => new Response(JSON.stringify(path.endsWith('logout') ? { ok: true } : { ...guest, user: { id: 'google:1', provider: 'google', name: 'Test User' }, csrfToken: 'csrf-value' })));
    vi.stubGlobal('fetch', mock);
    render(<AuthGate><p>Private capture</p></AuthGate>);
    expect(await screen.findByText('Private capture')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(screen.queryByText('Private capture')).not.toBeInTheDocument());
    expect(mock).toHaveBeenLastCalledWith('/api/auth/logout', expect.objectContaining({ method: 'POST', headers: { 'x-csrf-token': 'csrf-value' } }));
  });

  it('fails closed on session lookup errors and supports retry', async () => {
    const mock = vi.fn().mockResolvedValueOnce(new Response('{}', { status: 503 })).mockResolvedValue(new Response(JSON.stringify({ ...guest, required: false, providers: [] })));
    vi.stubGlobal('fetch', mock);
    render(<AuthGate><p>Guest capture</p></AuthGate>);
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not check');
    expect(screen.queryByText('Guest capture')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Guest capture')).toBeInTheDocument();
  });

  it('keeps the authenticated app visible when logout fails and offers retry', async () => {
    vi.stubGlobal('fetch', vi.fn(async (path: string) => new Response(JSON.stringify({ ...guest, user: { id: 'facebook:1', name: 'Test', provider: 'facebook' }, csrfToken: 'csrf' }), { status: path.endsWith('logout') ? 503 : 200 })));
    render(<AuthGate><p>Private capture</p></AuthGate>);
    fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not sign out');
    expect(screen.getByText('Private capture')).toBeInTheDocument();
  });
});
