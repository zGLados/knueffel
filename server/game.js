// One room with its game. Pure state machine: no sockets, no timers, randomness is injected.
import { randomInt as cryptoInt, randomUUID } from 'node:crypto';
import { SKILLS } from './bot.js';
import { COMBINATIONS, DEFAULT_LIMIT, FIELDS, LIMITS, LOOKS, LOOK_CHOICES, MAX_PLAYERS, MODES, ROUNDS, TABLES, bonusOf, combinationOf, diceCount, drawBonuses, drawnDie, fieldById, rollCount, scoreField, suggestField, totals } from '../shared/rules.js';

/** The message is a code; the browser shows the text for it from public/texts.js. */
export class GameError extends Error {}
const BOT_NAMES = ['Pip', 'Domino', 'Pixel', 'Turbo', 'Jackpot', 'Lucky', 'Rollo', 'Zocki', 'Bingo', 'Murmel', 'Karo', 'Wackel'];
const fail = (code) => { throw new GameError(code); };

/** Text from a player: one line without control characters (the joiner inside emojis may stay). */
export function cleanText(value, length) {
  const text = String(value ?? '').normalize('NFC').replace(/(?!\u200d)[\p{C}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/g, ' ').trim();
  return [...text].slice(0, length).join('').trim();
}
export const cleanName = (value) => cleanText(String(value ?? '').replaceAll('\u200d', ''), 14);

export class Room {
  constructor(code, { randomInt = cryptoInt, data } = {}) {
    this.randomInt = randomInt;
    this.mode = 'random'; // the choice of the host
    this.die = null; // the bonus die of the running game, null in a classic game
    this.table = TABLES[0]; // the background, only for the eyes
    this.auto = !data; // the bonus die throws itself (see index.js); games saved before 0.9.0 go on by hand
    this.limit = data ? 0 : DEFAULT_LIMIT; // seconds for one turn; games saved before 0.9.0 have none
    this.last = null; // the last entry on the score pad, for everybody to see
    this.turned = null; // the die changed by hand in this turn: { die, from, to }
    this.history = null; // every turn of this game in order, for the look back at the end; games that began before 0.16.0 have none
    Object.assign(this, data ?? {
      code, phase: 'lobby', players: [], hostId: null, step: 0,
      plan: [], round: 0, turn: 0, thrower: 0, thrown: false, dice: [], held: [], rollsLeft: 0, nudgeLeft: 0, event: null,
    });
    if (this.mode === 'knueffel') { // saved before there were two bonus dice
      this.mode = 'yellow';
      this.die = 'yellow';
    }
    if (Array.isArray(this.plan[0])) { // games saved by 0.1.0, where every player had an own bonus
      this.plan = this.plan.map((row) => row[this.turn] ?? row[0]);
      this.thrown = true;
      this.thrower = 0;
    }
  }

  toJSON() {
    const { randomInt, ...data } = this;
    return data;
  }

  /** Who has to act: the thrower of the bonus die at the start of a round, then the players in turn. */
  get current() { return this.phase === 'play' ? this.players[this.thrown ? this.turn : this.thrower] : null; }
  get face() { return this.plan[this.round] ?? null; }
  get bonus() { return bonusOf(this.face); }
  player(id) { return this.players.find((p) => p.id === id); }
  byToken(token) { return token ? this.players.find((p) => p.token === token && !p.left) : undefined; }

  #emit(type, data = {}) { this.step++; this.event = { n: this.step, type, ...data }; }

  join(rawName) {
    if (this.phase !== 'lobby') fail('running');
    if (this.players.length >= MAX_PLAYERS) fail('full');
    const name = cleanName(rawName);
    if (!name) fail('noName');
    if (this.players.some((p) => p.name.toLowerCase() === name.toLowerCase())) fail('nameTaken');
    const pen = [0, 1, 2, 3, 4, 5].find((n) => !this.players.some((p) => p.pen === n)); // everybody keeps the own pen, also when the seats are shuffled
    const player = { id: randomUUID().slice(0, 8), token: randomUUID(), name, pen, sheet: {}, left: false };
    this.players.push(player);
    this.hostId ??= player.id;
    this.#emit('join');
    return player;
  }

  /** A bot takes a free seat. It has no token: nobody can sit down in its place. */
  addBot(id, skill) {
    if (this.phase !== 'lobby') fail('running');
    if (id !== this.hostId) fail('hostOnly');
    if (!SKILLS.includes(skill)) fail('badMode');
    const names = BOT_NAMES.filter((name) => !this.players.some((p) => p.name.toLowerCase() === name.toLowerCase()));
    const bot = this.join(names[this.randomInt(names.length)]);
    Object.assign(bot, { bot: skill, token: null, look: LOOKS[this.randomInt(LOOKS.length)] });
  }

  setMode(id, mode) {
    if (this.phase !== 'lobby') fail('running');
    if (id !== this.hostId) fail('hostOnly');
    if (!MODES.includes(mode)) fail('badMode');
    this.mode = mode;
    this.#emit('mode');
  }

  setAuto(id, auto) {
    if (this.phase !== 'lobby') fail('running');
    if (id !== this.hostId) fail('hostOnly');
    this.auto = auto === true;
    this.#emit('auto');
  }

  setLimit(id, limit) {
    if (this.phase !== 'lobby') fail('running');
    if (id !== this.hostId) fail('hostOnly');
    if (!LIMITS.includes(limit)) fail('badMode');
    this.limit = limit;
    this.#emit('limit');
  }

  /** The bonus die is about to throw itself: it is nobody's turn. */
  get throwsItself() { return this.phase === 'play' && !this.thrown && this.auto; }

  setTable(id, table) {
    if (this.phase !== 'lobby') fail('running');
    if (id !== this.hostId) fail('hostOnly');
    if (!TABLES.includes(table)) fail('badMode');
    this.table = table;
    this.#emit('look');
  }

  /** Everybody has their own dice; the ones of the player whose turn it is lie on the table. */
  setLook(id, look) {
    if (this.phase !== 'lobby') fail('running');
    const player = this.players.find((p) => p.id === id);
    if (!player || !LOOK_CHOICES.includes(look)) fail('badMode');
    player.look = look;
    this.#emit('look');
  }

  start(id) {
    if (this.phase !== 'lobby') fail('running');
    if (id !== this.hostId) fail('hostOnly');
    for (let i = this.players.length - 1; i > 0; i--) {
      const j = this.randomInt(i + 1);
      [this.players[i], this.players[j]] = [this.players[j], this.players[i]];
    }
    for (const p of this.players) { p.sheet = {}; p.last = null; p.game = { curve: [], extra: 0, crossed: 0, best: 0, pips: [0, 0, 0, 0, 0, 0], made: [0, 0, 0, 0, 0, 0] }; } // for the statistics
    this.last = null;
    this.history = [];
    const draw = this.mode === 'random' ? this.randomInt(6) + 1 : null; // the page shows this throw
    this.die = this.mode === 'classic' ? null : draw ? drawnDie(draw) : this.mode;
    this.plan = this.die ? drawBonuses(this.die, this.randomInt) : Array(ROUNDS).fill(null);
    for (const p of this.players) p.drawnLook = p.look === 'random' ? LOOKS[this.randomInt(LOOKS.length)] : null;
    this.phase = 'play';
    this.round = 0;
    this.#beginRound();
    this.#emit('start', draw ? { draw } : {});
  }

  /** Everybody takes a turn in throwing the bonus die; people who left are skipped. */
  #beginRound() {
    const count = this.players.length;
    this.thrower = this.round % count;
    while (this.players[this.thrower].left) this.thrower = (this.thrower + 1) % count;
    this.turn = this.players.findIndex((p) => !p.left);
    this.thrown = false;
    this.dice = [];
    this.turned = null;
    this.held = [];
    this.rollsLeft = 0;
    this.nudgeLeft = 0;
    if (!this.die) { // classic: no bonus die, the first player starts at once
      this.thrown = true;
      this.#beginTurn();
    }
  }

  #beginTurn() {
    this.dice = [];
    this.turned = null;
    this.held = [];
    this.rollsLeft = rollCount(this.bonus);
    this.nudgeLeft = this.bonus === 'nudge' || this.bonus === 'joker' ? 1 : 0;
  }

  #endTurn() {
    do this.turn++; while (this.players[this.turn]?.left);
    if (this.turn < this.players.length) { this.#beginTurn(); return; }
    this.round++;
    if (this.round >= ROUNDS) this.#finish(); else this.#beginRound();
  }

  #finish() {
    this.phase = 'end';
    // The page names the same winners: alone at the table nobody wins, and with a tie everybody in front does.
    if (this.players.length > 1) {
      const ranking = this.players.filter((p) => !p.left).map((p) => ({ p, total: totals(p.sheet).total }));
      const best = Math.max(...ranking.map((r) => r.total));
      for (const { p, total } of ranking) if (total === best) p.wins = (p.wins ?? 0) + 1;
    }
    const complete = this.players.filter((p) => !p.left && p.game?.curve.length === ROUNDS);
    if (complete.length) this.games = (this.games ?? 0) + 1; // at this table
    for (const p of complete) this.#record(p);
    this.round = ROUNDS - 1;
    this.dice = [];
    this.turned = null;
    this.held = [];
  }

  /** A complete game goes into the statistics of the table. They belong to the player and are gone with the seat. */
  #record(player) {
    const { game } = player, total = game.curve.at(-1);
    const r = player.record ??= { games: 0, points: 0, best: 0, turn: 0, pips: [0, 0, 0, 0, 0, 0] };
    r.games++;
    r.list = [...(r.list ?? []), [this.games, total]].slice(-20); // which game, and its points
    r.points += total;
    r.best = Math.max(r.best, total);
    r.turn = Math.max(r.turn, game.best);
    r.pips = r.pips.map((n, i) => n + game.pips[i]);
    r.made = COMBINATIONS.map((_, i) => (r.made?.[i] ?? 0) + (game.made?.[i] ?? 0)); // not counted in 0.22.0
  }

  #mine(id) {
    if (this.phase !== 'play') fail('notRunning');
    if (this.current.id !== id) fail('notYourTurn');
  }

  /** Throws the bonus die for the whole table. Until then nobody is told the result. */
  throwBonus(id) {
    this.#mine(id);
    if (this.thrown) fail('bonusThrown');
    this.thrown = true;
    this.#beginTurn();
    this.#emit('bonus', { playerId: id, bonus: this.bonus, face: this.face });
  }

  hold(id, held) {
    this.#mine(id);
    this.held = this.#validHeld(held);
  }

  #validHeld(held) {
    if (!Array.isArray(held) || held.some((i) => !Number.isInteger(i) || i < 0 || i >= this.dice.length)) fail('badDice');
    return [...new Set(held)].sort();
  }

  roll(id, held = []) {
    this.#mine(id);
    if (!this.thrown) fail('bonusFirst');
    if (this.rollsLeft < 1) fail('noRolls');
    const keep = this.#validHeld(held);
    const count = diceCount(this.bonus);
    if (keep.length === count) fail('allHeld');
    const rolled = [];
    for (let i = 0; i < count; i++) {
      if (keep.includes(i)) continue;
      this.dice[i] = this.randomInt(6) + 1;
      rolled.push(i);
      if (this.current.game) this.current.game.pips[this.dice[i] - 1]++;
    }
    if (this.turned && !keep.includes(this.turned.die)) this.turned = null; // rolled again
    this.held = keep;
    this.rollsLeft--;
    this.#emit('roll', { rolled });
  }

  nudge(id, die, by) {
    this.#mine(id);
    if (this.bonus !== 'nudge' || this.nudgeLeft < 1) fail('noNudge');
    if (!Number.isInteger(die) || !this.dice[die] || (by !== 1 && by !== -1)) fail('badNudge');
    const value = this.dice[die] + by;
    if (value < 1 || value > 6) fail('badNudge');
    this.#turn(die, value);
  }

  /** Joker: sets one die to any number. */
  joker(id, die, value) {
    this.#mine(id);
    if (this.bonus !== 'joker' || this.nudgeLeft < 1) fail('noNudge');
    if (!Number.isInteger(die) || !this.dice[die] || !Number.isInteger(value) || value < 1 || value > 6 || value === this.dice[die]) fail('badNudge');
    this.#turn(die, value);
  }

  #turn(die, value) {
    this.turned = { die, from: this.dice[die], to: value };
    this.dice[die] = value;
    this.nudgeLeft--;
    this.#emit('nudge', { die });
  }

  /** Returns what the statistics may know about this turn: nothing about the person or the table. */
  score(id, field) {
    this.#mine(id);
    if (!this.dice.length) fail('rollFirst');
    if (typeof field !== 'string' || !fieldById(field)) fail('badField');
    const player = this.current;
    if (player.sheet[field]) fail('fieldTaken');
    const entry = scoreField(this.dice, field, this.bonus), made = COMBINATIONS.indexOf(combinationOf(this.dice));
    if (made >= 0 && player.game?.made) player.game.made[made]++; // whatever field it goes into
    player.sheet[field] = entry.extra ? { ...entry, bonus: this.bonus } : entry; // the page explains where the extra points come from
    player.last = field;
    this.last = { playerId: id, field, ...entry };
    this.#remember(this.last);
    if (this.turned) this.last.turned = { ...this.turned, bonus: this.bonus };
    const turn = {
      mode: this.die ? 'knueffel' : 'classic', die: this.die, round: this.round + 1, players: this.players.filter((p) => !p.left).length, bonus: this.bonus, field, ...entry,
      rolls: rollCount(this.bonus) - this.rollsLeft, nudged: (this.bonus === 'nudge' || this.bonus === 'joker') && this.nudgeLeft === 0,
    };
    this.#endTurn();
    this.#emit('score', { playerId: id, field, ...entry });
    return turn;
  }

  #remember(entry) {
    this.history?.push({ ...entry, round: this.round, bonus: this.bonus });
    const { game, sheet } = this.player(entry.playerId);
    if (!game) return; // began before there were statistics
    game.curve.push(totals(sheet).total);
    game.extra += entry.extra;
    game.best = Math.max(game.best, entry.base + entry.extra);
    if (!entry.base) game.crossed++;
  }

  /** Throws the bonus die or plays the turn for somebody who is away. */
  autoplay() {
    const { id, sheet } = this.current;
    if (!this.thrown) { this.throwBonus(id); return; }
    if (!this.dice.length) this.roll(id);
    this.score(id, suggestField(this.dice, sheet, this.bonus));
    this.event.auto = true;
    this.last.auto = true;
  }

  /** The time for the turn is over: crosses out the first free field from the top. */
  timeUp() {
    if (!this.thrown) { this.autoplay(); return; } // only the bonus die was waiting
    const player = this.current;
    const { id: field } = FIELDS.find((f) => !player.sheet[f.id]);
    const entry = { base: 0, extra: 0 };
    player.sheet[field] = entry;
    player.last = field;
    this.last = { playerId: player.id, field, ...entry, auto: true };
    this.#remember(this.last);
    this.#endTurn();
    this.#emit('score', { playerId: player.id, field, ...entry, auto: true });
  }

  leave(id) {
    const index = this.players.findIndex((p) => p.id === id);
    if (index < 0 || this.players[index].left) return;
    if (this.phase === 'lobby') {
      this.players.splice(index, 1);
    } else {
      this.players[index].left = true;
      if (this.phase === 'play') {
        if (this.players.every((p) => p.left || p.bot)) this.#finish(); // bots do not play on among themselves
        else if (!this.thrown) this.#beginRound();
        else if (this.turn === index) this.#endTurn();
      }
    }
    if (this.hostId === id) this.hostId = this.players.find((p) => !p.left && !p.bot)?.id ?? null;
    this.#emit('leave');
  }

  again(id) {
    if (this.phase !== 'end') fail('stillRunning');
    if (id !== this.hostId) fail('hostOnly');
    this.players = this.players.filter((p) => !p.left);
    for (const p of this.players) p.sheet = {};
    this.phase = 'lobby';
    this.#emit('again');
  }

  /** What everybody may see. Never contains tokens or the bonuses of later rounds. */
  view(isOnline = () => true) {
    const playing = this.phase === 'play';
    return {
      code: this.code, mode: this.mode, auto: this.auto, limit: this.limit, table: this.table, die: this.phase === 'lobby' ? null : this.die, phase: this.phase, hostId: this.hostId, step: this.step, event: this.event,
      round: this.round, currentId: this.throwsItself ? null : this.current?.id ?? null,
      thrown: this.thrown, bonus: playing && this.thrown ? this.bonus : null, face: playing && this.thrown ? this.face : null,
      dice: this.dice, held: this.held, rollsLeft: this.rollsLeft, nudgeLeft: this.nudgeLeft, turned: this.turned, last: this.phase === 'play' ? this.last : null, ...(this.phase === 'end' && { history: this.history }),
      players: this.players.map((p) => ({
        id: p.id, name: p.name, pen: p.pen, look: (this.phase !== 'lobby' && p.drawnLook) || (p.look ?? LOOKS[0]), sheet: p.sheet, last: p.last ?? null, wins: p.wins ?? 0, game: p.game ?? null, record: p.record ?? null, left: p.left, bot: p.bot ?? null, online: Boolean(p.bot) || isOnline(p.id),
      })),
    };
  }
}
