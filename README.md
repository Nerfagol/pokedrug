# PokeDrug ⚡or💊

**PokeDrug** is a small interactive quiz-experiment:  
can you tell a **Pokémon name** from a **brand drug name**?

The project explores how similar fictional and scientific naming can sound —
and how easily our intuition gets confused between imagination and reality.

---

## 🎮 How it works
- Each round shows a name
- Choose: **⚡ Pokémon** or **💊 Drug**
- After answering, the corresponding image is revealed  
  (official Pokémon artwork, a locally generated 2D structure or a reference illustration)
- Choose an answer or select Skip. After the answer, select Next question. On a keyboard, use **1** for Pokémon, **2** for medicine and **Enter** to advance after answering.
- Open the structure viewer to zoom in. The leaderboard uses expandable rows on small screens and a full table on desktop.
- After at least 20 questions, results can be submitted to the global leaderboard
- If the leaderboard is unavailable, the quiz remains playable in practice mode

---

## 📊 Metrics
- Total accuracy
- Accuracy split by category (drugs vs Pokémon)
- Session profile with a short sarcastic interpretation
- Global Top-10 leaderboard

Split format in the leaderboard: 💊82 / ⚡41 (percentages excluding skipped questions)

---

## 🧠 Motivation
This project was built as:
- a small UX and naming experiment
- a lightweight pet project / portfolio piece
- an example of clean vanilla JS without frameworks
- a demonstration of content-first UI for technical audiences

---

## 🛠️ Tech stack
- Vanilla **HTML / CSS / ES Modules**
- **FLUX.2** front page,logo, favicon generation
- **Cloudflare Workers + D1** — leaderboard API, server-calculated scores and SQLite storage
- **PokéAPI** — official Pokémon artwork
- **RDKit.js + PubChem** — SVGs generated at build time from the catalog's SMILES, with PubChem CIDs for reference. Combination cards display separate labeled components. The Theraflu card depicts Theraflu Extra. On Detralex, hesperidin represents the other flavonoids quantified in hesperidin equivalents.
- **GitHub Pages** — static hosting
- **Node.js 24+, Wrangler and Playwright** — development and verification

---

## 🔒 Security notes
The browser sends answers to the Worker, which calculates scores against a server-issued deck. D1 enforces one result per session. The Worker validates a Cloudflare Turnstile challenge when a player sends a result to the leaderboard. Requests have size and rate limits, and remote leaderboard values render as text. Database access and the Turnstile secret stay on the server.

The answer dataset is public, so automated perfect scores remain possible. Anonymous nicknames are not verified identities. See [SECURITY.md](SECURITY.md) for the review, protections and remaining risks.

---

## Local development

Install Node.js 24 or newer, then run from the repository root:

```sh
npm ci
npm run db:migrate:local
npm run dev:api
```

In a second terminal, run `npm run dev` and open <http://127.0.0.1:4173>. The development server uses the local Worker on port 8787. No Cloudflare account is needed for local development. If the API is stopped, starting a game falls back to practice mode.

```sh
npm test
npx playwright install chromium
npm run test:browser
npm run build
npm run deploy:dry-run
```

Browser tests start their own servers and a fresh temporary D1 database; stop development servers using ports 4173/8787 before running them. `npm run build` creates `public-dist/` containing only the static frontend.

---

## 🚀 Deployment
The frontend uses **GitHub Pages** and the leaderboard uses **Cloudflare Workers + D1**. Follow the [Cloudflare setup guide](docs/cloudflare-setup.md) to connect an account, create the database and configure the public API URL.

The deployment guards reject an unset database ID or frontend API URL. An empty `LEADERBOARD_API_URL` deliberately enables practice mode. The [migration status](docs/agent/STATUS.md) distinguishes local verification from production publication.

---

## 👤 Author
[@epi_pharm](https://t.me/epi_pharm)

