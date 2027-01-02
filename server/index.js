// HTTP (static files) and WebSocket server. All rooms live in memory and are saved to one JSON file,
// so running games survive a restart.
import { createHash, randomInt } from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { WebSocketServer } from 'ws';
import { nextMove } from './bot.js';
import { GameError, Room, cleanText } from './game.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8' };
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I and O
const CHAT_KEPT = 60; // messages per table
const MAX_TRIES = 60; // wrong codes and new tables per address in ten minutes
const KICKED_MS = 10 * 60_000; // this long the address of somebody who was removed stays out of that table
const MAX_STATS = 50_000_000; // bytes
const HEADERS = {
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
};

function loadFiles() {
  const files = new Map();
  for (const [dir, prefix] of [['public', '/'], ['shared', '/shared/']]) {
    for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true, recursive: true })) {
      if (!entry.isFile()) continue;
      const path = join(entry.parentPath, entry.name);
      const body = readFileSync(path);
      const url = prefix + path.slice(join(ROOT, dir).length + 1);
      const packed = /\.(html|js|css|svg|txt|webmanifest)$/.test(url) ? gzipSync(body, { level: 9 }) : null;
      files.set(url, { body, packed, type: TYPES[extname(path)] ?? 'application/octet-stream', etag: `"${createHash('sha1').update(body).digest('base64url')}"` });
    }
  }
  return files;
}

/** First and last byte of a `Range` header, or null for the whole file. */
function partOf(range, size) {
  const [, first, last] = /^bytes=(\d*)-(\d*)$/.exec(range ?? '') ?? [];
  if (!first && !last) return null;
  const from = first ? Number(first) : Math.max(0, size - Number(last)), to = first && last ? Math.min(Number(last), size - 1) : size - 1;
  return from <= to ? [from, to] : null;
}

export function startServer({
  port = 3000, host, dataDir = null, trustProxy = false,
  awayMs = 45_000, idleMs = 90_000, hostAwayMs = 15_000, tickMs = 1000, throwMs = 1100, showMs = 6700, drawMs = 4000, secondMs = 1000, graceMs = 1200, botMs = 1000, oldMs = 3 * 3600_000, emptyMs = 20 * 60_000, burst = 80,
  maxRooms = 5000, maxConnections = 50, maxWatchers = 30, log = console.log,
} = {}) {
  const files = loadFiles();
  // Pages that were open during an update reload themselves when this changes.
  const build = createHash('sha1').update([...files.values()].map((f) => f.etag).sort().join()).digest('base64url').slice(0, 10);
  const rooms = new Map(); // code -> { room, sockets, seen: Map(playerId -> last seen), active, touched }
  const misses = new Map(); // ip -> failed room lookups and created rooms in the current window
  const connections = new Map(); // ip -> open connections
  const saveFile = dataDir && join(dataDir, 'rooms.json');
  const statsFile = dataDir && join(dataDir, 'stats.jsonl');
  let turns = []; // finished turns that are not in the statistics file yet
  let dirty = false;
  let closed = false;

  const addTable = (room, touched = Date.now()) => {
    const table = { room, sockets: new Set(), seen: new Map(), active: Date.now(), touched, emptySince: Date.now(), kicked: new Map(), chat: [] }; // the chat is never saved
    rooms.set(room.code, table);
    return table;
  };

  if (saveFile) {
    mkdirSync(dataDir, { recursive: true });
    try {
      for (const { touched, room } of JSON.parse(readFileSync(saveFile, 'utf8'))) {
        const table = addTable(new Room(room.code, { data: room }), touched);
        for (const p of room.players) table.seen.set(p.id, Date.now());
      }
      log(`restored ${rooms.size} rooms`);
    } catch (error) {
      if (error.code !== 'ENOENT') {
        log(`could not read ${saveFile}, keeping it as rooms.broken.json: ${error.message}`);
        renameSync(saveFile, join(dataDir, 'rooms.broken.json'));
      }
    }
  }
  const saveStats = () => {
    if (!statsFile || !turns.length) return;
    try {
      if ((statSync(statsFile, { throwIfNoEntry: false })?.size ?? 0) < MAX_STATS) appendFileSync(statsFile, turns.map((t) => `${JSON.stringify(t)}\n`).join(''), { mode: 0o600 });
    } catch (error) { log(`statistics not saved: ${error.message}`); } // never worth stopping a game
    turns = [];
  };
  const save = () => {
    saveStats();
    if (!saveFile || !dirty) return;
    writeFileSync(`${saveFile}.tmp`, JSON.stringify([...rooms.values()].map(({ room, touched }) => ({ touched, room }))), { mode: 0o600 });
    renameSync(`${saveFile}.tmp`, saveFile);
    dirty = false;
  };

  const http = createServer((req, res) => {
    const path = req.url.split('?')[0];
    if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405, { Allow: 'GET, HEAD' }).end();
    if (path === '/healthz') return res.writeHead(200, { 'Content-Type': 'text/plain' }).end('ok');
    const isPage = path === '/' || /^\/s\/[A-Za-z]{5}$/.test(path);
    const file = files.get(isPage ? '/index.html' : path === '/datenschutz' || path === '/privacy' ? `${path}.html` : path);
    if (!file) return res.writeHead(404, { ...HEADERS, 'Content-Type': 'text/plain; charset=utf-8' }).end('Nicht gefunden');
    const headers = { ...HEADERS, ETag: file.etag, 'Cache-Control': 'no-cache' };
    if (file.type.startsWith('audio/')) {
      headers['Accept-Ranges'] = 'bytes';
      const part = partOf(req.headers.range, file.body.length); // Safari plays music only from a server that sends parts
      if (part && (req.headers['if-range'] ?? file.etag) === file.etag) {
        const [from, to] = part;
        res.writeHead(206, { ...headers, 'Content-Type': file.type, 'Content-Length': to - from + 1, 'Content-Range': `bytes ${from}-${to}/${file.body.length}` });
        return res.end(req.method === 'HEAD' ? undefined : file.body.subarray(from, to + 1));
      }
    }
    if (req.headers['if-none-match'] === file.etag) return res.writeHead(304, headers).end();
    const packed = file.packed && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '');
    const body = packed ? file.packed : file.body;
    res.writeHead(200, { ...headers, 'Content-Type': file.type, 'Content-Length': body.length, ...(file.packed && { Vary: 'Accept-Encoding' }), ...(packed && { 'Content-Encoding': 'gzip' }) });
    res.end(req.method === 'HEAD' ? undefined : body);
  });

  const addressOf = (req) => (trustProxy && req.headers['x-forwarded-for']?.split(',').at(-1).trim()) || req.socket.remoteAddress;
  const wss = new WebSocketServer({
    server: http, path: '/ws', maxPayload: 1024,
    verifyClient: ({ origin, req }, done) => {
      let own = false; // other websites must not open connections for their visitors
      try { own = new URL(origin).host === req.headers.host; } catch { /* no or a broken origin */ }
      if (!own) return done(false, 401);
      if ((connections.get(addressOf(req)) ?? 0) >= maxConnections) return done(false, 429);
      done(true);
    },
  });

  const send = (ws, message) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(message)); };
  const isOnline = (table, id) => [...table.sockets].some((ws) => ws.playerId === id);

  function broadcast(table, except) {
    const view = table.room.view((id) => isOnline(table, id));
    view.timeLeft = table.deadline ? Math.max(0, table.deadline - Date.now()) : null;
    view.wait = Math.max(0, (table.readyAt ?? 0) - Date.now()); // the bonus die still lies there for everybody, nobody rolls yet
    view.forceIn = Math.max(0, table.active + idleMs - Date.now());
    for (const ws of table.sockets) if (ws !== except) send(ws, { t: 'state', build, you: ws.playerId, ...view });
  }
  function changed(table) {
    table.touched = Date.now();
    dirty = true;
    const { event } = table.room;
    if (event?.type === 'bonus' && table.shown !== event.n) { table.shown = event.n; table.readyAt = Date.now() + showMs; } // it rolls for 1.7 seconds and lies there for five
    startClock(table);
    broadcast(table);
    throwSoon(table);
    botSoon(table);
  }
  /** One clock per turn. When it runs out, a field is crossed out; the page sends a chosen field just before that. */
  function startClock(table) {
    const { room } = table;
    const turn = room.limit && room.phase === 'play' && !room.throwsItself && !room.current.bot ? `${room.thrown} ${room.round} ${room.current.id}` : null;
    if (turn === table.turn) return;
    clearTimeout(table.clock);
    table.turn = turn;
    table.deadline = turn && Date.now() + room.limit * secondMs + Math.max(0, (table.readyAt ?? 0) - Date.now(), room.event?.draw ? drawMs : 0);
    if (!turn) return;
    table.clock = setTimeout(() => {
      if (closed || rooms.get(room.code) !== table || table.turn !== turn) return;
      if (isOnline(table, room.current.id)) room.timeUp(); else room.autoplay(); // a lost connection is not punished
      table.active = Date.now();
      changed(table);
    }, table.deadline - Date.now() + graceMs);
  }
  /** At the start of a round the bonus die throws itself after a moment, so that everybody sees the last entry first. */
  function throwSoon(table) {
    if (!table.room.throwsItself || table.timer) return;
    table.timer = setTimeout(() => {
      table.timer = null;
      if (closed || rooms.get(table.room.code) !== table || !table.room.throwsItself) return;
      table.room.throwBonus(table.room.current.id);
      table.active = Date.now();
      changed(table);
    }, throwMs + (table.room.event?.draw ? drawMs : 0)); // with a random die everybody first sees which one it is
  }

  /** Bots play one step at a time, slowly enough to watch. Without anybody at the table they wait. */
  function botSoon(table, pause) {
    const { room } = table;
    if (table.bot || !room.current?.bot || room.throwsItself) return;
    const { type, draw } = room.event ?? {};
    pause ??= draw ? drawMs : botMs * ({ bonus: 3.6, roll: 1.8, nudge: 2.8 }[type] ?? 1.1); // the dice have to come to rest first
    pause = Math.max(pause, (table.readyAt ?? 0) - Date.now() + botMs * .6);
    table.bot = setTimeout(() => {
      table.bot = null;
      const player = room.current;
      if (closed || rooms.get(room.code) !== table || !player?.bot || room.throwsItself || !table.sockets.size) return;
      try {
        const [step, ...what] = table.next?.step === room.step ? table.next.move : nextMove(room, player.bot);
        table.next = null;
        if (step === 'roll' && what[0].join() !== room.held.join()) { // first everybody sees which dice it keeps
          room.hold(player.id, what[0]);
          table.next = { step: room.step, move: [step, ...what] };
          broadcast(table);
          return botSoon(table, botMs * .8);
        }
        room[step](player.id, ...what); // its turns stay out of the statistics
      } catch (error) { // must never stop the other tables
        log(error);
        room.autoplay();
      }
      table.active = Date.now();
      changed(table);
    }, pause);
  }

  function detach(ws) {
    const { table, playerId } = ws;
    ws.table = ws.playerId = null;
    if (!table) return;
    table.sockets.delete(ws);
    if (!table.sockets.size) table.emptySince = Date.now();
    if (playerId) table.seen.set(playerId, Date.now());
    broadcast(table);
  }
  function attach(ws, table, playerId) {
    if (ws.table !== table) { detach(ws); ws.table = table; table.sockets.add(ws); }
    ws.playerId = playerId;
  }
  function unseat(table, id) { // after leaving: the connection stays as a spectator
    table.room.leave(id);
    for (const ws of table.sockets) if (ws.playerId === id) { ws.playerId = null; send(ws, { t: 'unseated' }); }
  }

  /** Removed by the host: also no longer a spectator, and the way back is closed. */
  function kick(table, id) {
    const { room } = table, { token } = room.player(id);
    if (token) (room.kicked ??= []).push(token); // the browser still has it and shows it when it comes back
    const own = [...table.sockets].filter((ws) => ws.playerId === id), addresses = new Set(own.map((ws) => ws.ip));
    for (const ip of addresses) table.kicked.set(ip, Date.now() + KICKED_MS);
    room.leave(id);
    for (const ws of [...table.sockets].filter((ws) => own.includes(ws) || (!ws.playerId && addresses.has(ws.ip)))) { // with its other tabs
      ws.table = ws.playerId = null;
      table.sockets.delete(ws);
      send(ws, { t: 'gone', code: room.code, why: 'kicked' });
    }
  }
  const isKicked = (ws, table, token) => Boolean(token && table.room.kicked?.includes(token)) || table.kicked.get(ws.ip) > Date.now();

  /** Nothing has happened at this table for hours: it goes, and whoever still has it open is told. */
  function drop(code, table) {
    rooms.delete(code);
    dirty = true;
    for (const timer of [table.clock, table.timer, table.bot]) clearTimeout(timer);
    for (const ws of table.sockets) { ws.table = ws.playerId = null; send(ws, { t: 'gone', code }); }
    table.sockets.clear();
  }

  const checkTries = (ws) => { if ((misses.get(ws.ip) ?? 0) >= MAX_TRIES) throw new GameError('tooMany'); };
  const countTry = (ws) => misses.set(ws.ip, (misses.get(ws.ip) ?? 0) + 1);
  /** All places are taken: the table that has been empty for the longest time makes room. */
  function makeRoom() {
    if (rooms.size < maxRooms) return;
    let oldest = null;
    for (const entry of rooms) if (!entry[1].sockets.size && (!oldest || entry[1].emptySince < oldest[1].emptySince)) oldest = entry;
    if (!oldest) throw new GameError('noTables');
    drop(...oldest);
  }
  function newCode() {
    for (;;) {
      const code = Array.from({ length: 5 }, () => LETTERS[randomInt(LETTERS.length)]).join('');
      if (!rooms.has(code)) return code;
    }
  }

  const seated = (ws) => {
    if (!ws.table || !ws.playerId) throw new GameError('noSeat');
    return ws.table;
  };
  // Game moves carry the step they were made for: double clicks and late messages are dropped.
  const move = (action) => (ws, m) => {
    const table = seated(ws);
    if (m.step !== table.room.step) return;
    const turn = action(table.room, ws.playerId, m);
    if (turn && !table.room.test) turns.push(turn);
    table.active = Date.now();
    changed(table);
  };

  const rollDice = move((room, id, m) => room.roll(id, m.held));

  const handlers = {
    create(ws, m) {
      checkTries(ws);
      const room = new Room(newCode());
      if (m.test === true) room.test = true; // opened with /?test: stays out of the statistics
      const player = room.join(m.name);
      countTry(ws);
      makeRoom();
      const table = addTable(room);
      attach(ws, table, player.id);
      send(ws, { t: 'seat', code: room.code, token: player.token });
      changed(table);
    },
    open(ws, m) { // open a room by its link; a token brings the old seat back
      const code = String(m.code ?? '').toUpperCase();
      const table = rooms.get(code);
      const seat = table?.room.byToken(m.token)?.id ?? null;
      if (!seat) checkTries(ws); // before the answer: after too many wrong codes the right one must not work either
      if (!table) { countTry(ws); return send(ws, { t: 'gone', code }); }
      if (!seat) {
        if (isKicked(ws, table, m.token)) { if (ws.table === table) detach(ws); return send(ws, { t: 'gone', code, why: 'kicked' }); }
        if ([...table.sockets].filter((other) => other !== ws && !other.playerId).length >= maxWatchers) throw new GameError('crowded');
      }
      attach(ws, table, seat);
      if (ws.playerId && table.room.current?.id === ws.playerId) table.active = Date.now();
      startClock(table);
      send(ws, { t: 'chat', code, messages: table.chat });
      broadcast(table);
      throwSoon(table); // after a restart of the server
      botSoon(table);
    },
    join(ws, m) {
      if (!ws.table || ws.playerId) return;
      const player = ws.table.room.join(m.name);
      attach(ws, ws.table, player.id);
      send(ws, { t: 'seat', code: ws.table.room.code, token: player.token });
      changed(ws.table);
    },
    mode(ws, m) {
      const table = seated(ws);
      table.room.setMode(ws.playerId, m.mode);
      changed(table);
    },
    bot(ws, m) {
      const table = seated(ws);
      table.room.addBot(ws.playerId, m.skill);
      changed(table);
    },
    auto(ws, m) {
      const table = seated(ws);
      table.room.setAuto(ws.playerId, m.on);
      changed(table);
    },
    limit(ws, m) {
      const table = seated(ws);
      table.room.setLimit(ws.playerId, m.seconds);
      changed(table);
    },
    look(ws, m) {
      const table = seated(ws);
      table.room.setLook(ws.playerId, m.look);
      changed(table);
    },
    table(ws, m) {
      const table = seated(ws);
      table.room.setTable(ws.playerId, m.table);
      changed(table);
    },
    start(ws) {
      const table = seated(ws);
      const { room } = table;
      if (room.phase !== 'lobby' || room.hostId !== ws.playerId) throw new GameError('hostOnly');
      for (const p of [...room.players]) if (!p.bot && !isOnline(table, p.id)) room.leave(p.id);
      room.start(ws.playerId);
      table.active = Date.now();
      changed(table);
    },
    hold(ws, m) {
      const table = seated(ws);
      if (m.step !== table.room.step) return;
      table.room.hold(ws.playerId, m.held);
      table.active = Date.now();
      broadcast(table, ws);
    },
    bonus: move((room, id) => room.throwBonus(id)),
    roll(ws, m) {
      if (Date.now() < (ws.table?.readyAt ?? 0)) return; // the page shows no active button yet
      rollDice(ws, m);
    },
    nudge: move((room, id, m) => room.nudge(id, m.die, m.by)),
    joker: move((room, id, m) => room.joker(id, m.die, m.value)),
    score: move((room, id, m) => room.score(id, m.field)),
    force(ws, m) {
      const table = seated(ws);
      if (m.step !== table.room.step || table.room.phase !== 'play') return;
      if (Date.now() < table.active + idleMs) throw new GameError('patience');
      table.room.autoplay();
      table.active = Date.now();
      changed(table);
    },
    leave(ws) {
      const table = seated(ws);
      unseat(table, ws.playerId);
      table.active = Date.now();
      changed(table);
    },
    kick(ws, m) {
      const table = seated(ws);
      if (table.room.hostId !== ws.playerId || m.id === ws.playerId || !table.room.player(m.id)) return;
      const wasCurrent = table.room.current?.id === m.id;
      kick(table, m.id);
      if (wasCurrent) table.active = Date.now();
      changed(table);
    },
    again(ws) {
      const table = seated(ws);
      table.room.again(ws.playerId);
      changed(table);
    },
    say(ws, m) {
      const table = seated(ws);
      const text = cleanText(m.text, 200);
      if (!text) return;
      const now = Date.now();
      ws.said = (ws.said ?? []).filter((at) => now - at < 10_000);
      if (ws.said.length >= 8) throw new GameError('tooFast');
      ws.said.push(now);
      const { id, name, pen } = table.room.player(ws.playerId);
      const message = { id, name, pen, text };
      table.chat.push(message);
      if (table.chat.length > CHAT_KEPT) table.chat.shift();
      table.touched = now;
      for (const other of table.sockets) send(other, { t: 'chat', code: table.room.code, message });
    },
  };

  wss.on('connection', (ws, req) => {
    const ip = addressOf(req);
    connections.set(ip, (connections.get(ip) ?? 0) + 1);
    Object.assign(ws, { ip, table: null, playerId: null, alive: true, budget: burst });
    ws.on('pong', () => { ws.alive = true; });
    ws.on('error', () => {});
    ws.on('close', () => {
      const left = connections.get(ip) - 1;
      if (left) connections.set(ip, left); else connections.delete(ip);
      detach(ws);
    });
    ws.on('message', (raw) => {
      if (--ws.budget < 0) return ws.close(1008, 'rate limit');
      let m;
      try { m = JSON.parse(raw); } catch { return ws.close(1003, 'bad message'); }
      if (!m || !Object.hasOwn(handlers, m.t)) return;
      try {
        handlers[m.t](ws, m);
      } catch (error) {
        if (error instanceof GameError) return send(ws, { t: 'error', error: error.message });
        log(error);
        send(ws, { t: 'error', error: 'unknown' });
      }
    });
  });

  const tick = setInterval(() => {
    const now = Date.now();
    for (const ws of wss.clients) ws.budget = Math.min(burst, ws.budget + (10 * tickMs) / 1000);
    for (const [code, table] of rooms) {
      const { room } = table;
      if (now - table.touched > oldMs) { drop(code, table); continue; } // also with a forgotten tab still open
      if (room.phase === 'lobby' && !room.games && !table.sockets.size && now - table.emptySince > emptyMs) { drop(code, table); continue; } // never played, everybody gone
      for (const [ip, until] of table.kicked) if (until <= now) table.kicked.delete(ip);
      const away = (id, ms) => !isOnline(table, id) && now - (table.seen.get(id) ?? 0) > ms;
      const online = room.players.filter((p) => !p.left && isOnline(table, p.id));
      if (online.length) {
        if (room.hostId === null || away(room.hostId, hostAwayMs)) { room.hostId = online[0].id; changed(table); }
        if (room.current && !room.current.bot && away(room.current.id, awayMs) && now - table.active > Math.min(awayMs, 4000) && now >= (table.readyAt ?? 0)) {
          room.autoplay();
          table.active = now;
          changed(table);
        }
      }
    }
  }, tickMs);
  const saver = setInterval(save, 2000);
  const windowTimer = setInterval(() => misses.clear(), 10 * 60_000);
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.alive) { ws.terminate(); continue; }
      ws.alive = false;
      ws.ping();
    }
  }, 20_000);

  http.listen(port, host);
  return {
    http, rooms,
    async close() {
      if (closed) return;
      closed = true;
      for (const timer of [tick, saver, windowTimer, heartbeat]) clearInterval(timer);
      for (const { clock, timer, bot } of rooms.values()) for (const t of [clock, timer, bot]) clearTimeout(t); // otherwise the process waits for them
      dirty = true;
      save();
      for (const ws of wss.clients) ws.close(1012, 'restart');
      wss.close();
      await new Promise((resolve) => { http.close(resolve); setTimeout(() => { for (const ws of wss.clients) ws.terminate(); http.closeAllConnections(); }, 500).unref(); });
    },
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT ?? 3000);
  const server = startServer({ port, dataDir: process.env.DATA_DIR ?? join(ROOT, 'data'), trustProxy: process.env.TRUST_PROXY === '1' });
  server.http.on('listening', () => console.log(`Knüffel listens on port ${port}`));
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, async () => { await server.close(); process.exit(0); });
}
