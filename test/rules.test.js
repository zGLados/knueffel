import assert from 'node:assert/strict';
import { randomInt } from 'node:crypto';
import test from 'node:test';
import { BONUSES, FIELDS, DICE, MIX, bonusOf, colourOf, drawBonuses, facesOf, scoreField, suggestField, totals } from '../shared/rules.js';

const base = (dice, field) => scoreField(dice, field, null).base;

test('fields', () => {
  assert.equal(base([3, 3, 1, 3, 6], 'threes'), 9);
  assert.equal(base([3, 3, 1, 3, 6], 'twos'), 0);
  assert.equal(base([3, 3, 1, 3, 6], 'three'), 16);
  assert.equal(base([3, 3, 1, 3, 6], 'four'), 0);
  assert.equal(base([3, 3, 3, 3, 6], 'four'), 18);
  assert.equal(base([2, 2, 5, 5, 5], 'house'), 25);
  assert.equal(base([2, 2, 5, 5, 4], 'house'), 0);
  assert.equal(base([5, 5, 5, 5, 5], 'house'), 0);
  assert.equal(base([3, 4, 5, 6, 3], 'small'), 30);
  assert.equal(base([1, 2, 3, 5, 6], 'small'), 0);
  assert.equal(base([1, 2, 3, 4, 6], 'large'), 0);
  assert.equal(base([6, 2, 4, 3, 5], 'large'), 40);
  assert.equal(base([4, 4, 4, 4, 4], 'knueffel'), 50);
  assert.equal(base([1, 2, 2, 5, 6], 'chance'), 16);
});

test('six dice: the best five count', () => {
  assert.equal(scoreField([6, 6, 6, 6, 6, 6], 'sixes', 'six').base, 30);
  assert.equal(scoreField([6, 6, 6, 6, 6, 6], 'knueffel', 'six').base, 50);
  assert.equal(scoreField([3, 3, 3, 2, 2, 2], 'house', 'six').base, 25);
  assert.equal(scoreField([1, 2, 3, 4, 5, 5], 'large', 'six').base, 40);
  assert.equal(scoreField([1, 1, 1, 6, 5, 4], 'three', 'six').base, 14);
  assert.equal(scoreField([1, 2, 3, 4, 5, 6], 'chance', 'six').base, 20);
});

test('bonus points, and none for a crossed-out field', () => {
  const house = [2, 2, 5, 5, 5];
  assert.deepEqual(scoreField(house, 'house', 'flat'), { base: 25, extra: 7 });
  assert.deepEqual(scoreField(house, 'house', 'percent'), { base: 25, extra: 8 });
  assert.deepEqual(scoreField(house, 'house', 'colour'), { base: 25, extra: 4 });
  for (const bonus of BONUSES) assert.deepEqual(scoreField(house, 'large', bonus), { base: 0, extra: 0 });
});

test('bonuses of the red die', () => {
  const house = [2, 2, 5, 5, 5];
  assert.equal(scoreField(house, 'house', 'hunt').extra, 25);
  assert.equal(scoreField([1, 2, 3, 4, 5], 'large', 'hunt').extra, 25);
  assert.equal(scoreField([1, 2, 3, 4, 5], 'small', 'hunt').extra, 0);
  assert.equal(scoreField(house, 'fives', 'upper').extra, 10);
  assert.equal(scoreField(house, 'house', 'upper').extra, 0);
  assert.equal(scoreField(house, 'house', 'lower').extra, 10);
  assert.equal(scoreField(house, 'fives', 'lower').extra, 0);
  assert.equal(scoreField(house, 'sixes', 'upper').extra, 0);
});

test('blue die: points for the combination on the dice, in any field', () => {
  const house = [2, 2, 5, 5, 5];
  assert.deepEqual(scoreField(house, 'house', 'house'), { base: 25, extra: 25 });
  assert.deepEqual(scoreField(house, 'fives', 'house'), { base: 15, extra: 25 });
  assert.equal(scoreField(house, 'chance', 'three').extra, 10);
  assert.equal(scoreField(house, 'chance', 'four').extra, 0);
  assert.equal(scoreField(house, 'sixes', 'house').extra, 0); // crossed out
  assert.equal(scoreField([1, 2, 3, 4, 5], 'chance', 'small').extra, 18);
  assert.equal(scoreField([1, 2, 3, 4, 5], 'ones', 'large').extra, 35);
  assert.equal(scoreField([4, 4, 4, 4, 4], 'fours', 'four').extra, 27);
  assert.equal(scoreField([4, 4, 4, 4, 4], 'fours', 'knueffel').extra, 100);
  assert.equal(scoreField([4, 4, 4, 4, 4], 'fours', 'house').extra, 0);
});

test('upper bonus counts without bonus points', () => {
  const sheet = { sixes: { base: 24, extra: 7 }, fives: { base: 20, extra: 6 }, fours: { base: 16, extra: 6 } };
  assert.equal(totals(sheet).upperBonus, 0);
  sheet.ones = { base: 3, extra: 0 };
  assert.deepEqual(totals(sheet), { upper: 63, upperBonus: 35, lower: 0, extra: 19, total: 117 });
});

test('bonus draw: never the same bonus twice in a row, rarely very often, and no face is left out for long', () => {
  let missing = 0, often = 0;
  const games = 2000;
  for (const die of [...Object.keys(DICE), 'mix']) for (let n = 0; n < games; n++) {
    const plan = drawBonuses(die, randomInt), faces = facesOf(die);
    assert.equal(plan.length, 13);
    assert.ok(plan.every((f) => faces.includes(f)));
    assert.ok(plan.every((f, i) => !i || bonusOf(f) !== bonusOf(plan[i - 1])));
    if (die === 'mix') continue;
    const times = faces.map((f) => plan.filter((x) => x === f).length);
    missing += times.includes(0);
    often += Math.max(...times) > 4;
  }
  assert.ok(missing / games / 3 < .05 && missing > 0, `${missing}`); // about 2.4 %: open, but rare
  assert.ok(often / games / 3 < .01, `${often}`);
});

test('bonus draw: every face has the same chance in the first round', () => {
  const first = {};
  for (let n = 0; n < 12_000; n++) { const [f] = drawBonuses('red', randomInt); first[f] = (first[f] ?? 0) + 1; }
  for (const f of DICE.red) assert.ok(Math.abs(first[f] - 2000) < 250, `${f}: ${first[f]}`);
});

test('the mixed die has every face of the three dice', () => {
  assert.equal(new Set(MIX).size, 18);
  assert.deepEqual(MIX.map(bonusOf), Object.values(DICE).flat());
  assert.deepEqual(MIX.map((f) => colourOf('mix', f)), Object.entries(DICE).flatMap(([die, faces]) => faces.map(() => die)));
  assert.deepEqual([colourOf('mix', null), colourOf('red', 'nudge'), bonusOf(null)], ['mix', 'red', null]);
  const seen = new Set();
  for (let n = 0; n < 200; n++) for (const f of drawBonuses('mix', randomInt)) seen.add(f);
  assert.equal(seen.size, 18);
});

test('suggested field is always free', () => {
  const sheet = {};
  for (let i = 0; i < 13; i++) sheet[suggestField([1, 1, 2, 4, 6], sheet, 'flat')] = { base: 0, extra: 0 };
  assert.deepEqual(Object.keys(sheet).sort(), FIELDS.map((f) => f.id).sort());
});
