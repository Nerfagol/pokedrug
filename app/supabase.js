import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.public.js";

const SUPABASE_SDK_URLS = [
  "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm",
  "https://esm.sh/@supabase/supabase-js@2",
  "https://unpkg.com/@supabase/supabase-js@2/dist/module/index.js",
];

let clientPromise = null;

async function loadSupabaseSdk() {
  let lastError = null;
  for (const url of SUPABASE_SDK_URLS) {
    try {
      // eslint-disable-next-line no-await-in-loop
      const mod = await import(url);
      if (mod?.createClient) return mod;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error("Supabase SDK failed to load.");
}

async function getClient() {
  if (!clientPromise) {
    clientPromise = loadSupabaseSdk()
      .then(({ createClient }) => createClient(SUPABASE_URL, SUPABASE_ANON_KEY))
      .catch((error) => {
        console.error("Supabase SDK failed to load.", error);
        return null;
      });
  }

  return clientPromise;
}

function sdkUnavailableError() {
  return {
    data: null,
    error: { message: "Supabase SDK failed to load." },
  };
}

export async function fetchTop(limit = 10) {
  const supabase = await getClient();
  if (!supabase) return sdkUnavailableError();

  return await supabase
    .from("leaderboard_entries")
    .select(
      "nickname, score, answered, accuracy, acc_drug, acc_pokemon, max_streak, created_at"
    )
    .order("score", { ascending: false })
    .order("answered", { ascending: false })
    .order("accuracy", { ascending: false })
    .order("created_at", { ascending: true })
    .limit(limit);
}

export async function insertEntry(payload) {
  const supabase = await getClient();
  if (!supabase) return sdkUnavailableError();

  return await supabase.from("leaderboard_entries").insert(payload);
}
