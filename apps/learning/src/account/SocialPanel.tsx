import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { AccountController, PersonSummary } from "./types";

interface SocialPanelProps {
  mode: "account" | "friends";
  account: AccountController;
  onClose(): void;
}

function SetupRequired() {
  return (
    <div className="account-empty">
      <h2>Connect Supabase to continue</h2>
      <p>Guest learning still works. Account and Friends features require the project URL, publishable key, database migration, and Facebook provider configuration.</p>
      <p>Follow <code>SUPABASE_SETUP.md</code>. Do not put the Facebook app secret or a Supabase secret/service-role key in this frontend.</p>
    </div>
  );
}

function SignIn({ account }: { account: AccountController }) {
  return (
    <div className="account-empty">
      <h2>Sign in to connect with friends</h2>
      <p>Your guest learning progress remains on this browser. Signing in does not upload scans, health information, or learning answers.</p>
      <button className="button button-primary facebook-button" disabled={account.busy} onClick={() => void account.signInWithFacebook()}>
        <span aria-hidden="true">f</span> Continue with Facebook
      </button>
    </div>
  );
}

function PersonRow({ person, children }: { person: PersonSummary; children: ReactNode }) {
  return (
    <li className="person-row">
      <span className="person-avatar" aria-hidden="true">{person.displayName.slice(0, 1).toLocaleUpperCase()}</span>
      <span className="person-name">{person.displayName}</span>
      <span className="person-actions">{children}</span>
    </li>
  );
}

function AccountView({ account }: { account: AccountController }) {
  const [displayName, setDisplayName] = useState(account.profile?.displayName ?? "");
  const [copied, setCopied] = useState(false);
  useEffect(() => setDisplayName(account.profile?.displayName ?? ""), [account.profile?.displayName]);
  if (!account.profile) return <p>Loading your profile…</p>;
  const inviteLink = `${window.location.origin}/learning/?invite=${encodeURIComponent(account.profile.inviteCode)}`;

  return (
    <div className="account-view">
      <section>
        <p className="panel-kicker">Signed in</p>
        <h2>Your account</h2>
        <form onSubmit={(event) => { event.preventDefault(); void account.updateDisplayName(displayName); }}>
          <label htmlFor="display-name">Display name</label>
          <div className="inline-form"><input id="display-name" value={displayName} maxLength={80} required onChange={(event) => setDisplayName(event.target.value)} /><button className="button button-secondary" disabled={account.busy}>Save</button></div>
        </form>
      </section>
      <section>
        <h3>Your friend invite</h3>
        <p>Share this private link with someone you know. It does not reveal your health or learning data.</p>
        <label htmlFor="invite-link">Invite link</label>
        <div className="inline-form"><input id="invite-link" readOnly value={inviteLink} /><button className="button button-secondary" type="button" onClick={async () => {
          try { await navigator.clipboard.writeText(inviteLink); setCopied(true); } catch { setCopied(false); }
        }}>{copied ? "Copied" : "Copy"}</button></div>
        <p className="invite-code">Invite code: <strong>{account.profile.inviteCode}</strong></p>
      </section>
      <button className="button button-secondary sign-out-button" disabled={account.busy} onClick={() => void account.signOut()}>Sign out</button>
    </div>
  );
}

function FriendsView({ account }: { account: AccountController }) {
  const queryInvite = useMemo(() => new URLSearchParams(window.location.search).get("invite") ?? "", []);
  const [invite, setInvite] = useState(queryInvite);
  const [confirm, setConfirm] = useState<{ kind: "remove" | "block"; person: PersonSummary } | null>(null);

  // Prefill an invite restored from an OAuth round trip (session-local
  // handoff). Consumes it so reopening the panel later does not resurrect a
  // stale code. Never auto-sends - the user still taps "Send request".
  useEffect(() => {
    if (!invite && account.pendingInvite) {
      setInvite(account.pendingInvite);
      account.clearPendingInvite();
    }
  }, [account.pendingInvite]);  // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="friends-view">
      <section>
        <p className="panel-kicker">Private connections</p>
        <h2>Friends</h2>
        <form onSubmit={(event) => { event.preventDefault(); void account.sendFriendRequest(invite).then(() => setInvite("")); }}>
          <label htmlFor="friend-invite">Invite link or code</label>
          <div className="inline-form"><input id="friend-invite" value={invite} autoComplete="off" onChange={(event) => setInvite(event.target.value)} placeholder="Paste an invite link or code" /><button className="button button-primary" disabled={account.busy || !invite.trim()}>Send request</button></div>
        </form>
      </section>

      {confirm ? (
        <div className="confirm-card" role="alertdialog" aria-labelledby="confirm-title">
          <h3 id="confirm-title">{confirm.kind === "block" ? `Block ${confirm.person.displayName}?` : `Remove ${confirm.person.displayName}?`}</h3>
          <p>{confirm.kind === "block" ? "Blocking removes any friendship or pending request and prevents new requests until you unblock them." : "They will no longer appear in your friends list."}</p>
          <div><button className="button button-secondary" onClick={() => setConfirm(null)}>Keep</button><button className="button button-primary" disabled={account.busy} onClick={() => void (confirm.kind === "block" ? account.blockUser(confirm.person.id) : account.removeFriend(confirm.person.id)).then(() => setConfirm(null))}>Confirm {confirm.kind}</button></div>
        </div>
      ) : null}

      <section><h3>Friend requests</h3>
        {account.social.incoming.length ? <ul className="people-list">{account.social.incoming.map((request) => <PersonRow key={request.id} person={request.person}><button onClick={() => void account.respondToRequest(request.id, true)}>Accept</button><button onClick={() => void account.respondToRequest(request.id, false)}>Decline</button><button onClick={() => setConfirm({ kind: "block", person: request.person })}>Block</button></PersonRow>)}</ul> : <p className="empty-list">No incoming requests.</p>}
      </section>
      <section><h3>Sent requests</h3>
        {account.social.outgoing.length ? <ul className="people-list">{account.social.outgoing.map((request) => <PersonRow key={request.id} person={request.person}><button onClick={() => void account.cancelRequest(request.id)}>Cancel</button><button onClick={() => setConfirm({ kind: "block", person: request.person })}>Block</button></PersonRow>)}</ul> : <p className="empty-list">No sent requests.</p>}
      </section>
      <section><h3>Your friends</h3>
        {account.social.friends.length ? <ul className="people-list">{account.social.friends.map((friend) => <PersonRow key={friend.id} person={friend}><button onClick={() => setConfirm({ kind: "remove", person: friend })}>Remove</button><button onClick={() => setConfirm({ kind: "block", person: friend })}>Block</button></PersonRow>)}</ul> : <p className="empty-list">No accepted friends yet.</p>}
      </section>
      {account.social.blocked.length ? <section><h3>Blocked members</h3><ul className="people-list">{account.social.blocked.map((person) => <PersonRow key={person.id} person={person}><button onClick={() => void account.unblockUser(person.id)}>Unblock</button></PersonRow>)}</ul></section> : null}
    </div>
  );
}

export function SocialPanel({ mode, account, onClose }: SocialPanelProps) {
  const panelRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Reload profile and social data each time the panel opens so a user who
  // sent or accepted a request in another tab/session sees current state.
  // Deps track open-mode and identity, not the controller object (rebuilt
  // every render).
  useEffect(() => {
    if (account.configured && account.session) void account.refresh();
  }, [mode, account.configured, account.session?.user?.id]);  // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    closeRef.current?.focus();
    const onKeyDown = (event: globalThis.KeyboardEvent) => { if (event.key === "Escape") onCloseRef.current(); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
  const trapFocus = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Tab") return;
    const focusable = [...(panelRef.current?.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])') ?? [])];
    if (!focusable.length) return;
    const first = focusable[0]!;
    const last = focusable.at(-1)!;
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  };
  return (
    <div className="panel-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <aside ref={panelRef} onKeyDown={trapFocus} className="social-panel" role="dialog" aria-modal="true" aria-label={mode === "friends" ? "Friends" : "Account"}>
        <header><strong>{mode === "friends" ? "Friends" : "Account"}</strong><button ref={closeRef} className="panel-close" onClick={onClose} aria-label="Close panel">×</button></header>
        <div className="panel-body">
          {account.message ? <div className="account-message" role="status"><span>{account.message}</span><button onClick={account.clearMessage} aria-label="Dismiss message">×</button></div> : null}
          {!account.configured ? <SetupRequired /> : account.loading ? <p>Checking your account…</p> : !account.session ? <SignIn account={account} /> : mode === "account" ? <AccountView account={account} /> : <FriendsView account={account} />}
        </div>
      </aside>
    </div>
  );
}
