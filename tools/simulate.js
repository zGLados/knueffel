// Lets bots play complete games with the real game code and reports how the bonuses behave.
//   node tools/simulate.js [games per table, default 3000] [only these dice, e.g. mix,yellow: without the value of each bonus]
// pro:    works out the best dice to keep for every turn
// casual: the same, but with rough guesses
// novice: keeps equal dice or a started straight, and does not think about the bonus while rolling
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { Room } from '../server/game.js';
import { PARS, nextMove, planFor } from '../server/bot.js';
import { BONUSES, DICE, FIELDS, ROUNDS, UPPER_TARGET, totals } from '../shared/rules.js';

const ONLY = process.argv[3]?.split(',');
const TABLES = ['classic', ...Object.keys(DICE), 'mix'].filter((t) => !ONLY || ONLY.includes(t));
const SKILLS = ['pro', 'casual', 'novice'];
const randomInt = (n) => Math.floor(Math.random() * n);

function takeTurn(room, skill, par) {
  const { id } = room.current, plan = planFor(room, skill, par);
  for (;;) {
    const [step, ...what] = nextMove(room, skill, par, plan);
    const turn = room[step](id, ...what);
    if (step === 'score') return turn;
  }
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
  const pars = { ...PARS };
  for (let i = 0; i < 2; i++) await Promise.all(SKILLS.map(async (s) => { const r = await run({ mode: 'classic', skills: [s], pars }, 2000); pars[s] = r.fields.map((x) => x / r.n); }));
  for (const s of SKILLS) console.log(`PARS in server/bot.js, ${s}: [${pars[s].map((x) => x.toFixed(1)).join(', ')}]`);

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
