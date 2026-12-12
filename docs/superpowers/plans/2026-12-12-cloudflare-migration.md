# Cloudflare Migration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Replace Supabase with a tested Cloudflare leaderboard and remediate concrete security risks.

**Architecture:** A public Worker owns session issuance, score calculation and D1 persistence. The browser uses a small fetch client and retains an offline practice path. Independent security review follows integrated tests.

**Tech Stack:** Vanilla JavaScript, Workers, D1/SQLite, pinned Wrangler, Node tests and Playwright.

**Spec:** `docs/superpowers/specs/2026-12-12-cloudflare-design.md`

## Global Constraints

- Preserve GitHub Pages and existing Russian UI; use no runtime third-party script SDK.
- Sessions expire after two hours; exactly one immutable leaderboard result per session.
- Answers contain 20–100 ordered outcomes; request stream limit is 16 KiB; public GET limit is 1–10.
- Production origins are https://pokedrug.com and https://nerfagol.github.io; loopback belongs only to local development.
- Rate limits: reads 60/minute/IP, sessions 10/minute/IP, scores 5/minute/IP; do not store IP or user agent.
- No production credentials, deployments or old database mutations during local testing.

## Review Focus

- Simultaneous retries must store only one result, with changed retries rejected (Task 1).
- Truncated/oversized streamed JSON and forged result fields must fail before insertion (Task 1).
- An unavailable API must leave practice play and local results usable (Task 2).
- Hostile data in any leaderboard cell must remain text (Task 2).
- Late responses after restart and repeated Enter must not submit or display the wrong session (Task 2).

## Task 1: Worker and private persistence

**Owner:** backend implementer. **Files:** `worker/**`, `migrations/**`, `tests/api/**`, `wrangler.jsonc`.

**Interfaces:** Worker default export `{ fetch(request, env), scheduled(controller, env, ctx) }`; `env.DB` plus `READ_LIMITER`, `SESSION_LIMITER`, `SCORE_LIMITER`, `ALLOWED_ORIGINS`. Endpoint request/response shapes are defined in the spec and consumed by Task 2.

- [x] Write failing tests for session creation, canonical scoring, strict schema/origin/body limits, replay/concurrency, missing bindings, SQL constraints and expired-session cleanup; use real SQLite behind a D1-compatible test adapter.
- [x] Run `node --test --test-isolation=none tests/api/*.test.js` and record expected missing-behavior failures.
- [x] Implement modular Worker routing/validation/scoring/persistence and migrations, with production and local Wrangler environments.
- [x] Run API tests and hand off exact runtime/config requirements for integrated Wrangler checks.
- [x] Resolve independent reviewer findings and record verification.

## Task 2: Browser integration and security fixes

**Owner:** primary. **Files:** `app/**`, `main.js`, `index.html`, `styles.css`, `tests/client/**`, `tests/browser/**`, `scripts/**`, `package.json`, lockfile, `.gitignore`, Playwright config.

**Interfaces:** `createLeaderboardClient({ baseUrl, fetchImpl })` returns `fetchTop(limit)`, `createSession()` and `insertEntry(payload)`, each resolving `{ data, error }`. Controller receives `createSession` and uses the Task 1 contract. Session IDs stay in memory.

- [x] Write and run failing tests for safe rendering, client validation/error handling, duplicate submission, session restart isolation and practice mode.
- [x] Replace Supabase imports/config with fetch integration, wire server deck and raw answer submissions, remove user-agent collection, and record skipped cards.
- [x] Apply textContent rendering and CSP; fix asynchronous image ownership and modal submission guards in touched flows.
- [x] Run client/API suites and browser checks against real local Worker/D1; verify the complete start→answer→submit→leaderboard path.

## Task 3: Delivery, deployment and review

**Owner:** primary; independent reviewer owns read-only review. **Files:** `README.md`, `SECURITY.md`, `.github/workflows/**`, `docs/agent/STATUS.md`, this spec/plan.

- [x] Add reproducible local setup, CI, security findings and remaining limitations, and exact free-plan deployment instructions.
- [x] Run complete automated suites, Wrangler dry-run, npm audit, and inspect final diff/configuration.
- [x] Obtain independent review and fix material findings with regression tests.
- [ ] Prepare a reviewable branch/PR as available. Deploy only after account authentication is available and final configuration is concrete; otherwise record precise remaining steps.

Execution choice: one backend implementer with disjoint ownership, primary browser/integration work, and an independent security reviewer. The user's explicit request to switch after selecting Workers+D1 is the authorization to execute; no repeated design-permission gate is added.
