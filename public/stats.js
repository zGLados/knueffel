// The statistics: this game and all games at this table. Drawn from what the server counts for every player.
import { COMBINATIONS, ROUNDS } from '/shared/rules.js';
import { h } from '/dom.js';
import { T } from '/i18n.js';

// Some pens look alike to colour-blind people, so every pen also has its own stroke.
const STROKES = ['', '7 4', '2 4', '12 4', '9 4 2 4', '4 3'];
const NS = 'http://www.w3.org/2000/svg';
function s(tag, props = {}, ...children) {
  const el = document.createElementNS(NS, tag);
  for (const [key, value] of Object.entries(props)) if (value !== null && value !== undefined) el.setAttribute(key, value);
  el.append(...children);
  return el;
}
const sum = (list) => list.reduce((a, b) => a + b, 0);
const number = (value, digits = 0) => value.toLocaleString(T.locale, { minimumFractionDigits: digits, maximumFractionDigits: digits });
const key = (p) => s('svg', { class: 'line-key', width: 26, height: 8, 'aria-hidden': 'true' }, s('line', { x1: 1, x2: 25, y1: 4, y2: 4, 'stroke-dasharray': STROKES[p.pen] }));
const penName = (p) => h('b', { class: `pen${p.pen}` }, p.name);

/**
 * One line per player. The row below names every line and shows the points at the chosen place.
 * pointsOf: [round or game, points] of a player in order; from, to: the ends of the scale; nameOf: of one place on it.
 */
function pointsChart(players, width, { title: heading, pointsOf, from, to, nameOf }) {
  const points = new Map(players.map((p) => [p, pointsOf(p)])), endOf = (p) => points.get(p).at(-1)?.[0] ?? 0, valueAt = (p, at) => points.get(p).find(([n]) => n === at)?.[1];
  const last = Math.max(...players.map(endOf)), first = Math.max(1, from);
  const whole = Math.max(first, Math.min(...players.filter((p) => !p.left).map(endOf), last)); // the last round that everybody has played
  const high = Math.max(20, ...[...points.values()].flat().map(([, value]) => value));
  const step = [10, 20, 50, 100, 200, 500].find((n) => high / n <= 5) ?? 1000, top = Math.ceil(high / step) * step;
  const narrow = width < 440, height = 236, left = 30, right = narrow ? 76 : 112, above = 10, below = 24;
  const x = (round) => left + (width - left - right) * (round - from) / (to - from), y = (value) => above + (height - above - below) * (1 - value / top);
  const marks = [];
  for (let v = 0; v <= top; v += step) marks.push(s('line', { class: 'grid', x1: left, x2: x(to), y1: y(v), y2: y(v) }), s('text', { x: left - 6, y: y(v) + 4, 'text-anchor': 'end' }, String(v)));
  for (let r = first, by = Math.ceil(18 / (x(1) - x(0))); r <= to; r += by) marks.push(s('text', { x: x(r), y: height - 6, 'text-anchor': 'middle' }, String(r)));
  const cross = s('line', { class: 'cross', y1: above, y2: y(0) });
  // Names at the ends of the lines, moved apart where they would touch, with a thin line back to their own end.
  const ends = players.filter(endOf).map((p) => ({ p, at: endOf(p), y: y(valueAt(p, endOf(p))) })).sort((a, b) => a.y - b.y);
  ends.forEach((e, i) => { e.label = i ? Math.max(e.y, ends[i - 1].label + 15) : Math.max(e.y, above + 4); });
  for (let i = ends.length - 1, limit = y(0) - 2; i >= 0; i--, limit -= 15) ends[i].label = Math.min(ends[i].label, limit);
  const room = narrow ? 8 : 14, labelX = x(last) + 16;
  const svg = s('svg', { width, height, viewBox: `0 0 ${width} ${height}`, role: 'img', tabindex: 0, 'data-key': 'points-chart', 'aria-label': `${heading}. ${players.map((p) => `${p.name}: ${valueAt(p, endOf(p)) ?? 0}`).join(', ')}` },
    ...marks, cross,
    ...players.map((p) => s('polyline', { class: `line pen${p.pen}`, 'stroke-dasharray': STROKES[p.pen], points: points.get(p).map(([r, v]) => `${x(r)},${y(v)}`).join(' ') })),
    ...ends.flatMap((e) => [
      s('line', { class: 'leader', x1: x(e.at) + 5, y1: e.y, x2: labelX - 3, y2: e.label }),
      s('circle', { class: `end pen${e.p.pen}`, cx: x(e.at), cy: e.y, r: 5 }),
      s('text', { class: 'name', x: labelX, y: e.label + 4 }, e.p.name.length > room ? `${e.p.name.slice(0, room - 1)}\u2026` : e.p.name)]));
  const title = h('small'), values = players.map(() => h('span')), readout = h('div.readout', { 'aria-live': 'polite' }, title, players.map((p, i) => h('div', {}, h('i', { class: `pen${p.pen}` }, key(p)), values[i], h('small', {}, p.name))));
  let shown = whole;
  const show = (round) => {
    shown = Math.min(last, Math.max(first, round));
    title.textContent = nameOf(shown);
    players.forEach((p, i) => { values[i].textContent = valueAt(p, shown) ?? '\u2013'; });
    cross.setAttribute('x1', x(shown)); cross.setAttribute('x2', x(shown));
  };
  const point = (e) => show(from + Math.round((e.clientX - svg.getBoundingClientRect().left - left) / (x(1) - x(0))));
  svg.addEventListener('pointermove', point);
  svg.addEventListener('pointerdown', point);
  svg.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') show(whole); });
  svg.addEventListener('keydown', (e) => { const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (by) { e.preventDefault(); show(shown + by); } });
  show(whole);
  return [h('h3', {}, heading), h('div.points-chart', {}, svg, readout)];
}

/** How often every number was thrown, for each player, against what luck alone would bring. The height is the share, the same scale for everybody. */
function numbersChart(players, pipsOf) {
  const list = players.map((p) => ({ p, pips: pipsOf(p), all: sum(pipsOf(p)) })).filter((e) => e.all);
  const most = Math.max(.3, ...list.flatMap((e) => e.pips.map((n) => n / e.all))), height = 64;
  return h('div.numbers', {}, list.map(({ p, pips, all }) => {
    const average = number(sum(pips.map((n, i) => n * (i + 1))) / all, 1);
    return h('figure', {}, h('figcaption', {}, penName(p), h('small', {}, T.thrown(all, average))),
      s('svg', { width: 156, height: 104, viewBox: '0 0 156 104', role: 'img', 'aria-label': `${p.name}: ${pips.map((n, i) => `${i + 1}: ${n}\u00d7`).join(', ')}` },
        ...pips.flatMap((n, i) => {
          const tall = n / all / most * height, x = 5 + i * 25, r = Math.min(4, tall);
          return [s('path', { class: `bar pen${p.pen}`, d: `M${x} ${height + 2}v${r - tall}q0 ${-r} ${r} ${-r}h${20 - 2 * r}q${r} 0 ${r} ${r}v${tall - r}z` }),
            s('text', { class: 'name', x: x + 10, y: height + 19, 'text-anchor': 'middle' }, String(i + 1)), s('text', { x: x + 10, y: height + 35, 'text-anchor': 'middle' }, `${n}\u00d7`)];
        }),
        s('line', { class: 'expected', x1: 1, x2: 155, y1: height + 2 - height / 6 / most, y2: height + 2 - height / 6 / most })));
  }));
}

const table = (players, rows) => h('div.figures', {}, h('table', { class: players.length > 3 ? 'many' : '' },
  h('thead', {}, h('tr', {}, h('td'), players.map((p) => h('th', { scope: 'col' }, penName(p))))),
  h('tbody', {}, rows.filter(Boolean).map(([name, value]) => h('tr', {}, h('th', { scope: 'row' }, name), players.map((p) => h('td', {}, String(value(p)))))))));

/** What lay there at the end of the turns. */
const combinations = (players, madeOf) => (players.some(madeOf) ? [h('h3', {}, T.statsMade), table(players, COMBINATIONS.map((id, i) => [T.fields[id].name, (p) => madeOf(p)?.[i] ?? 0])), h('p.hint', {}, T.statsMadeHint)] : []);

export const hasStats = (state) => state.players.some((p) => p.game || p.record);

/** tab: 'game' or 'table'. width: of the place for it, in pixels. */
export function drawStats(state, tab, width) {
  if (tab === 'table') {
    const players = state.players.filter((p) => p.record);
    if (!players.length) return [h('p', {}, T.statsNoGame)];
    const games = players.flatMap((p) => p.record.list ?? []).map(([n]) => n), latest = Math.max(...games), from = Math.max(1, latest - 19);
    return [
      ...(games.length ? pointsChart(players, width, { title: T.statsGames, pointsOf: (p) => (p.record.list ?? []).filter(([n]) => n >= from), from, to: Math.max(latest, from + 4), nameOf: T.gameNumber }) : []),
      table(players, [
        players.some((p) => p.wins) && [T.winsRow, (p) => p.wins], [T.gamesRow, (p) => p.record.games], [T.averageRow, (p) => number(p.record.points / p.record.games)],
        [T.bestGameRow, (p) => p.record.best], [T.bestTurnRow, (p) => p.record.turn]]),
      ...combinations(players, (p) => p.record.made),
      h('h3', {}, T.statsNumbers), numbersChart(players, (p) => p.record.pips), h('p.hint', {}, T.expected), h('p.hint', {}, T.statsTableHint)];
  }
  const players = state.players.filter((p) => p.game), numbers = players.some((p) => sum(p.game.pips));
  if (!numbers && !players.some((p) => p.game.curve.length)) return [h('p', {}, T.statsNoTurn)];
  return [
    players.some((p) => p.game.curve.length) && pointsChart(players, width, { title: T.statsRounds, pointsOf: (p) => (p.game.curve.length ? [0, ...p.game.curve].map((value, round) => [round, value]) : []), from: 0, to: ROUNDS, nameOf: T.afterRound }),
    combinations(players, (p) => p.game.made),
    numbers && [h('h3', {}, T.statsNumbers), numbersChart(players, (p) => p.game.pips), h('p.hint', {}, T.expected)],
    table(players, [
      [T.total, (p) => p.game.curve.at(-1) ?? 0], players.some((p) => p.game.extra) && [T.bonusSum, (p) => p.game.extra],
      [T.bestTurnRow, (p) => p.game.best], [T.crossedRow, (p) => p.game.crossed]])].flat().filter(Boolean);
}
