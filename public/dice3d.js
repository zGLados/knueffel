// The real dice: round bodies with pressed-in pips, light and shadow (three.js). dice.js loads this file after the page
// is there and keeps its flat CSS dice where WebGL is missing. One renderer draws for every canvas on the page.
import {
  CanvasTexture, CircleGeometry, DirectionalLight, Matrix4, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, NeutralToneMapping, PCFShadowMap,
  PMREMGenerator, PerspectiveCamera, PlaneGeometry, Quaternion, RoomEnvironment, RoundedBoxGeometry, SRGBColorSpace, Scene, ShadowMaterial, Vector3, WebGLRenderer,
} from '/vendor/three.js';
import { bonusSvg } from '/dom.js';
import { drawnDie } from '/shared/rules.js';

// Throws without WebGL, also when only the processor would draw: the CSS dice are smoother then. Tests and tools set the key.
const gpu = new WebGLRenderer({ antialias: true, alpha: true, failIfMajorPerformanceCaveat: !localStorage.getItem('knueffel:3d') });
gpu.shadowMap.enabled = true;
gpu.shadowMap.type = PCFShadowMap;
gpu.toneMapping = NeutralToneMapping;
const makeLight = () => new PMREMGenerator(gpu).fromScene(new RoomEnvironment(), .04).texture;
let light = makeLight();
/** Phones take the graphics away from pages in the background, and give them back later. */
export function onLost(lost, back) {
  gpu.domElement.addEventListener('webglcontextlost', lost);
  gpu.domElement.addEventListener('webglcontextrestored', () => { light = makeLight(); for (const view of views) view.scene.environment = light; back(); });
}

const random = (from, to) => from + Math.random() * (to - from);
const arc = (x) => (x <= 0 || x >= 1 ? 0 : 4 * x * (1 - x));
const RAD = Math.PI / 180;

// --- bodies and faces ---------------------------------------------------------------------------
// Right, top and outward direction of the picture on every side, in the order of the materials: +x -x +y -y +z -z.
const SIDES = [[[0, 0, -1], [0, 1, 0], [1, 0, 0]], [[0, 0, 1], [0, 1, 0], [-1, 0, 0]], [[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[1, 0, 0], [0, 0, 1], [0, -1, 0]], [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 1, 0], [0, 0, -1]]].map((side) => side.map((v) => new Vector3(...v)));
const body = new RoundedBoxGeometry(1, 1, 1, 6, .15);
{ // one undistorted picture per side
  const at = body.attributes.position, uv = body.attributes.uv, p = new Vector3();
  for (const { start, count, materialIndex } of body.groups) for (let i = start; i < start + count; i++) { p.fromBufferAttribute(at, i); uv.setXY(i, p.dot(SIDES[materialIndex][0]) + .5, p.dot(SIDES[materialIndex][1]) + .5); }
}
const UPRIGHT = SIDES.map(([right, top, out]) => new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(right, out, top.clone().negate())).invert());
const Y = new Vector3(0, 1, 0);
const pose = (side, yaw) => new Quaternion().setFromAxisAngle(Y, yaw).multiply(UPRIGHT[side]);
const sideOnTop = (q) => { const heights = SIDES.map(([, , out]) => out.clone().applyQuaternion(q).y); return heights.indexOf(Math.max(...heights)); };

const VALUES = [3, 4, 2, 5, 1, 6]; // opposite sides add up to seven
const PIPS = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]] };
const N = 256;
const paper = (fill) => { const c = Object.assign(document.createElement('canvas'), { width: N, height: N }), g = c.getContext('2d'); g.fillStyle = fill; g.fillRect(0, 0, N, N); return [c, g]; };
const textureOf = (c, colour) => { const t = new CanvasTexture(c); if (colour) t.colorSpace = SRGBColorSpace; t.anisotropy = 8; return t; };

const views = new Set(); // every canvas that has to be drawn again when a picture has arrived
const pictures = new Map(), loading = [];
function picture(src, use) {
  if (!pictures.has(src)) { const image = new Image(); image.src = src; pictures.set(src, image.decode().then(() => image)); loading.push(pictures.get(src).catch(() => {})); }
  pictures.get(src).then((image) => { use(image); for (const view of views) view.soon(); }, () => {});
}
/** Resolves when all pictures on the dice are there, for tools/pictures.mjs. */
export const loaded = async () => { await Promise.all(loading); await new Promise((r) => setTimeout(r)); };

const wood = (src) => (g, done) => { const x = random(0, 600), y = random(0, 600); picture(src, (image) => { g.drawImage(image, x, y, 420, 420, 0, 0, N, N); done(); }); };
function marble(g) {
  for (let i = 0; i < 9; i++) {
    let x = random(0, N), y = -10;
    g.strokeStyle = `rgba(62, 72, 82, ${random(.25, .7)})`;
    g.lineWidth = random(1, 5);
    g.beginPath();
    g.moveTo(x, y);
    while (y < N + 10) { x += random(-16, 30); y += random(12, 32); g.lineTo(x, y); }
    g.stroke();
  }
}
const LOOKS = {
  classic: { fill: '#fdfcf7', ink: '#17211d' },
  black: { fill: '#1b1d20', ink: '#f6f1e2' },
  walnut: { fill: '#6b4a35', ink: '#f6ead2', draw: wood('/img/walnut.webp'), roughness: .55, clearcoat: .25, color: '#b08c78' },
  oak: { fill: '#c89f6c', ink: '#2b1a0e', draw: wood('/img/oak.webp'), roughness: .55, clearcoat: .25 },
  marble: { fill: '#f1efea', ink: '#22282c', draw: marble, roughness: .16, clearcoat: 1 },
  casino: { fill: '#b3121f', ink: '#fff', roughness: .1, clearcoat: 1, envMapIntensity: 1.1 },
  gold: { fill: '#e0a92e', ink: '#3a2405', roughness: .24, metalness: 1, clearcoat: .3, envMapIntensity: 1.5 },
  extra: { fill: '#ffc629', ink: '#17211d' },
};
const BONUS = { yellow: '#ffc629', red: '#ff7b5c', blue: '#6cb4ff' };

function pips(value, ink) {
  const [map, g] = paper('#0000'), [bump, k] = paper('#fff');
  for (const [x, y] of PIPS[value]) {
    const cx = N * (.5 + x * .25), cy = N * (.5 + y * .25), r = N * (value === 1 ? .115 : .092);
    g.fillStyle = ink;
    g.beginPath(); g.arc(cx, cy, r, 0, 7); g.fill();
    const hollow = k.createRadialGradient(cx, cy, 0, cx, cy, r * 1.08);
    hollow.addColorStop(0, '#000'); hollow.addColorStop(.7, '#333'); hollow.addColorStop(1, '#fff');
    k.fillStyle = hollow;
    k.beginPath(); k.arc(cx, cy, r * 1.08, 0, 7); k.fill();
  }
  return [map, bump];
}
const sets = new Map();
const cached = (key, make) => { if (!sets.has(key)) sets.set(key, make()); return sets.get(key); };
const material = (options) => new MeshPhysicalMaterial({ roughness: .28, clearcoat: .7, clearcoatRoughness: .22, envMapIntensity: .75, ...options });
const numbers = (look) => cached(look, () => VALUES.map((value) => {
  const { fill, ink, draw, ...finish } = LOOKS[look] ?? LOOKS.classic;
  const [dots, bump] = pips(value, ink), [c, g] = paper(fill), map = textureOf(c, true);
  const done = () => { g.drawImage(dots, 0, 0); map.needsUpdate = true; };
  draw?.(g, done);
  done();
  return material({ map, bumpMap: textureOf(bump), bumpScale: 3.2, ...finish });
}));
/** Dice that were not thrown yet are see-through. */
const faint = (look) => cached(`${look} faint`, () => numbers(look).map((m) => { const copy = m.clone(); copy.transparent = true; copy.opacity = .38; return copy; }));
const symbols = (die, faces) => cached(`bonus ${die}`, () => faces.map((id) => {
  const [c, g] = paper(BONUS[die === 'draw' ? drawnDie(id.at(-1)) : die]), map = textureOf(c, true);
  const svg = bonusSvg(id).replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" ').replaceAll('currentColor', '#14251f');
  picture(`data:image/svg+xml,${encodeURIComponent(svg)}`, (image) => { g.drawImage(image, N * .19, N * .19, N * .62, N * .62); map.needsUpdate = true; });
  return material({ map });
}));

// --- a canvas that looks at the table -----------------------------------------------------------
class View {
  constructor({ tilt = 64, shadow = .42 } = {}) {
    this.canvas = Object.assign(document.createElement('canvas'), { className: 'canvas3d' });
    this.canvas.setAttribute('aria-hidden', 'true');
    this.paint = this.canvas.getContext('2d');
    this.tilt = tilt * RAD;
    this.scene = new Scene();
    this.scene.environment = light;
    this.scene.environmentIntensity = .62;
    this.camera = new PerspectiveCamera(22, 1, .1, 200);
    this.sun = new DirectionalLight('#fff4e0', 2.1);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    this.sun.shadow.radius = 5;
    const floor = new Mesh(new PlaneGeometry(200, 200), new ShadowMaterial({ opacity: shadow }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(this.sun, this.sun.target, floor);
    this.frame = 0;
    views.add(this);
  }

  die(materials) {
    const mesh = new Mesh(body, materials);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.position.y = .5;
    this.scene.add(mesh);
    return mesh;
  }

  /** width and height of the canvas and the edge of a die, all in CSS pixels */
  size(width, height, unit, ratio = 2) { // always two pixels per CSS pixel: sharp edges also on simple screens
    if (!width || !height) return false;
    Object.assign(this, { width, height, unit, ratio });
    const c = this.canvas, w = Math.round(width * ratio), tall = Math.round(height * ratio);
    if (c.width !== w || c.height !== tall) { c.width = w; c.height = tall; }
    const away = height / unit / 2 / Math.tan(11 * RAD);
    this.camera.aspect = width / height;
    this.camera.position.set(0, .5 + Math.sin(this.tilt) * away, Math.cos(this.tilt) * away);
    this.camera.lookAt(0, .5, 0);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
    this.sun.position.set(-3, 8, 2.5);
    const x = width / unit / 2 + 2, y = height / unit / 2 + 2, s = this.sun.shadow.camera;
    Object.assign(s, { left: -x, right: x, top: y, bottom: -y, near: .1, far: 30 });
    s.updateProjectionMatrix();
    return true;
  }

  /** The place on the table that is seen at this pixel. */
  spot(px, py) {
    const ray = new Vector3((px / this.width) * 2 - 1, 1 - (py / this.height) * 2, .5).unproject(this.camera).sub(this.camera.position);
    return this.camera.position.clone().addScaledVector(ray, (.5 - this.camera.position.y) / ray.y);
  }

  draw() {
    if (!this.width) return;
    const now = gpu.domElement, c = this.canvas;
    if (now.width !== c.width || now.height !== c.height) { gpu.setPixelRatio(1); gpu.setSize(c.width, c.height, false); }
    gpu.render(this.scene, this.camera);
    this.paint.clearRect(0, 0, c.width, c.height);
    this.paint.drawImage(now, 0, 0);
  }

  soon() { if (!this.frame && !this.step) this.frame = requestAnimationFrame(() => { this.frame = 0; if (!this.step) this.draw(); }); }

  /** Calls step(now) for every picture until it returns false. */
  play(step) {
    this.step = step;
    cancelAnimationFrame(this.frame);
    const next = (now) => { if (this.step !== step) return; const more = step(now); if (!more) this.step = null; this.draw(); this.frame = more ? requestAnimationFrame(next) : 0; };
    this.frame = requestAnimationFrame(next);
  }
  halt() { this.step = null; cancelAnimationFrame(this.frame); this.frame = 0; }
}
const tumble = new Quaternion();
/** Turns the mesh by what is left of its spin; a die on its edge needs more room below. */
function spin(mesh, goal, axis, left) { mesh.quaternion.copy(tumble.setFromAxisAngle(axis, left)).multiply(goal); return Math.min(1, Math.abs(left) / .6) * .25; }
const anyAxis = () => new Vector3(random(.5, 1) * (Math.random() < .5 ? -1 : 1), random(-.5, .5), random(.5, 1) * (Math.random() < .5 ? -1 : 1)).normalize();

// --- the five or six dice of a turn -------------------------------------------------------------
export function diceView(buttons) {
  const view = new View();
  const padShape = new CircleGeometry(.74, 48), padColour = new MeshBasicMaterial({ color: '#ffc629', toneMapped: false });
  const dice = buttons.map((button, i) => {
    const mesh = view.die(numbers('classic')), pad = new Mesh(padShape, padColour);
    pad.rotation.x = -Math.PI / 2;
    pad.position.y = .004;
    view.scene.add(pad);
    return { button, mesh, pad, place: new Vector3(), yaw: random(-.2, .2), side: i, idleYaw: .5 + i * .37 };
  });
  let look = 'classic', states = [];
  const goal = (die, state) => pose(state?.value ? VALUES.indexOf(state.value) : die.side, state?.value ? die.yaw : die.idleYaw);

  function rest() {
    view.halt();
    dice.forEach((die, i) => { die.mesh.position.copy(die.place); die.mesh.quaternion.copy(goal(die, states[i])); });
    view.canvas.dataset.faces = dice.filter((d) => d.mesh.visible).map((d) => VALUES[sideOnTop(d.mesh.quaternion)]).join(' '); // what can really be seen, for the tests
    view.draw();
  }
  return {
    canvas: view.canvas,
    setLook(name) { look = name; },
    /** After every redraw of the page: puts the dice where their buttons are. */
    layout(next) {
      states = next;
      const box = view.canvas.getBoundingClientRect();
      if (!view.canvas.isConnected || !view.size(view.canvas.clientWidth, view.canvas.clientHeight, dice[0].button.offsetWidth * .8)) { view.halt(); return; }
      dice.forEach((die, i) => {
        const { button, mesh, pad } = die, state = states[i], r = button.getBoundingClientRect();
        mesh.visible = button.isConnected;
        pad.visible = mesh.visible && Boolean(state?.held);
        if (!mesh.visible) return;
        die.place.copy(view.spot(r.left + r.width / 2 - box.left, r.top + r.height / 2 - box.top));
        pad.position.x = die.place.x;
        pad.position.z = die.place.z;
        const kind = i === 5 ? 'extra' : look;
        mesh.material = state?.value ? numbers(kind) : faint(kind);
        mesh.castShadow = Boolean(state?.value);
      });
      if (!view.step) rest();
    },
    roll(rolled, values, durations) {
      const start = performance.now();
      const plans = rolled.map((i, n) => {
        const die = dice[i];
        die.yaw = random(-.3, .3);
        return { die, goal: goal(die, { value: values[i] }), from: die.mesh.position.clone(), turned: die.mesh.quaternion.clone(), axis: anyAxis(), turns: random(9, 14), side: random(-1.1, 1.1), ms: durations[n] };
      });
      for (const i of rolled) { dice[i].mesh.material = numbers(i === 5 ? 'extra' : look); dice[i].mesh.castShadow = true; }
      view.play((now) => {
        let busy = false;
        for (const { die, goal: end, from, turned, axis, turns, side, ms } of plans) {
          const t = Math.min(1, Math.max(0, (now - start) / ms)), go = 1 - (1 - t) ** 2, { mesh, place } = die;
          busy ||= t < 1;
          const edge = spin(mesh, end, axis, turns * (1 - t) ** 2.2);
          if (t < .1) mesh.quaternion.slerp(turned, 1 - t / .1);
          mesh.position.lerpVectors(from, place, go);
          mesh.position.x += side * arc(t) * (1 - t);
          mesh.position.z -= .7 * arc(t / .46);
          mesh.position.y = .5 + edge + 1.5 * arc(t / .46) + .5 * arc((t - .46) / .28) + .13 * arc((t - .74) / .16);
        }
        return busy;
      });
    },
    shake(indexes) {
      const start = performance.now(), all = indexes.map((i) => ({ die: dice[i], from: dice[i].mesh.quaternion.clone(), axis: anyAxis(), speed: random(6, 9), beat: random(11, 15), wide: random(.14, .24) }));
      view.play((now) => {
        const s = (now - start) / 1000;
        for (const { die: { mesh, place }, from, axis, speed, beat, wide } of all) {
          const edge = spin(mesh, from, axis, s * speed);
          mesh.position.set(place.x + wide * Math.sin(s * beat), .5 + edge + .5 * Math.abs(Math.sin(s * beat * .7)), place.z + wide * Math.sin(s * beat * 1.3));
        }
        return true;
      });
    },
    /** Glides back without a throw. */
    calmDown() {
      const start = performance.now(), from = dice.map(({ mesh }) => [mesh.position.clone(), mesh.quaternion.clone()]);
      view.play((now) => {
        const t = Math.min(1, Math.max(0, (now - start) / 180));
        dice.forEach((die, i) => { die.mesh.position.lerpVectors(from[i][0], die.place, t); die.mesh.quaternion.slerpQuaternions(from[i][1], goal(die, states[i]), t); });
        return t < 1;
      });
    },
    settle: rest,
  };
}

// --- the big bonus die --------------------------------------------------------------------------
export function bonusView(name, faces) {
  const view = new View({ tilt: 56 }), die = view.die(symbols(name, faces));
  let state = 'waiting', yaw = .7, timer = null, home = new Vector3();
  const goal = () => pose(Math.max(0, faces.indexOf(state)), yaw);
  function rest() {
    view.halt();
    die.position.copy(home);
    die.quaternion.copy(goal());
    view.canvas.dataset.face = faces[sideOnTop(die.quaternion)];
    view.draw();
  }
  const beckon = () => { // a little jump now and then: throw me
    clearTimeout(timer);
    if (state !== 'ready') return;
    timer = setTimeout(() => {
      if (state !== 'ready' || !view.canvas.isConnected || view.step) return beckon();
      const start = performance.now(), from = goal(), axis = new Vector3(.2, .3, -1).normalize();
      view.play((now) => { const t = Math.min(1, Math.max(0, (now - start) / 620)); die.position.y = .5 + .34 * arc(t / .6) + .07 * arc((t - .6) / .4); spin(die, from, axis, .22 * Math.sin(t * Math.PI * 3) * (1 - t)); return t < 1; });
      beckon();
    }, 2200);
  };
  return {
    canvas: view.canvas,
    show(next) { if (next === state) return; state = next; yaw = faces.includes(state) ? -.28 : .7; },
    layout(edge, calm) {
      if (!view.canvas.isConnected || !view.size(view.canvas.clientWidth, view.canvas.clientHeight, edge)) { view.halt(); return; }
      home = view.spot(view.width / 2, view.height / 2);
      if (!view.step) rest();
      if (!calm) beckon();
    },
    drag(x, y) { view.halt(); die.position.copy(view.spot(view.width / 2 + x, view.height / 2 + y)); die.position.y = .9; die.quaternion.copy(goal()).premultiply(tumble.setFromAxisAngle(new Vector3(0, 0, 1), -x / 300)); view.draw(); },
    letGo: () => rest(),
    /** from: where the hand let go, in pixels from the middle */
    roll(face, from, duration) {
      state = face;
      yaw = -.28;
      clearTimeout(timer);
      const start = performance.now(), end = goal(), axis = anyAxis(), side = from[0] > 0 ? -1 : 1, hand = view.spot(view.width / 2 + from[0], view.height / 2 + from[1]), turned = die.quaternion.clone();
      view.play((now) => {
        const t = Math.min(1, Math.max(0, (now - start) / duration));
        const edge = spin(die, end, axis, 17 * (1 - t) ** 2.3);
        if (t < .06) die.quaternion.slerp(turned, 1 - t / .06);
        die.position.lerpVectors(hand, home, Math.min(1, t / .36));
        die.position.x += side * 1.15 * arc(t ** .8) * (1 - t * .5);
        die.position.y = .5 + edge + 1.15 * arc(t / .36) + .42 * arc((t - .36) / .27) + .13 * arc((t - .63) / .2);
        return t < 1;
      });
    },
    settle: rest,
  };
}

/** Dice that only lie there. dice: [{ x, y (pixels from the middle), value or bonus, look, yaw, scale }] */
export function still(dice, { width, height, unit, tilt = 52, shadow, ratio }) {
  const view = new View({ tilt, shadow });
  view.size(width, height, unit, ratio);
  for (const { x, y = 0, value, bonus, face = 0, look = 'classic', yaw = 0, scale = 1 } of dice) {
    const mesh = view.die(bonus ? symbols(...bonus) : numbers(look));
    mesh.scale.setScalar(scale);
    mesh.position.copy(view.spot(width / 2 + x, height / 2 + y));
    mesh.position.y = scale / 2;
    mesh.quaternion.copy(pose(bonus ? face : VALUES.indexOf(value), yaw));
  }
  view.draw();
  return Object.assign(view.canvas, { redraw: () => view.draw(), forget: () => views.delete(view) });
}
