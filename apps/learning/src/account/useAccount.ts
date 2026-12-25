import { useCallback, useEffect, useState } from "react";
import type { Session, SupabaseClient } from "@supabase/supabase-js";
import { supabase, supabaseConfigured } from "./supabase";
import { EMPTY_SOCIAL, type AccountController, type PersonSummary, type Profile, type SocialData } from "./types";

interface ProfileRow { id: string; display_name: string; invite_code?: string }
interface RequestRow { id: string; sender_id: string; recipient_id: string; created_at: string }
interface FriendshipRow { user_low: string; user_high: string }
interface BlockRow { blocked_id: string }

// Session-local handoff for a friend invite across the OAuth redirect: the
// provider returns to /learning/ without the query string, so the code is
// parked in sessionStorage (this tab only) before leaving and restored on
// return. The code stays an opaque string - it is parsed from the current
// URL, never sent anywhere except the explicit Send request action.
const PENDING_INVITE_KEY = "hsc.pendingInvite";

function readableError(error: unknown): string {
  const message = error instanceof Error ? error.message : typeof error === "object" && error && "message" in error ? String(error.message) : "Something went wrong.";
  if (/already friends/i.test(message)) return "You are already friends.";
  if (/already exists|duplicate/i.test(message)) return "A friend request already exists.";
  if (/cannot add yourself/i.test(message)) return "You cannot add yourself.";
  if (/invite code not found/i.test(message)) return "That invite code was not found.";
  if (/unavailable/i.test(message)) return "That friendship action is unavailable.";
  return message;
}

export function inviteCodeFromInput(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  try {
    const url = new URL(trimmed);
    return (url.searchParams.get("invite") ?? "").trim().toLowerCase();
  } catch {
    return trimmed.toLowerCase();
  }
}

async function loadAccountData(client: SupabaseClient, userId: string): Promise<{ profile: Profile; social: SocialData }> {
  const [profileResult, requestsResult, friendshipsResult, blocksResult] = await Promise.all([
    client.rpc("get_my_profile"),
    client.from("friend_requests").select("id,sender_id,recipient_id,created_at").order("created_at", { ascending: false }),
    client.from("friendships").select("user_low,user_high"),
    client.from("blocks").select("blocked_id").order("created_at", { ascending: false }),
  ]);
  for (const result of [profileResult, requestsResult, friendshipsResult, blocksResult]) if (result.error) throw result.error;

  const profileRow = (profileResult.data as ProfileRow[] | null)?.[0];
  if (!profileRow?.invite_code) throw new Error("Your profile is not ready. Apply the account migration, then sign in again.");
  const requests = (requestsResult.data ?? []) as RequestRow[];
  const friendships = (friendshipsResult.data ?? []) as FriendshipRow[];
  const blocks = (blocksResult.data ?? []) as BlockRow[];
  const personIds = new Set<string>();
  for (const request of requests) personIds.add(request.sender_id === userId ? request.recipient_id : request.sender_id);
  for (const friendship of friendships) personIds.add(friendship.user_low === userId ? friendship.user_high : friendship.user_low);
  for (const block of blocks) personIds.add(block.blocked_id);

  const people = new Map<string, PersonSummary>();
  if (personIds.size) {
    const profileResult = await client.from("profiles").select("id,display_name").in("id", [...personIds]);
    if (profileResult.error) throw profileResult.error;
    for (const row of (profileResult.data ?? []) as ProfileRow[]) people.set(row.id, { id: row.id, displayName: row.display_name });
  }
  const person = (id: string): PersonSummary => people.get(id) ?? { id, displayName: "Unavailable member" };

  return {
    profile: { id: profileRow.id, displayName: profileRow.display_name, inviteCode: profileRow.invite_code },
    social: {
      friends: friendships.map((row) => person(row.user_low === userId ? row.user_high : row.user_low)),
      incoming: requests.filter((row) => row.recipient_id === userId).map((row) => ({ id: row.id, person: person(row.sender_id), createdAt: row.created_at })),
      outgoing: requests.filter((row) => row.sender_id === userId).map((row) => ({ id: row.id, person: person(row.recipient_id), createdAt: row.created_at })),
      blocked: blocks.map((row) => person(row.blocked_id)),
    },
  };
}

export function useAccount(): AccountController {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [social, setSocial] = useState<SocialData>(EMPTY_SOCIAL);
  const [loading, setLoading] = useState(supabaseConfigured);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [pendingInvite, setPendingInvite] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!supabase || !session?.user.id) return;
    try {
      const data = await loadAccountData(supabase, session.user.id);
      setProfile(data.profile);
      setSocial(data.social);
    } catch (error) {
      setMessage(readableError(error));
    }
  }, [session?.user.id]);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }
    let active = true;
    supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return;
      if (error) setMessage(readableError(error));
      setSession(data.session);
      setLoading(false);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      if (!nextSession) {
        setProfile(null);
        setSocial(EMPTY_SOCIAL);
      }
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  // Restore a parked invite once a session exists (OAuth return lands on
  // /learning/ with no query string). Runs once per sign-in.
  useEffect(() => {
    if (!session) return;
    try {
      const parked = window.sessionStorage.getItem(PENDING_INVITE_KEY);
      if (parked) {
        window.sessionStorage.removeItem(PENDING_INVITE_KEY);
        setPendingInvite(parked);
      }
    } catch {
      // Storage unavailable (private mode etc.): the invite simply does not
      // persist; the user can still paste the code manually.
    }
  }, [session]);

  const run = async (action: (client: SupabaseClient) => PromiseLike<{ error: unknown }>, success: string) => {
    if (!supabase) return;
    setBusy(true);
    setMessage(null);
    try {
      const result = await action(supabase);
      if (result.error) throw result.error;
      await refresh();
      setMessage(success);
    } catch (error) {
      setMessage(readableError(error));
    } finally {
      setBusy(false);
    }
  };

  return {
    configured: supabaseConfigured,
    loading,
    busy,
    session,
    profile,
    social,
    message,
    pendingInvite,
    async signInWithFacebook() {
      if (!supabase) return;
      setBusy(true);
      setMessage(null);
      const arrivingInvite = inviteCodeFromInput(window.location.href);
      if (arrivingInvite) {
        try { window.sessionStorage.setItem(PENDING_INVITE_KEY, arrivingInvite); } catch { /* non-fatal: see restore note */ }
      }
      const redirectTo = new URL("/learning/", window.location.origin).toString();
      const { error } = await supabase.auth.signInWithOAuth({ provider: "facebook", options: { redirectTo, scopes: "email,public_profile" } });
      if (error) {
        setMessage(readableError(error));
        setBusy(false);
      }
    },
    async signOut() {
      if (!supabase) return;
      setBusy(true);
      const { error } = await supabase.auth.signOut();
      setBusy(false);
      setMessage(error ? readableError(error) : "Signed out. Guest learning is still available.");
    },
    updateDisplayName(displayName) {
      const trimmed = displayName.trim();
      if (!session || !trimmed || trimmed.length > 80) {
        setMessage("Display name must be between 1 and 80 characters.");
        return Promise.resolve();
      }
      return run((client) => client.from("profiles").update({ display_name: trimmed }).eq("id", session.user.id), "Profile updated.");
    },
    sendFriendRequest(inviteCode) {
      const code = inviteCodeFromInput(inviteCode);
      if (!code) {
        setMessage("Enter an invite code or link.");
        return Promise.resolve();
      }
      return run((client) => client.rpc("send_friend_request_by_code", { p_invite_code: code }), "Friend request sent.");
    },
    respondToRequest(requestId, accept) {
      return run((client) => client.rpc("respond_to_friend_request", { p_request_id: requestId, p_accept: accept }), accept ? "Friend request accepted." : "Friend request declined.");
    },
    cancelRequest(requestId) {
      return run((client) => client.rpc("cancel_friend_request", { p_request_id: requestId }), "Friend request canceled.");
    },
    removeFriend(friendId) {
      return run((client) => client.rpc("remove_friend", { p_friend_id: friendId }), "Friend removed.");
    },
    blockUser(userId) {
      return run((client) => client.rpc("block_user", { p_user_id: userId }), "Member blocked.");
    },
    unblockUser(userId) {
      return run((client) => client.rpc("unblock_user", { p_user_id: userId }), "Member unblocked.");
    },
    refresh,
    clearMessage: () => setMessage(null),
    clearPendingInvite: () => setPendingInvite(null),
  };
}
