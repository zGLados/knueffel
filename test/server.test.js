import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { WebSocket } from 'ws';
import { startServer } from '../server/index.js';
import { suggestField } from '../shared/rules.js';

async function boot(t, options) {
  const server = startServer({ port: 0, host: '127.0.0.1', log: () => {}, ...options });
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
  const { host } = await boot(t, { awayMs: 60, hostAwayMs: 60, tickMs: 20 });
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
  for (const path of ['/s/ABCDE', '/datenschutz']) assert.equal((await fetch(`http://${host}${path}`)).status, 200);
});
