import { describe, expect, it } from "vitest";
import migration from "../supabase/migrations/202611080001_accounts_and_friends.sql?raw";
import { inviteCodeFromInput } from "../src/account/useAccount";

describe("account and Friends security contract", () => {
  it("accepts either a raw invite code or an invite link", () => {
    expect(inviteCodeFromInput("  A1B2C3  ")).toBe("a1b2c3");
    expect(inviteCodeFromInput("https://example.test/learning/?invite=ABCDEF")).toBe("abcdef");
    expect(inviteCodeFromInput("https://example.test/learning/")).toBe("");
  });

  it("enables RLS on every social table and grants no anonymous table access", () => {
    for (const table of ["profiles", "friend_requests", "friendships", "blocks"]) {
      expect(migration).toContain(`alter table public.${table} enable row level security;`);
    }
    expect(migration).toContain("revoke all on public.profiles, public.friend_requests, public.friendships, public.blocks from anon;");
    expect(migration).not.toMatch(/grant\s+(select|insert|update|delete|all)[^;]*\s+to\s+anon/i);
  });

  it("keeps relationship mutations behind authenticated ownership-checking functions", () => {
    for (const fn of ["send_friend_request_by_code", "respond_to_friend_request", "cancel_friend_request", "remove_friend", "block_user", "unblock_user"]) {
      expect(migration).toContain(`function public.${fn}`);
      expect(migration).toContain(`grant execute on function public.${fn}`);
    }
    expect(migration).toContain("if target_id = caller_id then raise exception 'You cannot add yourself'");
    expect(migration).toContain("A friend request already exists");
    expect(migration).toContain("request_row.recipient_id <> caller_id");
    expect(migration).toContain("sender_id = auth.uid()");
  });

  it("does not create health or scan storage in the social migration", () => {
    expect(migration).not.toMatch(/create table public\.(scans|claims|health_information|medications)/i);
  });
});
