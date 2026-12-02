# REELMATES

**Your people. Your movies. Your next movie night.**

A private cinema club for friends: a shared monthly movie calendar, a TMDB-powered movie search, a
group watchlist, watch history, reactions and a monthly recap.

## Stack

- **React + TypeScript + Vite** single-page frontend (no UI framework, hand-written design system).
- **Cloudflare Worker** API (`worker/`) serving the built SPA and every `/api/*` route.
- **D1** (SQLite) for users, sessions, clubs, memberships, scheduled movies, watchlist, reactions,
  month picks and activity.
- **First-party accounts** — username and password with PBKDF2-SHA256 hashing, server-side sessions in
  D1, and an HttpOnly session cookie.
- **Freebuff Sites realtime** for live club updates (with polling as a fallback).
- **TMDB** for search, posters, backdrops, ratings, genres and runtime.

The schema is created lazily on the first request, so a fresh database just works.

## Local development

```sh
npm install
npm run build          # bundles the Worker into dist-worker/ and the SPA into dist/

# terminal 1 — platform realtime helper
npx wrangler dev --local -c freebuff-realtime/wrangler.jsonc --port 8788 --inspector-port 9230

# terminal 2 — API + built assets on http://localhost:8787
npx wrangler dev --local --port 8787 --inspector-port 9229

# terminal 3 — hot-reloading UI on http://localhost:3000 (proxies /api, /auth and realtime)
npx vite
```

`wrangler.jsonc` holds the local D1 and REALTIME bindings. Rebuild before restarting the Worker after
Worker changes; `wrangler dev` serves the bundled `dist-worker/worker.js`, not the TypeScript source.

- `node scripts/smoke.mjs` — end-to-end club, calendar and watchlist API checks.
- `node scripts/cinema-smoke.mjs` — 32 Cinema checks (add `CINEMA_SLOW=1` for stale-host takeover).
- `node scripts/security-smoke.mjs` — headers, CSRF, throttling, recovery, password and session checks.

## TMDB key

Live search, posters and backdrops use a TMDB API key (v3 key or v4 read access token):

- **Hosted:** Sites → your site → Secrets → add `TMDB_API_KEY`, then redeploy.
- **Local:** put `TMDB_API_KEY=...` in a gitignored `.dev.vars` file at the project root.

The bundled 73-film catalogue already carries real TMDB posters, backdrops and metadata (generated
once with `node scripts/enrich-posters.mjs`), so Discover, search suggestions and every calendar
thumbnail look complete even before a key is configured. A key simply makes search live across the
whole TMDB database.

## The Cinema

Each club can have one active screening. The lobby shows whether the room is empty, waiting or
screening, who is inside, and who is hosting. Host controls are enforced by the Worker, not the UI.

There are two screening modes:

- **Synchronized source** — the host supplies a legally accessible direct MP4 or HLS URL. Everyone
  streams it independently; only playback state travels over realtime. HLS.js exposes Auto/1080p/
  720p/480p/360p quality levels, and the player corrects drift against the host's clock.
- **Host broadcast** — the host shares a tab, window or screen through LiveKit Cloud, which provides
  simulcast, adaptive layers and reconnection. The Worker signs short-lived, host-scoped room tokens;
  viewers never receive publish permission. Media never passes through D1, Worker responses or the
  realtime room.

Broadcast needs these variables (Sites → Secrets for hosted, `.dev.vars` locally):

```
LIVEKIT_URL=wss://your-project.livekit.cloud
LIVEKIT_API_KEY=...
LIVEKIT_API_SECRET=...
```

The Cinema is fully usable without LiveKit in synchronized mode. Chat, presence, reactions, host
heartbeats, the 60-second stale-host takeover and the floating mini-player all use the existing
Freebuff realtime room with polling fallback. No video is recorded or stored.

Run `node scripts/cinema-smoke.mjs` against a local Worker on port 8787 for the 32 cinema checks, or
`CINEMA_SLOW=1 node scripts/cinema-smoke.mjs` to add the 62-second stale-host takeover check.

## Accounts and recovery

Passwords must be 10–128 characters and are stored as PBKDF2-SHA256 hashes with a per-user salt.
There is no email address on an account, so recovery uses a one-time code instead of an email link:

- Registration shows a 16-character recovery code once (for example `269J-WJQY-7SFY-RYNX`). It is
  stored only as a salted PBKDF2 hash. The user must save it.
- **Forgot your password?** takes the username, recovery code and a new password. A correct code
  consumes itself, revokes every existing session, signs the user in and issues a fresh recovery code.
- Profile → Account security can change the password (revoking every other session) and generate a
  new recovery code after confirming the current password. Generating one invalidates the old code.

Login, registration, recovery, password change and club joins are rate limited per IP and username
in D1. Authentication failures are deliberately generic so usernames cannot be enumerated. Every
mutation requires a same-origin request, JSON content type and a body under 256 KiB.

Responses carry a restrictive Content-Security-Policy, `nosniff`, a referrer policy, a permissions
policy and `noindex`; sessions use `HttpOnly`, `SameSite=Lax` cookies with `Secure` on HTTPS. Plain
HTTP requests reported by Cloudflare are redirected to HTTPS with HSTS.

## Deploying

`npm run build`, then deploy with the `deploy.json` manifest (Worker module + `dist` assets, SPA
fallback, realtime enabled). The preview environment already has a D1 `DB` binding; add the
`TMDB_API_KEY` secret before publishing for live search.

## Notes

- Accounts are username + password. Passwords are hashed with PBKDF2-SHA256 and a per-user salt;
  sessions are rows in D1 referenced by an HttpOnly `rm_sid` cookie that lasts 90 days.
- Realtime broadcasts are best effort. Every mutation also lands in D1 immediately and the client
  polls when the socket is unavailable, so two people always converge.
- Invitations use a private 6-character code and a `/join/<code>` link. Admins can rotate the code,
  promote members and remove people.
