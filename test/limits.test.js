import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { WebSocket } from 'ws';
import { startServer } from '../server/index.js';

async function boot(t, options) {
  const server = startServer({ port: 0, host: '127.0.0.1', log: () => {}, showMs: 0, trustProxy: true, burst: 1000, ...options });
  await once(server.http, 'listening');
  t.after(() => server.close());
  return { server, host: `127.0.0.1:${server.http.address().port}` };
}
async function client(host, ip = '10.0.0.1') {
  const ws = new WebSocket(`ws://${host}/ws`, { origin: `http://${host}`, headers: { 'x-forwarded-for': ip } });
  const c = { ws, log: [], send: (m) => ws.send(JSON.stringify(m)) };
  ws.on('message', (raw) => c.log.push(JSON.parse(raw)));
  c.find = async (check) => {
    for (let i = 0; i < 300; i++) { const m = c.log.find(check); if (m) return m; await new Promise((done) => setTimeout(done, 10)); }
    throw new Error(`timeout: ${check}`);
  };
  await once(ws, 'open');
  return c;
}
async function create(host, ip, name = 'Anna') {
  const c = await client(host, ip);
  c.send({ t: 'create', name });
  c.seat = await c.find((m) => m.t === 'seat');
  return c;
}
async function sit(host, ip, code, name) {
  const c = await client(host, ip);
  c.send({ t: 'open', code });
  await c.find((m) => m.t === 'state');
  c.send({ t: 'join', name });
  c.seat = await c.find((m) => m.t === 'seat');
  await c.find((m) => m.t === 'state' && m.you);
  return c;
}
const open = async (host, ip, message) => { const c = await client(host, ip); c.send({ t: 'open', ...message }); return c; };
const kicked = (m) => m.t === 'gone' && m.why === 'kicked';

test('after too many wrong codes the right one does not work either, but the own seat does', async (t) => {
  const { host } = await boot(t);
  const { seat } = await create(host, '10.0.0.1');
  const guesser = await client(host, '10.0.0.2');
  for (let i = 0; i < 60; i++) guesser.send({ t: 'open', code: 'IIIII' }); // no code has an I
  guesser.send({ t: 'open', code: seat.code });
  await guesser.find((m) => m.error === 'tooMany');
  assert.equal(guesser.log.filter((m) => m.t === 'gone').length, 60);
  assert.ok(!guesser.log.some((m) => m.t === 'state' || m.t === 'chat'));
  await (await open(host, '10.0.0.2', { code: seat.code, token: seat.token })).find((m) => m.t === 'state' && m.you);
  await (await open(host, '10.0.0.3', { code: seat.code })).find((m) => m.t === 'state');
});

test('connections per address and spectators per table are limited', async (t) => {
  const { host } = await boot(t, { maxConnections: 3, maxWatchers: 2 });
  const a = await create(host, '10.0.0.1');
  const more = [await client(host, '10.0.0.1'), await client(host, '10.0.0.1')];
  await assert.rejects(client(host, '10.0.0.1'), /429/);
  more[0].ws.close();
  await once(more[0].ws, 'close');
  await client(host, '10.0.0.1'); // a closed one counts no longer
  for (const ip of ['10.0.0.2', '10.0.0.3']) await (await open(host, ip, { code: a.seat.code })).find((m) => m.t === 'state');
  await (await open(host, '10.0.0.4', { code: a.seat.code })).find((m) => m.error === 'crowded');
  await (await open(host, '10.0.0.4', { code: a.seat.code, token: a.seat.token })).find((m) => m.t === 'state' && m.you);
});

test('whoever was removed cannot watch or come back, also after a restart; the others can', async (t) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'knueffel-'));
  const { server, host } = await boot(t, { dataDir });
  const a = await create(host, '10.0.0.1'), { code } = a.seat;
  const b = await sit(host, '10.0.0.2', code, 'Ben');
  const tab = await open(host, '10.0.0.2', { code });
  const { you } = await b.find((m) => m.t === 'state' && m.you);
  await tab.find((m) => m.t === 'state');
  a.send({ t: 'kick', id: you });
  await Promise.all([b, tab].map((c) => c.find(kicked)));
  a.send({ t: 'say', text: 'secret' });
  await a.find((m) => m.message?.text === 'secret');
  await (await open(host, '10.0.0.2', { code })).find(kicked); // same address, no token
  await (await open(host, '10.0.0.3', { code, token: b.seat.token })).find(kicked); // other address, same browser
  assert.ok(![b, tab].some((c) => JSON.stringify(c.log).includes('secret')));
  const c = await sit(host, '10.0.0.4', code, 'Cleo');
  assert.ok(!JSON.stringify([a.log, c.log]).includes(b.seat.token));
  await server.close();
  const next = await boot(t, { dataDir });
  t.after(() => rmSync(dataDir, { recursive: true })); // after both servers have saved
  await (await open(next.host, '10.0.0.3', { code, token: b.seat.token })).find(kicked);
});

test('a lobby without anybody goes early, a played table stays; a full house makes room', async (t) => {
  const { server, host } = await boot(t, { emptyMs: 60, tickMs: 20, maxRooms: 3 });
  const gone = await create(host, '10.0.0.1'), played = await create(host, '10.0.0.1'), here = await create(host, '10.0.0.1');
  server.rooms.get(played.seat.code).room.games = 1;
  for (const c of [gone, played]) { c.ws.close(); await once(c.ws, 'close'); }
  await new Promise((done) => setTimeout(done, 250));
  assert.deepEqual([...server.rooms.keys()].sort(), [played.seat.code, here.seat.code].sort());
  await create(host, '10.0.0.1');
  await create(host, '10.0.0.1'); // takes the place of the empty one
  assert.ok(!server.rooms.has(played.seat.code));
  const last = await client(host);
  last.send({ t: 'create', name: 'Dora' });
  await last.find((m) => m.error === 'noTables'); // somebody sits at every table
});
