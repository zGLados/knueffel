import assert from 'node:assert/strict';
import { randomInt } from 'node:crypto';
import test from 'node:test';
import { GameError, Room, cleanName } from '../server/game.js';
import { FIELDS, diceCount } from '../shared/rules.js';

function table(names = ['Anna', 'Ben']) {
  const room = new Room('ABCDE');
  const players = names.map((n) => room.join(n));
  room.start(players[0].id);
  return room;
}
function setBonus(room, bonus) { // replay the turn start with a fixed bonus
  room.plan[room.round][room.turn] = bonus;
  room.rollsLeft = bonus === 'reroll' ? 5 : 3;
  room.nudgeLeft = bonus === 'nudge' ? 1 : 0;
}

test('names', () => {
  assert.equal(cleanName('  Jo \n\u202e  Ann  '), 'Jo Ann');
  assert.equal([...cleanName('😀'.repeat(30))].length, 14);
  const room = new Room('ABCDE');
  room.join('Anna');
  assert.throws(() => room.join('anna'), GameError);
  assert.throws(() => room.join('   '), GameError);
});

test('at most six players, only the host starts', () => {
  const room = new Room('ABCDE');
  const players = [1, 2, 3, 4, 5, 6].map((n) => room.join(`P${n}`));
  assert.throws(() => room.join('P7'), GameError);
  assert.throws(() => room.start(players[1].id), GameError);
  room.start(players[0].id);
  assert.throws(() => room.join('P8'), GameError);
});

test('turn rules', () => {
  const room = table();
  setBonus(room, 'flat');
  const { id } = room.current;
  const other = room.players.find((p) => p.id !== id).id;
  assert.throws(() => room.roll(other), /nicht dran/);
  assert.throws(() => room.score(id, 'chance'), /Erst würfeln/);
  assert.throws(() => room.roll(id, [0]), GameError);
  room.roll(id);
  const before = [...room.dice];
  room.roll(id, [0, 3]);
  assert.equal(room.dice[0], before[0]);
  assert.equal(room.dice[3], before[3]);
  assert.deepEqual(room.event.rolled, [1, 2, 4]);
  assert.throws(() => room.roll(id, [0, 1, 2, 3, 4]), GameError);
  assert.throws(() => room.roll(id, [7]), GameError);
  assert.throws(() => room.roll(id, '01'), GameError);
  room.roll(id, []);
  assert.throws(() => room.roll(id), /Kein Wurf/);
  assert.throws(() => room.nudge(id, 0, 1), GameError);
  assert.throws(() => room.score(id, '__proto__'), GameError);
  room.score(id, 'chance');
  assert.equal(room.current.id, other);
});

test('reroll gives five rolls, six gives six dice', () => {
  const room = table();
  setBonus(room, 'reroll');
  for (let i = 0; i < 5; i++) room.roll(room.current.id);
  assert.throws(() => room.roll(room.current.id), GameError);
  room.score(room.current.id, 'chance');
  setBonus(room, 'six');
  room.roll(room.current.id);
  assert.equal(room.dice.length, 6);
});

test('nudge works once and stays between 1 and 6', () => {
  const room = table();
  setBonus(room, 'nudge');
  const { id } = room.current;
  assert.throws(() => room.nudge(id, 0, 1), GameError);
  room.roll(id);
  room.dice = [6, 1, 3, 3, 3];
  assert.throws(() => room.nudge(id, 0, 1), GameError);
  assert.throws(() => room.nudge(id, 1, -1), GameError);
  assert.throws(() => room.nudge(id, 2, 2), GameError);
  room.nudge(id, 1, 1);
  assert.deepEqual(room.dice, [6, 2, 3, 3, 3]);
  assert.throws(() => room.nudge(id, 1, 1), GameError);
});

test('whole games with random moves and people leaving', () => {
  for (let n = 0; n < 300; n++) {
    const count = 1 + (n % 6);
    const room = table(Array.from({ length: count }, (_, i) => `P${i}`));
    let guard = 0;
    while (room.phase === 'play') {
      assert.ok(guard++ < 1000);
      if (n % 3 === 0 && randomInt(40) === 0) { room.leave(room.players[randomInt(count)].id); continue; }
      const { id, sheet } = room.current;
      assert.equal(room.current.left, false);
      if (randomInt(5) === 0) { room.autoplay(); continue; }
      room.roll(id);
      assert.equal(room.dice.length, diceCount(room.bonus));
      assert.ok(room.dice.every((d) => d >= 1 && d <= 6));
      const open = FIELDS.filter((f) => !sheet[f.id]);
      room.score(id, open[randomInt(open.length)].id);
    }
    assert.equal(room.phase, 'end');
    for (const p of room.players) if (!p.left) assert.equal(Object.keys(p.sheet).length, 13);
  }
});

test('view hides tokens and later bonuses; rematch keeps the seats', () => {
  const room = table();
  const text = JSON.stringify(room.view());
  for (const p of room.players) assert.ok(!text.includes(p.token));
  assert.ok(!('plan' in room.view()));
  while (room.phase === 'play') room.autoplay();
  room.again(room.hostId);
  assert.equal(room.players.length, 2);
  room.start(room.hostId);
  assert.deepEqual(room.players.map((p) => p.sheet), [{}, {}]);
});

test('host moves on when the host leaves', () => {
  const room = table(['A', 'B', 'C']);
  const old = room.hostId;
  room.leave(old);
  assert.ok(room.hostId && room.hostId !== old);
});
