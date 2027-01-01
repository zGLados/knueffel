// What stands out in a finished game. Works only on the turns that everybody saw.
import { PAR, ROUNDS, totals } from './rules.js';

const points = (turn) => turn.base + turn.extra;

/** state: what the server sends at the end, with `history`: one entry per turn, in the order they were played. */
export function recapOf({ players, history }) {
  const ranking = players.filter((p) => !p.left).map((p) => ({ player: p, total: totals(p.sheet).total })).sort((a, b) => b.total - a.total);
  for (const r of ranking) r.rank = 1 + ranking.filter((x) => x.total > r.total).length;
  const turns = history ?? [];
  // Games that began before 0.16.0 have no complete list of turns: then only the result is shown.
  if (!turns.length || turns.length !== players.reduce((n, p) => n + Object.keys(p.sheet).length, 0)) return { ranking, best: null, worst: null, bonus: null, leads: null };

  const pick = (list, value) => list.reduce((a, b) => (a && value(a) >= value(b) ? a : b), null);
  const best = pick(turns, points);
  // Bad luck is measured against what the field usually brings. A field lost to the clock is no bad luck.
  const worst = pick(turns.filter((t) => !t.auto), (t) => PAR[t.field] - points(t));

  const byBonus = new Map();
  for (const t of turns) {
    if (!t.bonus) continue;
    const sum = byBonus.get(t.bonus) ?? { bonus: t.bonus, points: 0, turns: 0 };
    sum.points += points(t);
    sum.turns++;
    byBonus.set(t.bonus, sum);
  }
  const bonus = pick([...byBonus.values()], (b) => b.points / b.turns);

  let leads = null;
  if (ranking.length > 1) { // how often somebody else was alone in front after a round
    leads = 0;
    const sheets = new Map(players.map((p) => [p.id, {}]));
    let leader = null;
    for (let round = 0; round < ROUNDS; round++) {
      for (const t of turns) if (t.round === round) sheets.get(t.playerId)[t.field] = t;
      const now = ranking.map(({ player }) => ({ id: player.id, total: totals(sheets.get(player.id)).total })).sort((a, b) => b.total - a.total);
      if (now[0].total === now[1].total) continue;
      if (leader && leader !== now[0].id) leads++;
      leader = now[0].id;
    }
  }
  return { ranking, best, worst: worst && points(worst) < PAR[worst.field] ? worst : null, bonus: bonus && { bonus: bonus.bonus, average: Math.round(bonus.points / bonus.turns) }, leads };
}
