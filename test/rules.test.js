import assert from 'node:assert/strict';
import { randomInt } from 'node:crypto';
import test from 'node:test';
import { BONUSES, FIELDS, drawBonuses, scoreField, suggestField, totals } from '../shared/rules.js';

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
  assert.deepEqual(scoreField(house, 'house', 'flat'), { base: 25, extra: 6 });
  assert.deepEqual(scoreField(house, 'house', 'percent'), { base: 25, extra: 8 });
  assert.deepEqual(scoreField(house, 'house', 'colour'), { base: 25, extra: 4 });
  for (const b of BONUSES) assert.deepEqual(scoreField(house, 'large', b.id), { base: 0, extra: 0 });
});

test('upper bonus counts without bonus points', () => {
  const sheet = { sixes: { base: 24, extra: 7 }, fives: { base: 20, extra: 6 }, fours: { base: 16, extra: 6 } };
  assert.equal(totals(sheet).upperBonus, 0);
  sheet.ones = { base: 3, extra: 0 };
  assert.deepEqual(totals(sheet), { upper: 63, upperBonus: 35, lower: 0, extra: 19, total: 117 });
});

test('bonus draw: different per round, equal per player', () => {
  for (let players = 1; players <= 6; players++) for (let n = 0; n < 200; n++) {
    const plan = drawBonuses(players, randomInt);
    assert.equal(plan.length, 13);
    for (const round of plan) { assert.equal(round.length, players); assert.equal(new Set(round).size, players); }
    for (let p = 0; p < players; p++) for (const from of [0, 6]) assert.equal(new Set(plan.slice(from, from + 6).map((r) => r[p])).size, 6);
  }
});

test('suggested field is always free', () => {
  const sheet = {};
  for (let i = 0; i < 13; i++) sheet[suggestField([1, 1, 2, 4, 6], sheet, 'flat')] = { base: 0, extra: 0 };
  assert.deepEqual(Object.keys(sheet).sort(), FIELDS.map((f) => f.id).sort());
});
