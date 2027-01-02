// The bots: what a player at the table does next. They see what everybody sees, never the bonuses of later rounds.
// tools/simulate.js plays with the same bots.
import { FIELDS, scoreField } from '../shared/rules.js';

/** From weak to strong. */
export const SKILLS = ['novice', 'casual', 'pro'];
// What each field usually brings a bot, learned from classic games: tools/simulate.js prints these numbers.
export const PARS = {
  pro: [2, 5.1, 8.5, 11.5, 15.2, 17.8, 20.9, 14.1, 23.1, 29.5, 31.5, 17.2, 23.6],
  casual: [1.8, 4.6, 7.7, 10.9, 14.4, 17.2, 20.3, 12.1, 22.4, 29.1, 31.5, 13.3, 23.1],
  novice: [1.9, 4.1, 6.7, 9.5, 12.2, 14.9, 21.2, 16.1, 22.7, 26.4, 27.8, 19.6, 21],
};
const noise = (sd) => sd * Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());

// All sets of up to six dice, as sorted strings with a number each.
const SETS = [''], ID = new Map([['', 0]]);
for (let i = 0; i < SETS.length; i++) if (SETS[i].length < 6) for (let f = Number(SETS[i].at(-1) ?? 1); f <= 6; f++) { ID.set(SETS[i] + f, SETS.length); SETS.push(SETS[i] + f); }
const idOf = (dice) => ID.get([...dice].sort().join(''));
const ADD = SETS.map((s) => (s.length < 6 ? [1, 2, 3, 4, 5, 6].map((f) => idOf(s + f)) : null));
const SUBS = SETS.map((s) => { const all = new Set(); for (let m = 0; m < 1 << s.length; m++) all.add(ID.get([...s].filter((_, i) => m >> i & 1).join(''))); return [...all]; });
const change = (s, allowed) => [...new Set(s)].flatMap((from) => [1, 2, 3, 4, 5, 6].filter((to) => allowed(Number(from), to)).map((to) => ({ from: Number(from), to, id: idOf(s.replace(from, to)) })));
const CHANGES = { nudge: SETS.map((s) => change(s, (a, b) => Math.abs(a - b) % 4 === 1)), joker: SETS.map((s) => change(s, (a, b) => a !== b)) };
const BY_SIZE = [0, 1, 2, 3, 4, 5, 6].map((n) => SETS.flatMap((s, i) => (s.length === n ? [i] : [])));
const SCORES = new Map();
function scores(bonus) {
  if (!SCORES.has(bonus)) SCORES.set(bonus, SETS.map((s) => (s.length === (bonus === 'six' ? 6 : 5) ? FIELDS.map((f) => scoreField([...s].map(Number), f.id, bonus)) : null)));
  return SCORES.get(bonus);
}

/** How good it is to write these dice into the best free field, compared with what that field usually brings. */
function bestField(id, bonus, sheet, par, skill) {
  let best = -Infinity, field = null;
  const row = scores(bonus)[id];
  FIELDS.forEach((f, i) => {
    if (sheet[f.id]) return;
    const { base, extra } = row[i];
    const steer = f.face && skill !== 'novice' ? .45 * (base - 3 * f.face) : 0; // towards the upper bonus
    const value = base + extra + steer - (skill === 'novice' ? .6 : 1) * par[i];
    if (value > best) { best = value; field = f.id; }
  });
  return { best, field };
}

function planTurn(bonus, sheet, par, skill) {
  const size = bonus === 'six' ? 6 : 5, full = BY_SIZE[size], changes = CHANGES[bonus];
  const final = new Float64Array(SETS.length);
  for (const id of full) final[id] = bestField(id, bonus, sheet, par, skill).best;
  const keep = [[], []]; // keep[change left][rolls left][set]: expected value of keeping the set and rolling the others
  const has = [[], []]; // has[change left][rolls left][full set]
  for (let r = 0; r <= (bonus === 'reroll' ? 4 : 2); r++) for (const left of changes ? [0, 1] : [0]) {
    const w = new Float64Array(SETS.length);
    for (const id of full) {
      let v = final[id];
      if (r) for (const k of SUBS[id]) if (k !== id && keep[left][r - 1][k] > v) v = keep[left][r - 1][k];
      if (left) for (const c of changes[id]) if (has[0][r][c.id] > v) v = has[0][r][c.id];
      w[id] = v;
    }
    has[left][r] = w;
    const e = Float64Array.from(w);
    for (let n = size - 1; n >= 0; n--) for (const id of BY_SIZE[n]) { let s = 0; for (const a of ADD[id]) s += e[a]; e[id] = s / 6; }
    keep[left][r] = e;
  }
  return { final, keep, has };
}

const positions = (dice, kept) => { const need = [...kept].map(Number), out = []; dice.forEach((d, i) => { const at = need.indexOf(d); if (at >= 0) { need.splice(at, 1); out.push(i); } }); return out; };
function noviceKeep(dice, sheet) {
  const run = [[1, 2, 3, 4], [2, 3, 4, 5], [3, 4, 5, 6]].find((r) => r.every((f) => dice.includes(f)));
  if (run && !(sheet.small && sheet.large)) return run.join('');
  const count = (f) => dice.filter((d) => d === f).length;
  const face = [6, 5, 4, 3, 2, 1].reduce((a, b) => (count(b) > count(a) ? b : a));
  return String(face).repeat(count(face));
}

/** Everything a stronger bot works out before the first roll; the same for the whole turn. */
export const planFor = ({ bonus, current }, skill, par = PARS[skill]) => (skill === 'novice' ? null : planTurn(bonus, current.sheet, par, skill));

/** The next single step of the player whose turn it is, as the name of a method of the room and what it gets after the id. */
export function nextMove(room, skill, par = PARS[skill], plan = room.dice.length ? planFor(room, skill, par) : null) {
  if (!room.thrown) return ['throwBonus'];
  if (!room.dice.length) return ['roll', []];
  const { bonus, dice, current: { sheet }, rollsLeft: r } = room;
  const now = idOf(dice), changes = room.nudgeLeft ? CHANGES[bonus][now] : [];
  const use = (c) => (bonus === 'joker' ? ['joker', dice.indexOf(c.from), c.to] : ['nudge', dice.indexOf(c.from), c.to === c.from % 6 + 1 ? 1 : -1]);
  const write = () => ['score', bestField(now, bonus, sheet, par, skill).field];
  if (skill === 'novice') {
    if (CHANGES[bonus] && !room.nudgeLeft) return write(); // changes a die only at the very end
    const done = bestField(now, bonus, sheet, par, skill);
    const ready = ['large', 'knueffel', 'house'].includes(done.field) && scoreField(dice, done.field, bonus).base > 0;
    const kept = noviceKeep(dice, sheet);
    if (r && !ready && kept.length < dice.length) return ['roll', positions(dice, kept)];
    let better = null, value = done.best;
    for (const c of changes) { const v = bestField(c.id, bonus, sheet, par, skill).best; if (v > value) { value = v; better = c; } }
    return better ? use(better) : write();
  }
  const fuzzy = (v) => (skill === 'casual' ? v + noise(1) : v); // a practised person, who does not work out everything
  const left = room.nudgeLeft ? 1 : 0;
  let best = fuzzy(plan.final[now]), move = null;
  if (r) for (const k of SUBS[now]) if (k !== now) { const v = fuzzy(plan.keep[left][r - 1][k]); if (v > best) { best = v; move = { k }; } }
  for (const c of changes) { const v = fuzzy(plan.has[0][r][c.id]); if (v > best + 1e-9) { best = v; move = { c }; } }
  if (!move) return write();
  return move.c ? use(move.c) : ['roll', positions(dice, SETS[move.k])];
}
