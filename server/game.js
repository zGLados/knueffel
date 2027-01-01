// One room with its game. Pure state machine: no sockets, no timers, randomness is injected.
import { randomInt as cryptoInt, randomUUID } from 'node:crypto';
import { MAX_PLAYERS, MODES, ROUNDS, diceCount, drawBonuses, fieldById, rollCount, scoreField, suggestField } from '../shared/rules.js';

export class GameError extends Error {}
const fail = (message) => { throw new GameError(message); };

export function cleanName(value) {
  const name = String(value ?? '').normalize('NFC').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/g, ' ').trim();
  return [...name].slice(0, 14).join('').trim();
}

export class Room {
  constructor(code, { randomInt = cryptoInt, data } = {}) {
    this.randomInt = randomInt;
    this.mode = 'knueffel';
    Object.assign(this, data ?? {
      code, phase: 'lobby', players: [], hostId: null, step: 0,
      plan: [], round: 0, turn: 0, thrower: 0, thrown: false, dice: [], held: [], rollsLeft: 0, nudgeLeft: 0, event: null,
    });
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
  get bonus() { return this.plan[this.round]; }
  player(id) { return this.players.find((p) => p.id === id); }
  byToken(token) { return token ? this.players.find((p) => p.token === token && !p.left) : undefined; }

  #emit(type, data = {}) { this.step++; this.event = { n: this.step, type, ...data }; }

  join(rawName) {
    if (this.phase !== 'lobby') fail('Das Spiel läuft schon.');
    if (this.players.length >= MAX_PLAYERS) fail('Der Tisch ist voll.');
    const name = cleanName(rawName);
    if (!name) fail('Bitte gib einen Namen ein.');
    if (this.players.some((p) => p.name.toLowerCase() === name.toLowerCase())) fail('Den Namen gibt es am Tisch schon.');
    const player = { id: randomUUID().slice(0, 8), token: randomUUID(), name, sheet: {}, left: false };
    this.players.push(player);
    this.hostId ??= player.id;
    this.#emit('join');
    return player;
  }

  setMode(id, mode) {
    if (this.phase !== 'lobby') fail('Das Spiel läuft schon.');
    if (id !== this.hostId) fail('Nur wer den Tisch leitet, kann das ändern.');
    if (!MODES.some((m) => m.id === mode)) fail('Diese Spielart gibt es nicht.');
    this.mode = mode;
    this.#emit('mode');
  }

  start(id) {
    if (this.phase !== 'lobby') fail('Das Spiel läuft schon.');
    if (id !== this.hostId) fail('Nur wer den Tisch leitet, kann starten.');
    for (let i = this.players.length - 1; i > 0; i--) {
      const j = this.randomInt(i + 1);
      [this.players[i], this.players[j]] = [this.players[j], this.players[i]];
    }
    for (const p of this.players) p.sheet = {};
    this.plan = this.mode === 'classic' ? Array(ROUNDS).fill(null) : drawBonuses(this.randomInt);
    this.phase = 'play';
    this.round = 0;
    this.#beginRound();
    this.#emit('start');
  }

  /** Everybody takes a turn in throwing the bonus die; people who left are skipped. */
  #beginRound() {
    const count = this.players.length;
    this.thrower = this.round % count;
    while (this.players[this.thrower].left) this.thrower = (this.thrower + 1) % count;
    this.turn = this.players.findIndex((p) => !p.left);
    this.thrown = false;
    this.dice = [];
    this.held = [];
    this.rollsLeft = 0;
    this.nudgeLeft = 0;
    if (this.mode === 'classic') { // no bonus die, the first player starts at once
      this.thrown = true;
      this.#beginTurn();
    }
  }

  #beginTurn() {
    this.dice = [];
    this.held = [];
    this.rollsLeft = rollCount(this.bonus);
    this.nudgeLeft = this.bonus === 'nudge' ? 1 : 0;
  }

  #endTurn() {
    do this.turn++; while (this.players[this.turn]?.left);
    if (this.turn < this.players.length) { this.#beginTurn(); return; }
    this.round++;
    if (this.round >= ROUNDS) this.#finish(); else this.#beginRound();
  }

  #finish() {
    this.phase = 'end';
    this.round = ROUNDS - 1;
    this.dice = [];
    this.held = [];
  }

  #mine(id) {
    if (this.phase !== 'play') fail('Gerade läuft kein Spiel.');
    if (this.current.id !== id) fail('Du bist nicht dran.');
  }

  /** Throws the bonus die for the whole table. Until then nobody is told the result. */
  throwBonus(id) {
    this.#mine(id);
    if (this.thrown) fail('Der Knüffel-Würfel ist schon gefallen.');
    this.thrown = true;
    this.#beginTurn();
    this.#emit('bonus', { playerId: id, bonus: this.bonus });
  }

  hold(id, held) {
    this.#mine(id);
    this.held = this.#validHeld(held);
  }

  #validHeld(held) {
    if (!Array.isArray(held) || held.some((i) => !Number.isInteger(i) || i < 0 || i >= this.dice.length)) fail('Ungültige Würfelauswahl.');
    return [...new Set(held)].sort();
  }

  roll(id, held = []) {
    this.#mine(id);
    if (!this.thrown) fail('Erst den Knüffel-Würfel werfen.');
    if (this.rollsLeft < 1) fail('Kein Wurf mehr übrig.');
    const keep = this.#validHeld(held);
    const count = diceCount(this.bonus);
    if (keep.length === count) fail('Alle Würfel sind festgehalten.');
    const rolled = [];
    for (let i = 0; i < count; i++) {
      if (keep.includes(i)) continue;
      this.dice[i] = this.randomInt(6) + 1;
      rolled.push(i);
    }
    this.held = keep;
    this.rollsLeft--;
    this.#emit('roll', { rolled });
  }

  nudge(id, die, by) {
    this.#mine(id);
    if (this.nudgeLeft < 1) fail('Kein Schubser übrig.');
    if (!Number.isInteger(die) || !this.dice[die] || (by !== 1 && by !== -1)) fail('Ungültiger Schubser.');
    const value = this.dice[die] + by;
    if (value < 1 || value > 6) fail('Weiter geht es nicht.');
    this.dice[die] = value;
    this.nudgeLeft--;
    this.#emit('nudge', { die });
  }

  /** Returns what the statistics may know about this turn: nothing about the person or the table. */
  score(id, field) {
    this.#mine(id);
    if (!this.dice.length) fail('Erst würfeln.');
    if (typeof field !== 'string' || !fieldById(field)) fail('Dieses Feld gibt es nicht.');
    const player = this.current;
    if (player.sheet[field]) fail('Das Feld ist schon voll.');
    const entry = scoreField(this.dice, field, this.bonus);
    player.sheet[field] = entry;
    const turn = {
      mode: this.mode, round: this.round + 1, players: this.players.filter((p) => !p.left).length, bonus: this.bonus, field, ...entry,
      rolls: rollCount(this.bonus) - this.rollsLeft, nudged: this.bonus === 'nudge' && this.nudgeLeft === 0,
    };
    this.#endTurn();
    this.#emit('score', { playerId: id, field, ...entry });
    return turn;
  }

  /** Throws the bonus die or plays the turn for somebody who is away. */
  autoplay() {
    const { id, sheet } = this.current;
    if (!this.thrown) { this.throwBonus(id); return; }
    if (!this.dice.length) this.roll(id);
    this.score(id, suggestField(this.dice, sheet, this.bonus));
    this.event.auto = true;
  }

  leave(id) {
    const index = this.players.findIndex((p) => p.id === id);
    if (index < 0 || this.players[index].left) return;
    if (this.phase === 'lobby') {
      this.players.splice(index, 1);
    } else {
      this.players[index].left = true;
      if (this.phase === 'play') {
        if (this.players.every((p) => p.left)) this.#finish();
        else if (!this.thrown) this.#beginRound();
        else if (this.turn === index) this.#endTurn();
      }
    }
    if (this.hostId === id) this.hostId = this.players.find((p) => !p.left)?.id ?? null;
    this.#emit('leave');
  }

  again(id) {
    if (this.phase !== 'end') fail('Das Spiel läuft noch.');
    if (id !== this.hostId) fail('Nur wer den Tisch leitet, kann neu starten.');
    this.players = this.players.filter((p) => !p.left);
    for (const p of this.players) p.sheet = {};
    this.phase = 'lobby';
    this.#emit('again');
  }

  /** What everybody may see. Never contains tokens or the bonuses of later rounds. */
  view(isOnline = () => true) {
    const playing = this.phase === 'play';
    return {
      code: this.code, mode: this.mode, phase: this.phase, hostId: this.hostId, step: this.step, event: this.event,
      round: this.round, currentId: this.current?.id ?? null,
      thrown: this.thrown, bonus: playing && this.thrown ? this.bonus : null,
      // faces that already came up in this block of six rounds
      goneFaces: this.plan.slice(this.round - (this.round % 6), this.round),
      dice: this.dice, held: this.held, rollsLeft: this.rollsLeft, nudgeLeft: this.nudgeLeft,
      players: this.players.map((p) => ({
        id: p.id, name: p.name, sheet: p.sheet, left: p.left, online: isOnline(p.id),
      })),
    };
  }
}
