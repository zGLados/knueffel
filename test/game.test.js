import assert from 'node:assert/strict';
import { randomInt } from 'node:crypto';
import test from 'node:test';
import { SKILLS, nextMove } from '../server/bot.js';
import { GameError, Room, cleanName } from '../server/game.js';
import { FIELDS, LOOKS, MODES, TABLES, diceCount, combinationOf, totals } from '../shared/rules.js';

function table(names = ['Anna', 'Ben'], mode = 'yellow') {
  const room = new Room('ABCDE');
  const players = names.map((n) => room.join(n));
  room.setMode(players[0].id, mode);
  room.start(players[0].id);
  return room;
}
function setBonus(room, bonus) { // fix the bonus of this round before it is thrown
  room.plan[room.round] = bonus;
  room.throwBonus(room.current.id);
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
  assert.throws(() => room.roll(other), /notYourTurn/);
  assert.throws(() => room.score(id, 'chance'), /rollFirst/);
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
  assert.throws(() => room.roll(id), /noRolls/);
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
  while (room.thrown) room.autoplay();
  setBonus(room, 'six');
  room.roll(room.current.id);
  assert.equal(room.dice.length, 6);
});

test('nudge works once and goes round from 6 to 1 and back', () => {
  for (const [die, by, dice] of [[0, 1, [1, 1, 3, 3, 3]], [1, -1, [6, 6, 3, 3, 3]], [0, -1, [5, 1, 3, 3, 3]]]) {
    const other = table();
    setBonus(other, 'nudge');
    other.roll(other.current.id);
    other.dice = [6, 1, 3, 3, 3];
    other.nudge(other.current.id, die, by);
    assert.deepEqual(other.dice, dice);
  }
  const room = table();
  setBonus(room, 'nudge');
  const { id } = room.current;
  assert.throws(() => room.nudge(id, 0, 1), GameError);
  room.roll(id);
  room.dice = [6, 1, 3, 3, 3];
  assert.throws(() => room.nudge(id, 2, 2), GameError);
  room.nudge(id, 1, 1);
  assert.deepEqual(room.dice, [6, 2, 3, 3, 3]);
  assert.throws(() => room.nudge(id, 1, 1), GameError);
});

test('everybody sees which die was changed by hand, until it is rolled again or the turn is over', () => {
  const room = table();
  setBonus(room, 'nudge');
  const { id } = room.current;
  room.roll(id);
  room.dice = [6, 1, 3, 3, 3];
  room.nudge(id, 1, 1);
  assert.deepEqual(room.view().turned, { die: 1, from: 1, to: 2 });
  room.roll(id, [1, 2]);
  assert.deepEqual(room.view().turned, { die: 1, from: 1, to: 2 });
  room.score(id, 'chance');
  assert.equal(room.view().turned, null);
  assert.deepEqual(room.view().last.turned, { die: 1, from: 1, to: 2, bonus: 'nudge' });
  const next = room.current.id;
  room.roll(next);
  room.dice = [6, 1, 3, 3, 3];
  room.nudge(next, 1, 1);
  room.roll(next, [2]);
  assert.equal(room.view().turned, null);
  room.score(next, 'chance');
  assert.equal(room.view().last.turned, undefined);
});

test('whole games with random moves and people leaving', () => {
  for (let n = 0; n < 300; n++) {
    const count = 1 + (n % 6);
    const room = table(Array.from({ length: count }, (_, i) => `P${i}`), MODES[n % MODES.length]);
    let guard = 0;
    while (room.phase === 'play') {
      assert.ok(guard++ < 1000);
      if (n % 3 === 0 && randomInt(40) === 0) { room.leave(room.players[randomInt(count)].id); continue; }
      const { id, sheet } = room.current;
      assert.equal(room.current.left, false);
      if (randomInt(5) === 0) { room.autoplay(); continue; }
      if (!room.thrown) {
        assert.throws(() => room.roll(id), /bonusFirst/);
        assert.equal(room.view().bonus, null);
        room.throwBonus(id);
        assert.throws(() => room.throwBonus(room.current.id), GameError);
        continue;
      }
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

test('the view does not give the bonus away before the throw', () => {
  for (let n = 0; n < 50; n++) {
    const { rollsLeft, nudgeLeft, thrown, bonus } = table().view();
    assert.deepEqual([rollsLeft, nudgeLeft, thrown, bonus], [0, 0, false, null]);
  }
});

test('everybody throws the bonus die in turn, for the whole table', () => {
  const room = table(['A', 'B', 'C']);
  const throwers = [];
  while (room.phase === 'play') {
    if (!room.thrown) throwers.push(room.players.indexOf(room.current));
    room.autoplay();
  }
  assert.deepEqual(throwers, [0, 1, 2, 0, 1, 2, 0, 1, 2, 0, 1, 2, 0]);
});

test('the thrower leaves: somebody else throws', () => {
  const room = table(['A', 'B', 'C']);
  const first = room.current;
  room.leave(first.id);
  assert.notEqual(room.current.id, first.id);
  room.throwBonus(room.current.id);
  assert.equal(room.current.left, false);
});

test('games saved by 0.1.0 can be finished', () => {
  const data = JSON.parse(JSON.stringify(table()));
  delete data.thrown;
  delete data.thrower;
  data.turn = 1;
  data.rollsLeft = 3;
  data.plan = data.plan.map((bonus) => ['flat', bonus]);
  const room = new Room('ABCDE', { data });
  assert.equal(room.bonus, data.plan[0][1]);
  room.roll(room.current.id);
  while (room.phase === 'play') room.autoplay();
});

test('host moves on when the host leaves', () => {
  const room = table(['A', 'B', 'C']);
  const old = room.hostId;
  room.leave(old);
  assert.ok(room.hostId && room.hostId !== old);
});

test('classic: no bonus die, three rolls, no bonus points', () => {
  const room = new Room('ABCDE');
  const [a, b] = ['Anna', 'Ben'].map((n) => room.join(n));
  assert.throws(() => room.setMode(b.id, 'classic'), GameError);
  assert.throws(() => room.setMode(a.id, 'nope'), GameError);
  room.setMode(a.id, 'classic');
  room.start(a.id);
  while (room.phase === 'play') {
    const { id } = room.current;
    assert.deepEqual([room.view().bonus, room.thrown, room.rollsLeft, room.nudgeLeft], [null, true, 3, 0]);
    assert.throws(() => room.throwBonus(id), GameError);
    room.roll(id);
    assert.equal(room.dice.length, 5);
    room.autoplay();
  }
  for (const p of room.players) assert.ok(Object.values(p.sheet).every((e) => e.extra === 0));
  room.again(room.hostId);
  assert.equal(room.mode, 'classic');
  assert.throws(() => { room.start(room.hostId); room.setMode(room.hostId, 'yellow'); }, GameError);
});

test('classic: people leaving do not stop the game', () => {
  const room = new Room('ABCDE');
  const players = ['A', 'B', 'C'].map((n) => room.join(n));
  room.setMode(players[0].id, 'classic');
  room.start(players[0].id);
  room.leave(room.current.id);
  room.autoplay();
  room.leave(room.current.id);
  while (room.phase === 'play') room.autoplay();
  assert.equal(room.players.filter((p) => !p.left && Object.keys(p.sheet).length === 13).length, 1);
});

test('joker: one die, once, any other number', () => {
  const room = table(undefined, 'red');
  setBonus(room, 'joker');
  const { id } = room.current;
  assert.throws(() => room.joker(id, 0, 3), GameError);
  room.roll(id);
  room.dice = [1, 2, 3, 4, 6];
  for (const [die, value] of [[0, 1], [0, 7], [0, 0], [9, 2], [0, '5'], [1.5, 2]]) assert.throws(() => room.joker(id, die, value), GameError);
  assert.throws(() => room.nudge(id, 0, 1), GameError);
  room.joker(id, 4, 5);
  assert.deepEqual(room.dice, [1, 2, 3, 4, 5]);
  assert.throws(() => room.joker(id, 0, 3), GameError);
  assert.equal(room.score(id, 'large').nudged, true);
});

test('the score pad remembers which bonus gave the extra points', () => {
  const room = table();
  setBonus(room, 'flat');
  const { id, sheet } = room.current;
  room.roll(id);
  room.dice = [1, 2, 3, 4, 6];
  assert.equal(room.score(id, 'small').extra, 7);
  assert.deepEqual(sheet.small, { base: 30, extra: 7, bonus: 'flat' });
  assert.deepEqual(room.view().last, { playerId: id, field: 'small', base: 30, extra: 7 });
  assert.equal(room.view().players.find((p) => p.id === id).last, 'small');
  const second = room.current;
  room.roll(second.id);
  room.dice = [1, 2, 3, 4, 6];
  room.score(second.id, 'house');
  assert.deepEqual(second.sheet.house, { base: 0, extra: 0 });
});

test('the host chooses the background, everybody their own dice', () => {
  const room = new Room('ABCDE');
  const a = room.join('A'), b = room.join('B');
  const looks = (r) => r.view().players.map((p) => p.look);
  assert.equal(room.view().table, 'felt');
  assert.deepEqual(looks(room), ['classic', 'classic']);
  room.setTable(a.id, 'wood');
  room.setLook(a.id, 'gold');
  room.setLook(b.id, 'oak');
  assert.equal(room.view().table, 'wood');
  assert.deepEqual(looks(room), ['gold', 'oak']);
  assert.throws(() => room.setTable(b.id, 'pips'), /hostOnly/);
  for (const bad of ['nope', 7, null, undefined, {}]) {
    assert.throws(() => room.setTable(a.id, bad), /badMode/);
    assert.throws(() => room.setLook(b.id, bad), /badMode/);
  }
  assert.throws(() => room.setLook('nobody', 'gold'), /badMode/);
  room.start(a.id);
  assert.throws(() => room.setTable(a.id, 'pips'), /running/);
  assert.throws(() => room.setLook(a.id, 'oak'), /running/);
  const old = JSON.parse(JSON.stringify(room)); // a game saved before there was a choice
  delete old.table;
  for (const p of old.players) delete p.look;
  assert.equal(new Room('ABCDE', { data: old }).view().table, TABLES[0]);
  assert.deepEqual(looks(new Room('ABCDE', { data: old })), [LOOKS[0], LOOKS[0]]);
});

test('the bonus die throws itself by default, the host can switch it off', () => {
  const room = new Room('ABCDE');
  const a = room.join('A'), b = room.join('B');
  assert.equal(room.view().auto, true);
  assert.throws(() => room.setAuto(b.id, false), /hostOnly/);
  room.setAuto(a.id, false);
  room.start(a.id);
  assert.equal(room.throwsItself, false);
  assert.ok(room.view().currentId);
  assert.throws(() => room.setAuto(a.id, true), /running/);
  const old = JSON.parse(JSON.stringify(room));
  delete old.auto; // a running game from before goes on by hand
  assert.equal(new Room('ABCDE', { data: old }).throwsItself, false);
  const classic = new Room('ABCDF');
  const c = classic.join('C');
  classic.setMode(c.id, 'classic');
  classic.start(c.id);
  assert.equal(classic.throwsItself, false);
  assert.equal(classic.view().currentId, c.id);
});

test('a new table has 60 seconds per turn, a game saved without a limit has none', () => {
  const room = new Room('ABCDE');
  const a = room.join('A');
  assert.equal(room.view().limit, 60);
  const old = JSON.parse(JSON.stringify(room));
  delete old.limit;
  assert.equal(new Room('ABCDE', { data: old }).limit, 0);
  room.setLimit(a.id, 0);
  assert.equal(new Room('ABCDE', { data: JSON.parse(JSON.stringify(room)) }).limit, 0);
});

test('the table counts wins over several games', () => {
  const room = new Room('ABCDE');
  const a = room.join('A'), b = room.join('B');
  const wins = () => Object.fromEntries(room.view().players.map((p) => [p.name, p.wins]));
  const sheet = (base) => Object.fromEntries(FIELDS.map((f) => [f.id, { base, extra: 0 }]));
  const play = (pointsA, pointsB) => { // only the last turn is real
    room.setMode(room.hostId, 'classic');
    room.start(room.hostId);
    room.round = 12; room.turn = 1;
    const last = room.players[1];
    a.sheet = sheet(pointsA); b.sheet = sheet(pointsB);
    delete last.sheet.chance;
    room.timeUp(); // crosses out the chance
    assert.equal(room.phase, 'end');
  };
  assert.deepEqual(wins(), { A: 0, B: 0 });
  play(9, 1);
  assert.deepEqual(wins(), { A: 1, B: 0 });
  room.again(a.id);
  assert.deepEqual(wins(), { A: 1, B: 0 }); // still there in the lobby
  play(1, 9);
  room.again(a.id);
  play(0, 0); // a tie
  assert.deepEqual(wins(), { A: 2, B: 2 });
  assert.deepEqual(new Room('ABCDE', { data: JSON.parse(JSON.stringify(room)) }).view().players.map((p) => p.wins), [2, 2]);
  room.again(a.id);
  room.start(a.id);
  room.leave(b.id);
  while (room.phase === 'play') room.autoplay();
  assert.deepEqual(wins(), { A: 3, B: 2 }); // B gave up
  room.again(a.id);
  room.start(a.id);
  while (room.phase === 'play') room.autoplay();
  assert.deepEqual(wins(), { A: 3 }); // alone nobody wins
  room.again(a.id);
  room.join('C');
  room.start(a.id);
  for (const p of [...room.players]) room.leave(p.id);
  assert.deepEqual(wins(), { A: 3, C: 0 }); // everybody left
});

test('random dice: a new look for each game, shown as random in the lobby', () => {
  const room = new Room('ABCDE');
  const a = room.join('A');
  room.setLook(a.id, 'random');
  const look = () => room.view().players[0].look;
  const seen = new Set();
  for (let n = 0; n < 200; n++) {
    assert.equal(look(), 'random');
    room.start(a.id);
    seen.add(look());
    const drawn = look();
    assert.equal(new Room('ABCDE', { data: JSON.parse(JSON.stringify(room)) }).view().players[0].look, drawn);
    while (room.phase === 'play') room.autoplay();
    assert.equal(look(), drawn);
    room.again(a.id);
  }
  assert.deepEqual([...seen].sort(), [...LOOKS].sort());
  room.setLook(a.id, 'oak');
  room.start(a.id);
  assert.equal(look(), 'oak');
});

test('random: one throw of an ordinary die picks the bonus die', () => {
  const seen = {};
  for (let n = 0; n < 1200; n++) {
    const room = table(undefined, 'random'), { draw } = room.view().event;
    assert.equal(room.die, { 1: 'yellow', 2: 'yellow', 3: 'red', 4: 'red', 5: 'blue', 6: 'blue' }[draw]);
    assert.equal(room.view().die, room.die);
    seen[draw] = (seen[draw] ?? 0) + 1;
  }
  assert.deepEqual(Object.keys(seen), ['1', '2', '3', '4', '5', '6']);
  for (const count of Object.values(seen)) assert.ok(count > 130 && count < 275, String(count)); // 200 expected
  assert.equal('draw' in table(undefined, 'red').view().event, false);
});

test('games saved before the red die go on with the yellow one', () => {
  const data = JSON.parse(JSON.stringify(table()));
  data.mode = 'knueffel';
  delete data.die;
  const room = new Room('ABCDE', { data });
  assert.deepEqual([room.mode, room.die], ['yellow', 'yellow']);
  while (room.phase === 'play') room.autoplay();
});

test('mixed die: the page learns the face and its bonus, but only after the throw', () => {
  const room = table(['Anna'], 'mix');
  room.plan[0] = 'red-nudge'; room.plan[1] = 'nudge';
  assert.deepEqual([room.view().face, room.view().bonus], [null, null]);
  const [{ id }] = room.players;
  room.throwBonus(id);
  assert.deepEqual([room.view().face, room.view().bonus, room.nudgeLeft], ['red-nudge', 'nudge', 1]);
  room.roll(id);
  room.score(id, 'chance');
  assert.equal(room.view().die, 'mix');
  while (room.phase === 'play') room.autoplay();
});

test('a new table starts with the random die', () => {
  const room = new Room('ABCDE', { randomInt });
  room.join('Anna');
  assert.equal(room.view().mode, 'random');
  room.start(room.hostId);
  assert.ok(room.event.draw >= 1 && room.event.draw <= 6);
});

test('bots use the nudge from 6 to 1 and from 1 to 6', () => {
  for (const [dice, field, step] of [[[1, 1, 1, 1, 6], 'knueffel', ['nudge', 4, 1]], [[6, 6, 1, 6, 6], 'knueffel', ['nudge', 2, -1]]]) {
    const room = table();
    setBonus(room, 'nudge');
    room.roll(room.current.id);
    room.dice = dice;
    room.rollsLeft = 0;
    for (const f of FIELDS) if (f.id !== field) room.current.sheet[f.id] = { base: 0, extra: 0 };
    for (const skill of SKILLS) assert.deepEqual(nextMove(room, skill), step);
  }
});

test('bots: only the host adds them, they never lead the table and play legal complete games', () => {
  for (const mode of ['classic', 'yellow', 'red', 'blue', 'mix', 'random']) {
    const room = new Room('ABCDE');
    const anna = room.join('Anna'), ben = room.join('Ben');
    assert.throws(() => room.addBot(ben.id, 'pro'), { message: 'hostOnly' });
    assert.throws(() => room.addBot(anna.id, 'cheat'), { message: 'badMode' });
    for (const skill of SKILLS) room.addBot(anna.id, skill);
    assert.equal(new Set(room.players.map((p) => p.name)).size, 5);
    const view = room.view(() => false);
    assert.deepEqual(view.players.map((p) => [p.bot, p.online]), [[null, false], [null, false], ['novice', true], ['casual', true], ['pro', true]]);
    room.setMode(anna.id, mode);
    room.start(anna.id);
    while (room.phase === 'play') {
      const [step, ...what] = nextMove(room, room.current.bot ?? 'casual');
      room[step](room.current.id, ...what);
    }
    assert.ok(room.players.every((p) => Object.keys(p.sheet).length === 13));
    room.again(anna.id);
    assert.equal(room.players.filter((p) => p.bot).length, 3);
    assert.ok(room.players.some((p) => p.wins > 0));
    room.leave(anna.id);
    assert.equal(room.hostId, ben.id);
    room.leave(ben.id);
    assert.equal(room.hostId, null, 'a bot never leads the table');
    assert.equal(room.byToken(null), undefined);
  }
});

test('the game is over when only bots are left', () => {
  const room = new Room('ABCDE');
  const anna = room.join('Anna');
  room.addBot(anna.id, 'pro');
  room.addBot(anna.id, 'novice');
  room.start(anna.id);
  room.leave(anna.id);
  assert.equal(room.phase, 'end');
});

test('statistics: points after each round, numbers thrown, and the table adds up complete games', () => {
  const room = table(['Anna', 'Ben'], 'yellow');
  let thrown = 0;
  const count = () => { if (room.event.type === 'roll') thrown += room.event.rolled.length; };
  while (room.phase === 'play') {
    if (room.thrown && !room.dice.length) { room.roll(room.current.id); count(); }
    if (room.rollsLeft && room.dice.length) { room.roll(room.current.id, [0]); count(); }
    room.autoplay();
  }
  const sum = (list) => list.reduce((a, b) => a + b, 0);
  const view = room.view();
  assert.equal(sum(view.players.flatMap((p) => p.game.pips)), thrown); // also the dice that were thrown again
  for (const p of view.players) {
    const { total, extra } = totals(p.sheet);
    assert.deepEqual([p.game.curve.length, p.game.curve.at(-1), p.game.extra], [13, total, extra]);
    assert.equal(p.game.crossed, Object.values(p.sheet).filter((e) => !e.base).length);
    assert.deepEqual(p.record, { games: 1, list: [[1, total]], points: total, best: total, turn: p.game.best, pips: p.game.pips, made: p.game.made });
  }
  room.again(room.hostId);
  assert.equal(room.view().players[0].game.curve.length, 13); // the lobby still shows the last game
  room.start(room.hostId);
  assert.deepEqual(room.view().players.map((p) => p.game.curve.length), [0, 0]);
  const saved = new Room('ABCDE', { data: JSON.parse(JSON.stringify(room)) });
  while (saved.phase === 'play') saved.autoplay();
  assert.deepEqual(saved.view().players.map((p) => p.record.games), [2, 2]);
  assert.deepEqual(saved.view().players[0].record.list.map(([n]) => n), [1, 2]);
});

test('statistics: every turn counts once, with its best combination, whatever field it goes into', () => {
  const kinds = [['66666', 'knueffel'], ['23456', 'large'], ['33331', 'four'], ['22255', 'house'], ['12346', 'small'], ['44412', 'three'], ['11235', null], ['222233', 'four'], ['123444', 'small']];
  for (const [dice, kind] of kinds) assert.equal(combinationOf([...dice].map(Number)), kind, dice);
  const room = table(['Anna'], 'classic'), [{ id }] = room.players;
  room.roll(id);
  room.dice = [2, 2, 2, 5, 5];
  room.score(id, 'chance');
  assert.deepEqual(room.view().players[0].game.made, [0, 0, 1, 0, 0, 0]);
  room.timeUp(); // nothing was thrown
  assert.deepEqual(room.view().players[0].game.made, [0, 0, 1, 0, 0, 0]);
});

test('statistics: a game from before them goes on, a game given up does not count', () => {
  const room = table(['Anna', 'Ben'], 'yellow');
  for (const p of room.players) delete p.game;
  while (room.phase === 'play') room.autoplay();
  assert.deepEqual(room.view().players.map((p) => [p.game, p.record]), [[null, null], [null, null]]);
  const other = table(['Anna', 'Ben'], 'yellow');
  while (other.round < 3) other.autoplay();
  for (const { id } of [...other.players]) other.leave(id);
  assert.deepEqual([other.phase, ...other.players.map((p) => p.record)], ['end', undefined, undefined]);
});
