// Dice sounds and vibration on phones. The recordings in /sounds load after the first touch; until they are there, and
// without them, the browser makes a knock of its own.
const KEY = 'knueffel:mute';
let muted = false;
try { muted = localStorage.getItem(KEY) === '1'; } catch { /* private mode */ }
const LOUDNESS = 'knueffel:volume'; // 0 to 1, 1 is as loud as the sounds are made
let volume = 1;
try { const saved = Number.parseFloat(localStorage.getItem(LOUDNESS)); if (saved > 0 && saved <= 1) volume = saved; } catch { /* private mode */ }
let ctx = null, noise = null, master = null; // every sound goes through `master`
const loudness = () => (muted ? 0 : volume ** 2); // the ear hears the square as even steps

// Browsers only allow sound after the first touch or key press.
function unlock() {
  const Context = window.AudioContext ?? window.webkitAudioContext;
  if (!Context) return;
  if (!ctx) {
    ctx = new Context();
    master = new GainNode(ctx, { gain: loudness() });
    master.connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate * 0.08, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 3;
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  if (!muted) load();
  if (musicOn && (!tune || tune.paused)) playMusic();
}
const HITS = [1, 2, 3, 4, 5, 6].map((n) => `hit-${n}.wav`);
const recorded = {};
let loading = false, lastHit = '';
function load() {
  if (loading || !ctx) return;
  loading = true;
  for (const name of ['shake.mp3', ...HITS]) {
    fetch(`/sounds/${name}`).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(r.status))).then((data) => ctx.decodeAudioData(data)).then((buffer) => { recorded[name] = buffer; }).catch(() => {});
  }
}
const ready = () => !muted && ctx?.state === 'running';
function play(name, level, options, at = ctx.currentTime) {
  const source = new AudioBufferSourceNode(ctx, { buffer: recorded[name], ...options }), gain = new GainNode(ctx, { gain: level });
  source.connect(gain).connect(master);
  source.start(at);
  return { source, gain };
}

// Music: on and quiet until somebody turns it off, loaded when it starts to play. It has its own volume and does not care whether the dice
// are muted. It plays through the audio graph, because iPhones ignore the volume of an <audio> element.
const MUSIC = 'knueffel:music', TUNES = ['apple-cider.mp3', 'jazz-improvisation.mp3'];
let music = .3, musicOn = true, musicWanted = false, tune = null, band = null;
try { const [level, on] = (localStorage.getItem(MUSIC) ?? '').split(' '); if (level > 0 && level <= 1) { music = Number(level); musicOn = on === 'on'; } } catch { /* private mode */ }
function playMusic() {
  if (!musicOn || !musicWanted || document.hidden) { tune?.pause(); return; }
  if (!ctx) return; // the first touch starts it
  if (!tune) {
    tune = new Audio();
    let next = Math.floor(Math.random() * TUNES.length);
    const load = () => { tune.src = `/music/${TUNES[next]}`; next = (next + 1) % TUNES.length; };
    load();
    tune.addEventListener('ended', () => { load(); playMusic(); });
    band = new GainNode(ctx, { gain: 0 });
    ctx.createMediaElementSource(tune).connect(band).connect(ctx.destination);
  }
  band.gain.setTargetAtTime(music ** 2, ctx.currentTime, .05);
  if (tune.paused) tune.play().catch(() => {}); // not allowed yet: the next touch tries again
}
export const getMusic = () => (musicOn ? music : 0);
/** From 0 to 1. Zero turns it off and keeps the volume from before; without a value it goes on with that one. */
export function setMusic(value = music) {
  if (value > 0) music = Math.min(1, value);
  musicOn = value > 0;
  playMusic();
  try { localStorage.setItem(MUSIC, `${music} ${musicOn ? 'on' : 'off'}`); } catch { /* private mode */ }
}
/** Music belongs to the table, from the lobby on, and not to the other pages. */
export function wantMusic(value) { if (musicWanted !== value) { musicWanted = value; playMusic(); } }
document.addEventListener('visibilitychange', playMusic);

/** One die lands: `force` is 1 for the first landing and less for every hop after it, `delay` in milliseconds from now, `size` above 1 for a bigger die. */
export function land(force, delay = 0, size = 1) {
  if (!ready()) return;
  const there = HITS.filter((name) => recorded[name] && name !== lastHit);
  if (!there.length) { clack(.28 * force, delay, 1 / size); return; }
  lastHit = there[Math.floor(Math.random() * there.length)];
  play(lastHit, .36 * force, { playbackRate: (.88 + Math.random() * .24) / size }, ctx.currentTime + delay / 1000);
}
/** Dice in a closed cup. Returns a function that ends it, or null if there is no recording (yet). */
export function shakeCup() {
  if (!ready() || !recorded['shake.mp3']) return null;
  const { source, gain } = play('shake.mp3', 0, { loop: true, playbackRate: .97 + Math.random() * .06 });
  const now = ctx.currentTime;
  gain.gain.setValueAtTime(0, now);
  gain.gain.linearRampToValueAtTime(.25, now + .05);
  return () => {
    const end = ctx.currentTime;
    gain.gain.cancelScheduledValues(end);
    gain.gain.setTargetAtTime(0, end, .03);
    source.stop(end + .2);
  };
}
for (const type of ['pointerdown', 'click', 'keydown']) addEventListener(type, unlock, { capture: true, passive: true });

export const isMuted = () => muted;
export function setMuted(value) {
  muted = value;
  if (!muted) load();
  master?.gain.setTargetAtTime(loudness(), ctx.currentTime, .02);
  try { localStorage.setItem(KEY, value ? '1' : '0'); } catch { /* private mode */ }
}
export const getVolume = () => (muted ? 0 : volume);
/** From 0 to 1. Zero is the same as muted and keeps the volume from before for the way back. */
export function setVolume(value) {
  if (value > 0) volume = Math.min(1, value);
  setMuted(!(value > 0));
  try { localStorage.setItem(LOUDNESS, String(volume)); } catch { /* private mode */ }
}

/** One die landing on felt: a short, dull knock. `delay` in milliseconds from now, `pitch` below 1 for a bigger die. */
export function clack(volume = 0.3, delay = 0, pitch = 1) {
  if (muted || !ctx || ctx.state !== 'running') return;
  const at = ctx.currentTime + delay / 1000;
  const tone = 330 * pitch * (0.85 + Math.random() * 0.3);
  const body = new OscillatorNode(ctx, { type: 'sine', frequency: tone });
  body.frequency.setValueAtTime(tone, at);
  body.frequency.exponentialRampToValueAtTime(tone * 0.55, at + 0.07);
  const bodyGain = new GainNode(ctx, { gain: 0 });
  bodyGain.gain.setValueAtTime(0.0001, at);
  bodyGain.gain.exponentialRampToValueAtTime(volume, at + 0.004);
  bodyGain.gain.exponentialRampToValueAtTime(0.0001, at + 0.09);
  body.connect(bodyGain).connect(master);
  body.start(at);
  body.stop(at + 0.1);
  // A little of the hard edge, without the sharp highs.
  const edge = new AudioBufferSourceNode(ctx, { buffer: noise, playbackRate: 0.8 + Math.random() * 0.3 });
  const soft = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 1100 * pitch, Q: 0.3 });
  const edgeGain = new GainNode(ctx, { gain: volume * 0.8 });
  edge.connect(soft).connect(edgeGain).connect(master);
  edge.start(at);
}
export function buzz(pattern) { if (!muted) navigator.vibrate?.(pattern); }

/** Two soft notes, like a small marimba: it is your turn. */
export function chime(delay = 0) {
  if (muted || !ctx || ctx.state !== 'running') return;
  for (const [note, at, volume] of [[523.25, 0, .13], [783.99, .13, .11]]) {
    for (const [overtone, part, length] of [[1, 1, .55], [3.93, .12, .12]]) { // the second one is the touch of the mallet
      const start = ctx.currentTime + delay / 1000 + at, tone = ctx.createOscillator(), gain = ctx.createGain();
      tone.frequency.value = note * overtone;
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(volume * part, start + .008);
      gain.gain.exponentialRampToValueAtTime(.0001, start + length);
      tone.connect(gain).connect(master);
      tone.start(start);
      tone.stop(start + length);
    }
  }
}
