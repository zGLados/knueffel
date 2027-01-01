import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { WebSocket } from 'ws';
import { startServer } from '../server/index.js';
import { report } from '../server/stats-report.js';
import { suggestField } from '../shared/rules.js';

async function boot(t, options) {
  const server = startServer({ port: 0, host: '127.0.0.1', log: () => {}, showMs: 0, ...options });
  await once(server.http, 'listening');
  t.after(() => server.close()); // also after a failure, otherwise the test run never ends
  return { server, host: `127.0.0.1:${server.http.address().port}` };
}
async function client(host) {
  const ws = new WebSocket(`ws://${host}/ws`, { origin: `http://${host}` });
  const c = { ws, log: [], state: null, seat: null, waiting: [] };
  ws.on('message', (raw) => {
    const m = JSON.parse(raw);
    c.log.push(m);
    if (m.t === 'state') c.state = m;
    if (m.t === 'seat') c.seat = m;
    c.waiting = c.waiting.filter((w) => !w());
  });
  c.send = (m) => ws.send(JSON.stringify(m));
  c.until = (check) => new Promise((resolve, reject) => {
    if (check(c)) return resolve();
    const timer = setTimeout(() => reject(new Error(`timeout: ${check}`)), 5000);
    c.waiting.push(() => { if (!check(c)) return false; clearTimeout(timer); resolve(); return true; });
  });
  await once(ws, 'open');
  return c;
}
async function pair(host) {
  const a = await client(host), b = await client(host);
  a.send({ t: 'create', name: 'Anna' });
  await a.until((c) => c.state);
  b.send({ t: 'open', code: a.seat.code.toLowerCase() });
  await b.until((c) => c.state);
  assert.equal(b.state.you, null);
  b.send({ t: 'join', name: 'Ben' });
  await a.until((c) => c.state.players.length === 2);
  await b.until((c) => c.state.you);
  return [a, b];
}

test('two players finish a game over the network', async (t) => {
  const { host } = await boot(t, { burst: 1000 });
  const [a, b] = await pair(host);
  a.send({ t: 'auto', on: false });
  a.send({ t: 'start' });
  await Promise.all([a, b].map((c) => c.until((x) => x.state.phase === 'play')));
  const acting = () => (a.state.currentId === a.state.you ? a : b);
  for (let turn = 0; turn < 26; turn++) {
    if (turn % 2 === 0) { // start of a round: one of them throws the bonus die for both
      const { step } = a.state;
      acting().send({ t: 'bonus', step });
      await Promise.all([a, b].map((x) => x.until((y) => y.state.step > step)));
      assert.equal(a.state.bonus, b.state.bonus);
    }
    const c = acting();
    const { step } = c.state;
    c.send({ t: 'roll', step, held: [] });
    c.send({ t: 'roll', step, held: [] }); // double click: must not use up a second roll
    await c.until((x) => x.state.dice.length);
    const mine = c.state.players.find((p) => p.id === c.state.you);
    assert.equal(c.state.rollsLeft, c.state.bonus === 'reroll' ? 4 : 2);
    c.send({ t: 'score', step: c.state.step, field: suggestField(c.state.dice, mine.sheet, c.state.bonus) });
    await Promise.all([a, b].map((x) => x.until((y) => y.state.step >= step + 2)));
  }
  assert.equal(a.state.phase, 'end');
  assert.ok(!b.log.some((m) => JSON.stringify(m).includes(a.seat.token)));
});

test('a token brings the seat back, also after a server restart', async (t) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'knueffel-'));
  const first = await boot(t, { dataDir });
  const [a] = await pair(first.host);
  a.send({ t: 'start' });
  await a.until((c) => c.state.phase === 'play');
  await first.server.close();
  const second = await boot(t, { dataDir });
  t.after(() => rmSync(dataDir, { recursive: true, force: true }));
  const back = await client(second.host);
  back.send({ t: 'open', code: a.seat.code, token: a.seat.token });
  await back.until((c) => c.state);
  assert.equal(back.state.you, a.state.you);
  assert.equal(back.state.phase, 'play');

});

test('players who are away are played automatically, the host role moves on', async (t) => {
  const { host } = await boot(t, { awayMs: 60, hostAwayMs: 60, tickMs: 20, throwMs: 10 });
  const [a, b] = await pair(host);
  a.send({ t: 'start' });
  await b.until((c) => c.state.phase === 'play');
  a.ws.close();
  await b.until((c) => c.state.hostId === c.state.you);
  // Ben plays on; everything Anna would have to do happens by itself.
  while (b.state.round < 2) {
    await b.until((c) => c.state.currentId === c.state.you || c.state.round >= 2);
    if (b.state.round >= 2) break;
    const { step, thrown, dice } = b.state;
    b.send(!thrown ? { t: 'bonus', step } : !dice.length ? { t: 'roll', step, held: [] }
      : { t: 'score', step, field: suggestField(dice, b.state.players.find((p) => p.id === b.state.you).sheet, null) });
    await b.until((c) => c.state.step > step);
  }
  assert.equal(Object.keys(b.state.players.find((p) => p.id !== b.state.you).sheet).length, 2);
});

test('the bonus die throws itself, once per round and for everybody', async (t) => {
  const { server, host } = await boot(t, { throwMs: 30 });
  const [a, b] = await pair(host);
  b.send({ t: 'auto', on: false }); // only the host may
  await b.until((c) => c.log.some((m) => m.error === 'hostOnly'));
  a.send({ t: 'start' });
  await b.until((c) => c.state.phase === 'play');
  for (let round = 0; round < 3; round++) {
    await Promise.all([a, b].map((c) => c.until((x) => x.state.round === round && x.state.thrown)));
    assert.equal(a.state.bonus, b.state.bonus);
    for (let turn = 0; turn < 2; turn++) {
      const c = a.state.currentId === a.state.you ? a : b;
      c.send({ t: 'roll', step: c.state.step, held: [] });
      await c.until((x) => x.state.dice.length);
      const { step } = c.state;
      c.send({ t: 'score', step, field: suggestField(c.state.dice, c.state.players.find((p) => p.id === c.state.you).sheet, c.state.bonus) });
      await Promise.all([a, b].map((x) => x.until((y) => y.state.step > step)));
    }
  }
  const waiting = a.log.filter((m) => m.t === 'state' && m.phase === 'play' && !m.thrown);
  assert.ok(waiting.length >= 3);
  assert.ok(waiting.every((m) => m.currentId === null && m.bonus === null)); // nobody's turn, nothing given away
  assert.equal([...server.rooms.values()][0].room.auto, true);
});

test('the time for a turn runs out: the topmost free field is crossed out', async (t) => {
  const { host } = await boot(t, { throwMs: 10, secondMs: 10, graceMs: 20 });
  const c = await client(host);
  c.send({ t: 'create', name: 'Anna' });
  await c.until((x) => x.state);
  c.send({ t: 'limit', seconds: 31 });
  await c.until((x) => x.log.some((m) => m.error === 'badMode'));
  c.send({ t: 'mode', mode: 'classic' }); // without the time for the bonus die
  c.send({ t: 'limit', seconds: 30 });
  c.send({ t: 'start' });
  await c.until((x) => x.state.phase === 'play');
  assert.ok(c.state.timeLeft > 0 && c.state.timeLeft <= 300);
  const filled = () => Object.keys(c.state.players[0].sheet).length;
  await c.until(() => filled() === 1); // nothing was rolled
  const { playerId, ...first } = c.state.last;
  assert.deepEqual(first, { field: 'ones', base: 0, extra: 0, auto: true });
  await new Promise((r) => setTimeout(r, 5));
  c.send({ t: 'roll', step: c.state.step, held: [] });
  await c.until((x) => x.state.dice.length);
  assert.ok(c.state.timeLeft < 300); // one clock for the whole turn
  await c.until(() => filled() === 2);
  assert.deepEqual(c.state.players[0].sheet, { ones: { base: 0, extra: 0 }, twos: { base: 0, extra: 0 } });
  c.ws.close();
  const back = await client(host); // somebody without a connection is not punished: the table plays
  back.send({ t: 'open', code: c.seat.code });
  await back.until((x) => x.state && Object.values(x.state.players[0].sheet).some((e) => e.base > 0)); // may be one turn later, if this connection was faster
});

test('bad input and foreign origins are refused', async (t) => {
  const { server, host } = await boot(t);
  const foreign = new WebSocket(`ws://${host}/ws`, { origin: 'https://example.org' });
  const [error] = await once(foreign, 'error');
  assert.match(error.message, /401/);
  const c = await client(host);
  for (const m of [null, 5, [], { t: 'constructor' }, { t: 'roll' }, { t: 'create' }, { t: 'open', code: {} }]) c.send(m);
  await c.until((x) => x.log.length >= 3);
  assert.equal(server.rooms.size, 0);
  assert.equal((await fetch(`http://${host}/../package.json`)).status, 404);
  for (const path of ['/s/ABCDE', '/datenschutz', '/privacy', '/favicon.ico', '/favicon.svg']) assert.equal((await fetch(`http://${host}${path}`)).status, 200);
});

test('statistics: one anonymous line per turn, nothing for test tables or automatic turns', async (t) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'knueffel-'));
  const { server, host } = await boot(t, { dataDir, idleMs: 0 });
  t.after(() => rmSync(dataDir, { recursive: true, force: true }));
  for (const [test, mode] of [[true, 'classic'], [false, 'classic'], [false, 'knueffel']]) {
    const c = await client(host);
    const act = async (m) => { const { step } = c.state; c.send({ ...m, step }); await c.until((x) => x.state.step > step); };
    c.send({ t: 'create', name: 'Geheim', test });
    await c.until((x) => x.state);
    if (mode === 'classic') await act({ t: 'mode', mode });
    if (mode === 'knueffel') await act({ t: 'auto', on: false });
    await act({ t: 'start' });
    if (mode === 'knueffel') await act({ t: 'bonus' });
    await act({ t: 'roll', held: [] });
    await act({ t: 'score', field: 'chance' });
    await act({ t: 'force' });
    await act({ t: 'force' });
  }
  await server.close();
  const text = readFileSync(join(dataDir, 'stats.jsonl'), 'utf8');
  const lines = text.trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(lines.map((l) => l.mode), ['classic', 'knueffel']);
  for (const l of lines) {
    assert.deepEqual(Object.keys(l).sort(), ['base', 'bonus', 'die', 'extra', 'field', 'mode', 'nudged', 'players', 'rolls', 'round']);
    assert.deepEqual([l.round, l.rolls, l.players, l.field], [1, 1, 1, 'chance']);
  }
  assert.match(report(text), /^2 turns/);
  assert.ok(existsSync(join(dataDir, 'rooms.json')));
});

test('a bot plays its turns by itself, shows what it keeps and stays out of the statistics', async (t) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'knueffel-'));
  t.after(() => rmSync(dataDir, { recursive: true, force: true }));
  const { server, host } = await boot(t, { dataDir, burst: 1000, botMs: 2, throwMs: 2, drawMs: 2, tickMs: 20, awayMs: 1 });
  const a = await client(host);
  a.send({ t: 'create', name: 'Anna' });
  await a.until((c) => c.state);
  a.send({ t: 'bot', skill: 'pro' });
  await a.until((c) => c.state.players.length === 2);
  a.send({ t: 'start' });
  const acted = new Set();
  for (let turn = 0; turn < 13; turn++) {
    await a.until((c) => c.state.phase === 'play' && c.state.thrown && c.state.currentId === c.state.you);
    a.send({ t: 'roll', step: a.state.step, held: [] });
    await a.until((c) => c.state.dice.length);
    const mine = a.state.players.find((p) => p.id === a.state.you);
    const { step } = a.state;
    a.send({ t: 'score', step, field: suggestField(a.state.dice, mine.sheet, a.state.bonus) });
    await a.until((c) => c.state.step > step);
  }
  await a.until((c) => c.state.phase === 'end');
  for (const m of a.log) if (m.t === 'state' && m.phase === 'play' && m.currentId && m.currentId !== m.you) { acted.add(m.event.type); assert.equal(m.timeLeft, null); if (m.held.length && m.rollsLeft) acted.add('hold'); }
  assert.ok(acted.has('roll') && acted.has('hold'));
  assert.ok(a.state.players.every((p) => Object.keys(p.sheet).length === 13));
  assert.ok(a.state.players.some((p) => p.wins === 1));
  assert.ok(!a.log.some((m) => m.t === 'state' && (m.event?.auto || m.last?.auto)), 'nobody was played by the table');
  await server.close();
  assert.equal(readFileSync(join(dataDir, 'stats.jsonl'), 'utf8').trim().split('\n').length, 13, 'only the turns of Anna');
});

test('bots wait while nobody is at the table and go on afterwards', async (t) => {
  const { server, host } = await boot(t, { botMs: 30, throwMs: 2, drawMs: 2 });
  const a = await client(host);
  a.send({ t: 'create', name: 'Anna' });
  await a.until((c) => c.state);
  for (let i = 0; i < 5; i++) a.send({ t: 'bot', skill: 'casual' });
  await a.until((c) => c.state.players.length === 6);
  a.send({ t: 'start' });
  await a.until((c) => c.state.phase === 'play' && c.state.currentId);
  if (a.state.currentId === a.state.you) { // the seats are shuffled: Anna may be the first
    a.send({ t: 'roll', step: a.state.step, held: [] });
    await a.until((c) => c.state.dice.length);
    a.send({ t: 'score', step: a.state.step, field: 'chance' });
    await a.until((c) => c.state.currentId !== c.state.you);
  }
  a.ws.close();
  await once(a.ws, 'close');
  await new Promise((done) => setTimeout(done, 200));
  const { room } = server.rooms.get(a.seat.code), { step } = room;
  await new Promise((done) => setTimeout(done, 200));
  assert.equal(room.step, step);
  assert.ok(room.current.bot);
  const b = await client(host);
  b.send({ t: 'open', code: a.seat.code, token: a.seat.token });
  await b.until((c) => c.state?.step > step);
});

test('an old table is deleted, also during a game and with a forgotten tab, an active one stays', async (t) => {
  const { server, host } = await boot(t, { tickMs: 20 });
  const [a, b] = await pair(host);
  a.send({ t: 'start' });
  await b.until((c) => c.state.phase === 'play');
  const other = await client(host);
  other.send({ t: 'create', name: 'Cleo' });
  await other.until((c) => c.state);
  clearTimeout(server.rooms.get(a.seat.code).timer); // the bonus die would count as a move
  server.rooms.get(a.seat.code).touched = Date.now() - 3 * 3600_000 - 1;
  server.rooms.get(other.seat.code).touched = Date.now() - 2.9 * 3600_000;
  for (const c of [a, b]) await c.until((x) => x.log.some((m) => m.t === 'gone' && m.code === a.seat.code));
  assert.deepEqual([...server.rooms.keys()], [other.seat.code]);
  a.send({ t: 'create', name: 'Anna' }); // the connection still works
  await a.until((c) => c.seat.code !== b.seat.code);
});

test('chat: cleaned text for everybody at the table, kept for late guests, only with a seat and not too fast', async (t) => {
  const { host } = await boot(t);
  const [a, b] = await pair(host);
  const heard = (c) => c.log.filter((m) => m.t === 'chat' && m.message).map((m) => m.message);
  a.send({ t: 'say', text: '  <b>Merkt\n ihr\u202e das?</b> ' });
  a.send({ t: 'say', text: ' \u0000 ' });
  b.send({ t: 'say', text: 'x'.repeat(300) });
  await a.until((c) => heard(c).length === 2);
  assert.deepEqual(heard(a).map((m) => [m.name, m.text]).sort(), [['Anna', '<b>Merkt ihr das?</b>'], ['Ben', 'x'.repeat(200)]]);
  assert.ok(!JSON.stringify(heard(a)).includes(a.seat.token));
  const guest = await client(host);
  guest.send({ t: 'open', code: a.seat.code });
  await guest.until((c) => c.log.some((m) => m.t === 'chat'));
  assert.equal(guest.log.find((m) => m.t === 'chat').messages.length, 2);
  guest.send({ t: 'say', text: 'hello' });
  await guest.until((c) => c.log.some((m) => m.error === 'noSeat'));
  for (let i = 0; i < 8; i++) a.send({ t: 'say', text: `${i}` });
  await a.until((c) => c.log.some((m) => m.error === 'tooFast'));
  assert.equal(heard(a).length, 9);
});

test('music is sent in parts, as Safari wants it', async (t) => {
  const { host } = await boot(t);
  const get = (range) => fetch(`http://${host}/music/apple-cider.mp3`, { headers: range ? { range } : {} });
  const whole = Buffer.from(await (await get()).arrayBuffer());
  for (const [range, from, to] of [['bytes=0-1', 0, 1], ['bytes=100-', 100, whole.length - 1], ['bytes=-50', whole.length - 50, whole.length - 1], ['bytes=5-999999999', 5, whole.length - 1]]) {
    const r = await get(range);
    assert.equal(r.status, 206);
    assert.equal(r.headers.get('content-range'), `bytes ${from}-${to}/${whole.length}`);
    assert.ok(whole.subarray(from, to + 1).equals(Buffer.from(await r.arrayBuffer())));
  }
  assert.equal((await get('bytes=9-5')).status, 200);
});

test('the bonus die lies there for a while before the first player can roll, bots wait as well', async (t) => {
  const { server, host } = await boot(t, { showMs: 400, throwMs: 2, botMs: 2 });
  const [a, b] = await pair(host);
  a.send({ t: 'mode', mode: 'yellow' });
  a.send({ t: 'start' });
  await Promise.all([a, b].map((c) => c.until((x) => x.state.thrown)));
  const first = a.state.currentId === a.state.you ? a : b, { step } = a.state;
  assert.ok(a.state.wait > 200 && a.state.wait <= 400);
  assert.ok(a.state.timeLeft > 60_000, 'the time for the turn starts afterwards');
  first.send({ t: 'roll', step, held: [] });
  await new Promise((done) => setTimeout(done, 150));
  assert.equal(server.rooms.get(a.seat.code).room.step, step);
  await new Promise((done) => setTimeout(done, 300));
  first.send({ t: 'roll', step, held: [] });
  await first.until((c) => c.state.dice.length);

  const solo = await client(host); // with a bot: never a roll before the time
  solo.send({ t: 'create', name: 'Cleo' });
  await solo.until((c) => c.state);
  solo.send({ t: 'mode', mode: 'yellow' });
  solo.send({ t: 'bot', skill: 'novice' });
  solo.send({ t: 'start' });
  await solo.until((c) => c.state.thrown);
  const since = Date.now(), { room } = server.rooms.get(solo.seat.code);
  if (room.current.bot) { await solo.until((c) => c.state.dice.length); assert.ok(Date.now() - since > 300); }
});
