-- VeriHealth accounts and friends.
-- Social records contain no scans, health claims, medication data, or learning answers.

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 80),
  invite_code text not null unique default lower(substr(replace(gen_random_uuid()::text, '-', ''), 1, 16)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.friend_requests (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint friend_requests_no_self check (sender_id <> recipient_id)
);

create unique index friend_requests_unique_pair
  on public.friend_requests (least(sender_id, recipient_id), greatest(sender_id, recipient_id));
create index friend_requests_sender_idx on public.friend_requests(sender_id);
create index friend_requests_recipient_idx on public.friend_requests(recipient_id);

create table public.friendships (
  user_low uuid not null references public.profiles(id) on delete cascade,
  user_high uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_low, user_high),
  constraint friendships_canonical_order check (user_low < user_high)
);

create index friendships_user_high_idx on public.friendships(user_high);

create table public.blocks (
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  constraint blocks_no_self check (blocker_id <> blocked_id)
);

create index blocks_blocked_idx on public.blocks(blocked_id);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  candidate_name text;
begin
  candidate_name := coalesce(
    nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''),
    nullif(btrim(new.raw_user_meta_data ->> 'name'), ''),
    'VeriHealth member'
  );

  insert into public.profiles (id, display_name)
  values (new.id, left(candidate_name, 80))
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

create or replace function public.set_profile_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger profiles_set_updated_at
  before update of display_name on public.profiles
  for each row execute procedure public.set_profile_updated_at();

alter table public.profiles enable row level security;
alter table public.friend_requests enable row level security;
alter table public.friendships enable row level security;
alter table public.blocks enable row level security;

create policy "Users can read their own and connected profiles"
on public.profiles for select to authenticated
using (
  id = (select auth.uid())
  or exists (
    select 1 from public.friendships f
    where (f.user_low = (select auth.uid()) and f.user_high = profiles.id)
       or (f.user_high = (select auth.uid()) and f.user_low = profiles.id)
  )
  or exists (
    select 1 from public.friend_requests r
    where (r.sender_id = (select auth.uid()) and r.recipient_id = profiles.id)
       or (r.recipient_id = (select auth.uid()) and r.sender_id = profiles.id)
  )
  or exists (
    select 1 from public.blocks b
    where b.blocker_id = (select auth.uid()) and b.blocked_id = profiles.id
  )
);

create policy "Users can update their own profile"
on public.profiles for update to authenticated
using (id = (select auth.uid()))
with check (id = (select auth.uid()));

create policy "Request participants can read requests"
on public.friend_requests for select to authenticated
using (sender_id = (select auth.uid()) or recipient_id = (select auth.uid()));

create policy "Friends can read their friendship"
on public.friendships for select to authenticated
using (user_low = (select auth.uid()) or user_high = (select auth.uid()));

create policy "Blockers can read their own block list"
on public.blocks for select to authenticated
using (blocker_id = (select auth.uid()));

revoke all on public.profiles, public.friend_requests, public.friendships, public.blocks from anon;
revoke all on public.profiles, public.friend_requests, public.friendships, public.blocks from authenticated;
grant select (id, display_name) on public.profiles to authenticated;
grant select on public.friend_requests, public.friendships, public.blocks to authenticated;
grant update (display_name) on public.profiles to authenticated;

create or replace function public.get_my_profile()
returns table (id uuid, display_name text, invite_code text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.display_name, p.invite_code
  from public.profiles p
  where p.id = auth.uid();
$$;

create or replace function public.send_friend_request_by_code(p_invite_code text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller_id uuid := auth.uid();
  target_id uuid;
  request_id uuid;
begin
  if caller_id is null then raise exception 'Authentication required' using errcode = '28000'; end if;

  select p.id into target_id
  from public.profiles p
  where p.invite_code = lower(btrim(p_invite_code));

  if target_id is null then raise exception 'Invite code not found' using errcode = 'P0002'; end if;
  if target_id = caller_id then raise exception 'You cannot add yourself' using errcode = '23514'; end if;

  if exists (
    select 1 from public.blocks b
    where (b.blocker_id = caller_id and b.blocked_id = target_id)
       or (b.blocker_id = target_id and b.blocked_id = caller_id)
  ) then raise exception 'Friend request unavailable' using errcode = '42501'; end if;

  if exists (
    select 1 from public.friendships f
    where f.user_low = least(caller_id, target_id) and f.user_high = greatest(caller_id, target_id)
  ) then raise exception 'You are already friends' using errcode = '23505'; end if;

  if exists (
    select 1 from public.friend_requests r
    where least(r.sender_id, r.recipient_id) = least(caller_id, target_id)
      and greatest(r.sender_id, r.recipient_id) = greatest(caller_id, target_id)
  ) then raise exception 'A friend request already exists' using errcode = '23505'; end if;

  insert into public.friend_requests (sender_id, recipient_id)
  values (caller_id, target_id)
  returning id into request_id;
  return request_id;
end;
$$;

create or replace function public.respond_to_friend_request(p_request_id uuid, p_accept boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller_id uuid := auth.uid();
  request_row public.friend_requests%rowtype;
begin
  if caller_id is null then raise exception 'Authentication required' using errcode = '28000'; end if;

  select * into request_row from public.friend_requests
  where id = p_request_id for update;
  if not found or request_row.recipient_id <> caller_id then
    raise exception 'Friend request not found' using errcode = 'P0002';
  end if;

  if p_accept then
    if exists (
      select 1 from public.blocks b
      where (b.blocker_id = request_row.sender_id and b.blocked_id = request_row.recipient_id)
         or (b.blocker_id = request_row.recipient_id and b.blocked_id = request_row.sender_id)
    ) then raise exception 'Friend request unavailable' using errcode = '42501'; end if;

    insert into public.friendships (user_low, user_high)
    values (least(request_row.sender_id, request_row.recipient_id), greatest(request_row.sender_id, request_row.recipient_id))
    on conflict do nothing;
  end if;

  delete from public.friend_requests where id = p_request_id;
end;
$$;

create or replace function public.cancel_friend_request(p_request_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  delete from public.friend_requests where id = p_request_id and sender_id = auth.uid();
  if not found then raise exception 'Friend request not found' using errcode = 'P0002'; end if;
end;
$$;

create or replace function public.remove_friend(p_friend_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  delete from public.friendships
  where user_low = least(auth.uid(), p_friend_id) and user_high = greatest(auth.uid(), p_friend_id);
  if not found then raise exception 'Friendship not found' using errcode = 'P0002'; end if;
end;
$$;

create or replace function public.block_user(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare caller_id uuid := auth.uid();
begin
  if caller_id is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if caller_id = p_user_id then raise exception 'You cannot block yourself' using errcode = '23514'; end if;

  insert into public.blocks (blocker_id, blocked_id) values (caller_id, p_user_id)
  on conflict do nothing;
  delete from public.friend_requests
    where (sender_id = caller_id and recipient_id = p_user_id)
       or (sender_id = p_user_id and recipient_id = caller_id);
  delete from public.friendships
    where user_low = least(caller_id, p_user_id) and user_high = greatest(caller_id, p_user_id);
end;
$$;

create or replace function public.unblock_user(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  delete from public.blocks where blocker_id = auth.uid() and blocked_id = p_user_id;
  if not found then raise exception 'Block not found' using errcode = 'P0002'; end if;
end;
$$;

revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.set_profile_updated_at() from public, anon, authenticated;

revoke execute on function public.get_my_profile() from public, anon;

revoke execute on function public.send_friend_request_by_code(text) from public, anon;
revoke execute on function public.respond_to_friend_request(uuid, boolean) from public, anon;
revoke execute on function public.cancel_friend_request(uuid) from public, anon;
revoke execute on function public.remove_friend(uuid) from public, anon;
revoke execute on function public.block_user(uuid) from public, anon;
revoke execute on function public.unblock_user(uuid) from public, anon;

grant execute on function public.send_friend_request_by_code(text) to authenticated;
grant execute on function public.get_my_profile() to authenticated;
grant execute on function public.respond_to_friend_request(uuid, boolean) to authenticated;
grant execute on function public.cancel_friend_request(uuid) to authenticated;
grant execute on function public.remove_friend(uuid) to authenticated;
grant execute on function public.block_user(uuid) to authenticated;
grant execute on function public.unblock_user(uuid) to authenticated;
