// Shows how strong the bonuses are in real games: node server/stats-report.js [stats.jsonl]
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BONUSES, DICE } from '../shared/rules.js';

// Average result per field without a bonus (simple play, same numbers as in tools/balance.c).
const PAR = { ones: 2.1, twos: 5.3, threes: 8.6, fours: 12.2, fives: 15.7, sixes: 19.2, three: 21.7, four: 13.1, house: 22.6, small: 29.5, large: 32.7, knueffel: 16.9, chance: 22 };
const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;

export function report(text) {
  const turns = text.split('\n').filter(Boolean).flatMap((line) => { try { return [JSON.parse(line)]; } catch { return []; } });
  const groups = [['classic', turns.filter((t) => t.mode === 'classic')], ...Object.entries({ ...DICE, mix: BONUSES }).flatMap(([die, faces]) => faces.map((b) => [`${die} ${b}`, turns.filter((t) => t.bonus === b && (t.die ?? 'yellow') === die)]))];
  const lines = [`${turns.length} turns`, '', 'bonus          turns  vs. field average   bonus pts  crossed out  rolls  used'];
  for (const [name, list] of groups) {
    if (!list.length) { lines.push(`${name.padEnd(14)} ${'0'.padStart(5)}`); continue; }
    const values = list.map((t) => t.base + t.extra - PAR[t.field]);
    const average = mean(values);
    const error = list.length > 1 ? 1.96 * Math.sqrt(values.reduce((a, v) => a + (v - average) ** 2, 0) / (list.length - 1) / list.length) : NaN;
    lines.push([name.padEnd(14), String(list.length).padStart(5), `${average.toFixed(1).padStart(8)} ± ${error.toFixed(1).padEnd(6)}`,
      mean(list.map((t) => t.extra)).toFixed(1).padStart(10), `${Math.round(100 * mean(list.map((t) => (t.base ? 0 : 1))))} %`.padStart(11),
      mean(list.map((t) => t.rolls)).toFixed(1).padStart(6), /nudge|joker/.test(name) ? `${Math.round(100 * mean(list.map((t) => (t.nudged ? 1 : 0))))} %`.padStart(5) : ''].join(' '));
  }
  lines.push('', 'A bonus is worth its value minus the value of classic. ± is the 95 % range: differences smaller than that mean nothing.');
  return lines.join('\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = process.argv[2] ?? join(process.env.DATA_DIR ?? 'data', 'stats.jsonl');
  console.log(existsSync(file) ? report(readFileSync(file, 'utf8')) : `No statistics yet (${file}).`);
}
