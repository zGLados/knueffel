// One room with its game. Pure state machine: no sockets, no timers, randomness is injected.
import { randomInt as cryptoInt, randomUUID } from 'node:crypto';
import { MAX_PLAYERS, ROUNDS, diceCount, drawBonuses, fieldById, rollCount, scoreField, suggestField } from '../shared/rules.js';

export class GameError extends Error {}
const fail = (message) => { throw new GameError(message); };

export function cleanName(value) {
  const name = String(value ?? '').normalize('NFC').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/g, ' ').trim();
  return [...name].slice(0, 14).join('').trim();
}

export class Room {
  constructor(code, { randomInt = cryptoInt, data } = {}) {
    this.randomInt = randomInt;
    Object.assign(this, data ?? {
      code, phase: 'lobby', players: [], hostId: null, step: 0,
      plan: [], round: 0, turn: 0, dice: [], held: [], rollsLeft: 0, nudgeLeft: 0, event: null,
    });
  }

  toJSON() {
    const { randomInt, ...data } = this;
    return data;
  }

  get current() { return this.phase === 'play' ? this.players[this.turn] : null; }
  get bonus() { return this.plan[this.round][this.turn]; }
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

  start(id) {
    if (this.phase !== 'lobby') fail('Das Spiel läuft schon.');
    if (id !== this.hostId) fail('Nur wer den Tisch leitet, kann starten.');
    for (let i = this.players.length - 1; i > 0; i--) {
      const j = this.randomInt(i + 1);
      [this.players[i], this.players[j]] = [this.players[j], this.players[i]];
    }
    for (const p of this.players) p.sheet = {};
    this.plan = drawBonuses(this.players.length, this.randomInt);
    this.phase = 'play';
    this.round = 0;
    this.turn = 0;
    this.#beginTurn();
    this.#emit('start');
  }

  #beginTurn() {
    this.dice = [];
    this.held = [];
    this.rollsLeft = rollCount(this.bonus);
    this.nudgeLeft = this.bonus === 'nudge' ? 1 : 0;
  }

  #endTurn() {
    if (this.players.every((p) => p.left)) { this.#finish(); return; }
    do {
      this.turn++;
      if (this.turn >= this.players.length) { this.turn = 0; this.round++; }
      if (this.round >= ROUNDS) { this.#finish(); return; }
    } while (this.players[this.turn].left);
    this.#beginTurn();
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

  score(id, field) {
    this.#mine(id);
    if (!this.dice.length) fail('Erst würfeln.');
    if (typeof field !== 'string' || !fieldById(field)) fail('Dieses Feld gibt es nicht.');
    const player = this.current;
    if (player.sheet[field]) fail('Das Feld ist schon voll.');
    const entry = scoreField(this.dice, field, this.bonus);
    player.sheet[field] = entry;
    this.#endTurn();
    this.#emit('score', { playerId: id, field, ...entry });
  }

  /** Plays the current turn for somebody who is away. */
  autoplay() {
    const { id, sheet } = this.current;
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
      code: this.code, phase: this.phase, hostId: this.hostId, step: this.step, event: this.event,
      round: this.round, currentId: this.current?.id ?? null,
      dice: this.dice, held: this.held, rollsLeft: this.rollsLeft, nudgeLeft: this.nudgeLeft,
      players: this.players.map((p, i) => ({
        id: p.id, name: p.name, sheet: p.sheet, left: p.left, online: isOnline(p.id),
        bonus: playing ? this.plan[this.round][i] : null,
      })),
    };
  }
}
