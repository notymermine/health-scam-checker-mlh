import type { Session } from "@supabase/supabase-js";

export interface Profile {
  id: string;
  displayName: string;
  inviteCode: string;
}

export interface PersonSummary {
  id: string;
  displayName: string;
}

export interface FriendRequestSummary {
  id: string;
  person: PersonSummary;
  createdAt: string;
}

export interface SocialData {
  friends: PersonSummary[];
  incoming: FriendRequestSummary[];
  outgoing: FriendRequestSummary[];
  blocked: PersonSummary[];
}

export interface AccountController {
  configured: boolean;
  loading: boolean;
  busy: boolean;
  session: Session | null;
  profile: Profile | null;
  social: SocialData;
  message: string | null;
  /** Invite code restored after an OAuth round trip. Opaque, session-local,
   *  and only ever used to prefill the Friends form - never auto-sent. */
  pendingInvite: string | null;
  signInWithFacebook(): Promise<void>;
  signOut(): Promise<void>;
  updateDisplayName(displayName: string): Promise<void>;
  sendFriendRequest(inviteCode: string): Promise<void>;
  respondToRequest(requestId: string, accept: boolean): Promise<void>;
  cancelRequest(requestId: string): Promise<void>;
  removeFriend(friendId: string): Promise<void>;
  blockUser(userId: string): Promise<void>;
  unblockUser(userId: string): Promise<void>;
  refresh(): Promise<void>;
  clearMessage(): void;
  clearPendingInvite(): void;
}

export const EMPTY_SOCIAL: SocialData = { friends: [], incoming: [], outgoing: [], blocked: [] };
