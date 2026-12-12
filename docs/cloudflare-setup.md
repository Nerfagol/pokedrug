# Cloudflare setup

The frontend runs on GitHub Pages. Cloudflare provides the Worker API, D1 database and Turnstile challenge. This setup is available within the free [Workers](https://developers.cloudflare.com/workers/platform/pricing/), [D1](https://developers.cloudflare.com/d1/platform/pricing/) and [Turnstile](https://developers.cloudflare.com/turnstile/plans/) limits.

## 1. Connect your account

From the repository root, after `npm ci`:

```sh
npx wrangler login --device --scopes account:read user:read workers_scripts:write d1:write challenge-widgets.write
```

Open the verification URL printed by Wrangler, enter its short-lived code, and approve the request while signed into the intended Cloudflare account. These permissions allow managing Workers, D1 and Turnstile widgets. Credentials stay in Wrangler's local configuration. Keep API tokens and Turnstile secrets outside the repository.

If this is your first Worker, Cloudflare may ask you to choose a `workers.dev` subdomain. In the dashboard, use **Workers & Pages** to complete that setup. No DNS change or domain transfer is needed.

## 2. Create and migrate D1

The following commands create production resources in the connected account:

```sh
npx wrangler d1 create pokedrug --location weur
```

Copy the returned database UUID into the **top-level** `d1_databases[0].database_id` in `wrangler.jsonc`. Keep the local environment's placeholder; it isolates local development. The database ID is a public identifier, not a credential.

Check `ALLOWED_ORIGINS`: it contains exact origins for `https://pokedrug.com` and `https://nerfagol.github.io`. Add another origin only if you serve the frontend there. Rate-limit namespace IDs 1001–1003 should not be reused by unrelated applications in the same account.

In **Turnstile** in the Cloudflare dashboard, create a **Managed** widget for the frontend hostnames. Set its public `TURNSTILE_SITE_KEY` in `wrangler.jsonc`, and store the secret as the Worker's `TURNSTILE_SECRET_KEY`. For the first deployment, you can pass a private JSON file with that single key using `npm run deploy -- --secrets-file /private/path/worker-secrets.json`. Later deployments preserve the existing Worker secret. Local development and tests explicitly set `TURNSTILE_MODE=off`.

```sh
npm run deploy:check
npm run db:migrate:remote
npm run deploy
```

Wrangler prints the deployed HTTPS Worker URL. `GET /leaderboard?limit=10` should return `{"data":[]}` on a fresh database. The hourly cron removes expired private sessions; public leaderboard rows remain.

## 3. Configure and publish the frontend

Replace the example URL with the URL printed by deployment:

```sh
npm run configure:api -- https://pokedrug-api.YOUR-SUBDOMAIN.workers.dev
npm run deploy:frontend:check
npm run build
```

The configure command updates both the public URL and the browser Content Security Policy. Do not add database credentials: the browser needs only the public API origin.

Commit and review the changes before publishing. To publish only the allowlisted `public-dist/` artifact, set the repository's **Settings → Pages → Source → GitHub Actions**, then run **Actions → Publish frontend → Run workflow** on `main`. The workflow is manual and rejects branches other than `main`. The CI workflow validates pull requests and pushes without Cloudflare credentials.

If the repository currently publishes a branch, its existing deployment mode remains active until changed. Publishing only `public-dist/` avoids exposing backend source, development configuration or future local files as site assets.

## Existing Supabase data

The new database starts empty. Existing Supabase scores are **not** imported by these commands. If historical scores matter, first export and retain a backup from the old project. Importing old browser-calculated aggregates as newly verified sessions would misrepresent their provenance; preserve them in a separate archive or implement an explicitly labeled legacy import.

After validating the new deployment and preserving any required data, disable obsolete anonymous access in Supabase. Removing its SDK and public key from the frontend does not retire its API. Do not delete the old project as part of an unverified cutover.

See [SECURITY.md](../SECURITY.md) for abuse limits and [migration status](agent/STATUS.md) for completed and pending work.
