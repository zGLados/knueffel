// Renews the small pictures of the dice in the lobby and the background of the studio table, from the real 3D dice:
//   PUPPETEER=/path/to/puppeteer-core/index.js node tools/looks.mjs      (needs Chrome)
import { writeFileSync } from 'node:fs';
import { startServer } from '../server/index.js';

const { default: puppeteer } = await import(process.env.PUPPETEER ?? 'puppeteer-core');
const server = startServer({ port: 3431, host: '127.0.0.1', log: () => {} });
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--mute-audio', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage();
await page.evaluateOnNewDocument(() => localStorage.setItem('knueffel:3d', 'on'));
await page.goto('http://127.0.0.1:3431');
const images = await page.evaluate(async () => {
  const { still, loaded } = await import('/dice3d.js');
  const { LOOKS } = await import('/shared/rules.js');
  const make = async (dice, size, blur) => {
    const canvas = still(dice, size);
    await loaded();
    canvas.redraw();
    if (!blur) return canvas.toDataURL('image/webp', .86);
    const soft = Object.assign(document.createElement('canvas'), { width: canvas.width, height: canvas.height }), g = soft.getContext('2d');
    g.filter = `blur(${blur}px)`;
    g.drawImage(canvas, 0, 0);
    return soft.toDataURL('image/webp', .6);
  };
  const out = {};
  for (const look of LOOKS) out[`dice-${look}`] = await make([{ x: -22, y: 5, value: 5, look, yaw: .35 }, { x: 23, y: -4, value: 6, look, yaw: -.4 }], { width: 96, height: 72, unit: 33, ratio: 2 });
  out.studio = await make([
    { x: -690, y: 260, bonus: ['yellow', ['six', 'reroll', 'nudge', 'flat', 'percent', 'colour']], yaw: .5, scale: 2.4 }, { x: 720, y: -190, bonus: ['red', ['joker', 'hunt', 'reroll', 'nudge', 'upper', 'lower']], yaw: -.4, scale: 2.1 },
    { x: 420, y: 370, value: 2, yaw: .3, scale: 1.9 }, { x: -560, y: -360, bonus: ['blue', ['three', 'four', 'house', 'small', 'large', 'knueffel']], yaw: .8, scale: 1.7 },
  ], { width: 1600, height: 1000, unit: 110, tilt: 50, shadow: .3, ratio: 1 }, 8);
  return out;
});
for (const [name, data] of Object.entries(images)) writeFileSync(new URL(`../public/img/${name}.webp`, import.meta.url), Buffer.from(data.split(',')[1], 'base64'));
console.log(Object.keys(images).join(' '));
await browser.close();
await server.close();
process.exit();
