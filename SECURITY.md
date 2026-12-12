# Security review

This review covers the repository migration from Supabase to Cloudflare Workers and D1. It does not audit the original hosted database, Cloudflare account settings, or third-party infrastructure. Production deployment status is tracked in [docs/agent/STATUS.md](docs/agent/STATUS.md).

## Issues addressed

| Original issue | Change and verification |
| --- | --- |
| The browser submitted all score metrics directly; the repository contained no maintained server enforcement. | The Worker calculates metrics against its stored deck and rejects supplied aggregates, invalid choices and reordered answers. API and real Worker/D1 tests cover these rules. |
| Four leaderboard fields were inserted into HTML without escaping. Actual exploitation through the old database depended on its column types. | Every remote cell uses `textContent`. A browser test injects HTML-shaped values into all displayed fields and verifies that no elements are created. |
| Enter could submit again while a save was pending. | Client guards prevent duplicate pending requests; a unique session constraint and an atomic insert enforce one immutable result. Identical retries return the saved result; changed retries return 409. |
| User-agent collection contradicted the privacy notice. | User agents are no longer collected. The notice now describes temporary sessions and public results. |
| The Supabase SDK loaded executable code from mutable CDN URLs. | The browser uses native fetch and local modules. Development dependencies are pinned in the lockfile; CI audits them. |
| GitHub Pages allowed HTTP despite an approved HTTPS certificate. | HTTPS enforcement was enabled during deployment; an HTTP request now returns a 301 redirect to HTTPS. |

## API and data protections

- JSON bodies are limited to 16 KiB of actual streamed bytes. Content type, object keys, UUIDs, nickname characters and length, answer count and ordered question IDs are validated.
- SQL uses prepared statements and database constraints. The server checks expiration at insertion. A snapshot of each issued deck keeps grading consistent if the dataset later changes.
- Cloudflare rate-limit bindings cover reads (60/minute/IP), session creation (10/minute/IP) and score submission (5/minute/IP). Missing bindings fail closed. Limits are approximate per Cloudflare location, not globally exact quotas.
- Production writes require an allowed browser Origin. CORS uses exact origins and no credentials. **CORS is not authentication:** non-browser clients can forge an Origin.
- Random session IDs act as temporary bearer credentials. The frontend keeps them in memory and sends them in request bodies, never query strings or persistent browser storage. Leaderboard and score responses omit session IDs, decks and submission hashes. Session creation intentionally returns its bearer ID and ordered question IDs. Responses are `no-store`; errors omit database internals.
- The application does not persist IP addresses or user agents. Cloudflare sees network information when it serves requests, applies rate limits and runs the Turnstile challenge. Third-party artwork services also receive image requests.
- New production scores require a successful Turnstile Siteverify response for the requesting hostname, the `save_score` action and a SHA-256 tag bound to that game session. The Worker sends the challenge token and server secret over HTTPS. It keeps both values out of public responses, the database and application logs. A failed or unavailable verification leaves the player's local results available for another attempt.
- Sessions expire after two hours and are deleted by the hourly cron, normally within three hours of creation. Cloudflare backup retention is separate from live-table deletion. Public results retain the nickname, computed metrics and timestamp; private deduplication fields retain a session ID and submission hash. Raw submitted answers are not stored.
- Worker observability is disabled and application code does not log request bodies. If monitoring is enabled later, keep tokens and answers out of logs.

## Frontend and deployment protections

The Content Security Policy permits local scripts and the Cloudflare Turnstile script and frame host. The interface loads the challenge when the player sends a result to the leaderboard. The policy also restricts API and image hosts, and the referrer policy is `no-referrer`. An unavailable API leaves a clearly labeled practice game with local results.

`npm run build` produces only approved static files in `public-dist/`. Wrangler files, local databases, environment files, tests and backend code are excluded. The Pages workflow publishes this artifact; CI needs no Cloudflare secrets. GitHub Actions use pinned commit references and scoped permissions. Production commands reject placeholder configuration.

## Remaining risks and operating decisions

- **Automated scores:** the answer corpus is public. Server grading, Turnstile and rate limits reduce automated submissions. Players and bots that pass the challenge can still look up answers.
- **Anonymous content:** nicknames are not verified identities. Allowed characters prevent markup injection, not impersonation or offensive names. There is no moderator UI.
- **Storage and quotas:** public leaderboard history grows indefinitely. Monitor D1 storage and Worker usage. Free limits can make the leaderboard unavailable when exhausted; practice mode still works.
- **GitHub Pages headers:** a meta CSP cannot enforce `frame-ancestors`. The site still lacks a server-level anti-framing policy. Inline styles are allowed for the existing UI; inline scripts are blocked. Additional headers require a hosting/proxy change.
- **Legacy Supabase API:** the old project is paused and its public endpoint no longer serves results. Fourteen historical scores were imported from a saved export. They predate server grading and Turnstile verification.
- **Content accuracy:** this quiz is entertainment. Drug descriptions and artwork are not clinically validated guidance; external assets can change or become unavailable.

## Verification

Run `npm test`, `npm run test:browser`, `npm run build`, `npm run deploy:dry-run` and `npm audit`. Browser tests use a fresh temporary local D1 database, including a real Worker submission and retry flow. Abuse and injection tests must remain local; they are not a reason to write fake scores to the public leaderboard.
