import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Mock the Supabase client module: the account controller consumes
// supabase/auth/rpc entirely through this seam, so these tests exercise the
// real React flow (OAuth handoff, panel behavior) against a scripted client.
const oauthCalls: { options: { provider: string; options?: { redirectTo?: string } } }[] = [];
const rpcCalls: { fn: string }[] = [];
let authListener: ((event: string, session: unknown) => void) | null = null;

const profileRow = { id: "user-1", display_name: "Kevin", invite_code: "kev123" };
const session = { user: { id: "user-1" }, access_token: "token" };

function mockSupabaseClient() {
  const ordered = (value: unknown[]) => ({
    order: () => Promise.resolve({ data: value, error: null }),
    then: (resolve: (v: { data: unknown[]; error: null }) => unknown) => resolve({ data: value, error: null }),
  });
  return {
    auth: {
      getSession: () => Promise.resolve({ data: { session: null }, error: null }),
      onAuthStateChange: (cb: (event: string, s: unknown) => void) => {
        authListener = cb;
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      },
      // Do NOT navigate: the real provider redirect is out of scope for jsdom.
      signInWithOAuth: (options: { provider: string; options?: { redirectTo?: string } }) => {
        oauthCalls.push({ options });
        return Promise.resolve({ data: {}, error: null });
      },
      signOut: () => Promise.resolve({ error: null }),
    },
    rpc: (fn: string) => {
      rpcCalls.push({ fn });
      if (fn === "get_my_profile") return Promise.resolve({ data: [profileRow], error: null });
      return Promise.resolve({ data: [], error: null });
    },
    from: () => ({ select: () => ({ ...ordered([]), in: () => ordered([]) }) }),
  };
}

vi.mock("../src/account/supabase", () => ({
  supabaseConfigured: true,
  supabase: mockSupabaseClient(),
}));

import { App } from "../src/App";

async function signIn() {
  await act(async () => { authListener?.("SIGNED_IN", session); });
}

beforeEach(() => {
  oauthCalls.length = 0;
  rpcCalls.length = 0;
  authListener = null;
  window.sessionStorage.clear();
});

afterEach(() => {
  window.sessionStorage.clear();
});

describe("invite survives the Facebook OAuth round trip", () => {
  it("parks the invite code in sessionStorage before redirecting to the provider", async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, "", "/learning/?invite=AbC123");
    render(<App />);

    // The invite query already auto-opens the Friends panel on arrival.
    await user.click(screen.getByRole("button", { name: "Close panel" }));
    await user.click(screen.getByRole("button", { name: "Account — Sign in" }));
    await user.click(screen.getByRole("button", { name: /continue with facebook/i }));

    expect(oauthCalls).toHaveLength(1);
    expect(oauthCalls[0].options.provider).toBe("facebook");
    expect(oauthCalls[0].options.options?.redirectTo).toBe(`${window.location.origin}/learning/`);
    expect(window.sessionStorage.getItem("hsc.pendingInvite")).toBe("abc123");
  });

  it("restores the invite on OAuth return: reopens Friends and prefills the field without sending", async () => {
    window.history.replaceState({}, "", "/learning/"); // provider return URL has no query
    window.sessionStorage.setItem("hsc.pendingInvite", "abc123");
    render(<App />);
    await act(async () => {});  // flush the initial getSession() promise first
    await signIn();
    const field = await screen.findByLabelText("Invite link or code");
    await waitFor(() => expect(field).toHaveValue("abc123"));
    expect(screen.getByRole("dialog", { name: "Friends" })).toBeInTheDocument();
    // Restored and consumed: the storage slot and the parked state are gone.
    expect(window.sessionStorage.getItem("hsc.pendingInvite")).toBeNull();
    // No friend-request RPC fired on its own.
    expect(rpcCalls.filter((c) => c.fn === "send_friend_request_by_code")).toHaveLength(0);
  });

  it("does not reopen the Friends panel on every render after the code is consumed", async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, "", "/learning/");
    window.sessionStorage.setItem("hsc.pendingInvite", "abc123");
    render(<App />);
    await act(async () => {});
    await signIn();

    await screen.findByRole("dialog", { name: "Friends" });
    await user.click(screen.getByRole("button", { name: "Close panel" }));
    expect(screen.queryByRole("dialog", { name: "Friends" })).not.toBeInTheDocument();

    // A new session event (e.g. token refresh) must not resurrect the invite.
    await act(async () => { authListener?.("TOKEN_REFRESHED", session); });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByRole("dialog", { name: "Friends" })).not.toBeInTheDocument();
  });
});

describe("social panel refresh-on-open", () => {
  it("reloads profile and social data when the panel opens", async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, "", "/learning/");
    render(<App />);
    await act(async () => {});
    await signIn();
    await screen.findByRole("button", { name: "Account — Kevin" });

    const before = rpcCalls.filter((c) => c.fn === "get_my_profile").length;
    await user.click(screen.getByRole("button", { name: "Friends" }));
    await waitFor(() =>
      expect(rpcCalls.filter((c) => c.fn === "get_my_profile").length).toBeGreaterThan(before),
    );
  });
});
