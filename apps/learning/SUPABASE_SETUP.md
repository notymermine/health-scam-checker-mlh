# Supabase and Facebook setup

The code is complete, but real sign-in and friendships require a Supabase project and Facebook OAuth app. Guest learning works without either service.

## 1. Create the Supabase project and database

1. Create a project at <https://supabase.com/dashboard>.
2. Open **SQL Editor** in that project.
3. Run `supabase/migrations/202611080001_accounts_and_friends.sql` in full. Alternatively, link the Supabase CLI to the project and run `supabase db push` from `apps/learning`.
4. Confirm that `profiles`, `friend_requests`, `friendships`, and `blocks` have RLS enabled in **Database → Tables**.

The migration exposes no scan or health-information table. Social tables contain only user IDs, display names, invite codes, relationships, and timestamps. All mutations go through authenticated database functions that check `auth.uid()`. The browser role cannot insert, update, or delete relationship rows directly.

## 2. Configure application redirect URLs

In **Supabase → Authentication → URL Configuration**:

- Set the production **Site URL** to the deployed application origin.
- Add `http://localhost:5173/learning/` to **Redirect URLs** for local development.
- Add the exact deployed learning URL, such as `https://example.com/learning/`.

The app passes `/learning/` as `redirectTo`; it must be on this allow list.

## 3. Create the Facebook app

1. Go to <https://developers.facebook.com/>, open **My Apps**, and create an app.
2. Add the **Facebook Login** product or the current **Authentication and Account Creation** use case.
3. In **Supabase → Authentication → Sign In / Providers → Facebook**, copy the displayed callback URL. It normally has this exact shape:

   ```text
   https://YOUR_PROJECT_REF.supabase.co/auth/v1/callback
   ```

4. In **Facebook Login → Settings**, add that exact URL to **Valid OAuth Redirect URIs**. Do not add the Vite URL here; Facebook returns to Supabase first.
5. In the Facebook app’s authentication use case, make sure `public_profile` and `email` are both ready for testing. Supabase requires the Facebook email permission.
6. Copy the Facebook **App ID** and **App Secret** from **Settings → Basic**.
7. Enter both values only in **Supabase → Authentication → Sign In / Providers → Facebook**, enable Facebook, and save.

Never place the Facebook App Secret in a Vite environment file or repository.

## 4. Configure safe frontend variables

Copy `.env.example` to `.env.local` and fill in the project values from **Supabase → Project Settings → API**:

```sh
cp .env.example .env.local
```

```dotenv
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_REPLACE_ME
```

Use a publishable key. Do not use a Supabase secret key or legacy `service_role` key in browser code. Local `.env*` files are ignored by Git; `.env.example` remains tracked.

Restart Vite after changing environment variables.

## 5. Test with two separate Facebook accounts

Facebook apps begin in Development mode. Add two actual accounts as testers/developers under the Facebook app’s roles and have both people accept the invitations.

Use two separate browser profiles or one regular and one private browser session:

1. Sign in as Account A; set a display name and copy its invite link.
2. Sign in as Account B in the other browser profile; open A’s link and send a request.
3. Verify A can accept or decline and B can cancel before acceptance.
4. Accept a new request and verify both accounts list one another.
5. Verify a duplicate request and self-invite are rejected.
6. Remove the friendship, reconnect, then block the other account. Verify friendship and pending requests disappear and new requests are rejected.
7. Unblock and verify a new request becomes possible.
8. Sign out in both sessions and verify guest learning still works and neither account can read the social tables while signed out.

Until these external services are configured, the application correctly reports setup is required. It never simulates successful Facebook login or real friendships.

## 6. Production checklist

- Complete Facebook’s required app settings and App Review before enabling general public login; Development mode only permits app-role users.
- Add every production/staging learning callback to the Supabase redirect allow list.
- Review RLS policies and function grants after every schema change.
- Keep secret/service-role keys server-only.
- Do not add scans, claims, medication data, or other health information to the social tables.
- If authenticated learning sync is added later, create separate private tables with owner-only RLS and an explicit guest-progress merge policy.
