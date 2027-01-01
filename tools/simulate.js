// Lets bots play complete games with the real game code and reports how the bonuses behave.
//   node tools/simulate.js [games per table, default 3000] [only these dice, e.g. mix,yellow: without the value of each bonus]
// pro:    works out the best dice to keep for every turn
// casual: the same, but with rough guesses
// novice: keeps equal dice or a started straight, and does not think about the bonus while rolling
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { Room } from '../server/game.js';
import { BONUSES, DICE, FIELDS, ROUNDS, UPPER_TARGET, scoreField, totals } from '../shared/rules.js';

const ONLY = process.argv[3]?.split(',');
const TABLES = ['classic', ...Object.keys(DICE), 'mix'].filter((t) => !ONLY || ONLY.includes(t));
const SKILLS = ['pro', 'casual', 'novice'];
const randomInt = (n) => Math.floor(Math.random() * n);
const noise = (sd) => sd * Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());

// All sets of up to six dice, as sorted strings with a number each.
const SETS = [''], ID = new Map([['', 0]]);
for (let i = 0; i < SETS.length; i++) if (SETS[i].length < 6) for (let f = Number(SETS[i].at(-1) ?? 1); f <= 6; f++) { ID.set(SETS[i] + f, SETS.length); SETS.push(SETS[i] + f); }
const idOf = (dice) => ID.get([...dice].sort().join(''));
const ADD = SETS.map((s) => (s.length < 6 ? [1, 2, 3, 4, 5, 6].map((f) => idOf(s + f)) : null));
const SUBS = SETS.map((s) => { const all = new Set(); for (let m = 0; m < 1 << s.length; m++) all.add(ID.get([...s].filter((_, i) => m >> i & 1).join(''))); return [...all]; });
const change = (s, allowed) => [...new Set(s)].flatMap((from) => [1, 2, 3, 4, 5, 6].filter((to) => allowed(Number(from), to)).map((to) => ({ from: Number(from), to, id: idOf(s.replace(from, to)) })));
const CHANGES = { nudge: SETS.map((s) => change(s, (a, b) => Math.abs(a - b) === 1)), joker: SETS.map((s) => change(s, (a, b) => a !== b)) };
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

function takeTurn(room, skill, par) {
  const { id, sheet } = room.current, { bonus } = room;
  const sd = skill === 'casual' ? 1 : 0, fuzzy = (v) => (sd ? v + noise(sd) : v);
  const plan = skill === 'novice' ? null : planTurn(bonus, sheet, par, skill);
  const use = (c) => { const die = room.dice.indexOf(c.from); if (bonus === 'joker') room.joker(id, die, c.to); else room.nudge(id, die, c.to - c.from); };
  room.roll(id);
  for (;;) {
    const r = room.rollsLeft, now = idOf(room.dice), changes = room.nudgeLeft ? CHANGES[bonus][now] : [];
    if (skill === 'novice') {
      const kept = r ? noviceKeep(room.dice, sheet) : SETS[now];
      const done = bestField(now, bonus, sheet, par, skill);
      const ready = ['large', 'knueffel', 'house'].includes(done.field) && scoreField(room.dice, done.field, bonus).base > 0;
      if (r && !ready && kept.length < room.dice.length) { room.roll(id, positions(room.dice, kept)); continue; }
      let better = null, value = done.best;
      for (const c of changes) { const v = bestField(c.id, bonus, sheet, par, skill).best; if (v > value) { value = v; better = c; } }
      if (better) use(better);
      break;
    }
    const left = room.nudgeLeft ? 1 : 0;
    let best = fuzzy(plan.final[now]), move = null;
    if (r) for (const k of SUBS[now]) if (k !== now) { const v = fuzzy(plan.keep[left][r - 1][k]); if (v > best) { best = v; move = { k }; } }
    for (const c of changes) { const v = fuzzy(plan.has[0][r][c.id]); if (v > best + 1e-9) { best = v; move = { c }; } }
    if (!move) break;
    if (move.c) use(move.c); else room.roll(id, positions(room.dice, SETS[move.k]));
  }
  return room.score(id, bestField(idOf(room.dice), bonus, sheet, par, skill).field);
}

function playGame(mode, skills, pars, plan) {
  const room = new Room('ABCDE', { randomInt });
  const bots = new Map(skills.map((skill, i) => [room.join(`Bot ${i}`).id, skill]));
  room.setMode(room.hostId, mode);
  room.start(room.hostId);
  if (plan) room.plan = plan();
  const turns = [], leaders = [];
  while (room.phase === 'play') {
    const { round } = room;
    if (!room.thrown) room.throwBonus(room.current.id);
    const skill = bots.get(room.current.id);
    turns.push(takeTurn(room, skill, pars[skill]));
    if (room.phase === 'end' || room.round !== round) { const t = room.players.map((p) => totals(p.sheet).total); leaders.push(t.indexOf(Math.max(...t))); }
  }
  return { seats: room.players.map((p) => ({ skill: bots.get(p.id), ...totals(p.sheet) })), turns, leaders };
}

function work({ kind, mode, skills, bonus, games, pars }) {
  const out = { n: games, sum: 0, sq: 0, players: 0, margin: 0, close: 0, seat: skills.map(() => 0), wins: 0, changes: 0, early: 0, fields: FIELDS.map(() => 0), bonusPoints: 0, upper: 0 };
  for (let g = 0; g < games; g++) {
    const plan = kind === 'bonus' && (() => { const p = Array(ROUNDS).fill(null); if (bonus) for (let k = 0; k < 4;) { const r = randomInt(ROUNDS); if (!p[r]) { p[r] = bonus; k++; } } return p; });
    // A yellow game whose plan is replaced: a bonus in four random rounds, none in the others.
    const { seats, turns, leaders } = playGame(mode, skills, pars, plan);
    for (const s of seats) { out.players++; out.sum += s.total; out.sq += s.total ** 2; out.bonusPoints += s.extra; out.upper += s.upper >= UPPER_TARGET; }
    for (const t of turns) out.fields[FIELDS.findIndex((f) => f.id === t.field)] += t.base;
    if (seats.length < 2) continue;
    const order = seats.map((s) => s.total).sort((a, b) => b - a), first = seats.findIndex((s) => s.total === order[0]);
    const tie = seats.filter((s) => s.total === order[0]).length;
    seats.forEach((s, i) => { if (s.total === order[0]) { out.seat[i] += 1 / tie; if (s.skill === skills[0]) out.wins += 1 / tie; } });
    out.margin += order[0] - order[1]; out.close += order[0] - order[1] <= 20;
    out.changes += leaders.filter((l, i) => i && l !== leaders[i - 1]).length;
    out.early += leaders[9] === first;
  }
  return out;
}

if (!isMainThread) {
  parentPort.on('message', (job) => parentPort.postMessage(work(job)));
} else {
  const games = Number(process.argv[2] ?? 3000);
  const workers = Array.from({ length: Math.max(1, availableParallelism() - 3) }, () => new Worker(new URL(import.meta.url)));
  const free = [...workers], waiting = [];
  const next = () => { while (free.length && waiting.length) { const w = free.pop(), { job, done, lost } = waiting.shift(); w.once('message', (r) => { w.off('error', lost); free.push(w); done(r); next(); }); w.once('error', lost); w.postMessage(job); } };
  const one = (job) => new Promise((done, lost) => { waiting.push({ job, done, lost }); next(); });
  const add = (a, b) => (Array.isArray(a) ? a.map((x, i) => x + b[i]) : a + b);
  const run = async (job, total) => { const parts = Math.ceil(total / 250); const all = await Promise.all(Array.from({ length: parts }, () => one({ ...job, games: 250 }))); return all.reduce((a, b) => Object.fromEntries(Object.keys(a).map((k) => [k, add(a[k], b[k])]))); };
  const mean = (r) => r.sum / r.players, sd = (r) => Math.sqrt(r.sq / r.players - mean(r) ** 2);

  // What each field usually brings, learned from classic games.
  const pars = Object.fromEntries(SKILLS.map((s) => [s, [2, 5, 9, 12, 16, 19, 22, 13, 23, 29, 33, 17, 22]]));
  for (let i = 0; i < 2; i++) await Promise.all(SKILLS.map(async (s) => { const r = await run({ mode: 'classic', skills: [s], pars }, 2000); pars[s] = r.fields.map((x) => x / r.n); }));

  const same = SKILLS.flatMap((s) => TABLES.map(async (mode) => {
    const r = await run({ mode, skills: [s, s, s], pars }, games);
    return { skill: s, mode, points: mean(r).toFixed(1), sd: sd(r).toFixed(1), bonusPoints: (r.bonusPoints / r.players).toFixed(1), 'upper 35 %': (100 * r.upper / r.players).toFixed(0), 'lead at end': (r.margin / r.n).toFixed(1), 'within 20 %': (100 * r.close / r.n).toFixed(0), 'lead changes': (r.changes / r.n).toFixed(1), 'leader of round 10 wins %': (100 * r.early / r.n).toFixed(0), 'wins by seat %': r.seat.map((x) => (100 * x / r.n).toFixed(1)).join(' / ') };
  }));
  const mixed = [['pro', 'novice'], ['pro', 'casual'], ['casual', 'novice']].map(async (skills) => {
    const cell = async (mode) => { const r = await run({ mode, skills, pars }, games); return `${(100 * r.wins / r.n).toFixed(1)} %`; };
    const cells = await Promise.all(TABLES.map(cell));
    return { 'first wins against second': skills.join(' – '), ...Object.fromEntries(TABLES.map((t, i) => [t, cells[i]])) };
  });
  const faces = ONLY ? [] : BONUSES;
  const values = (ONLY ? [] : SKILLS).map(async (s) => { const [none, ...rest] = await Promise.all([null, ...faces].map((bonus) => run({ kind: 'bonus', mode: 'yellow', skills: [s], bonus, pars }, games * (bonus ? 3 : 9))));
    return rest.map((r) => `${((mean(r) - mean(none)) / 4).toFixed(1)} ±${(2 * Math.sqrt(sd(r) ** 2 / r.players + sd(none) ** 2 / none.players) / 4).toFixed(1)}`); });
  console.log('Three equal bots at a table'); console.table(await Promise.all(same));
  console.log('How often the better bot wins'); console.table(await Promise.all(mixed));
  const v = await Promise.all(values);
  if (!ONLY) console.log('Points one bonus is worth in a turn'); if (!ONLY) console.table(Object.fromEntries(faces.map((f, i) => [f, Object.fromEntries(SKILLS.map((s, k) => [s, v[k][i]]))])));
  for (const w of workers) w.terminate();
}
