# Learning app

An isolated React + TypeScript + Vite educational section mounted at `/learning/`. It uses browser-local, versioned progress storage and does not send account or learning data to a backend.

```sh
cd apps/learning
npm install
npm run dev
```

Open the URL printed by Vite, normally `http://localhost:5173/learning/`.

The future main frontend can link to `/learning/`. A production web server should serve this app's built `dist/` directory at that path and fall back to its `index.html` for `/learning/*` routes.

The supplied question bank and module articles are integrated directly from the `content ` directory. See `CONTENT_GUIDE.md` for the supported formats, matching rules, and progress behavior.

## Host application integration

This checkout contains the reusable `packages/multimodal-capture` scanner widget but no complete VeriHealth application shell, Scan route, or Library route. The learning header therefore renders Learn as the only active destination and does not navigate to invented scanner routes.

When the host frontend lands:

1. Replace `AppHeader` in `src/App.tsx` with the host's shared header, or move it into a shared package.
2. Add the existing `/learning/` destination to that header beside the host's real Scan and Library routes.
3. Keep the current local progress adapter as the guest fallback; authenticated progress synchronization needs an explicit merge policy and server-side authorization.

Account and Friends use Supabase Auth/Postgres with Facebook as the OAuth provider. The implementation includes profiles, private invite codes, friend requests, accepted friendships, blocking, RLS, and ownership-checking database functions. No sample people or fake social login are included. Follow `SUPABASE_SETUP.md` to configure the external dashboards.
