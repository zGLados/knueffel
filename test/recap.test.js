import assert from 'node:assert/strict';
import test from 'node:test';
import { nextMove } from '../server/bot.js';
import { Room } from '../server/game.js';
import { recapOf } from '../shared/recap.js';
import { ROUNDS, totals } from '../shared/rules.js';

const turn = (playerId, round, field, base, extra = 0, bonus = null, auto) => ({ playerId, round, field, base, extra, bonus, ...(auto && { auto }) });
const game = (history, names = ['a', 'b']) => ({ history, players: names.map((id) => ({ id, name: id, left: false, sheet: Object.fromEntries(history.filter((t) => t.playerId === id).map((t) => [t.field, t])) })) });

test('look back: best turn, worst luck, strongest bonus and changes of the lead', () => {
  const r = recapOf(game([
    turn('a', 0, 'chance', 20, 0, 'six'), turn('b', 0, 'ones', 0, 0, 'six'), // a leads
    turn('a', 1, 'ones', 1, 0, 'joker'), turn('b', 1, 'large', 40, 0, 'joker'), // b leads
    turn('a', 2, 'knueffel', 50, 25, 'hunt'), turn('b', 2, 'small', 0, 0, 'hunt'), // a leads
    turn('a', 3, 'house', 25, 0, 'flat'), turn('b', 3, 'three', 0, 0, 'flat', true),
  ]));
  assert.deepEqual([r.best.playerId, r.best.field, r.best.base + r.best.extra], ['a', 'knueffel', 75]);
  assert.deepEqual([r.worst.playerId, r.worst.field], ['b', 'small']);
  assert.deepEqual(r.bonus, { bonus: 'hunt', average: 38 });
  assert.equal(r.leads, 2);
  assert.deepEqual(r.ranking.map((x) => [x.player.id, x.rank]), [['a', 1], ['b', 2]]);
});

test('look back: a tie shares the rank, the clock is no bad luck, alone nobody leads', () => {
  const tie = recapOf(game([turn('a', 0, 'chance', 20), turn('b', 0, 'chance', 20)]));
  assert.deepEqual(tie.ranking.map((x) => x.rank), [1, 1]);
  assert.equal(tie.leads, 0);
  assert.equal(tie.bonus, null, 'classic has no bonus');
  const alone = recapOf(game([turn('a', 0, 'large', 0, 0, null, true), turn('a', 1, 'chance', 30)], ['a']));
  assert.equal(alone.worst, null);
  assert.equal(alone.leads, null);
});

test('look back: a complete game, sent only at the end; an older game shows just the result', () => {
  for (const mode of ['mix', 'classic']) {
    const room = new Room('ABCDE'), anna = room.join('Anna');
    room.addBot(anna.id, 'pro');
    room.setMode(anna.id, mode);
    room.start(anna.id);
    while (room.phase === 'play') {
      assert.ok(!('history' in room.view()));
      const [step, ...what] = nextMove(room, 'casual');
      room[step](room.current.id, ...what);
    }
    const view = JSON.parse(JSON.stringify(room.view()));
    assert.equal(view.history.length, 2 * ROUNDS);
    const r = recapOf(view);
    assert.ok(r.best && r.leads !== null && (mode === 'classic') === (r.bonus === null));
    assert.equal(r.ranking[0].total, Math.max(...view.players.map((p) => totals(p.sheet).total)));
    for (const history of [null, view.history.slice(4)]) assert.deepEqual([recapOf({ ...view, history }).best, recapOf({ ...view, history }).ranking.length], [null, 2]);
    room.again(anna.id);
    room.start(anna.id);
    assert.equal(room.history.length, 0);
  }
});
