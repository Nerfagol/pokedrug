# Cloudflare leaderboard migration

## Intent and scope

The user chose Cloudflare Workers and D1 to replace Supabase while retaining a shared leaderboard and asked for a security review. Keep the vanilla JavaScript quiz and GitHub Pages hosting. Prepare, test, and independently review the implementation before connecting the user's new Cloudflare account and deploying. No paid subscription is required for the planned initial setup.

## Approaches

- Browser-only personal records remove the backend but lose the requested shared leaderboard.
- A self-hosted API and SQLite require server administration.
- **Chosen by the user:** a Cloudflare Worker and D1, with no database credentials or third-party SDK in the browser.

The following security and integration details are implementation choices made under the authorized migration and review scope.

## Contract

All endpoints use JSON `{ data: ... }` on success or `{ error: { code, message } }` on failure. Public API base URL is configured in `app/config.public.js`; an empty value disables online submission and leaves the quiz playable in practice mode.

- `GET /leaderboard?limit=10`: integer limit 1–10; returns only nickname, score, answered, accuracy, acc_drug, acc_pokemon, max_streak and created_at. Preserve the existing score/answered/accuracy descending, creation-time ascending ordering.
- `POST /sessions` with `{}`: returns `session_id` (random UUID), `question_ids` (100 unique canonical IDs in server-selected order), and `expires_at` (ISO UTC timestamp). Store the private authoritative deck including truth types in D1. Expire sessions after two hours. IDs are `pokemon:<lowercase name>` or `drug:<numeric id>`.
- `POST /scores` with exactly `{ session_id, nickname, answers }`: answers are a contiguous prefix of the session deck, containing 20–100 `{ question_id, choice }` objects. Choice is `pokemon`, `drug`, or `skip`. Nickname is 1–20 Unicode code points of letters, numbers, underscore or hyphen. Server derives all metrics; reject supplied aggregate fields and malformed or reordered answers. Processed count includes skips, while category accuracy excludes skips, matching the existing metric definition.
- Successful score submission returns the public row under `data`. One row per session, enforced by a unique database constraint. Retrying the identical normalized submission returns the existing result. Changing a previously submitted result returns 409. Expired or unknown sessions cannot submit.

## Security requirements

- Prepared SQL and database constraints; no dynamic SQL from clients.
- Bound actual streamed JSON bodies to 16 KiB; require application/json, plain object shapes and known keys. Validate before expensive DB work.
- Explicit production browser origins: `https://pokedrug.com` and `https://nerfagol.github.io`. Local development origins are configured separately. Require an allowed Origin for writes; no wildcard CORS, no cookies. CORS is not authentication.
- Cloudflare rate-limit bindings protect reads (60/minute/IP), new sessions (10/minute/IP), and score writes (5/minute/IP). Apply before body/DB work. Use Cloudflare's client-IP header only; do not persist IP or user agent. Missing IP shares a conservative fallback bucket. Missing bindings fail closed. Limits are approximate per Cloudflare location, not global guarantees.
- Keep bearer session IDs in memory and request bodies, never URLs, localStorage, rendered leaderboard rows or application logs. Session and score responses are no-store. Return generic public failures, not database internals.
- Scheduled deletion of expired private sessions, indexed leaderboard ordering, and pagination limits bound routine work. Stored historical leaderboard growth still needs monitoring.
- Render every remote leaderboard cell with textContent; remove remote executable CDN imports and add a restrictive script policy compatible with GitHub Pages. Preserve external artwork functionality.
- Guard duplicate Enter/click submission, freeze the submitted result, and prevent an old request from changing a restarted game.

## Frontend behavior

Start requests an online session. If unavailable or unconfigured, start a visibly marked practice game, show local results, and disable publishing. Navigation past an unanswered card records a skip so the submitted answers form a contiguous deck prefix. Back navigation reviews immutable prior answers. Results use the same definitions as the API. Image requests may not mutate a later card. API failures use friendly Russian messages, and local results remain visible if publishing fails.

## Verification and deployment

Use Node's test runner for backend validation and real SQLite-backed persistence checks. Exercise the actual Worker and local D1 under Wrangler, and browser flows under Playwright. Add CI, pin tooling versions and audit dependencies. Independent review covers the final API trust boundary, persistence, rendering and deployment configuration.

Production publication requires the user's Cloudflare sign-in, real D1 database ID, remote migration, Worker deployment, and configuring the resulting API URL before publishing the frontend. Keep main unchanged until the result is reviewable. The original Supabase project may be unavailable; do not claim old rows were migrated or delete the old database. Document an optional safe export/import path if existing records need preservation.

## Limits

The public quiz dataset permits bots to calculate correct answers. Server calculation blocks arbitrary metric payloads but does not prove human play. Anonymous nicknames are not identity verification. Rate limits reduce abuse, not distributed bot traffic or all quota exhaustion. GitHub Pages cannot set every HTTP security header; document the residual framing limitation.
