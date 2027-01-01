// Rules of Knüffel. Used by the server (authority) and by the browser (preview), no dependencies.

export const ROUNDS = 13;
export const MAX_PLAYERS = 6;
export const UPPER_TARGET = 63;
export const UPPER_BONUS = 35;

export const FIELDS = [
  { id: 'ones', name: 'Einser', hint: 'Summe aller Einser', face: 1 },
  { id: 'twos', name: 'Zweier', hint: 'Summe aller Zweier', face: 2 },
  { id: 'threes', name: 'Dreier', hint: 'Summe aller Dreier', face: 3 },
  { id: 'fours', name: 'Vierer', hint: 'Summe aller Vierer', face: 4 },
  { id: 'fives', name: 'Fünfer', hint: 'Summe aller Fünfer', face: 5 },
  { id: 'sixes', name: 'Sechser', hint: 'Summe aller Sechser', face: 6 },
  { id: 'three', name: 'Dreierpasch', hint: 'Drei gleiche: alle Augen zählen' },
  { id: 'four', name: 'Viererpasch', hint: 'Vier gleiche: alle Augen zählen' },
  { id: 'house', name: 'Full House', hint: 'Drei gleiche und zwei gleiche: 25' },
  { id: 'small', name: 'Kleine Straße', hint: 'Vier in Folge: 30' },
  { id: 'large', name: 'Große Straße', hint: 'Fünf in Folge: 40' },
  { id: 'knueffel', name: 'Knüffel', hint: 'Fünf gleiche: 50' },
  { id: 'chance', name: 'Chance', hint: 'Alle Augen zählen' },
];
export const UPPER = FIELDS.slice(0, 6);
export const LOWER = FIELDS.slice(6);
const FIELD = new Map(FIELDS.map((f) => [f.id, f]));
export const fieldById = (id) => FIELD.get(id);

// The six faces of the bonus die. The numbers are balanced with tools/balance.c – change them there first.
export const FLAT_POINTS = 6;
export const PERCENT = 30;
export const COLOUR_POINTS = 2;
export const EXTRA_ROLLS = 2;
export const BONUSES = [
  { id: 'six', name: 'Sechster Würfel', text: 'Du würfelst mit sechs Würfeln, die besten fünf zählen.' },
  { id: 'reroll', name: 'Langer Atem', text: `Du darfst ${3 + EXTRA_ROLLS}-mal statt 3-mal würfeln.` },
  { id: 'nudge', name: 'Schubser', text: 'Du darfst einmal einen Würfel um eins hoch- oder runterdrehen.' },
  { id: 'flat', name: 'Taschengeld', text: `+${FLAT_POINTS} Punkte, wenn du nicht streichst.` },
  { id: 'percent', name: 'Turbo', text: `+${PERCENT} % auf deinen Eintrag.` },
  { id: 'colour', name: 'Bunte Tüte', text: `+${COLOUR_POINTS} Punkte pro verschiedener Augenzahl, wenn du nicht streichst.` },
];
const BONUS = new Map(BONUSES.map((b) => [b.id, b]));
export const bonusById = (id) => BONUS.get(id);

export const diceCount = (bonus) => (bonus === 'six' ? 6 : 5);
export const rollCount = (bonus) => (bonus === 'reroll' ? 3 + EXTRA_ROLLS : 3);

function scoreFive(dice, field) {
  const counts = [0, 0, 0, 0, 0, 0, 0];
  let sum = 0;
  for (const d of dice) { counts[d]++; sum += d; }
  const most = Math.max(...counts);
  let run = 0, longest = 0;
  for (let f = 1; f <= 6; f++) { run = counts[f] ? run + 1 : 0; longest = Math.max(longest, run); }
  const { face } = FIELD.get(field);
  if (face) return counts[face] * face;
  switch (field) {
    case 'three': return most >= 3 ? sum : 0;
    case 'four': return most >= 4 ? sum : 0;
    case 'house': return counts.includes(3) && counts.includes(2) ? 25 : 0;
    case 'small': return longest >= 4 ? 30 : 0;
    case 'large': return longest >= 5 ? 40 : 0;
    case 'knueffel': return most === 5 ? 50 : 0;
    default: return sum;
  }
}

/** Points for a field: `base` counts normally, `extra` comes from the bonus die (never for the 63). */
export function scoreField(dice, field, bonus) {
  const base = dice.length === 6
    ? Math.max(...dice.map((_, i) => scoreFive(dice.filter((_, j) => j !== i), field)))
    : scoreFive(dice, field);
  let extra = 0;
  if (base > 0) {
    if (bonus === 'flat') extra = FLAT_POINTS;
    if (bonus === 'percent') extra = Math.round((base * PERCENT) / 100);
    if (bonus === 'colour') extra = COLOUR_POINTS * new Set(dice).size;
  }
  return { base, extra };
}

export function totals(sheet) {
  let upper = 0, lower = 0, extra = 0;
  for (const f of FIELDS) {
    const entry = sheet[f.id];
    if (!entry) continue;
    if (f.face) upper += entry.base; else lower += entry.base;
    extra += entry.extra;
  }
  const upperBonus = upper >= UPPER_TARGET ? UPPER_BONUS : 0;
  return { upper, upperBonus, lower, extra, total: upper + upperBonus + lower + extra };
}

function shuffle(list, randomInt) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Draws the bonus dice for a whole game: plan[round][player] = bonus id.
 * In one round all players have different bonuses. In rounds 1–6 and again in 7–12 everybody gets
 * every bonus exactly once (a shuffled Latin square), so nobody wins by lucky bonuses. Round 13 is free.
 */
export function drawBonuses(players, randomInt) {
  const plan = [];
  while (plan.length < ROUNDS) {
    const faces = shuffle(BONUSES.map((b) => b.id), randomInt);
    const columns = shuffle([0, 1, 2, 3, 4, 5], randomInt).slice(0, players);
    for (const row of shuffle([0, 1, 2, 3, 4, 5], randomInt)) {
      if (plan.length < ROUNDS) plan.push(columns.map((c) => faces[(row + c) % 6]));
    }
  }
  return plan;
}

// Average result per field, used to pick a sensible field for players who are away.
const PAR = { ones: 2, twos: 5, threes: 9, fours: 12, fives: 16, sixes: 19, three: 22, four: 13, house: 23, small: 29, large: 33, knueffel: 17, chance: 22 };
export function suggestField(dice, sheet, bonus) {
  let best = null, value = -Infinity;
  for (const f of FIELDS) {
    if (sheet[f.id]) continue;
    const { base, extra } = scoreField(dice, f.id, bonus);
    if (base + extra - PAR[f.id] > value) { value = base + extra - PAR[f.id]; best = f.id; }
  }
  return best;
}
