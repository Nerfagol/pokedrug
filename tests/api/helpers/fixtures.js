import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { POKEMON } from "../../../data/pokemon.js";

const drugs = JSON.parse(readFileSync(new URL("../../../data/drugs.json", import.meta.url), "utf8"));
const pokemonDeck = POKEMON.map((name) => ({ question_id: `pokemon:${name.toLowerCase()}`, type: "pokemon" }));
const drugDeck = drugs.map(({ id }) => ({ question_id: `drug:${id}`, type: "drug" }));

export const canonicalIds = [...pokemonDeck, ...drugDeck].map(({ question_id }) => question_id);
export const fixtureDeck = [
  ...pokemonDeck.slice(0, 10),
  ...drugDeck.slice(0, 10),
  ...pokemonDeck.slice(10),
  ...drugDeck.slice(10),
];

export function seedSession(sqlite, { id = randomUUID(), deck = fixtureDeck, expiresAt = Date.now() + 60_000 } = {}) {
  sqlite.prepare("INSERT INTO sessions (id, deck_json, created_at, expires_at) VALUES (?, ?, ?, ?)").run(
    id,
    JSON.stringify(deck),
    new Date(Date.now() - 1000).toISOString(),
    new Date(expiresAt).toISOString(),
  );
  return id;
}

export function submission(sessionId, { nickname = "Игрок_1", count = 20, choices, deck = fixtureDeck } = {}) {
  return {
    session_id: sessionId,
    nickname,
    answers: deck.slice(0, count).map(({ question_id, type }, index) => ({
      question_id,
      choice: choices?.[index] ?? type,
    })),
  };
}

export function makeRequest(path, { method = "GET", body, origin = "https://pokedrug.com", headers = {}, stream } = {}) {
  const requestHeaders = new Headers(headers);
  if (origin !== null) requestHeaders.set("Origin", origin);
  if (body !== undefined && !requestHeaders.has("Content-Type")) requestHeaders.set("Content-Type", "application/json");
  if (!requestHeaders.has("CF-Connecting-IP")) requestHeaders.set("CF-Connecting-IP", "192.0.2.10");
  const init = { method, headers: requestHeaders };
  if (stream) {
    init.body = stream;
    init.duplex = "half";
  } else if (body !== undefined) {
    init.body = JSON.stringify(body);
  }
  return new Request(`https://api.example.test${path}`, init);
}

export function jsonStream(...chunks) {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
}
