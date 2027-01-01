// Dice sounds and vibration on phones. The recordings in /sounds load after the first touch; until they are there, and
// without them, the browser makes a knock of its own.
const KEY = 'knueffel:mute';
let muted = false;
try { muted = localStorage.getItem(KEY) === '1'; } catch { /* private mode */ }
let ctx = null, noise = null;

// Browsers only allow sound after the first touch or key press.
function unlock() {
  const Context = window.AudioContext ?? window.webkitAudioContext;
  if (!Context) return;
  if (!ctx) {
    ctx = new Context();
    noise = ctx.createBuffer(1, ctx.sampleRate * 0.08, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 3;
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  if (!muted) load();
}
const THROWS = ['throw-1', 'throw-2', 'throw-3', 'throw-4'];
const recorded = {};
let loading = false, lastThrow = '';
function load() {
  if (loading || !ctx) return;
  loading = true;
  for (const name of ['shake', ...THROWS]) {
    fetch(`/sounds/${name}.mp3`).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(r.status))).then((data) => ctx.decodeAudioData(data)).then((buffer) => { recorded[name] = buffer; }).catch(() => {});
  }
}
const ready = () => !muted && ctx?.state === 'running';
function play(name, volume, options, at = ctx.currentTime) {
  const source = new AudioBufferSourceNode(ctx, { buffer: recorded[name], ...options }), gain = new GainNode(ctx, { gain: volume });
  source.connect(gain).connect(ctx.destination);
  source.start(at);
  return { source, gain };
}

/** Dice landing and rolling out, `delay` in milliseconds from now. Returns false if there is no recording (yet). */
export function rattle(volume = 1, delay = 0, rate = 1) {
  const there = THROWS.filter((name) => recorded[name]);
  if (!ready() || !there.length) return false;
  const others = there.filter((name) => name !== lastThrow); // never the same one twice in a row
  lastThrow = (others.length ? others : there)[Math.floor(Math.random() * (others.length || 1))];
  play(lastThrow, .45 * volume, { playbackRate: rate * (.95 + Math.random() * .1) }, ctx.currentTime + delay / 1000);
  return true;
}
/** Dice in a closed cup. Returns a function that ends it, or null if there is no recording (yet). */
export function shakeCup() {
  if (!ready() || !recorded.shake) return null;
  const { source, gain } = play('shake', 0, { loop: true, playbackRate: .97 + Math.random() * .06 });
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
for (const type of ['pointerdown', 'keydown']) addEventListener(type, unlock, { capture: true, passive: true });

export const isMuted = () => muted;
export function setMuted(value) {
  muted = value;
  if (!muted) load();
  try { localStorage.setItem(KEY, value ? '1' : '0'); } catch { /* private mode */ }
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
  body.connect(bodyGain).connect(ctx.destination);
  body.start(at);
  body.stop(at + 0.1);
  // A little of the hard edge, without the sharp highs.
  const edge = new AudioBufferSourceNode(ctx, { buffer: noise, playbackRate: 0.8 + Math.random() * 0.3 });
  const soft = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 1100 * pitch, Q: 0.3 });
  const edgeGain = new GainNode(ctx, { gain: volume * 0.8 });
  edge.connect(soft).connect(edgeGain).connect(ctx.destination);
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
      tone.connect(gain).connect(ctx.destination);
      tone.start(start);
      tone.stop(start + length);
    }
  }
}
