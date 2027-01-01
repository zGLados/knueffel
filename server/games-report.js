// Is somebody playing right now? Look here before an update:  docker exec <container> node server/games-report.js
// Prints only numbers, no names and no codes. The file is at most two seconds old.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const MINUTES = 15;
let rooms = [];
try { rooms = JSON.parse(readFileSync(join(process.env.DATA_DIR ?? 'data', 'rooms.json'), 'utf8')); } catch (error) { if (error.code !== 'ENOENT') throw error; }
const now = Date.now();
const active = rooms.filter(({ touched, room }) => room.phase !== 'end' && now - touched < MINUTES * 60_000);
for (const { touched, room } of active) console.log(`${room.phase === 'play' ? `game, round ${room.round + 1}` : 'lobby'}, ${room.players.filter((p) => !p.left).length} players, last move ${Math.round((now - touched) / 1000)} s ago${room.test ? ', test' : ''}`);
console.log(`${active.length} active in the last ${MINUTES} minutes, ${rooms.length} tables in all`);
