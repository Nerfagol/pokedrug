import { invalidRequest } from "./errors.js";

export function scoreAnswers(deck, answers) {
  if (!Array.isArray(deck) || deck.length !== 100) throw new Error("Invalid saved deck.");
  let score = 0;
  let streak = 0;
  let maxStreak = 0;
  const categories = {
    pokemon: { total: 0, correct: 0 },
    drug: { total: 0, correct: 0 },
  };

  for (const [index, answer] of answers.entries()) {
    const question = deck[index];
    if (!question || !Object.hasOwn(categories, question.type)) throw new Error("Invalid saved deck.");
    if (answer.question_id !== question.question_id) throw invalidRequest();
    if (answer.choice === "skip") {
      streak = 0;
      continue;
    }
    const category = categories[question.type];
    category.total += 1;
    if (answer.choice === question.type) {
      score += 1;
      category.correct += 1;
      streak += 1;
      maxStreak = Math.max(maxStreak, streak);
    } else {
      streak = 0;
    }
  }

  const percent = ({ correct, total }) => total ? Math.round(correct / total * 100) : null;
  return {
    score,
    answered: answers.length,
    accuracy: score / answers.length,
    acc_drug: percent(categories.drug),
    acc_pokemon: percent(categories.pokemon),
    max_streak: maxStreak,
  };
}
