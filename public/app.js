import { DICE, FIELDS, FIXED_POINTS, LIMITS, LOOKS, LOOK_CHOICES, LOWER, MAX_PLAYERS, MIX, MODES, ROUNDS, TABLES, UPPER, UPPER_BONUS, UPPER_TARGET, bonusOf, colourOf, diceCount, drawnDie, facesOf, rollCount, scoreField, totals } from '/shared/rules.js';
import { createCube, createDice, loadRealDice } from '/dice.js';
import { bonusDie, bonusSvg, chatIcon, h, logo, musicIcon, soundIcon, statsIcon, themeIcon } from '/dom.js';
import { drawRecap } from '/recap.js';
import { drawStats, hasStats } from '/stats.js';
import { T, switchLanguage } from '/i18n.js';
import { chime, getMusic, getVolume, isMuted, land, setMusic, setMuted, setVolume, wantMusic } from '/sound.js';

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
let lastPick = null;   // [field, time] of the last click, a second one soon after writes the points
let rolling = false;
let throwing = false;   // the bonus die is still rolling: nobody gets to see the result yet
let throwTimer = null, build = null;
let page = '', rollTimer = null;
let shownEvent = 0, forceTimer = null;
const cubes = Object.fromEntries(Object.entries({ ...DICE, mix: MIX }).map(([die, faces]) => [die, createCube(die, faces, () => throwBonus())]));
cubes.draw = createCube('draw', [1, 6, 3, 4, 2, 5].map((n) => `draw${n}`), () => {}); // opposite sides add up to seven
let drawing = null, drawTimer = null; // before a game with a random die: 'rolling', then 'done' for a moment
const shownDie = () => (drawing === 'rolling' ? null : state?.die);
/** The colour of the page: on the mixed die the one of the face on top, but not before it has come to rest. */
const shownColour = () => { const die = shownDie(); return die ? colourOf(die, throwing ? null : state.face) : null; };
/** The bonus is there and lies on the table for everybody; only after that it is the turn of the first player. */
const showing = () => state.thrown && !state.dice.length && performance.now() < state.readyAt;
let showTimer = null;
const settleCubes = () => { for (const c of Object.values(cubes)) c.settle(); };
let jokerDie = null;    // the die I am about to change with the Joker
const dice = createDice();
const tokens = {};     // works even when localStorage does not

function codeFromUrl() { return location.pathname.match(/^\/s\/([A-Za-z]{5})$/)?.[1].toUpperCase() ?? history.state?.code ?? null; }

// The code of the table is nowhere on the screen, also not in the address bar or the title of the tab, until somebody
// presses it. So nobody gives it away in a stream. Until then the address is just /, and the browser keeps the code in the state of this page, so a reload still works.
let codeShown = false;
const LAST = 'knueffel:last'; // the table where I sat last, for the way back: the history of the browser does not know it
const address = (c) => [{ code: c }, '', codeShown ? `/s/${c}` : '/'];
const shownCode = () => (codeShown ? state.code : '\u2022'.repeat(5));
const tokenFor = (c) => tokens[c] ?? store.get(`knueffel:${c}`);
const me = () => state?.players.find((p) => p.id === state.you);
const active = () => state?.players.find((p) => p.id === state.currentId);
const myTurn = () => state?.phase === 'play' && state.you !== null && state.currentId === state.you;

// --- connection ---------------------------------------------------------------------------------
function connect() {
  clearTimeout(retryTimer);
  const ws = socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  ws.onopen = () => {
    online = true;
    retry = 0;
    if (code) send({ t: 'open', code, token: tokenFor(code) }); else if (early) send(early); else render();
    early = null;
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
  else toast(T.offline);
}
/** For the first tap on the start page: it may come before the connection is there. */
let early = null;
function soon(message) { if (socket?.readyState === WebSocket.CONNECTING) early = message; else send(message); }
const act = (t, data) => send({ t, step: state.step, ...data });
document.addEventListener('visibilitychange', () => { if (!document.hidden && !online) { retry = 0; connect(); } });

function receive(m) {
  if (m.t === 'seat') {
    tokens[m.code] = m.token;
    store.set(`knueffel:${m.code}`, m.token);
    if (LOOK_CHOICES.slice(1).includes(store.get(LOOK))) send({ t: 'look', look: store.get(LOOK) }); // the dice of the last game
    if (code !== m.code) { code = m.code; history.pushState(...address(code)); }
  } else if (m.t === 'gone') {
    if (store.get(LAST) === code) store.set(LAST, '');
    state = null; gone = true; render();
  } else if (m.t === 'unseated') {
    closeDialog();
    store.set(LAST, '');
    toast(T.unseated);
  } else if (m.t === 'error') {
    toast(T.errors[m.error] ?? T.errors.unknown);
    if (m.error === 'tooFast' && !chat.input.value) chat.input.value = chat.sent; // nothing typed gets lost
  } else if (m.t === 'chat') {
    if (m.code === code) hear(m);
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
  const wasMine = myTurn();
  state = next;
  if (next.you && before?.you !== next.you) store.set(LAST, code);
  state.endsAt = next.timeLeft === null ? null : performance.now() + next.timeLeft;
  state.readyAt = performance.now() + next.wait;
  clearTimeout(showTimer);
  if (next.wait > 0) showTimer = setTimeout(() => render(), next.wait + 20);
  gone = false;
  if (first || before.step !== next.step || before.you !== next.you) { held = [...next.held]; picked = null; jokerDie = null; }
  const event = next.event;
  const fresh = !first && event && event.n > shownEvent;
  shownEvent = event?.n ?? 0;
  if (fresh) { throwing = false; drawing = null; settleCubes(); clearTimeout(throwTimer); clearTimeout(drawTimer); }
  const draw = fresh && event.type === 'start' && event.draw;
  if (draw) drawing = 'rolling';
  if (fresh && event.type === 'bonus') {
    const duration = cubes[next.die].roll(event.face);
    throwing = duration > 0;
    if (throwing) throwTimer = setTimeout(() => { throwing = false; settleCubes(); render({ revealed: true }); }, duration);
  }
  if (fresh && !wasMine && myTurn() && next.players.length > 1) chime(next.wait || (drawing ? 4000 : 250)); // when I can really play
  clearTimeout(forceTimer);
  if (next.phase === 'play' && next.forceIn > 0) forceTimer = setTimeout(() => { state.forceIn = 0; render(); }, next.forceIn + 300);
  render({ rolled: fresh && event.type === 'roll' ? event.rolled : [], turned: fresh && event.type === 'nudge' ? [event.die] : null, revealed: fresh && event.type === 'bonus' && !throwing, written: fresh && event.type === 'score' ? event : null });
  if (!draw) return;
  // Only now the die has its place on the page. The server waits for these four seconds.
  const duration = cubes.draw.roll(`draw${draw}`);
  drawTimer = setTimeout(() => {
    drawing = 'done';
    settleCubes();
    render({ revealed: true });
    drawTimer = setTimeout(() => { drawing = null; render(); }, 4000 - duration);
  }, duration);
}

// --- small overlays -----------------------------------------------------------------------------
let toastTimer;
function toast(text) {
  $('toast').textContent = text;
  $('toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), 3500);
}

// --- chat: part of the tray on a wide window, a window of its own on a small one --------------------
// One element for the whole visit, so that a redraw of the page does not lose what is being typed. On a small window it
// lies outside of #app: taking it out for a moment would close the keyboard of the phone.
const wide = matchMedia('(min-width: 900px)');
const chat = { messages: [], unread: 0, open: false, sent: '' };
chat.log = h('div.log', { role: 'log', tabindex: 0 });
chat.input = h('input', { id: 'say', maxlength: 200, autocomplete: 'off', enterkeyhint: 'send' });
chat.title = h('b');
chat.send = h('button.btn');
chat.form = h('form', { onsubmit: (e) => {
  e.preventDefault();
  const text = chat.input.value.trim();
  if (!text) return;
  if (!online) return toast(T.offline);
  send({ t: 'say', text });
  chat.sent = text;
  chat.input.value = '';
} }, chat.input, chat.send);
chat.close = h('button.close', { type: 'button', onclick: () => toggleChat(false) }, '\u00d7');
chat.box = h('section.chat.paper', {}, h('header', {}, chat.title, chat.close), chat.log, chat.form);
const hasChat = () => (state?.phase !== 'lobby' || !!state.you) && state?.players.filter((p) => !p.bot).length > 1;
/** In the lobby the chat is a card, on a small window behind a tab. */
const seesChat = () => (state?.phase === 'lobby' ? chat.box.offsetParent !== null : wide.matches || chat.open);
const chatTab = () => [T.chat, chat.unread > 0 && h('em', {}, chat.unread > 9 ? '9+' : String(chat.unread))].filter(Boolean);
const chatButton = () => h('button.link.sound.talk', { 'data-key': 'chat', 'aria-expanded': String(chat.open), 'aria-label': chat.unread ? T.chatNew(chat.unread) : T.chat, title: T.chat, onclick: () => toggleChat(!chat.open) }, chatIcon(), chat.unread > 0 && h('em', { 'aria-hidden': 'true' }, chat.unread > 9 ? '9+' : String(chat.unread)));
function showChatButton() {
  document.querySelector('[data-key=tab-chat]')?.replaceChildren(...chatTab());
  const old = document.querySelector('[data-key=chat]');
  if (!old) return;
  const focused = old === document.activeElement, fresh = chatButton();
  old.replaceWith(fresh);
  if (focused) fresh.focus({ preventScroll: true });
}
function toggleChat(open) {
  chat.open = open;
  if (open) chat.unread = 0;
  chat.box.classList.toggle('open', open);
  showChatButton();
  if (!open) return document.querySelector('[data-key=chat]')?.focus({ preventScroll: true });
  chat.log.scrollTop = chat.log.scrollHeight;
  if (state?.you) chat.input.focus({ preventScroll: true });
}
function hear({ messages, message }) {
  if (messages) chat.messages = messages;
  else {
    chat.messages = [...chat.messages, message].slice(-60);
    if (!seesChat() && message.id !== state?.you) { chat.unread++; showChatButton(); } // only a number, nothing pops up
  }
  chat.box.classList.toggle('empty', !chat.messages.length);
  const atEnd = chat.log.scrollHeight - chat.log.scrollTop - chat.log.clientHeight < 40;
  drawChat();
  if (messages || atEnd || message.id === state?.you) chat.log.scrollTop = chat.log.scrollHeight;
}
function drawChat() {
  chat.log.replaceChildren(...(chat.messages.length ? chat.messages.map((m) => h('p', {}, h('b', { class: `pen${m.pen}` }, m.name), ' ', m.text)) : [h('small', {}, T.chatEmpty)]));
}
function clearChat() { Object.assign(chat, { messages: [], unread: 0, open: false }); chat.input.value = ''; chat.box.classList.remove('open'); chat.box.classList.add('empty'); chat.box.remove(); drawChat(); }
/** After every redraw of the page: `at` is where the messages were scrolled to before it. */
function placeChat(at, caret) {
  if (!state || !hasChat()) { chat.box.remove(); return; }
  for (const [el, text] of [[chat.title, T.chat], [chat.send, T.chatSend]]) if (el.textContent !== text) { el.textContent = text; drawChat(); }
  chat.input.placeholder = T.chatHint;
  for (const el of [chat.input, chat.log]) el.setAttribute('aria-label', el === chat.log ? T.chat : T.chatHint);
  chat.close.setAttribute('aria-label', T.close);
  chat.form.hidden = !state.you;
  const place = document.querySelector('.chat-place') ?? (wide.matches && document.querySelector('.tray'));
  if (place) { chat.open = false; chat.box.classList.remove('open'); place.append(chat.box); } else if (chat.box.parentNode !== document.body) document.body.append(chat.box);
  if (chat.unread && seesChat()) { chat.unread = 0; showChatButton(); }
  if (place) { chat.log.scrollTop = at ?? chat.log.scrollHeight; if (caret) chat.input.setSelectionRange(...caret); }
}
wide.addEventListener('change', () => render());
// A slip next to a field that tells where its bonus points come from: hover, tap or keyboard focus.
let tipFor = null;
function showTip(anchor, { extra, bonus }) {
  const tip = $('tip');
  tipFor = anchor;
  tip.className = `die-${colourOf(state.die, bonus)}`;
  tip.replaceChildren(bonusDie(bonus), h('div', {}, h('b', {}, `+${extra}: ${T.bonuses[bonus].name}`), h('span', {}, T.bonuses[bonus].text)));
  tip.hidden = false;
  const a = anchor.getBoundingClientRect(), t = tip.getBoundingClientRect();
  tip.style.left = `${Math.max(8, Math.min(innerWidth - t.width - 8, a.left + a.width / 2 - t.width / 2))}px`;
  tip.style.top = `${a.top - t.height - 6 > 8 ? a.top - t.height - 6 : a.bottom + 6}px`;
}
function hideTip() { tipFor = null; $('tip').hidden = true; }
const tipHandlers = (entry) => ({
  onpointerenter: (e) => { if (e.pointerType === 'mouse') showTip(e.currentTarget, entry); },
  onpointerleave: (e) => { if (e.pointerType === 'mouse') hideTip(); },
});
addEventListener('pointerdown', (e) => { if (tipFor && !tipFor.contains(e.target)) hideTip(); });
addEventListener('scroll', hideTip, { passive: true });
addEventListener('resize', hideTip);
addEventListener('keydown', (e) => { if (e.key === 'Escape') { hideTip(); if (chat.open && chat.box.contains(document.activeElement)) toggleChat(false); } });
// The volume: a small slip below the speaker. It lies outside of #app, so a redraw of the page does not disturb the slider.
const volumeButton = () => document.querySelector('[data-key=volume]');
function closeVolume() { if ($('volume').hidden) return; $('volume').hidden = true; volumeButton()?.setAttribute('aria-expanded', 'false'); }
/** One line: a button that turns it off and on again, and a slider. `done` runs when the slider is let go. */
function volumeRow({ name, icon, get, set, toggle, done }) {
  const shown = () => String(Math.round(get() * 100));
  const slider = h('input', { type: 'range', min: 0, max: 100, step: 5, 'aria-label': `${T.volume}: ${name}`, value: shown() });
  const button = h('button', { type: 'button' });
  const number = h('small', { 'aria-hidden': 'true' });
  const show = () => {
    number.textContent = `${shown()} %`;
    slider.style.setProperty('--at', `${shown()}%`);
    button.replaceChildren(icon(!get()));
    button.title = get() ? T.turnOff(name) : T.turnOn(name);
    button.setAttribute('aria-label', button.title);
    volumeButton()?.replaceChildren(soundIcon(isMuted()));
  };
  slider.addEventListener('input', () => { set(slider.value / 100); show(); });
  if (done) slider.addEventListener('change', done);
  button.addEventListener('click', () => { toggle(); slider.value = shown(); show(); done?.(); });
  show();
  return h('div', {}, button, h('label', {}, h('span', {}, name), slider), number);
}
function openVolume() {
  const box = $('volume');
  box.setAttribute('aria-label', T.volume);
  box.replaceChildren(
    volumeRow({ name: T.diceSound, icon: soundIcon, get: getVolume, set: setVolume, toggle: () => setMuted(!isMuted()), done: () => land(1) }), // one die to hear how loud it is
    volumeRow({ name: T.music, icon: musicIcon, get: getMusic, set: setMusic, toggle: () => setMusic(getMusic() ? 0 : undefined) }));
  box.hidden = false;
  const a = volumeButton().getBoundingClientRect();
  box.style.left = `${Math.max(8, Math.min(innerWidth - box.offsetWidth - 8, a.left + a.width / 2 - box.offsetWidth / 2))}px`;
  box.style.top = `${Math.min(a.bottom + 4, innerHeight - box.offsetHeight - 8)}px`;
  volumeButton().setAttribute('aria-expanded', 'true');
  box.querySelector('input').focus({ preventScroll: true });
}
addEventListener('pointerdown', (e) => { if (!$('volume').contains(e.target) && !volumeButton()?.contains(e.target)) closeVolume(); });
addEventListener('resize', closeVolume);
addEventListener('scroll', closeVolume, { passive: true });
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('volume').hidden) { closeVolume(); volumeButton()?.focus(); } });
function openDialog(...content) { $('dialog').replaceChildren(...content); if (!$('dialog').open) $('dialog').showModal(); $('dialog').scrollTop = 0; }
function closeDialog() { if ($('dialog').open) $('dialog').close(); }
$('dialog').addEventListener('click', (e) => { if (e.target === $('dialog')) closeDialog(); });

const bonusList = (die) => h('ul.bonus-list', { class: `die-${die}` }, DICE[die].map((b) => h('li', {}, bonusDie(b), h('div', {}, h('b', {}, T.bonuses[b].name), h('span', {}, T.bonuses[b].text)))));
function showRules() {
  const lists = Object.keys(DICE).filter((die) => !state?.die || state.die === die || state.die === 'mix').flatMap((die) => {
    const list = bonusList(die);
    list.classList.add('single');
    return [h('h3', {}, T.modes[die].name), list];
  });
  openDialog(
    h('h2', {}, T.rulesTitle),
    h('p', {}, T.rulesTurn),
    h('h3', {}, T.rulesBonusTitle),
    h('p', {}, T.rulesBonus),
    h('p', {}, T.rulesChoice),
    ...lists,
    h('h3', {}, T.rulesFairTitle),
    h('p', {}, T.rulesFair),
    h('h3', {}, T.rulesSmallTitle),
    h('p', {}, T.rulesSmall),
    h('div.acts', {}, h('button.btn.plain', { lang: T.switchTo === 'English' ? 'en' : 'de', onclick: () => { changeLanguage(); showRules(); } }, T.switchTo), themeButton('btn.plain'), state && h('button.btn.plain', { onclick: () => { closeDialog(); invite(); } }, T.shareLink), h('button.btn', { onclick: closeDialog }, T.gotIt)),
  );
}
function showPlayer(id) {
  const p = state.players.find((x) => x.id === id);
  if (!p) return;
  const t = totals(p.sheet);
  openDialog(
    h('h2', {}, p.name),
    p.bot && h('p', {}, `${T.botIs(T.bots[p.bot])}. ${T.botTexts[p.bot]}`),
    h('p', {}, !state.die ? T.playerPoints(t.total) : T.playerBonus(t.total, t.extra)),
    h('div.acts', {},
      state.hostId === state.you && id !== state.you && !p.left && h('button.btn.plain', { onclick: () => { send({ t: 'kick', id }); closeDialog(); } }, T.takeOff),
      h('button.btn', { onclick: closeDialog }, T.close)),
  );
}
function confirmLeave() {
  if (!me() || me().left || state.phase !== 'play') return leave();
  openDialog(
    h('h2', {}, T.leaveTitle),
    h('p', {}, T.leaveText),
    h('div.acts', {}, h('button.btn.plain', { onclick: leave }, T.standUp), h('button.btn', { onclick: closeDialog }, T.stay)),
  );
}
function leave() {
  closeDialog();
  if (state?.you) send({ t: 'leave' });
  if (store.get(LAST) === code) store.set(LAST, '');
  history.pushState(null, '', '/');
  navigate();
}
function navigate() {
  code = codeFromUrl();
  codeShown = false;
  if (code) history.replaceState(...address(code));
  clearChat();
  state = null; gone = false; shownEvent = 0; picked = null; throwing = false; drawing = null;
  clearTimeout(drawTimer);
  clearTimeout(throwTimer);
  clearTimeout(showTimer);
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
  // Browsers report the domain as xn--…; people should see the real name.
  const url = `${location.origin.replace('xn--knffel-4ya.app', 'knüffel.app')}/s/${code}`;
  if (codeShown && navigator.share && matchMedia('(pointer: coarse)').matches) {
    // The link is part of the text: as `url` the browser would turn it back into xn--…
    try { await navigator.share({ title: 'Knüffel', text: `${T.shareText} ${url}` }); } catch { /* closed */ }
    return;
  }
  try { await navigator.clipboard.writeText(url); toast(T.linkCopied); } catch { toast(codeShown ? url : T.copyFailed); }
}

// --- pages --------------------------------------------------------------------------------------
const nameField = () => h('label', {}, T.yourName, h('input.field', { id: 'name', name: 'name', maxlength: 14, required: true, autocomplete: 'nickname', value: store.get('knueffel:name') ?? '' }));
const rememberName = () => { const name = $('name').value.trim(); store.set('knueffel:name', name); return name; };
const languageButton = () => h('button.link', { 'data-key': 'lang', lang: T.switchTo === 'English' ? 'en' : 'de', onclick: changeLanguage }, T.switchTo);
function changeLanguage() { switchLanguage(); page = ''; render(); }
const isDark = () => document.documentElement.dataset.theme !== 'light'; // set by theme.js
const themeName = () => (isDark() ? T.themeLight : T.themeDark);
function changeTheme() {
  if (isDark()) document.documentElement.dataset.theme = 'light'; else delete document.documentElement.dataset.theme;
  store.set('knueffel:theme', isDark() ? 'dark' : 'light');
  for (const el of document.querySelectorAll('[data-theme-name]')) el.textContent = themeName(); // the start page is not drawn again
  render();
}
const themeButton = (style = 'link') => h(`button.${style}`, { 'data-key': 'theme', 'data-theme-name': true, onclick: changeTheme }, themeName());
function toggleCode() {
  codeShown = !codeShown;
  history.replaceState(...address(code));
  render();
}
const codeButton = (text) => h('button.code', { type: 'button', 'data-key': 'table-code', title: codeShown ? T.hideCode : T.showCode, 'aria-label': codeShown ? null : T.showCode, onclick: toggleCode }, text);
const footer = () => h('footer.wide', {}, languageButton(), themeButton(), h('a', { href: T.privacyUrl }, T.privacy), h('a', { href: 'https://github.com/zGLados/knueffel' }, T.source));

// The six faces of a bonus die, unfolded.
const net = (die) => h('div.net', { 'aria-hidden': 'true' }, DICE[die].map((b) => { const face = h('span'); face.innerHTML = bonusSvg(b); return face; }));

function homePage() {
  return h('main.home', {},
    h('div.lid', {}, h('h1', {}, logo()), h('p.lead', {}, T.lead), h('img.deco', { src: '/img/dice-home.webp', alt: '', width: 429, height: 112 })),
    h('div.card.paper', {},
      h('form.card.inner', { onsubmit: (e) => { e.preventDefault(); soon({ t: 'create', name: rememberName(), test: new URLSearchParams(location.search).has('test') }); } },
        nameField(), h('button.btn', {}, T.openTable)),
      h('form.or', { onsubmit: (e) => {
        e.preventDefault();
        const value = $('code').value.trim().toUpperCase();
        if (!/^[A-Z]{5}$/.test(value)) return toast(T.badCode);
        if ($('name').value.trim()) rememberName();
        history.pushState(...address(value));
        navigate();
      } }, h('label', {}, T.haveCode, h('div.row', {},
        h('input.field.code-input', { id: 'code', maxlength: 5, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false' }),
        h('button.btn.plain', {}, T.sitDown)))),
      store.get(LAST) && h('button.link', { 'data-key': 'back', onclick: () => { history.pushState(...address(store.get(LAST))); navigate(); } }, T.backToTable)),
    h('section.leaflet.paper.wide', {}, h('h2', {}, T.diceTitle), h('p', {}, T.classicNote),
      h('div.sheets', {}, Object.keys(DICE).map((die) => h('div', { class: `die-${die}` }, h('h3', {}, T.modes[die].name), net(die), bonusList(die)))),
      h('div.mix', {}, h('img', { src: '/img/dice-mix.webp', alt: '', width: 150, height: 150, loading: 'lazy' }), h('div', {}, h('h3', {}, T.modes.mix.name), h('p', {}, T.mixNote)))),
    footer());
}

// What is played: one tile for each kind, and only the chosen one explains itself.
const MODE_ICONS = { yellow: 'six', red: 'joker', blue: 'knueffel', mix: 'mix', random: 'unknown', classic: 'draw5' };
function modeChoice(isHost) {
  const about = h('p', { 'aria-live': 'polite' }, h('b', {}, `${T.modes[state.mode].name}: `), T.modes[state.mode].text);
  const tile = (m) => [h('div.icon', { class: `die-${m}` }, bonusDie(MODE_ICONS[m])), T.modes[m].name];
  // The others see the same tiles and what the host has chosen, but cannot press them.
  if (!isHost) return h('div.looks', {}, h('ul.swatches.modes', { 'aria-label': T.mode }, MODES.map((m) => h('li', { 'aria-current': m === state.mode ? 'true' : null, title: T.modes[m].text }, tile(m)))), about);
  return h('div.looks', {}, h('div.swatches.modes', { role: 'group', 'aria-label': T.mode }, MODES.map((m) => h('button', {
    'data-key': `m-${m}`, 'aria-pressed': String(m === state.mode), title: T.modes[m].text, onclick: () => { if (m !== state.mode) send({ t: 'mode', mode: m }); },
  }, tile(m)))), about);
}

// Does the bonus die throw itself at the start of a round?
function autoChoice(isHost) {
  if (!isHost) return h('p', {}, state.auto ? T.autoOn : T.autoOff);
  return h('button.tick', { 'data-key': 'auto', 'aria-pressed': String(state.auto), title: state.auto ? T.autoOn : T.autoOff, onclick: () => send({ t: 'auto', on: !state.auto }) }, T.auto);
}

// --- time per turn ------------------------------------------------------------------------------
function limitChoice(isHost) {
  if (!isHost) return state.limit > 0 && h('p', {}, h('b', {}, `${T.limit}: `), T.seconds(state.limit), h('span.long', {}, `. ${T.limitText}`));
  return h('div.looks', { role: 'group', 'aria-label': T.limit }, h('h3', {}, T.limit),
    h('div.swatches.limits', {}, LIMITS.map((s) => h('button', { 'data-key': `limit-${s}`, 'aria-pressed': String(state.limit === s), onclick: () => { if (state.limit !== s) send({ t: 'limit', seconds: s }); } }, s ? T.seconds(s) : T.noLimit))),
    state.limit > 0 && h('small', {}, T.limitText));
}
// The seam of the dice tray is the clock: lit when half of the time is left, then the stitches go out from both ends
// towards the tag in the middle of the upper edge.
const STITCH = 7, GAP = 5;
function clock() {
  if (state.endsAt === null) return null;
  const el = h('div.clock', { role: 'timer', 'aria-label': T.limit });
  el.innerHTML = '<svg aria-hidden="true"><path/><path/><path class="lit"/><path class="lit"/></svg>';
  el.append(h('span'));
  return el;
}
function sew(el, share) {
  const width = el.clientWidth, height = el.clientHeight, r = height && parseFloat(getComputedStyle(el).borderTopLeftRadius), half = width / 2;
  // One half of the edge, from the tag on; the other one is its mirror image. On a phone there is only an upper edge.
  const length = height ? 2 * (half - r) + height - 2 * r + Math.PI * r : half;
  const count = Math.ceil(length / (STITCH + GAP)), lit = Math.ceil(count * share);
  const now = `${width} ${height} ${lit}`;
  if (el.sewn === now) return;
  el.sewn = now;
  const line = height ? `M${half} 0H${width - r}A${r} ${r} 0 0 1 ${width} ${r}V${height - r}A${r} ${r} 0 0 1 ${width - r} ${height}H${half}` : `M${half} 0H${width}`;
  el.querySelectorAll('path').forEach((path, i) => {
    path.setAttribute('d', line);
    if (i % 2) path.setAttribute('transform', `matrix(-1 0 0 1 ${width} 0)`);
    path.setAttribute('stroke-dasharray', i < 2 ? `${STITCH} ${GAP}` : `${`${STITCH} ${GAP} `.repeat(lit)}0 ${Math.ceil(length)}`);
  });
}
let sentFor = null; // the step for which the chosen field was sent, because the time was over
function showClock() {
  const el = document.querySelector('.clock');
  if (!el || !state || state.endsAt === null) return;
  const left = Math.max(0, state.endsAt - performance.now()) / 1000;
  sew(el, Math.min(1, 2 * left / state.limit));
  el.querySelector('span').textContent = T.seconds(Math.min(state.limit, Math.ceil(left)));
  el.classList.toggle('early', left > state.limit / 2); // no hurry yet
  el.classList.toggle('soon', left <= 10);
  if (left > 0 || !myTurn() || !picked || rolling || !state.dice.length || sentFor === state.step) return;
  sentFor = state.step;
  act('score', { field: picked });
}
setInterval(showClock, 200);

// One click chooses a field (again: not any more), a double click writes the points. Not with `dblclick`, because the
// first click draws the page again and phones do not send it reliably.
function pick(field) {
  const again = lastPick?.[0] === field && performance.now() - lastPick[1] < 400;
  lastPick = again ? null : [field, performance.now()];
  picked = again || picked !== field ? field : null;
  render();
  if (again && !rolling && online) act('score', { field });
}

// --- the look: the host chooses the table, everybody their own dice ---
const LOOK = 'knueffel:dice';
function showLook() {
  const root = document.documentElement;
  root.dataset.table = state?.table ?? TABLES[0];
  root.dataset.die = shownDie() ?? 'yellow';
  dice.setLook(state?.players.find((p) => p.id === state.currentId)?.look ?? LOOKS[0]); // the dice of the player whose turn it is
}
const choice = (title, kind, all, names, now, pick) => h(`div.swatches.${kind}`, { role: 'group', 'aria-label': title }, all.map((id) => h('button', {
  'data-key': `${kind}-${id}`, 'aria-pressed': String(now === id), onclick: () => { if (now !== id) pick(id); },
}, kind === 'look' ? h('img', { src: `/img/dice-${id}.webp`, alt: '', width: 96, height: 72 }) : h('span', { class: `sw-${id}` }), names[id])));
const ownLook = () => choice(T.diceLook, 'look', LOOK_CHOICES, T.looks, state.players.find((p) => p.id === state.you)?.look, (id) => { store.set(LOOK, id); send({ t: 'look', look: id }); });
const tableChoice = () => choice(T.background, 'table', TABLES, T.tables, state.table, (id) => send({ t: 'table', table: id }));

const BOTS = ['novice', 'casual', 'pro'];
const robot = (skill) => { const el = h('i.robot', { role: 'img', 'aria-label': T.botIs(T.bots[skill]), title: T.botIs(T.bots[skill]) }); el.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill-rule="evenodd" d="M11 1h2v4h6a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h6zM7 9v4h3V9zm7 0v4h3V9zm-6 6v2h8v-2zM0 10h2v5H0zm22 0h2v5h-2z"/></svg>'; return el; };
const botChoice = () => h('div.bots', { role: 'group', 'aria-label': T.addBot }, h('span', {}, T.addBot), BOTS.map((skill) => h('button', { 'data-key': `bot-${skill}`, 'aria-label': `${T.addBot}: ${T.bots[skill]}`, title: T.botTexts[skill], onclick: () => send({ t: 'bot', skill }) }, T.bots[skill])));
const crown = () => { const el = h('i.crown', { role: 'img', 'aria-label': T.mostWins, title: T.mostWins }); el.innerHTML = '<svg viewBox="0 0 24 20" width="24" height="20" aria-hidden="true"><path d="M2 4.500 7 9l5-7.500L17 9l5-4.500L20 15H4z"/><path d="M4 16.500h16V19H4z"/></svg>'; return el; };
function seats(isHost) {
  const mostWins = Math.max(...state.players.map((p) => p.wins));
  return h('ul.seats', {}, state.players.map((p, i) => {
    const note = [p.id === state.you && T.you, p.id === state.hostId && T.isHost, !p.online && T.away, p.bot && T.bots[p.bot]].filter(Boolean).join(', ');
    return h('li', { class: `${penOf(i)} ${p.online ? '' : 'away'} ${p.id === state.you ? 'me' : ''}` }, h('img.own', { src: `/img/dice-${p.look}.webp`, alt: T.looks[p.look], title: T.looks[p.look], width: 48, height: 36 }), h('span', {}, p.name), p.bot && robot(p.bot),
      p.wins > 0 && h('b.wins', {}, p.wins === mostWins && crown(), h('span.long', {}, T.won(p.wins)), h('span.short', { 'aria-hidden': 'true' }, String(p.wins))), note && h('small', {}, note),
      isHost && p.id !== state.you && h('button.link', { onclick: () => send({ t: 'kick', id: p.id }), 'aria-label': T.removeName(p.name), title: T.removeName(p.name) }, h('span.long', {}, T.remove), h('span.short', {}, '×')));
  }));
}
let tab = null; // what a small window shows next to the table: 'game', 'dice' or 'table'; a wide one shows everything
function lobbyPage() {
  const isHost = state.hostId === state.you;
  const host = state.players.find((p) => p.id === state.hostId);
  const free = MAX_PLAYERS - state.players.length;
  const present = state.players.filter((p) => p.online).length;
  const join = !state.you && free > 0 && h('form.card.inner', { onsubmit: (e) => { e.preventDefault(); send({ t: 'join', name: rememberName() }); } }, nameField(), h('button.btn', {}, T.sitDown));
  const tabs = [['game', T.theGame], state.you && ['dice', T.diceLook], isHost && ['table', T.background], hasChat() && ['chat', chatTab()]].filter(Boolean);
  const shown = tabs.find(([id]) => id === tab)?.[0] ?? 'game';
  const panel = (id, title, ...content) => h('section.card.paper', { class: id === shown ? '' : 'off' }, h('h2', {}, title), content);
  return h('main.lobby', {},
    h('div.cols', {},
      h('div.col', {},
        state.you && h('div.invite.paper', {}, h('div.mat', {}, h('p', {}, T.table), h('h1.big-code', {}, codeButton(shownCode()))),
          h('div.note', {}, h('p', {}, codeShown ? T.inviteText : T.inviteHidden), h('button.btn', { onclick: invite }, T.shareLink))),
        h('div.card.paper', {}, h('h2', {}, T.atTable, state.you && h('div.tools', {}, hasStats(state) && statsButton(), soundButton()), free > 0 && h('small', {}, T.seatsLeft(free))), seats(isHost), isHost && free > 0 && botChoice(), join, !state.you && !free && h('p', {}, T.tableFull))),
      tabs.length > 1 && h('div.tabs', { role: 'group' }, tabs.map(([id, title]) => h('button', { 'data-key': `tab-${id}`, 'aria-pressed': String(id === shown), onclick: () => { tab = id; render(); } }, title))),
      h('div.col', {}, panel('game', T.theGame, modeChoice(isHost), state.mode !== 'classic' && autoChoice(isHost), limitChoice(isHost), !isHost && h('p', {}, h('b', {}, `${T.background}: `), T.tables[state.table]))),
      state.you && h('div.col', {}, panel('dice', T.diceLook, ownLook()), isHost && panel('table', T.background, tableChoice()), hasChat() && panel('chat', T.chat, h('div.chat-place')))),
    h('div.foot', {},
      state.you && h('div.start', {}, isHost
        ? h('button.btn', { 'data-key': 'start', onclick: () => send({ t: 'start' }) }, T.start(present))
        : h('p', {}, T.hostStarts(host?.name ?? T.someone))),
      h('div.links', {}, h('button.link', { onclick: showRules }, T.rules), languageButton(), themeButton(), h('button.link', { onclick: leave }, T.leaveTable))));
}

function statusPage(title, text, button) {
  return h('main.home.status', { class: text ? '' : 'wait' }, h('h1', {}, title), text && h('p.lead', {}, text), button);
}

// --- game ---------------------------------------------------------------------------------------
const shownBonus = () => (state.bonus && !throwing ? state.bonus : 'unknown');
const throwBonus = () => { if (myTurn() && !state.thrown) act('bonus'); };
const cellPoints = ({ base, extra }) => [String(base), extra > 0 && h('span.plus', {}, `+${extra}`)];

const penOf = (i) => `pen${state.players[i].pen ?? i}`;

function sheetTable(fx) {
  const sums = state.players.map((p) => totals(p.sheet));
  const canPick = myTurn() && state.dice.length > 0 && !rolling;
  const options = new Map();
  if (canPick) for (const f of FIELDS) if (!me().sheet[f.id]) options.set(f.id, scoreField(state.dice, f.id, state.bonus));
  const best = Math.max(0, ...[...options.values()].map((o) => o.base + o.extra));
  const cols = (fn) => state.players.map((p, i) => h('td', { class: `${penOf(i)} ${p.id === state.you ? 'mine' : ''}` }, fn(p, i)));

  const fieldRow = (f) => h('tr', { class: !myTurn() ? '' : me().sheet[f.id] ? 'done' : 'open' }, h('th', { scope: 'row', title: T.fields[f.id].hint }, T.fields[f.id].name, FIXED_POINTS[f.id] && h('small', { 'aria-label': T.points(FIXED_POINTS[f.id]) }, String(FIXED_POINTS[f.id]))), state.players.map((p, i) => {
    const entry = p.sheet[f.id];
    const isNew = fx.written?.playerId === p.id && fx.written.field === f.id;
    const mine = `${penOf(i)} ${p.id === state.you ? 'mine' : ''}`;
    if (entry) return h('td', { class: `${mine} ${isNew ? 'new' : ''} ${entry.base ? '' : 'zero'} ${p.last === f.id ? 'latest' : ''}` }, !entry.bonus ? cellPoints(entry) : h('button.why', {
      'data-key': `w-${p.id}-${f.id}`, 'aria-label': `${T.fields[f.id].name}: ${entry.base} + ${T.points(entry.extra)}, ${T.bonuses[entry.bonus].name}. ${T.bonuses[entry.bonus].text}`,
      ...tipHandlers(entry), onclick: (e) => showTip(e.currentTarget, entry), onblur: hideTip,
    }, cellPoints(entry)));
    const option = p.id === state.you && options.get(f.id);
    if (!option) return h('td', { class: mine });
    const sum = option.base + option.extra;
    return h('td', { class: mine }, h('button.pick', {
      class: !sum ? 'nothing' : sum === best ? 'best' : '', 'data-key': f.id, 'aria-pressed': String(picked === f.id),
      'aria-label': `${T.fields[f.id].name}: ${T.points(sum)}`, onclick: () => pick(f.id),
      ...(option.extra ? tipHandlers({ ...option, bonus: state.bonus }) : {}),
    }, cellPoints(option)));
  }));

  const lead = Math.max(1, ...sums.map((t, i) => (state.players[i].left ? 0 : t.total)));
  return h('table.sheet.paper', { class: state.players.length > 4 ? 'many' : '' },
    h('colgroup', {}, h('col.names'), state.players.map(() => h('col'))),
    h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, state.phase === 'play' && state.die && !drawing && bonusDie(shownBonus(), shownBonus() === 'unknown' ? 'unknown' : ''), T.round(state.round + 1)),
      state.players.map((p, i) => h('th', { scope: 'col', class: `${penOf(i)} ${p.id === state.currentId ? 'turn' : ''} ${p.id === state.you ? 'mine' : ''}` },
        h('button', {
          'data-key': `p-${p.id}`, class: p.left || !p.online ? 'away' : '', onclick: () => showPlayer(p.id),
          'aria-label': `${p.name}${p.bot ? `, ${T.botIs(T.bots[p.bot])}` : ''}${p.left ? `, ${T.hasLeft}` : p.online ? '' : `, ${T.away}`}`,
        }, h('span', {}, p.name), p.bot && robot(p.bot)),
        h('small.score', { class: sums[i].total === lead ? 'lead' : '', 'aria-hidden': 'true' }, String(sums[i].total)))))), // on a small window the last row is below the dice
    h('tbody', {},
      UPPER.map(fieldRow),
      h('tr.sum', {}, h('th', { scope: 'row' }, T.upperSum), cols((_, i) => `${sums[i].upper}/${UPPER_TARGET}`)),
      h('tr.sum.gap', {}, h('th', { scope: 'row' }, T.upperBonus), cols((_, i) => (sums[i].upperBonus ? `+${UPPER_BONUS}` : ''))),
      LOWER.map(fieldRow),
      state.die && h('tr.sum', {}, h('th', { scope: 'row' }, T.bonusSum), cols((_, i) => (sums[i].extra ? `+${sums[i].extra}` : ''))),
      h('tr.total', {}, h('th', { scope: 'row' }, T.total), cols((_, i) => String(sums[i].total)))));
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
      label: !value ? T.dieIdle : isHeld ? T.dieHeld(value) : T.die(value),
      onclick: () => { held = isHeld ? held.filter((x) => x !== i) : [...held, i].sort(); act('hold', { held }); render(); },
    });
    const changed = rolled && !rolling && state.turned?.die === i && h('span.turned', {}, `${state.turned.from} \u2192 ${state.turned.to}`);
    const die = changed ? h('div.spot', {}, dice.el(i), changed) : dice.el(i);
    if (!mine || !rolled || state.nudgeLeft < 1) return die;
    if (state.bonus === 'joker') return h('div.slot', {}, die, h('button.turner', { class: 'star', 'data-key': `j${i}`, disabled: rolling, 'aria-pressed': String(jokerDie === i), 'aria-label': T.jokerDie(value), onclick: () => { jokerDie = jokerDie === i ? null : i; render(); } }, '★'));
    const turner = (by, sign, label) => h('button.turner', { 'data-key': `n${i}${by}`, disabled: rolling || value + by < 1 || value + by > 6, 'aria-label': label, onclick: () => act('nudge', { die: i, by }) }, sign);
    return h('div.slot', {}, turner(1, '+', T.nudgeUp(value)), die, turner(-1, '−', T.nudgeDown(value)));
  }), dice.canvas());
}

// Joker: after choosing a die, the six numbers to choose from.
const jokerRow = () => myTurn() && jokerDie !== null && state.nudgeLeft > 0 && !rolling && h('div.joker', { role: 'group', 'aria-label': T.jokerPick }, h('span', {}, T.jokerPick),
  [1, 2, 3, 4, 5, 6].map((value) => h('button', { 'data-key': `v${value}`, disabled: value === state.dice[jokerDie], 'aria-label': T.jokerTo(value), onclick: () => act('joker', { die: jokerDie, value }) }, String(value))));

/** For everybody: what the player has done to a die with the Nudge or the Joker. */
function turnedText() {
  if (!state.turned || rolling || !state.dice.length) return null;
  const { from, to } = state.turned;
  return myTurn() ? null : (state.bonus === 'joker' ? T.jokered : T.nudged)(active().name, from, to);
}
function lastMove() {
  const e = state.last;
  if (!e) return null;
  const name = state.players.find((p) => p.id === e.playerId)?.name;
  const field = T.fields[e.field].name;
  if (!name) return null;
  return `${e.base ? T.moveScored(name, e.base + e.extra, field) : T.moveCrossed(name, field)}${e.turned ? ` (${T.bonuses[e.turned.bonus].name}: ${e.turned.from} \u2192 ${e.turned.to})` : ''}${e.auto ? T.automatic : ''}.`;
}

function tray(fx) {
  if (state.phase === 'end') return endTray();
  if (drawing) return drawTray(fx);
  if (!state.thrown || throwing || showing()) return throwTray(fx);
  const player = active();
  const bonus = T.bonuses[state.bonus]; // undefined in a classic game
  const mine = myTurn();
  const rolled = state.dice.length > 0;
  const acts = [];
  if (mine) {
    const option = picked && rolled ? scoreField(state.dice, picked, state.bonus) : null;
    const allHeld = rolled && held.length === state.dice.length;
    acts.push(h('button.btn', {
      'data-key': 'roll', class: option ? 'plain' : '', disabled: rolling || !online || state.rollsLeft < 1 || allHeld,
      ...rollHandlers(),
    }, state.rollsLeft < 1 ? T.noRollLeft : !rolled ? T.roll : T.rollAgain(state.rollsLeft)));
    if (rolled) acts.push(h('button.btn', {
      'data-key': 'score', disabled: rolling || !online || !option, onclick: () => act('score', { field: picked }),
    }, !option ? T.chooseField : option.base ? T.write(option.base, option.extra) : T.cross(T.fields[picked].name)));
  } else if (state.you && state.forceIn <= 0) {
    acts.push(h('button.btn', { onclick: () => act('force') }, T.force(player.name)));
  }
  const title = `${mine ? T.yourTurn : T.theirTurn(player.name)}${bonus ? `: ${bonus.name}` : ''}`;
  const hint = bonus?.text ?? '';
  const roll = rollCount(state.bonus) - state.rollsLeft;
  const turned = turnedText();
  const last = turned ?? (!(mine && rolled) && lastMove()); // on my own turn the dice need the space
  return h('section.tray', { class: mine ? 'my-turn' : '', 'aria-label': T.diceTable },
    clock(),
    last && h('p.last', { class: turned ? `did ${fx.turned ? 'pop' : ''}` : '', role: turned ? 'status' : null }, last),
    h('div.who', { class: bonus ? '' : 'plain' }, bonus && bonusDie(state.bonus), h('div', { 'aria-live': 'polite' }, h('b', {}, title),
      h('p', {}, !online ? T.lost : !mine && !player.online ? T.awaySoon : hint || (mine && !rolled ? T.shakeHint : '')), rollDots(roll, rollCount(state.bonus)))),
    diceRow(),
    jokerRow(),
    acts.length > 0 && h('div.acts', {}, acts));
}
// Hold the button to shake the dice, let go anywhere to throw them. A tap or the keyboard just throws.
// This does not wait for the click event: phones leave it out when the finger moves or stays too long.
let releasedAt = -Infinity;
function holdButton(go, shake) {
  return {
    onpointerdown: (e) => {
      if (e.button !== 0 || !e.isPrimary) return;
      const { step } = state;
      const timer = shake && setTimeout(shake, 180); // a slightly long tap is still a tap
      const end = (up) => {
        if (up.pointerId !== e.pointerId) return;
        clearTimeout(timer);
        for (const type of ['pointerup', 'pointercancel']) removeEventListener(type, end);
        if (up.type === 'pointerup' && online && state?.step === step) {
          releasedAt = performance.now();
          dice.letGo();
          go();
        } else dice.stopShaking();
      };
      for (const type of ['pointerup', 'pointercancel']) addEventListener(type, end);
    },
    oncontextmenu: (e) => e.preventDefault(),
    onclick: () => { if (performance.now() - releasedAt > 700) go(); }, // keyboard and screen readers
  };
}
const rollHandlers = () => holdButton(
  () => act('roll', { held }),
  () => dice.shake(Array.from({ length: diceCount(state.bonus) }, (_, i) => i).filter((i) => !held.includes(i))),
);

// One dot per roll; the rolls that the bonus adds are yellow.
const rollDots = (used, all) => h('div.rolls', { role: 'img', 'aria-label': T.rollOf(used, all) }, Array.from({ length: all }, (_, i) => h('i', { class: `${i < used ? 'used' : ''} ${i >= 3 ? 'extra' : ''}` })), h('span', {}, T.rollOf(used, all)));

// Before a game with a random die: an ordinary die decides which bonus die is played.
function drawTray(fx) {
  const done = drawing === 'done', value = state.event.draw;
  cubes.draw.show(done ? `draw${value}` : 'waiting');
  return h('section.tray', { 'aria-label': T.diceTable },
    cubes.draw.stage,
    h('div.verdict', { 'aria-live': 'polite', class: fx.revealed ? 'pop' : '' }, h('b', {}, done ? T.modes[state.die].name : T.drawTitle), h('p', {}, done ? T.modes[state.die].text : T.drawText)),
    h('div.faces', { 'aria-hidden': 'true' }, [1, 2, 3, 4, 5, 6].map((n) => h('span', { class: `die-${drawnDie(n)} ${done && n === value ? 'hit' : ''}` }, bonusDie(`draw${n}`)))));
}

/** Fills while the bonus die still lies there: full means that the first player can roll. */
function soonButton() {
  const button = h('button.btn.soon', { 'data-key': 'roll', disabled: true }, h('span', {}, T.roll));
  button.style.setProperty('--wait', `${Math.round(state.readyAt - performance.now() - 5000)}ms`); // negative after a reload: already on its way
  return button;
}
/** On a small window the tray lies at the bottom and is as high as it has to be. It glides to its new height. */
function glide(before) {
  const tray = document.querySelector('.tray');
  if (!before || !tray || wide.matches || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const now = tray.getBoundingClientRect().height;
  if (Math.abs(now - before) > 6) tray.animate([{ height: `${before}px` }, { height: `${now}px` }], { duration: 320, easing: 'ease-out' });
}

// Before the first roll: the player throws the bonus die, everybody watches.
function throwTray(fx) {
  const player = active(); // nobody while the bonus die is about to throw itself
  const mine = myTurn();
  const bonus = state.thrown && !throwing ? T.bonuses[state.bonus] : null;
  const cube = cubes[state.die];
  cube.show(bonus || throwing ? state.face : mine ? 'ready' : 'waiting');
  const title = bonus ? bonus.name : throwing ? T.bonusRolling : mine ? T.yourThrow : !player ? T.newRound(state.round + 1) : T.theirThrow(state.round + 1, player.name);
  const text = !online ? T.lost : bonus ? bonus.text
    : throwing ? T.bonusSoon
      : mine ? state.players.length > 1 ? T.throwHint : T.throwHintAlone
        : !player ? T.throwsItself : !player.online ? T.awaySoon : T.throwWatch;
  const last = lastMove();
  return h('section.tray', { class: mine ? 'my-turn' : '', 'aria-label': T.diceTable },
    clock(),
    last && h('p.last', {}, last),
    cube.stage,
    h('div.verdict', { 'aria-live': 'polite', class: fx.revealed ? 'pop' : '' }, h('b', {}, title), h('p', {}, text)),
    bonus && state.players.length > 1 && h('p.begin', {}, mine ? T.youBegin : T.theyBegin(player.name)),
    h('div.faces', { class: state.die === 'mix' ? 'many' : '' }, facesOf(state.die).map((f) => h('span', { title: T.bonuses[bonusOf(f)].name, class: `die-${colourOf(state.die, f)} ${bonus && state.face === f ? 'hit' : ''}` }, bonusDie(bonusOf(f))))),
    mine ? h('div.acts', {}, state.thrown
      ? soonButton()
      : h('button.btn', { 'data-key': 'roll', disabled: !online, ...holdButton(throwBonus) }, T.throwBonus))
      : player && state.you && state.forceIn <= 0 && h('div.acts', {}, h('button.btn', { onclick: () => act('force') }, T.force(player.name))));
}

const soundButton = () => h('button.link.sound', { 'data-key': 'volume', 'aria-label': T.volume, 'aria-expanded': String(!$('volume').hidden), title: T.volume, onclick: () => { if ($('volume').hidden) openVolume(); else closeVolume(); } }, soundIcon(isMuted()));
const statsButton = () => h('button.link.sound', { 'data-key': 'stats', 'aria-label': T.stats, title: T.stats, onclick: () => showStats(state.players.some((p) => p.game) ? 'game' : 'table') }, statsIcon());
/** Stays up to date while it is open: every new state draws it again. */
let statsTab = 'game';
function showStats(tab) {
  statsTab = tab;
  const choice = (id, text) => h('button', { 'data-key': `stats-${id}`, 'aria-pressed': String(id === tab), onclick: () => { showStats(id); $('dialog').querySelector(`[data-key=stats-${id}]`).focus(); } }, text);
  openDialog(h('h2', {}, T.stats), h('div.choice', { role: 'group', 'aria-label': T.stats }, choice('game', state.phase === 'lobby' ? T.statsLast : T.statsGame), choice('table', T.statsTable)),
    h('div.stats'), h('div.acts', {}, h('button.btn', { 'data-key': 'stats-close', onclick: closeDialog }, T.close)));
  refreshStats();
}
function refreshStats() {
  const box = $('dialog').open && $('dialog').querySelector('.stats');
  if (!box) return;
  if (!state) return closeDialog();
  const focused = box.contains(document.activeElement) && document.activeElement.dataset.key;
  box.replaceChildren(...drawStats(state, statsTab, box.clientWidth));
  if (focused) box.querySelector(`[data-key=${focused}]`)?.focus({ preventScroll: true });
  $('dialog').querySelector('[data-key=stats-close]').textContent = myTurn() ? T.yourTurn : T.close; // the way back to the dice
}
addEventListener('resize', refreshStats);
async function showRecap(game, title) {
  const colourFor = (bonus) => (game.die !== 'mix' ? game.die : Object.keys(DICE).find((die) => DICE[die].includes(bonus)));
  const canvas = await drawRecap(game, title, colourFor);
  const blob = await new Promise((done) => canvas.toBlob(done, 'image/png')); // ready before the tap: Safari shares only right after one
  const file = new File([blob], 'knueffel.png', { type: 'image/png' });
  const save = () => {
    const url = URL.createObjectURL(blob);
    h('a', { href: url, download: file.name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };
  const copy = async () => { try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); toast(T.pictureCopied); } catch { toast(T.pictureFailed); } };
  const share = async () => { try { await navigator.share({ files: [file] }); } catch { /* closed */ } };
  const canShare = matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] });
  openDialog(canvas, h('div.acts', {},
    canShare ? h('button.btn', { 'data-key': 'share-picture', onclick: share }, T.sharePicture)
      : [window.ClipboardItem && h('button.btn.plain', { 'data-key': 'copy-picture', onclick: copy }, T.copyPicture), h('button.btn', { 'data-key': 'save-picture', onclick: save }, T.savePicture)],
    h('button.btn.plain', { onclick: closeDialog }, T.close)));
}
function endTray() {
  const ranking = state.players.map((p) => ({ p, total: totals(p.sheet).total })).sort((a, b) => a.p.left - b.p.left || b.total - a.total);
  const winners = ranking.filter((r) => !r.p.left && r.total === ranking[0].total).map((r) => r.p.name);
  const host = state.players.find((p) => p.id === state.hostId);
  const title = state.players.length === 1 ? T.points(ranking[0].total)
    : winners.length > 1 ? T.tie(winners) : winners.length ? T.wins(winners[0]) : T.over;
  const shown = state; // the host may start the next game while somebody is still looking
  return h('section.tray', { 'aria-label': T.result },
    h('h2', {}, title),
    ranking.length > 1 && h('ol.ranking', {}, ranking.map((r) => h('li', { class: winners.includes(r.p.name) ? 'first' : '' }, h('span', {}, `${r.p.name}${r.p.left ? T.leftMark : ''}`), h('span', {}, String(r.total))))),
    h('div.acts', {}, h('button.btn.plain', { 'data-key': 'recap', onclick: () => showRecap(shown, title) }, T.lookBack),
      state.you && state.you === state.hostId && h('button.btn', { 'data-key': 'again', onclick: () => send({ t: 'again' }) }, T.newGame)),
    state.you !== state.hostId && host && h('p', {}, T.hostAgain(host.name)));
}

function gamePage(fx) {
  return h('main.game', { class: shownDie() ? `die-${shownColour()}` : '' },
    h('header.top', {}, logo(), h('span', {}, codeButton(state.you ? shownCode() : T.watching(shownCode()))),
      hasChat() && chatButton(),
      hasStats(state) && statsButton(),
      soundButton(),
      h('button.link.sound.theme', { 'data-key': 'theme', 'aria-label': themeName(), title: themeName(), onclick: changeTheme }, themeIcon(isDark())),
      h('button.link.rules', { onclick: showRules, 'aria-label': T.rules, title: T.rules }, h('b', {}, T.rules), h('i', {}, '?')), h('button.link', { onclick: confirmLeave }, T.leave)),
    h('div.sheet-wrap', {}, sheetTable(fx)),
    tray(fx));
}

function render(fx = {}) {
  fx = { rolled: [], turned: null, revealed: false, written: null, ...fx };
  if (fx.turned) dice.turn(fx.turned[0], state.dice[fx.turned[0]]);
  if (fx.rolled.length) {
    const duration = dice.roll(fx.rolled, state.dice, myTurn());
    clearTimeout(rollTimer);
    rolling = duration > 0;
    if (rolling) rollTimer = setTimeout(() => { rolling = false; dice.settle(); render(); }, duration);
  } else if (fx.written || fx.revealed) { rolling = false; }

  const next = !code ? 'home' : gone ? 'gone' : !state ? 'wait' : state.phase === 'lobby' ? (state.you ? 'lobby' : 'join') : 'game';
  if (next === 'home' && page === 'home') { showLook(); return; } // nothing live there, keep what was typed
  const focus = document.activeElement?.dataset?.key ?? document.activeElement?.id;
  const typed = $('name')?.value;
  const scroll = chat.log.clientHeight ? chat.log.scrollTop : null, caret = document.activeElement === chat.input && [chat.input.selectionStart, chat.input.selectionEnd];
  const trayHeight = page === next ? document.querySelector('.tray')?.getBoundingClientRect().height : 0;
  showLook();
  hideTip();
  if (next !== page || (next !== 'game' && next !== 'lobby')) closeVolume();
  wantMusic(next === 'game' || next === 'lobby');
  app.replaceChildren(
    next === 'home' ? homePage()
      : next === 'gone' ? statusPage(T.goneTitle, T.goneText, h('button.btn', { onclick: leave }, T.toHome))
        : next === 'wait' ? statusPage(online ? T.searching : T.connecting)
          : state.phase === 'lobby' ? lobbyPage() : gamePage(fx));
  placeChat(scroll, caret); // before everything that measures the tray
  showClock();
  if (next === 'game') showStill();
  dice.layout();
  for (const c of Object.values(cubes)) c.layout();
  refreshStats();
  glide(trayHeight); // after the dice have measured their places
  if (typed && $('name')) $('name').value = typed;
  if (focus && (page === next || focus === 'say')) (app.querySelector(`[data-key="${CSS.escape(focus)}"]`) ?? app.querySelector(`#${CSS.escape(focus)}`))?.focus({ preventScroll: true });
  if (page !== next) scrollTo(0, 0);
  page = next;
  document.title = myTurn() ? T.titleTurn : code && codeShown ? T.titleTable(code) : T.title;
}

if (code) history.replaceState(...address(code));
try { for (const old of ['photo', 'streamer']) localStorage.removeItem(`knueffel:${old}`); } catch { /* private mode */ } // left over from 0.8.0 and 0.9.0
render();
connect();
// A reload in the middle of a game: a picture of the dice, taken when the page went away, stands in until the real ones are ready.
const STILL = 'knueffel:still', places = ['.stage', '.dice'];
let still = null;
try { still = JSON.parse(sessionStorage.getItem(STILL)); sessionStorage.removeItem(STILL); } catch { /* private mode */ }
addEventListener('pagehide', () => {
  if (page !== 'game' || rolling || throwing || drawing || !document.documentElement.classList.contains('gl')) return;
  const pictures = places.map((place) => document.querySelector(`${place} > canvas`)?.toDataURL('image/webp', .9));
  try { sessionStorage.setItem(STILL, JSON.stringify({ code, step: state.step, width: innerWidth, pictures })); } catch { /* private mode or full */ }
});
function showStill() {
  for (const old of document.querySelectorAll('.before')) old.remove(); // the place of the bonus die outlives a redraw
  if (!still || !document.documentElement.classList.contains('wait3d') || still.code !== code || still.step !== state?.step || still.width !== innerWidth) { still = null; return; }
  places.forEach((place, i) => { if (still.pictures[i]) document.querySelector(place)?.append(h('img.canvas3d.before', { src: still.pictures[i], alt: '' })); });
}

// On the start page the dice are a picture, so the real ones can wait until everything else is there.
const fetchDice = () => loadRealDice(() => { if (page === 'game') render(); }); // elsewhere somebody may be typing
if (code || document.readyState === 'complete') fetchDice(); else addEventListener('load', () => setTimeout(fetchDice, 200));
addEventListener('resize', () => { dice.layout(); for (const c of Object.values(cubes)) c.layout(); });
document.fonts?.ready.then(() => dice.layout()); // the rows move a little when the fonts arrive
