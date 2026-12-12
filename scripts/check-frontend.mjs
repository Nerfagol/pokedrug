import { LEADERBOARD_API_URL } from "../app/config.public.js";
import { normalizeApiUrl } from "../app/leaderboard.js";

if (!normalizeApiUrl(LEADERBOARD_API_URL)) {
  throw new Error("Configure the deployed Worker first: npm run configure:api -- https://YOUR-WORKER.workers.dev");
}
console.log("Production frontend API is configured.");
