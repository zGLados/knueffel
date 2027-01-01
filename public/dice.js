// The dice on the table: the big bonus die and the white ones, all real cubes (CSS 3D).
import { bonusSvg, h, pips } from '/dom.js';
import { buzz, clack, rattle, shakeCup } from '/sound.js';
import { SIDES_18 } from '/d18.js';
import { bonusOf, colourOf, drawnDie } from '/shared/rules.js';

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const random = (from, to) => from + Math.random() * (to - from);
const finish = (el) => { for (const a of el.getAnimations()) if (!(a instanceof CSSAnimation)) a.finish(); };

// Rotation (x, y in degrees) that brings each face of the cube to the front, in the order of `faces`.
const TURNS = [[0, 0], [0, 180], [0, -90], [0, 90], [-90, 0], [90, 0]];
// The real dice (three.js) arrive a moment after the page. Until then their place stays empty (class wait3d, set by theme.js).
// The CSS cubes below are for browsers without WebGL, and for everybody when the real ones take longer than three seconds.
let real = null;
const waiting = [];
const root = document.documentElement;
const whenReal = (use) => { if (real) use(real); else waiting.push(use); };
const isReal = () => root.classList.contains('gl');
function canDraw() { // the same question as in dice3d.js, but before anything big is loaded
  try {
    const gl = document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: !localStorage.getItem('knueffel:3d') });
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return Boolean(gl);
  } catch { return false; }
}
export async function loadRealDice(redraw) {
  const simple = () => root.classList.remove('wait3d');
  if (!canDraw()) return simple();
  const late = setTimeout(simple, 3000);
  import('/vendor/three.js').catch(() => {}); // at the same time, not one after the other
  try {
    real = await import('/dice3d.js');
  } catch { return simple(); } finally { clearTimeout(late); }
  simple();
  root.classList.add('gl');
  for (const use of waiting.splice(0)) use(real);
  real.onLost(() => { root.classList.remove('gl'); redraw(); }, () => { root.classList.add('gl'); redraw(); });
  redraw();
}

const TILT = 'rotateX(-16deg) rotateY(-20deg)'; // so that a die at rest still looks like a cube
const turn = ([x, y], tilt = TILT) => `${tilt} rotateX(${x}deg) rotateY(${y}deg)`;

// A slightly smaller solid cube inside, so that nobody can look through the gaps at the rounded corners.
const core = () => TURNS.map((_, i) => h('span.core', { class: `f${i}` }));

/** The sides of the mixed die. Its squares are turned by hand, the triangles between them stay empty. */
function mixSides(faces) {
  const squares = faces.map((id, i) => {
    const face = h('div.face.square', { class: `die-${colourOf('mix', id)}` });
    face.innerHTML = bonusSvg(bonusOf(id));
    face.style.transform = `rotateY(${SIDES_18[i][1]}deg) rotateX(${SIDES_18[i][0]}deg) translateZ(calc(var(--c) * .675))`;
    return face;
  });
  const triangles = [45, 135, 225, 315].flatMap((y) => [1, -1].map((up) => {
    const corner = h('div.corner', { class: up < 0 ? 'down' : '' });
    corner.style.transform = `rotateY(${y}deg) rotateX(${up * 35.264}deg) translateZ(calc(var(--c) * .7126))`;
    return corner;
  }));
  return [squares, triangles];
}

/** The big bonus die: a real cube that can be grabbed and thrown. One element for the whole session. */
export function createCube(name, faces, onThrow) {
  const mix = name === 'mix', turns = mix ? SIDES_18.map(([x, y]) => [-x, -y]) : TURNS;
  const tilt = mix ? 'rotateX(-7deg) rotateY(-8deg)' : TILT; // its sides are only 45 degrees apart
  const cube = h('div.cube', {}, mix ? mixSides(faces) : faces.map((id, i) => { const face = h('div.face', { class: `f${i} ${name === 'draw' ? `die-${drawnDie(id.at(-1))}` : ''}` }); face.innerHTML = bonusSvg(id); return face; }), !mix && core());
  const body = h('div.cube-body', {}, cube);
  const stage = h('div.stage', { 'aria-hidden': 'true' }, body);
  let grab = null, from = null, enabled = false, view = null;
  if (onThrow) whenReal((m) => { view = m.bonusView(name, faces); stage.append(view.canvas); });
  const point = (e) => [e.clientX, e.clientY];

  body.addEventListener('pointerdown', (e) => {
    if (!enabled) return;
    grab = point(e);
    body.setPointerCapture(e.pointerId);
  });
  body.addEventListener('pointermove', (e) => {
    if (!grab) return;
    const [x, y] = point(e).map((v, i) => Math.max(-130, Math.min(130, v - grab[i])));
    from = [x, y];
    body.style.transform = `translate(${x}px, ${y}px) rotate(${x / 5}deg)`;
    view?.drag(x, y);
  });
  const release = (thrown) => () => {
    if (!grab) return;
    grab = null;
    body.style.transform = '';
    if (thrown) onThrow(); else view?.letGo();
    from = thrown ? from : null;
  };
  body.addEventListener('pointerup', release(true));
  body.addEventListener('pointercancel', release(false));

  return {
    stage,
    /** state: 'ready' (may be thrown), 'waiting' or the id of the face on top */
    show(state) {
      enabled = state === 'ready';
      if (!enabled) { grab = null; body.style.transform = ''; }
      stage.classList.toggle('ready', enabled);
      stage.classList.toggle('open', enabled || state === 'waiting');
      const face = faces.indexOf(state);
      cube.style.transform = turn(face < 0 ? [-16, 62] : turns[face], tilt);
      view?.show(state);
    },
    /** After every redraw of the page. */
    layout() { view?.layout(body.offsetWidth, calm()); },
    /** Ends a running roll at once, e.g. in a background tab where animations stand still. */
    settle() { finish(cube); finish(body); view?.settle(); },
    /** Rolls across the table and stops on `face`; returns the duration in milliseconds. */
    roll(face) {
      const [x, y] = turns[faces.indexOf(face)];
      const [fx, fy] = from && Math.hypot(...from) > 12 ? from : [-110, -20];
      from = null;
      if (calm()) return 0;
      const duration = 1700;
      if (!rattle(.9, duration * .36, .85)) for (const [time, volume] of [[.36, .32], [.63, .15], [.83, .06]]) clack(volume, duration * time, .75);
      if (isReal()) { view.roll(face, [fx, fy], duration); return duration; }
      const side = fx > 0 ? -1 : 1; // leaves the hand in the other direction and comes back to the middle
      cube.animate([{ transform: turn([x - 1080, y - side * 720], tilt) }, { transform: turn([x, y], tilt) }], { duration, easing: 'cubic-bezier(.12, .6, .25, 1)' });
      const at = (px, py, offset, easing) => ({ transform: `translate(${px}px, ${py}px)`, offset, easing });
      body.animate([
        at(fx, fy, 0, 'ease-out'), at(side * 30, -62, .18, 'ease-in'), at(side * 75, 12, .36, 'ease-out'), at(side * 58, -26, .5, 'ease-in'),
        at(side * 34, 10, .63, 'ease-out'), at(side * 20, -8, .73, 'ease-in'), at(side * 9, 4, .83, 'ease-out'), at(0, 0, 1),
      ], { duration });
      return duration;
    },
  };
}

// Faces in the order of TURNS; opposite sides add up to seven.
const VALUES = [1, 6, 3, 4, 2, 5];
const flat = ([x, y], z = 0) => `rotateZ(${z}deg) rotateX(${x}deg) rotateY(${y}deg)`;

/** The five (or six) white dice. The elements live as long as the page, so a roll survives a redraw. */
export function createDice(plain = false) {
  const dice = Array.from({ length: 6 }, (_, i) => {
    const cube = h('span.dcube', {}, VALUES.map((v, f) => h('span.dface', { class: `f${f}` }, pips(v))), core());
    return { cube, el: h('button.die', { type: 'button', class: i === 5 ? 'extra' : '', 'data-key': `d${i}` }, cube), rest: [-24 - i * 3, 30 + i * 37] };
  });
  let shaking = null, view = null;
  if (!plain) whenReal((m) => { view = m.diceView(dice.map((die) => die.el)); });
  const target = (value, die) => (value ? TURNS[VALUES.indexOf(value)] : die.rest);

  return {
    el: (i) => dice[i].el,
    canvas: () => view?.canvas,
    setLook(look) { view?.setLook(look); },
    /** After every redraw of the page. */
    layout() { view?.layout(dice.map((die) => die.state)); },
    show(i, { value, held, enabled, label, onclick }) {
      const { el, cube } = dice[i];
      dice[i].state = { value, held };
      el.disabled = !enabled;
      el.onclick = onclick;
      el.classList.toggle('held', held);
      el.classList.toggle('idle', !value);
      el.setAttribute('aria-pressed', String(held));
      el.setAttribute('aria-label', label);
      dice[i].at = target(value, dice[i]);
      cube.style.transform = flat(dice[i].at);
    },
    /** Throws the given dice; returns the duration in milliseconds. */
    roll(rolled, values, mine) {
      const from = rolled.map((i) => { const m = new DOMMatrix(getComputedStyle(dice[i].el).transform); return [m.e, m.f]; }); // the throw starts where the hand is
      shaking?.stop();
      shaking = null;
      const still = calm();
      const durations = rolled.map((_, n) => random(720, 900) + n * 45);
      const longest = Math.max(...durations);
      // All dice stay animated a little longer than the throw: WebKit blinks when one stops before the others.
      // No fill: 'forwards' here, Chrome then sticks to old faces.
      const total = longest + 150;
      const css = !isReal();
      if (!css && !still) view.roll(rolled, values, durations);
      const sound = rattle(.7 + rolled.length * .06, still ? 0 : Math.min(...durations) * .46); // one recording for all of them
      rolled.forEach((i, n) => {
        const { el, cube } = dice[i];
        const [x, y] = target(values[i]);
        const duration = durations[n];
        const stretch = (frame) => ({ ...frame, offset: Math.min(1, frame.offset * duration / total) });
        const land = duration * .46;
        if (!sound) clack(random(.16, .3), still ? n * 45 : land);
        if (still) return;
        if (!sound && n % 2 === 0) clack(.06, duration * .74, 1.1);
        if (!css) return;
        const spin = () => (Math.random() < .5 ? -1 : 1) * 360;
        cube.animate([
          { transform: flat([x + 2 * spin(), y + 2 * spin()], random(-160, 160)), offset: 0, easing: 'cubic-bezier(.2, .55, .35, 1)' },
          { transform: flat([x, y], random(-16, 16)), offset: .84, easing: 'ease-out' },
          { transform: flat([x, y]), offset: 1 },
          { transform: flat([x, y]), offset: total / duration },
        ].map(stretch), { duration: total });
        const side = random(-46, 46);
        const at = (px, py, scale, offset, easing) => ({ transform: `translate(${px}px, ${py}px) scale(${scale})`, offset, easing });
        el.animate([
          at(...from[n], 1, 0, 'cubic-bezier(.3, .3, .5, 1)'), at(side * .8, -74, 1.18, .24, 'ease-in'), at(side * .45, 9, 1, .46, 'ease-out'),
          at(side * .2, -19, 1.05, .6, 'ease-in'), at(side * .08, 4, 1, .74, 'ease-out'), at(0, -4, 1, .84, 'ease-in'), at(0, 0, 1, 1), at(0, 0, 1, total / duration),
        ].map(stretch), { duration: total });
      });
      if (mine) buzz(still ? 15 : [0, 330, 18, 60, 14, 110, 10].slice(1));
      return still ? 0 : longest;
    },
    settle() { for (const { el, cube } of dice) { finish(el); finish(cube); } view?.settle(); },
    /** While the roll button is held down. Starts and ends each round at rest, so nothing jumps. */
    shake(indexes) {
      this.stopShaking();
      if (calm()) return;
      if (isReal()) view.shake(indexes);
      const running = isReal() ? [] : indexes.flatMap((i) => {
        const { el, cube } = dice[i];
        const [x, y] = dice[i].at;
        const move = (a, b) => `translate(${a}px, ${b}px)`;
        const options = { iterations: Infinity, easing: 'linear' };
        return [
          el.animate([move(0, 0), move(random(-9, -5), random(-12, -6)), move(random(4, 9), random(2, 7)), move(random(-6, -2), random(3, 8)), move(random(5, 9), random(-12, -6)), move(0, 0)]
            .map((transform) => ({ transform, easing: 'ease-in-out' })), { ...options, duration: random(520, 640) }),
          cube.animate([[0, 0], [random(50, 110), random(60, 130)], [random(-60, 0), random(150, 220)], [0, 360]]
            .map(([a, b]) => ({ transform: flat([x + a, y + b]), easing: 'ease-in-out' })), { ...options, duration: random(700, 900) }),
        ];
      });
      let beats = 0;
      const quiet = shakeCup();
      const beat = setInterval(() => { if (!quiet) clack(random(.04, .11), random(0, 70), random(1.3, 1.7)); if (++beats % 3 === 0) buzz(6); }, 125);
      shaking = { indexes, stop() { quiet?.(); clearInterval(beat); clearTimeout(this.timer); for (const a of running) a.cancel(); } };
    },
    /** The button was let go: keep shaking until the result is here, but not forever. */
    letGo() { if (shaking) shaking.timer = setTimeout(() => this.stopShaking(), 2500); },
    /** Without a throw the dice glide back to their place. */
    stopShaking() {
      if (!shaking) return;
      if (isReal()) { shaking.stop(); shaking = null; view.calmDown(); return; }
      const poses = shaking.indexes.flatMap((i) => [dice[i].el, dice[i].cube]).map((node) => [node, getComputedStyle(node).transform]);
      shaking.stop();
      shaking = null;
      for (const [node, transform] of poses) node.animate([{ transform }, {}], { duration: 160, easing: 'ease-out' });
    },
  };
}

let lastDeco = null;
/** Two white dice between the bonus dice, for the lid of the box on the start page. */
export function createDeco(bonusDice) {
  const white = createDice(true);
  const el = h('div.deco', { 'aria-hidden': 'true' });
  const css = [5, 3].map((value, i) => {
    white.show(i, { value, held: false, enabled: false, label: '', onclick: null });
    const die = white.el(i);
    die.firstChild.style.transform = `rotateX(${[-22, -30][i]}deg) rotateY(${[-28, 24][i]}deg) ${die.firstChild.style.transform}`;
    return die;
  });
  const bonus = Object.entries(bonusDice).map(([name, faces]) => { const c = createCube(name, faces); c.show('waiting'); return h('div', { class: `die-${name}` }, c.stage); });
  el.append(bonus[0], css[0], bonus[1], css[1], bonus[2]);
  whenReal((m) => requestAnimationFrame(() => {
    const width = el.clientWidth, height = 112;
    if (!width) return;
    const step = Math.min(78, width / 5.5), [yellow, red, blue] = Object.entries(bonusDice);
    lastDeco?.forget();
    lastDeco = m.still([
      { x: -2 * step, y: 4, bonus: yellow, yaw: .5 }, { x: -step, y: -6, value: 5, yaw: -.35, scale: .86 }, { x: 0, y: 6, bonus: red, yaw: -.45 },
      { x: step, y: -4, value: 3, yaw: .4, scale: .86 }, { x: 2 * step, y: 3, bonus: blue, yaw: .35 },
    ], { width, height, unit: step * .68, ratio: Math.max(2, devicePixelRatio) });
    el.classList.add('real');
    el.replaceChildren(lastDeco);
  }));
  return el;
}
