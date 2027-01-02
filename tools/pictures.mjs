// Renews the pictures in docs/images and the icons from the real page. Run after changes to the look:
//   PUPPETEER=/path/to/puppeteer-core/index.js node tools/pictures.mjs      (needs Chrome and ffmpeg)
// With the word "game" behind it only the pictures of the lobby and the game, without the film, the banner and the icons.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from '../server/index.js';

const { default: puppeteer } = await import(process.env.PUPPETEER ?? 'puppeteer-core');
const root = fileURLToPath(new URL('..', import.meta.url));
const out = join(root, 'docs/images');
const server = startServer({ port: 3430, host: '127.0.0.1', log: () => {}, showMs: 3200 });
const url = 'http://127.0.0.1:3430';
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--mute-audio', '--enable-unsafe-swiftshader', '--lang=en-US'] });
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function open(width, height, mobile = false) {
  const page = await (await browser.createBrowserContext()).newPage();
  await page.evaluateOnNewDocument(() => localStorage.setItem('knueffel:3d', 'on')); // also without a graphics card
  page.setDefaultTimeout(8000);
  await page.setViewport({ width, height, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: mobile ? 2 : 1 });
  return page;
}
async function sit(page, name, link = url) {
  await page.goto(link);
  await page.waitForSelector('#name');
  await page.type('#name', name);
  await page.click('form .btn');
  await page.waitForSelector('.big-code');
}
const press = (page, key) => page.$eval(`[data-key="${key}"]`, (button) => button.click());
const pick = (page) => page.evaluate(() => (document.querySelector('.pick.best') ?? document.querySelector('.pick')).click());
// Lets the table play real turns until `check` is true, then shows the result to everybody.
async function playUntil(room, pages, check) {
  while (!check(room)) {
    if (room.phase === 'end') throw new Error('no fitting moment in this game, run it again');
    room.autoplay();
  }
  table.readyAt = 0; // no waiting for the bonus die
  for (const page of pages) { await page.reload(); await page.waitForSelector('.sheet'); }
}
const mine = (room, name) => room.thrown && room.current?.name === name && !room.dice.length;

// --- a game with three players ------------------------------------------------------------------
const anna = await open(1180, 720), ben = await open(390, 844, true), cleo = await open(390, 844, true);
await sit(anna, 'Anna');
const link = `${url}/s/${[...server.rooms.keys()][0]}`; // the page hides the code
await sit(ben, 'Ben', link);
await sit(cleo, 'Cleo', link);
await anna.waitForFunction(() => document.querySelectorAll('.seats li:not(.free)').length === 3);
const [table] = server.rooms.values(), { room } = table;
for (const p of room.players) p.wins = { Anna: 1, Ben: 2 }[p.name]; // as after three games; the next message shows it
for (const [page, look] of [[anna, 'casino'], [ben, 'walnut'], [cleo, 'gold']]) await press(page, `look-${look}`);
await wait(400);
const says = (name, text) => { const { id, pen } = room.players.find((p) => p.name === name); table.chat.push({ id, name, pen, text }); };
says('Ben', 'The mixed die today?');
says('Cleo', 'Ja, der ist am lustigsten');
await anna.setViewport({ width: 1180, height: 700 });
await anna.reload();
await anna.waitForSelector('[data-key=bot-pro]');
await press(anna, 'bot-pro'); // only for this picture
await anna.waitForSelector('.seats .robot');
await wait(300);
await anna.screenshot({ path: join(out, 'lobby.png') });
room.leave(room.players.find((p) => p.bot).id);
await anna.setViewport({ width: 1180, height: 720 });
room.auto = false; // the picture of the throw needs a moment
room.mode = 'yellow';
await anna.evaluate(() => document.querySelector('[data-key=start]').click());
await anna.waitForSelector('.sheet');

await playUntil(room, [anna, ben, cleo], (r) => r.round === 5 && !r.thrown);
const thrower = { Anna: anna, Ben: ben, Cleo: cleo }[room.current.name];
await press(thrower, 'roll');
await ben.waitForSelector('.verdict.pop');
await wait(500);
await ben.screenshot({ path: join(out, 'phone-bonus.png') });

do { // a picture with points, not with a crossed-out field
  if (room.dice.length) room.autoplay();
  await playUntil(room, [anna, ben, cleo], (r) => r.round >= 7 && mine(r, 'Ben'));
  await press(ben, 'roll');
  await ben.waitForSelector('.pick');
} while (!(await ben.$('.pick.best')));
await pick(ben);
await ben.screenshot({ path: join(out, 'phone.png') });

do { // a picture with points, not with a crossed-out field
  if (room.dice.length) room.autoplay();
  await playUntil(room, [anna, ben, cleo], (r) => r.round >= 8 && r.bonus !== 'nudge' && mine(r, 'Anna'));
  await press(anna, 'roll');
  await anna.waitForSelector('.pick');
} while (!(await anna.$('.pick.best')));
table.deadline = Date.now() + 20_500; // the seam of the tray shows the time
for (const [name, text] of [['Ben', 'Merkt ihr das?'], ['Cleo', 'Nope.'], ['Anna', 'My turn, watch this!']]) says(name, text);
await anna.reload();
await anna.waitForSelector('.pick');
await wait(400);
await anna.$$eval('.die', (dice) => { dice[0].click(); });
await pick(anna);
await anna.screenshot({ path: join(out, 'game.png') });

// --- the look back ------------------------------------------------------------------------------
while (room.phase === 'play') room.autoplay();
await anna.reload();
await anna.waitForSelector('[data-key=recap]');
await anna.setViewport({ width: 1180, height: 960 });
await press(anna, 'stats');
await wait(300);
await anna.evaluate(() => document.activeElement.blur());
await (await anna.$('#dialog')).screenshot({ path: join(out, 'statistics.png') });
await press(anna, 'stats-close');
await press(anna, 'recap');
await anna.waitForSelector('canvas.recap');
writeFileSync(join(out, 'recap.webp'), Buffer.from((await anna.$eval('canvas.recap', (c) => c.toDataURL('image/webp', .9))).split(',')[1], 'base64'));

if (process.argv[2] === 'game') { await browser.close(); await server.close(); process.exit(); }

// --- the throw as an animation ------------------------------------------------------------------
const solo = await open(460, 560);
// Without a graphics card the page cannot draw 50 pictures a second. So it plays in slow motion, and the film runs at normal speed.
const SLOW = 5;
await solo.evaluateOnNewDocument((slow) => {
  const now = performance.now.bind(performance), today = Date.now, later = setTimeout, every = setInterval, frame = requestAnimationFrame, began = today();
  performance.now = () => now() / slow;
  Date.now = () => began + (today() - began) / slow;
  window.setTimeout = (f, ms = 0, ...rest) => later(f, ms * slow, ...rest);
  window.setInterval = (f, ms, ...rest) => every(f, ms * slow, ...rest);
  window.requestAnimationFrame = (f) => frame(() => f(performance.now()));
}, SLOW);
await sit(solo, 'Anna');
Object.assign([...server.rooms.values()].at(-1).room, { auto: false, mode: 'yellow' });
await solo.evaluate(() => document.querySelector('[data-key=start]').click());
await solo.waitForSelector('.stage.ready');
const soloRoom = [...server.rooms.values()].at(-1).room;
soloRoom.plan[0] = 'six'; // the bonus that is easiest to see
const frames = mkdtempSync(join(tmpdir(), 'knueffel-frames-'));
const film = await solo.createCDPSession();
await film.send('Animation.enable');
await film.send('Animation.setPlaybackRate', { playbackRate: 1 / SLOW });
const times = [];
film.on('Page.screencastFrame', ({ data, sessionId, metadata }) => {
  const name = join(frames, `${String(times.length).padStart(4, '0')}.png`);
  writeFileSync(name, Buffer.from(data, 'base64'));
  times.push([name, metadata.timestamp / SLOW]);
  film.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
});
await solo.waitForFunction(() => document.documentElement.classList.contains('gl') && document.querySelector('.stage canvas'), { timeout: 30_000 }); // the film begins with the die
await wait(4000);
await film.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 });
const centre = (selector) => solo.$eval(selector, (el) => { const r = el.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
await wait(300 * SLOW);
const [x, y] = await centre('.cube-body');
await solo.mouse.move(x, y);
await solo.mouse.down();
await solo.mouse.move(x + 90, y + 20, { steps: 8 * SLOW });
await solo.mouse.up();
await solo.waitForSelector('.verdict.pop', { timeout: 30_000 });
await solo.waitForSelector('[data-key=roll]:not(:disabled)', { timeout: 30_000 });
await wait(500 * SLOW);
await solo.mouse.move(...await centre('[data-key=roll]'));
await solo.mouse.down();
await wait(800 * SLOW);
await solo.mouse.up();
await solo.waitForSelector('.pick', { timeout: 30_000 });
await wait(1500 * SLOW);
await film.send('Page.stopScreencast');
const FPS = 50; // a GIF cannot do more
const length = times.at(-1)[1] - times[0][1] + .5;
let shown = 0;
for (let i = 0; i < length * FPS; i++) { // for each moment the last picture drawn before it
  while (shown + 1 < times.length && times[shown + 1][1] - times[0][1] <= i / FPS) shown++;
  symlinkSync(times[shown][0], join(frames, `film-${String(i).padStart(4, '0')}.png`));
}
execFileSync('ffmpeg', ['-v', 'error', '-y', '-framerate', String(FPS), '-i', join(frames, 'film-%04d.png'),
  '-vf', "crop=iw:min(ih\\,410):0:ih-min(ih\\,410),split[a][b];[a]palettegen=max_colors=96[p];[b][p]paletteuse=dither=none:diff_mode=rectangle", join(out, 'throw.gif')]);

// --- banner, preview for shared links and icons -------------------------------------------------
const art = await open(1280, 400);
await art.goto(url);
await art.waitForSelector('#name');
for (const [width, height, path] of [[1280, 400, join(out, 'banner.png')], [1200, 630, join(root, 'public/og.png')]]) {
  await art.setViewport({ width, height });
  await art.evaluate(async () => {
    const { still, loaded } = await import('/dice3d.js');
    const { DICE } = await import('/shared/rules.js');
    const row = still([
      { x: -250, y: 6, value: 3, yaw: -.4 }, { x: -125, y: -8, value: 6, yaw: .35 }, { x: 0, y: 4, bonus: ['yellow', DICE.yellow], yaw: -.45 },
      { x: 125, y: -10, value: 1, yaw: .5 }, { x: 250, y: 6, value: 5, yaw: -.3 },
    ], { width: 700, height: 170, unit: 82, ratio: 2 });
    await loaded();
    row.redraw();
    row.style.cssText = 'position:static;display:block;width:700px;height:170px;margin:0 auto';
    const logo = Object.assign(new Image(), { src: '/logo.svg' });
    await logo.decode();
    logo.style.cssText = 'width:620px;height:auto;display:block;margin:0 auto 14px';
    document.body.replaceChildren(logo, row);
    document.body.style.cssText = 'display:grid;align-content:center;height:100vh;background:#0d4536';
  });
  await art.screenshot({ path });
}
for (const size of [180, 512]) {
  await art.setViewport({ width: size, height: size });
  await art.goto(`${url}/icon.svg`);
  await art.screenshot({ path: join(root, `public/icon-${size}.png`) });
}
await art.setViewport({ width: 32, height: 32 });
await art.goto(`${url}/favicon.svg`);
const png = Buffer.from(await art.screenshot({ omitBackground: true }));
const head = Buffer.alloc(22); // an .ico file with one PNG inside
head.writeUInt16LE(1, 2); head.writeUInt16LE(1, 4); head.writeUInt8(32, 6); head.writeUInt8(32, 7);
head.writeUInt16LE(1, 10); head.writeUInt16LE(32, 12); head.writeUInt32LE(png.length, 14); head.writeUInt32LE(22, 18);
writeFileSync(join(root, 'public/favicon.ico'), Buffer.concat([head, png]));
await art.goto(url);
const faces = await art.evaluate(async () => { // every side of the bonus dice, for the tables in the README
  const { still, loaded } = await import('/dice3d.js');
  const { DICE, MIX } = await import('/shared/rules.js');
  const all = Object.entries(DICE).flatMap(([die, ids]) => ids.map((id, face) => [`${die === 'yellow' ? '' : `${die}-`}${id}`,
    still([{ x: -1, y: 0, bonus: [die, ids], face, yaw: -.22 }], { width: 60, height: 60, unit: 38, tilt: 66, shadow: .3, ratio: 3 })]));
  all.push(['mix', still([{ x: -4, y: 2, bonus: ['mix', MIX], face: MIX.indexOf('small'), yaw: -.28 }], { width: 180, height: 170, unit: 92, tilt: 66, shadow: .3, ratio: 2 })]);
  await loaded();
  return all.map(([name, canvas]) => { canvas.redraw(); return [name, canvas.toDataURL('image/webp', .9).split(',')[1]]; });
});
const row = await art.evaluate(async () => { // the dice on the start page: a picture, so that they are there at once
  const { still, loaded } = await import('/dice3d.js');
  const { DICE } = await import('/shared/rules.js');
  const [yellow, red, blue] = Object.entries(DICE), step = 78;
  const canvas = still([
    { x: -2 * step, y: 4, bonus: yellow, yaw: .5 }, { x: -step, y: -6, value: 5, yaw: -.35, scale: .86 }, { x: 0, y: 6, bonus: red, yaw: -.45 },
    { x: step, y: -4, value: 3, yaw: .4, scale: .86 }, { x: 2 * step, y: 3, bonus: blue, yaw: .35 },
  ], { width: 429, height: 112, unit: step * .68, ratio: 3 });
  await loaded();
  canvas.redraw();
  return canvas.toDataURL('image/webp', .9).split(',')[1];
});
writeFileSync(join(root, 'public/img/dice-home.webp'), Buffer.from(row, 'base64'));
for (const [name, data] of faces) writeFileSync(join(out, 'bonus', `${name}.webp`), Buffer.from(data, 'base64'));
copyFileSync(join(out, 'bonus/mix.webp'), join(root, 'public/img/dice-mix.webp'));
await browser.close();
await server.close();
process.exit();
