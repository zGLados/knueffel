import { BONUSES, FIELDS, LOWER, MAX_PLAYERS, MODES, ROUNDS, UPPER, UPPER_BONUS, UPPER_TARGET, bonusById, diceCount, fieldById, rollCount, scoreField, totals } from '/shared/rules.js';
import { createCube, createDice } from '/dice.js';
import { bonusDie, h, soundIcon } from '/dom.js';
import { isMuted, setMuted } from '/sound.js';

const REACTIONS = ['Merkt ihr das?', 'Jo!', 'Nee.', 'Stark!', 'Autsch.', 'Make no mistakes.'];
const $ = (id) => document.getElementById(id);
const app = $('app');
const store = {
  get(key) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, value); } catch { /* private mode: play on without */ } },
};

let socket = null, retry = 0, retryTimer = null;
let code = codeFromUrl();
let state = null;      // last state from the server
let gone = false;      // the room in the link does not exist
let online = false;
let held = [];         // my held dice; the server only passes them on to the others
let picked = null;     // chosen field, not yet written
let rolling = false;
let throwing = false;   // the bonus die is still rolling: nobody gets to see the result yet
let throwTimer = null, build = null;
let shownEvent = 0, forceTimer = null;
const cube = createCube(BONUSES.map((b) => b.id), () => throwBonus());
const dice = createDice();
const tokens = {};     // works even when localStorage does not

function codeFromUrl() { return location.pathname.match(/^\/s\/([A-Za-z]{5})$/)?.[1].toUpperCase() ?? null; }
const tokenFor = (c) => tokens[c] ?? store.get(`knueffel:${c}`);
const me = () => state?.players.find((p) => p.id === state.you);
const active = () => state?.players.find((p) => p.id === state.currentId);
const myTurn = () => state?.phase === 'play' && state.you !== null && state.currentId === state.you;
const points = (n) => `${n} ${n === 1 ? 'Punkt' : 'Punkte'}`;

// --- connection ---------------------------------------------------------------------------------
function connect() {
  clearTimeout(retryTimer);
  const ws = socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  ws.onopen = () => {
    online = true;
    retry = 0;
    if (code) send({ t: 'open', code, token: tokenFor(code) }); else render();
  };
  ws.onmessage = (e) => { if (ws === socket) receive(JSON.parse(e.data)); };
  ws.onclose = () => {
    if (ws !== socket) return;
    online = false;
    render();
    retryTimer = setTimeout(connect, Math.min(8000, 400 * 2 ** retry++) + Math.random() * 300);
  };
}
function send(message) {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
  else toast('Keine Verbindung. Ich versuche es weiter.');
}
const act = (t, data) => send({ t, step: state.step, ...data });
document.addEventListener('visibilitychange', () => { if (!document.hidden && !online) { retry = 0; connect(); } });

function receive(m) {
  if (m.t === 'seat') {
    tokens[m.code] = m.token;
    store.set(`knueffel:${m.code}`, m.token);
    if (code !== m.code) { code = m.code; history.pushState(null, '', `/s/${code}`); }
  } else if (m.t === 'gone') {
    state = null; gone = true; render();
  } else if (m.t === 'unseated') {
    closeDialog();
    toast('Du bist nicht mehr am Tisch.');
  } else if (m.t === 'error') {
    toast(m.message);
  } else if (m.t === 'react') {
    const name = state?.players.find((p) => p.id === m.id)?.name;
    if (name && REACTIONS[m.i]) bubble(`${name}: ${REACTIONS[m.i]}`);
  } else if (m.t === 'state') {
    update(m);
  }
}

function update(next) {
  if (next.code !== code) return;
  build ??= next.build;
  if (build !== next.build) return location.reload(); // the server was updated
  const first = state === null;
  const before = state;
  state = next;
  gone = false;
  if (first || before.step !== next.step || before.you !== next.you) { held = [...next.held]; picked = null; }
  const event = next.event;
  const fresh = !first && event && event.n > shownEvent;
  shownEvent = event?.n ?? 0;
  if (fresh) { throwing = false; cube.settle(); clearTimeout(throwTimer); }
  if (fresh && event.type === 'bonus') {
    const duration = cube.roll(event.bonus);
    throwing = duration > 0;
    if (throwing) throwTimer = setTimeout(() => { throwing = false; cube.settle(); render({ revealed: true }); }, duration);
  }
  clearTimeout(forceTimer);
  if (next.phase === 'play' && next.forceIn > 0) forceTimer = setTimeout(() => { state.forceIn = 0; render(); }, next.forceIn + 300);
  render({ rolled: fresh && event.type === 'roll' ? event.rolled : [], revealed: fresh && event.type === 'bonus' && !throwing, written: fresh && event.type === 'score' ? event : null });
}

// --- small overlays -----------------------------------------------------------------------------
let toastTimer;
function toast(text) {
  $('toast').textContent = text;
  $('toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), 3500);
}
function bubble(text) {
  const el = h('div.bubble', {}, text);
  $('bubbles').append(el);
  while ($('bubbles').children.length > 3) $('bubbles').firstChild.remove();
  setTimeout(() => el.remove(), 3200);
}
function openDialog(...content) { $('dialog').replaceChildren(...content); if (!$('dialog').open) $('dialog').showModal(); $('dialog').scrollTop = 0; }
function closeDialog() { if ($('dialog').open) $('dialog').close(); }
$('dialog').addEventListener('click', (e) => { if (e.target === $('dialog')) closeDialog(); });

const bonusList = () => h('ul.bonus-list', {}, BONUSES.map((b) => h('li', {}, bonusDie(b.id), h('div', {}, h('b', {}, b.name), h('span', {}, b.text)))));
function showRules() {
  const list = bonusList();
  list.classList.add('single');
  openDialog(
    h('h2', {}, 'So geht Knüffel'),
    h('p', {}, `Wer dran ist, würfelt bis zu dreimal. Halte den Knopf gedrückt, um die Würfel zu schütteln. Tippe Würfel an, die liegen bleiben sollen. Danach trägst du das Ergebnis in genau ein freies Feld ein. Passt nichts, streichst du ein Feld mit 0. Nach ${ROUNDS} Runden ist der Block voll, und die meisten Punkte gewinnen.`),
    h('h3', {}, 'Der Knüffel-Würfel'),
    h('p', {}, 'Zu Beginn jeder Runde wirft einer von euch den gelben Würfel, reihum: antippen oder mit dem Finger schubsen. Sein Bonus gilt in dieser Runde für alle am Tisch.'),
    list,
    h('h3', {}, 'Classic'),
    h('p', {}, 'Wer den Tisch aufmacht, kann vor dem Start auf Classic umstellen. Dann spielt ihr ohne den gelben Würfel und ohne Boni.'),
    h('h3', {}, 'Ist das fair?'),
    h('p', {}, 'Ja, alle spielen mit demselben Bonus. In den Runden 1 bis 6 fällt jede Seite genau einmal, in den Runden 7 bis 12 noch einmal. Schon gefallene Seiten sind durchgestrichen. Jeder Bonus bringt im Schnitt rund 6 Punkte.'),
    h('h3', {}, 'Kleingedrucktes'),
    h('p', {}, `Ab ${UPPER_TARGET} Punkten im oberen Teil gibt es ${UPPER_BONUS} extra. Gelb markierte Bonuspunkte zählen dafür nicht mit. Fünf gleiche sind kein Full House, und für einen zweiten Knüffel gibt es nichts zusätzlich. Ist jemand länger weg, spielt der Tisch den Zug automatisch.`),
    h('div.acts', {}, h('button.btn', { onclick: closeDialog }, 'Alles klar')),
  );
}
function showPlayer(id) {
  const p = state.players.find((x) => x.id === id);
  if (!p) return;
  const t = totals(p.sheet);
  openDialog(
    h('h2', {}, p.name),
    h('p', {}, state.mode === 'classic' ? `${points(t.total)}.` : `${points(t.total)}, davon ${t.extra} durch den Knüffel-Würfel.`),
    h('div.acts', {},
      state.hostId === state.you && id !== state.you && !p.left && h('button.btn.plain', { onclick: () => { send({ t: 'kick', id }); closeDialog(); } }, 'Vom Tisch nehmen'),
      h('button.btn', { onclick: closeDialog }, 'Schließen')),
  );
}
function confirmLeave() {
  if (!me() || me().left || state.phase !== 'play') return leave();
  openDialog(
    h('h2', {}, 'Wirklich aufstehen?'),
    h('p', {}, 'Die anderen spielen ohne dich weiter. Zurück ins laufende Spiel kannst du dann nicht mehr.'),
    h('div.acts', {}, h('button.btn.plain', { onclick: leave }, 'Aufstehen'), h('button.btn', { onclick: closeDialog }, 'Sitzen bleiben')),
  );
}
function leave() {
  closeDialog();
  if (state?.you) send({ t: 'leave' });
  history.pushState(null, '', '/');
  navigate();
}
function navigate() {
  code = codeFromUrl();
  state = null; gone = false; shownEvent = 0; picked = null; throwing = false;
  clearTimeout(throwTimer);
  clearTimeout(forceTimer);
  closeDialog();
  render();
  // A new connection also leaves the old table on the server.
  const old = socket;
  connect();
  old?.close();
}
window.addEventListener('popstate', navigate);

async function invite() {
  const url = `${location.origin}/s/${code}`;
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ title: 'Knüffel', text: 'Komm an den Tisch!', url }); } catch { /* closed */ }
    return;
  }
  try { await navigator.clipboard.writeText(url); toast('Link kopiert.'); } catch { toast(url); }
}

// --- pages --------------------------------------------------------------------------------------
const nameField = () => h('label', {}, 'Dein Name', h('input.field', { id: 'name', name: 'name', maxlength: 14, required: true, autocomplete: 'nickname', value: store.get('knueffel:name') ?? '' }));
const rememberName = () => { const name = $('name').value.trim(); store.set('knueffel:name', name); return name; };
const footer = () => h('footer.wide', {}, h('a', { href: '/datenschutz' }, 'Datenschutz'), ' · ', h('a', { href: 'https://github.com/zGLados/knueffel' }, 'Quelltext auf GitHub'));

function homePage() {
  return h('main.home', {},
    h('div', {}, h('h1', {}, 'Knüffel'),
      h('p.lead', {}, 'Fünf Würfel, ein Block und ein gelber Würfel, der jede Runde einen neuen Bonus für alle bringt.')),
    h('div.card.paper', {},
      h('form.card.inner', { onsubmit: (e) => { e.preventDefault(); send({ t: 'create', name: rememberName(), test: new URLSearchParams(location.search).has('test') }); } },
        nameField(), h('button.btn', {}, 'Neuen Tisch aufmachen')),
      h('form.or', { onsubmit: (e) => {
        e.preventDefault();
        const value = $('code').value.trim().toUpperCase();
        if (!/^[A-Z]{5}$/.test(value)) return toast('Ein Tisch-Code hat fünf Buchstaben.');
        if ($('name').value.trim()) rememberName();
        history.pushState(null, '', `/s/${value}`);
        navigate();
      } }, h('label', {}, 'Du hast einen Code?', h('div.row', {},
        h('input.field.code-input', { id: 'code', maxlength: 5, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false' }),
        h('button.btn.plain', {}, 'Dazusetzen'))))),
    h('section.bonuses.wide', {}, h('h2', {}, 'Sechs Seiten, sechs Boni'), bonusList(), h('p.classic-note', {}, 'Lieber ohne? Am Tisch könnt ihr auf Classic umstellen.')),
    footer());
}

function modeChoice(isHost) {
  const mode = MODES.find((m) => m.id === state.mode);
  if (!isHost) return h('p', {}, h('b', {}, `${mode.name}: `), mode.text);
  return h('div.modes', { role: 'group', 'aria-label': 'Spielart' }, MODES.map((m) => h('button', {
    'data-key': `m-${m.id}`, 'aria-pressed': String(m === mode), onclick: () => { if (m !== mode) send({ t: 'mode', mode: m.id }); },
  }, h('b', {}, m.name), h('span', {}, m.text))));
}

function lobbyPage() {
  const isHost = state.hostId === state.you;
  const host = state.players.find((p) => p.id === state.hostId);
  const full = state.players.length >= MAX_PLAYERS;
  const present = state.players.filter((p) => p.online).length;
  return h('main.home', {},
    h('div.invite', {}, h('p', {}, 'Tisch'), h('h1.big-code', {}, state.code),
      h('p.lead', {}, 'Schick den Link herum. Bis zu sechs Leute passen an den Tisch.'),
      h('button.btn', { onclick: invite }, 'Link teilen'),
      h('div.row', {}, h('button.link', { onclick: showRules }, 'Regeln'), h('button.link', { onclick: leave }, 'Tisch verlassen'))),
    h('div.card.paper', {}, h('h2', {}, 'Am Tisch'),
      h('ul.seats', {}, Array.from({ length: MAX_PLAYERS }, (_, i) => {
        const p = state.players[i];
        if (!p) return h('li.free', {}, 'Freier Platz');
        const note = [p.id === state.you && 'du', p.id === state.hostId && 'leitet den Tisch', !p.online && 'gerade weg'].filter(Boolean).join(', ');
        return h('li', {}, h('span', {}, p.name), note && h('small', {}, note),
          isHost && p.id !== state.you && h('button.link', { onclick: () => send({ t: 'kick', id: p.id }), 'aria-label': `${p.name} vom Tisch nehmen` }, 'Entfernen'));
      })),
      modeChoice(isHost),
      state.you
        ? isHost
          ? h('button.btn', { onclick: () => send({ t: 'start' }) }, present > 1 ? `Zu ${['', '', 'zweit', 'dritt', 'viert', 'fünft', 'sechst'][present]} losspielen` : 'Allein losspielen')
          : h('p', {}, `${host?.name ?? 'Jemand'} startet das Spiel.`)
        : full ? h('p', {}, 'Der Tisch ist voll. Du kannst zuschauen.')
          : h('form.card.inner', { onsubmit: (e) => { e.preventDefault(); send({ t: 'join', name: rememberName() }); } }, nameField(), h('button.btn', {}, 'Dazusetzen'))));
}

function statusPage(title, text, button) {
  return h('main.home.status', {}, h('h1', {}, title), text && h('p.lead', {}, text), button);
}

// --- game ---------------------------------------------------------------------------------------
const shownBonus = () => (state.bonus && !throwing ? state.bonus : 'unknown');
const throwBonus = () => { if (myTurn() && !state.thrown) act('bonus'); };
const cellPoints = ({ base, extra }) => [String(base), extra > 0 && h('span.plus', {}, `+${extra}`)];

function sheetTable(fx) {
  const sums = state.players.map((p) => totals(p.sheet));
  const canPick = myTurn() && state.dice.length > 0 && !rolling;
  const options = new Map();
  if (canPick) for (const f of FIELDS) if (!me().sheet[f.id]) options.set(f.id, scoreField(state.dice, f.id, state.bonus));
  const best = Math.max(0, ...[...options.values()].map((o) => o.base + o.extra));
  const cols = (fn) => state.players.map((p, i) => h('td', { class: p.id === state.you ? 'mine' : '' }, fn(p, i)));

  const fieldRow = (f) => h('tr', {}, h('th', { scope: 'row', title: f.hint }, f.name), state.players.map((p) => {
    const entry = p.sheet[f.id];
    const isNew = fx.written?.playerId === p.id && fx.written.field === f.id;
    const mine = p.id === state.you ? 'mine' : '';
    if (entry) return h('td', { class: `${mine} ${isNew ? 'new' : ''} ${entry.base ? '' : 'zero'}` }, cellPoints(entry));
    const option = p.id === state.you && options.get(f.id);
    if (!option) return h('td', { class: mine });
    const sum = option.base + option.extra;
    return h('td', { class: mine }, h('button.pick', {
      class: sum === best && sum > 0 ? 'best' : '', 'data-key': f.id, 'aria-pressed': String(picked === f.id),
      'aria-label': `${f.name}: ${points(sum)}`, onclick: () => { picked = picked === f.id ? null : f.id; render(); },
    }, cellPoints(option)));
  }));

  return h('table.sheet.paper', {},
    h('colgroup', {}, h('col.names'), state.players.map(() => h('col'))),
    h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, state.phase === 'play' && state.mode !== 'classic' && bonusDie(shownBonus(), shownBonus() === 'unknown' ? 'unknown' : ''), `Runde ${state.round + 1}/${ROUNDS}`),
      state.players.map((p) => h('th', { scope: 'col', class: p.id === state.currentId ? 'turn' : p.id === state.you ? 'mine' : '' },
        h('button', {
          'data-key': `p-${p.id}`, class: p.left || !p.online ? 'away' : '', onclick: () => showPlayer(p.id),
          'aria-label': `${p.name}${p.left ? ', ist gegangen' : p.online ? '' : ', gerade weg'}`,
        }, h('span', {}, p.name)))))),
    h('tbody', {},
      UPPER.map(fieldRow),
      h('tr.sum', {}, h('th', { scope: 'row' }, 'Summe oben'), cols((_, i) => `${sums[i].upper}/${UPPER_TARGET}`)),
      h('tr.sum.gap', {}, h('th', { scope: 'row' }, `Ab ${UPPER_TARGET}: +${UPPER_BONUS}`), cols((_, i) => (sums[i].upperBonus ? `+${UPPER_BONUS}` : ''))),
      LOWER.map(fieldRow),
      h('tr.total', {}, h('th', { scope: 'row' }, 'Gesamt'), cols((_, i) => String(sums[i].total)))));
}

function diceRow() {
  const mine = myTurn();
  const rolled = state.dice.length > 0;
  const shownHeld = mine ? held : state.held;
  return h('div.dice', {}, Array.from({ length: diceCount(state.bonus) }, (_, i) => {
    const value = state.dice[i];
    const isHeld = rolled && shownHeld.includes(i);
    dice.show(i, {
      value, held: isHeld, enabled: mine && rolled && state.rollsLeft > 0 && !rolling,
      label: !value ? 'Würfel, noch nicht geworfen' : `Würfel ${value}${isHeld ? ', bleibt liegen' : ''}`,
      onclick: () => { held = isHeld ? held.filter((x) => x !== i) : [...held, i].sort(); act('hold', { held }); render(); },
    });
    const die = dice.el(i);
    if (!mine || !rolled || state.nudgeLeft < 1) return die;
    const turner = (by, sign, label) => h('button.turner', { 'data-key': `n${i}${by}`, disabled: rolling || value + by < 1 || value + by > 6, 'aria-label': `Würfel ${value} um eins ${label}`, onclick: () => act('nudge', { die: i, by }) }, sign);
    return h('div.slot', {}, turner(1, '+', 'hochdrehen'), die, turner(-1, '−', 'runterdrehen'));
  }));
}

function lastMove() {
  const e = state.event;
  if (e?.type !== 'score') return null;
  const name = state.players.find((p) => p.id === e.playerId)?.name;
  const field = fieldById(e.field).name;
  if (!name) return null;
  const what = e.base ? `${points(e.base + e.extra)} bei ${field}` : `${field} gestrichen`;
  return `${name}: ${what}${e.auto ? ' (automatisch)' : ''}.`;
}

function tray(fx) {
  if (state.phase === 'end') return endTray();
  if (!state.thrown || throwing || (!state.dice.length && state.event.type === 'bonus')) return throwTray(fx);
  const player = active();
  const bonus = bonusById(state.bonus); // undefined in a classic game
  const mine = myTurn();
  const rolled = state.dice.length > 0;
  const acts = [];
  if (mine) {
    const option = picked && rolled ? scoreField(state.dice, picked, state.bonus) : null;
    const allHeld = rolled && held.length === state.dice.length;
    acts.push(h('button.btn', {
      'data-key': 'roll', class: option ? 'plain' : '', disabled: rolling || !online || state.rollsLeft < 1 || allHeld,
      ...rollHandlers(),
    }, state.rollsLeft < 1 ? 'Kein Wurf mehr' : !rolled ? 'Würfeln' : `Weiter würfeln (noch ${state.rollsLeft})`));
    if (rolled) acts.push(h('button.btn', {
      'data-key': 'score', disabled: rolling || !online || !option, onclick: () => act('score', { field: picked }),
    }, !option ? 'Feld wählen' : option.base ? `${option.extra ? `${option.base} + ${option.extra} Punkte` : points(option.base)} eintragen` : `${fieldById(picked).name} streichen`));
  } else if (state.you && state.forceIn <= 0) {
    acts.push(h('button.btn', { onclick: () => act('force') }, `Zug von ${player.name} automatisch spielen`));
  }
  const title = `${mine ? 'Du bist' : `${player.name} ist`} dran${bonus ? `: ${bonus.name}` : ''}`;
  const hint = bonus?.text ?? (!rolled && lastMove()) ?? '';
  const roll = rollCount(state.bonus) - state.rollsLeft;
  return h('section.tray', { class: mine ? 'my-turn' : '', 'aria-label': 'Würfeltisch' },
    h('div.who', { class: bonus ? '' : 'plain' }, bonus && bonusDie(bonus.id), h('div', { 'aria-live': 'polite' }, h('b', {}, title),
      h('p', {}, !online ? 'Verbindung unterbrochen …' : !mine && !player.online ? 'Gerade weg. Gleich spielt der Tisch den Zug.' : hint || (mine && !rolled ? 'Halte den Knopf gedrückt, um zu schütteln.' : '')), rollDots(roll, rollCount(state.bonus)))),
    diceRow(),
    acts.length > 0 && h('div.acts', {}, acts),
    state.you && reactions());
}
// Hold the button to shake the dice, let go to throw them. A tap or the keyboard just throws.
function rollHandlers() {
  return {
    onpointerdown: () => {
      const loose = Array.from({ length: diceCount(state.bonus) }, (_, i) => i).filter((i) => !held.includes(i));
      dice.shake(loose);
      for (const type of ['pointerup', 'pointercancel']) addEventListener(type, () => dice.stopShaking(), { once: true });
    },
    oncontextmenu: (e) => e.preventDefault(),
    onclick: () => act('roll', { held }),
  };
}

// One dot per roll; the rolls that the bonus adds are yellow.
const rollDots = (used, all) => h('div.rolls', { role: 'img', 'aria-label': `Wurf ${used} von ${all}` }, Array.from({ length: all }, (_, i) => h('i', { class: `${i < used ? 'used' : ''} ${i >= 3 ? 'extra' : ''}` })), h('span', {}, `Wurf ${used} von ${all}`));

// Before the first roll: the player throws the bonus die, everybody watches.
function throwTray(fx) {
  const player = active();
  const mine = myTurn();
  const bonus = state.thrown && !throwing ? bonusById(state.bonus) : null;
  cube.show(bonus || throwing ? state.bonus : mine ? 'ready' : 'waiting');
  const title = bonus ? bonus.name : throwing ? 'Der Knüffel-Würfel rollt …' : mine ? 'Neue Runde, dein Wurf!' : `Runde ${state.round + 1}: ${player.name} wirft`;
  const text = !online ? 'Verbindung unterbrochen …' : bonus ? bonus.text
    : throwing ? 'Gleich siehst du den Bonus.'
      : mine ? `Schubs den gelben Würfel an. Sein Bonus gilt ${state.players.length > 1 ? 'diese Runde für alle' : 'für diese Runde'}.`
        : !player.online ? 'Gerade weg. Gleich spielt der Tisch den Zug.' : 'Der Knüffel-Würfel entscheidet den Bonus für alle.';
  const last = !state.thrown && lastMove();
  return h('section.tray', { class: mine ? 'my-turn' : '', 'aria-label': 'Würfeltisch' },
    last && h('p.last', {}, last),
    cube.stage,
    h('div.verdict', { 'aria-live': 'polite', class: fx.revealed ? 'pop' : '' }, h('b', {}, title), h('p', {}, text)),
    bonus && state.players.length > 1 && h('p.last', {}, mine ? 'Gilt diese Runde für alle. Du fängst an.' : `Gilt diese Runde für alle. ${player.name} fängt an.`),
    bonus && mine ? diceRow() : h('div.faces', {}, BONUSES.map((b) => h('span', { title: b.name, class: bonus?.id === b.id ? 'hit' : state.goneFaces.includes(b.id) ? 'gone' : '' }, bonusDie(b.id)))),
    mine ? h('div.acts', {}, state.thrown
      ? h('button.btn', { 'data-key': 'roll', disabled: throwing || !online, ...rollHandlers() }, 'Würfeln')
      : h('button.btn', { 'data-key': 'roll', disabled: !online, onclick: throwBonus }, 'Knüffel-Würfel werfen'))
      : state.you && state.forceIn <= 0 && h('div.acts', {}, h('button.btn', { onclick: () => act('force') }, `Zug von ${player.name} automatisch spielen`)),
    state.you && reactions());
}
const reactions = () => h('div.reacts', {}, REACTIONS.map((text, i) => h('button', { 'data-key': `r${i}`, onclick: () => send({ t: 'react', i }) }, text)));

function endTray() {
  const ranking = state.players.map((p) => ({ p, total: totals(p.sheet).total })).sort((a, b) => a.p.left - b.p.left || b.total - a.total);
  const winners = ranking.filter((r) => !r.p.left && r.total === ranking[0].total).map((r) => r.p.name);
  const host = state.players.find((p) => p.id === state.hostId);
  const title = state.players.length === 1 ? points(ranking[0].total)
    : winners.length > 1 ? `Gleichstand: ${winners.join(' und ')}` : winners.length ? `${winners[0]} gewinnt!` : 'Spiel beendet';
  return h('section.tray', { 'aria-label': 'Ergebnis' },
    h('h2', {}, title),
    ranking.length > 1 && h('ol.ranking', {}, ranking.map((r) => h('li', { class: winners.includes(r.p.name) ? 'first' : '' }, h('span', {}, `${r.p.name}${r.p.left ? ' (gegangen)' : ''}`), h('span', {}, String(r.total))))),
    state.you && state.you === state.hostId ? h('div.acts', {}, h('button.btn', { onclick: () => send({ t: 'again' }) }, 'Neues Spiel'))
      : host && h('p', {}, `${host.name} kann ein neues Spiel starten.`),
    state.you && reactions());
}

function gamePage(fx) {
  return h('main.game', {},
    h('header.top', {}, h('strong', {}, 'Knüffel'), h('span', {}, state.you ? state.code : `${state.code}, du schaust zu`),
      h('button.link.sound', { 'data-key': 'mute', 'aria-label': 'Ton', 'aria-pressed': String(!isMuted()), title: isMuted() ? 'Ton einschalten' : 'Ton ausschalten', onclick: () => { setMuted(!isMuted()); render(); } }, soundIcon(isMuted())),
      h('button.link', { onclick: showRules }, 'Regeln'), h('button.link', { onclick: confirmLeave }, 'Verlassen')),
    h('div.sheet-wrap', {}, sheetTable(fx)),
    tray(fx));
}

let page = '';
let rollTimer;
function render(fx = {}) {
  fx = { rolled: [], revealed: false, written: null, ...fx };
  if (fx.rolled.length) {
    const duration = dice.roll(fx.rolled, state.dice, myTurn());
    clearTimeout(rollTimer);
    rolling = duration > 0;
    if (rolling) rollTimer = setTimeout(() => { rolling = false; dice.settle(); render(); }, duration);
  } else if (fx.written || fx.revealed) { rolling = false; }

  const next = !code ? 'home' : gone ? 'gone' : !state ? 'wait' : state.phase === 'lobby' ? (state.you ? 'lobby' : 'join') : 'game';
  if (next === 'home' && page === 'home') return; // nothing live there, keep what was typed
  const focus = document.activeElement?.dataset?.key ?? document.activeElement?.id;
  const typed = $('name')?.value;
  const scroll = document.querySelector('.reacts')?.scrollLeft;
  app.replaceChildren(
    next === 'home' ? homePage()
      : next === 'gone' ? statusPage('Den Tisch gibt es nicht mehr.', 'Vielleicht ist der Code vertippt, oder die Runde ist schon lange vorbei.', h('button.btn', { onclick: leave }, 'Zur Startseite'))
        : next === 'wait' ? statusPage(online ? 'Tisch wird gesucht …' : 'Verbinde …')
          : state.phase === 'lobby' ? lobbyPage() : gamePage(fx));
  if (typed && $('name')) $('name').value = typed;
  if (scroll) document.querySelector('.reacts').scrollLeft = scroll;
  if (focus && page === next) (app.querySelector(`[data-key="${CSS.escape(focus)}"]`) ?? app.querySelector(`#${CSS.escape(focus)}`))?.focus({ preventScroll: true });
  if (page !== next) scrollTo(0, 0);
  page = next;
  document.title = myTurn() ? 'Du bist dran! – Knüffel' : code ? `Tisch ${code} – Knüffel` : 'Knüffel – Würfeln mit dem gewissen Extra';
}

render();
connect();
