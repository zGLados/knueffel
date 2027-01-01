// Dice sounds, made on the fly (no audio files), and vibration on phones.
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
}
for (const type of ['pointerdown', 'keydown']) addEventListener(type, unlock, { capture: true, passive: true });

export const isMuted = () => muted;
export function setMuted(value) {
  muted = value;
  try { localStorage.setItem(KEY, value ? '1' : '0'); } catch { /* private mode */ }
}

/** One die hitting the table, `delay` in milliseconds from now. */
export function clack(volume = 0.5, delay = 0, pitch = 1) {
  if (muted || !ctx || ctx.state !== 'running') return;
  const at = ctx.currentTime + delay / 1000;
  const source = new AudioBufferSourceNode(ctx, { buffer: noise, playbackRate: pitch * (0.85 + Math.random() * 0.3) });
  const filter = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 1900 * pitch * (0.8 + Math.random() * 0.4), Q: 1.6 });
  const gain = new GainNode(ctx, { gain: volume });
  source.connect(filter).connect(gain).connect(ctx.destination);
  source.start(at);
}
export function buzz(pattern) { if (!muted) navigator.vibrate?.(pattern); }
