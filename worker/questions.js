import { POKEMON } from "../data/pokemon.js";
import drugs from "../data/drugs.json" with { type: "json" };

const questions = [
  ...POKEMON.map((name) => ({ question_id: `pokemon:${name.toLowerCase()}`, type: "pokemon" })),
  ...drugs.map(({ id }) => ({ question_id: `drug:${id}`, type: "drug" })),
];

function randomIndex(size) {
  const range = 0x100000000;
  const ceiling = range - (range % size);
  const sample = new Uint32Array(1);
  do {
    crypto.getRandomValues(sample);
  } while (sample[0] >= ceiling);
  return sample[0] % size;
}

export function createDeck() {
  if (questions.length < 100 || new Set(questions.map(({ question_id }) => question_id)).size !== questions.length) {
    throw new Error("Invalid canonical question dataset.");
  }
  const deck = questions.map((question) => ({ ...question }));
  for (let index = deck.length - 1; index > 0; index -= 1) {
    const other = randomIndex(index + 1);
    [deck[index], deck[other]] = [deck[other], deck[index]];
  }
  return deck.slice(0, 100);
}
