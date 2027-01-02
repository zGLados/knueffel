// Rules of Knüffel. Used by the server (authority) and by the browser (preview), no dependencies. Names and descriptions are in public/texts.js.

export const ROUNDS = 13;
/** What the host can choose. 'mix' is one die with the faces of all three, 'random' picks one of the three at the start. */
export const MODES = ['yellow', 'red', 'blue', 'mix', 'random', 'classic'];
/** Seconds for one turn, chosen by the host. 0 is no limit. */
export const LIMITS = [0, 30, 60, 90];
export const DEFAULT_LIMIT = 60;
/** The background, chosen by the host for everybody. The first one is the default. */
export const TABLES = ['felt', 'wood', 'pips', 'studio'];
/** The dice: everybody chooses their own. */
export const LOOKS = ['classic', 'black', 'walnut', 'oak', 'marble', 'casino', 'gold'];
/** What a player can choose: one of them, or a new one for each game. */
export const LOOK_CHOICES = [...LOOKS, 'random'];
export const MAX_PLAYERS = 6;
export const UPPER_TARGET = 63;
export const UPPER_BONUS = 35;

export const FIELDS = [
  { id: 'ones', face: 1 },
  { id: 'twos', face: 2 },
  { id: 'threes', face: 3 },
  { id: 'fours', face: 4 },
  { id: 'fives', face: 5 },
  { id: 'sixes', face: 6 },
  { id: 'three' },
  { id: 'four' },
  { id: 'house' },
  { id: 'small' },
  { id: 'large' },
  { id: 'knueffel' },
  { id: 'chance' },
];
/** Fields that always bring the same points; the score pad shows them next to the name. */
export const FIXED_POINTS = { house: 25, small: 30, large: 40, knueffel: 50 };
export const UPPER = FIELDS.slice(0, 6);
export const LOWER = FIELDS.slice(6);
const FIELD = new Map(FIELDS.map((f) => [f.id, f]));
export const fieldById = (id) => FIELD.get(id);

// The bonus dice and their faces. The numbers are balanced with tools/balance.c – change them there first.
export const FLAT_POINTS = 7;
export const PERCENT = 30;
export const COLOUR_POINTS = 2;
export const EXTRA_ROLLS = 2;
export const UPPER_POINTS = 10;
export const LOWER_POINTS = 10;
export const HUNT_POINTS = 25;
/** The blue die: extra points while the dice show this combination, whichever field they are written in. */
export const COMBO_POINTS = { three: 10, four: 27, house: 25, small: 18, large: 35, knueffel: 100 };
const HUNTED = ['house', 'large', 'knueffel'];
export const DICE = {
  yellow: ['six', 'reroll', 'nudge', 'flat', 'percent', 'colour'],
  red: ['joker', 'hunt', 'reroll', 'nudge', 'upper', 'lower'],
  blue: Object.keys(COMBO_POINTS),
};
export const BONUSES = [...new Set(Object.values(DICE).flat())];
/** The mixed die has 18 faces, six of each colour. Two bonuses are on the yellow and on the red die, so the red ones get an own name. */
export const MIX = Object.entries(DICE).flatMap(([die, faces]) => faces.map((b) => (die === 'red' && DICE.yellow.includes(b) ? `red-${b}` : b)));
export const facesOf = (die) => (die === 'mix' ? MIX : DICE[die]);
export const bonusOf = (face) => face?.replace('red-', '') ?? null;
/** The colour of a face: 'yellow', 'red' or 'blue'. */
export const colourOf = (die, face) => (die === 'mix' ? Object.keys(DICE)[Math.floor(MIX.indexOf(face) / 6)] ?? 'mix' : die);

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
    case 'house': return counts.includes(3) && counts.includes(2) ? FIXED_POINTS.house : 0;
    case 'small': return longest >= 4 ? FIXED_POINTS.small : 0;
    case 'large': return longest >= 5 ? FIXED_POINTS.large : 0;
    case 'knueffel': return most === 5 ? FIXED_POINTS.knueffel : 0;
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
    if (bonus === 'upper' && FIELD.get(field).face) extra = UPPER_POINTS;
    if (bonus === 'lower' && !FIELD.get(field).face) extra = LOWER_POINTS;
    if (bonus === 'hunt' && HUNTED.includes(field)) extra = HUNT_POINTS;
    if (COMBO_POINTS[bonus] && scoreFive(dice, bonus) > 0) extra = COMBO_POINTS[bonus];
    if (bonus === 'colour') extra = COLOUR_POINTS * new Set(dice).size;
  }
  return { base, extra };
}

/** The combinations the statistics count, in the order of the score pad. */
export const COMBINATIONS = ['three', 'four', 'house', 'small', 'large', 'knueffel'];
/** The best combination in the dice, or null. Every throw counts as one: a Knüffel is not also four of a kind. */
export const combinationOf = (dice) => ['knueffel', 'large', 'four', 'house', 'small', 'three'].find((id) => scoreField(dice, id, null).base > 0) ?? null;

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

/**
 * Draws the bonus of every round. It is the same for the whole table. The die has a memory: every time a face has come
 * up, its chance is halved, and the bonus of the round before cannot come again at once. Everything else is open.
 */
export function drawBonuses(die, randomInt) {
  const faces = facesOf(die), times = faces.map(() => 0), plan = [];
  while (plan.length < ROUNDS) {
    const weights = faces.map((f, i) => (plan.length && bonusOf(f) === bonusOf(plan.at(-1)) ? 0 : 2 ** (ROUNDS - times[i])));
    let left = randomInt(weights.reduce((a, b) => a + b)), i = 0;
    while (left >= weights[i]) left -= weights[i++];
    times[i]++;
    plan.push(faces[i]);
  }
  return plan;
}

// Average result per field, used to pick a sensible field for players who are away.
export const PAR = { ones: 2, twos: 5, threes: 9, fours: 12, fives: 16, sixes: 19, three: 22, four: 13, house: 23, small: 29, large: 33, knueffel: 17, chance: 22 };
export function suggestField(dice, sheet, bonus) {
  let best = null, value = -Infinity;
  for (const f of FIELDS) {
    if (sheet[f.id]) continue;
    const { base, extra } = scoreField(dice, f.id, bonus);
    if (base + extra - PAR[f.id] > value) { value = base + extra - PAR[f.id]; best = f.id; }
  }
  return best;
}

/** The mode 'random': an ordinary die decides which bonus die is played. 1 and 2 yellow, 3 and 4 red, 5 and 6 blue. */
export const drawnDie = (value) => Object.keys(DICE)[Math.ceil(value / 2) - 1];
