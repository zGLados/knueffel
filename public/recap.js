// The look back after a game: one picture, shown in a dialog and shared exactly like that.
import { recapOf } from '/shared/recap.js';
import { bonusSvg } from '/dom.js';
import { T } from '/i18n.js';

const WIDTH = 1080, HEIGHT = 1350, EDGE = 60;
const PENS = [['#a3bdff', 'Kalam'], ['#ffa3a6', 'Patrick'], ['#ecebe4', 'Architects'], ['#7fdca4', 'Kalam'], ['#e0aef7', 'Patrick'], ['#ffb877', 'Architects']];
const DICE_COLOURS = { yellow: '#ffc629', red: '#ff7b5c', blue: '#6cb4ff' };
const text = '#ecf4ee', soft = '#a9cbbb', mint = '#8fd6b4', yellow = '#ffc629';

const picture = async (src) => { const img = new Image(); img.src = src; await img.decode(); return img; };
/** Firefox squeezes an SVG that does not say how large it is. */
const drawing = (svg, width, height) => picture(`data:image/svg+xml,${encodeURIComponent(svg.replace('<svg ', `<svg width="${width}" height="${height}" `))}`);
const nameOf = (player) => (player.bot ? `${player.name} (Bot)` : player.name);

/** Returns the canvas and the same content in words. colour: of the bonus die on which the bonus lies. */
export async function drawRecap(state, title, colourFor) {
  const { ranking, best, worst, bonus, leads } = recapOf(state);
  await Promise.all(['800 40px Archivo', '500 40px Archivo', ...['Kalam', 'Patrick', 'Architects'].map((f) => `400 40px ${f}`)].map((f) => document.fonts.load(f)));
  const logo = await drawing(await (await fetch('/logo.svg')).text(), 660, 148);
  const canvas = Object.assign(document.createElement('canvas'), { width: WIDTH, height: HEIGHT, className: 'recap' });
  const g = canvas.getContext('2d');
  const words = [title];

  const write = (value, x, y, { size = 40, weight = 500, family = 'Archivo', colour = text, align = 'left', width = WIDTH - 2 * EDGE } = {}) => {
    g.textAlign = align;
    g.fillStyle = colour;
    do g.font = `${weight} ${size}px ${family}, sans-serif`; while (g.measureText(value).width > width && --size > 20);
    g.fillText(value, x, y);
  };
  const hand = ({ pen }, i) => PENS[pen ?? i] ?? PENS[0];

  const felt = g.createRadialGradient(WIDTH / 2, 300, 50, WIDTH / 2, 500, 1100);
  felt.addColorStop(0, '#2c7a5e');
  felt.addColorStop(1, '#0a3427');
  g.fillStyle = felt;
  g.fillRect(0, 0, WIDTH, HEIGHT);
  g.strokeStyle = '#b98a5f';
  g.lineWidth = 5;
  g.setLineDash([22, 13]);
  g.strokeRect(24, 24, WIDTH - 48, HEIGHT - 48);
  g.setLineDash([]);
  g.drawImage(logo, WIDTH / 2 - 165, 62, 330, 330 * 790 / 3532);
  write(title, WIDTH / 2, 228, { size: 76, weight: 800, align: 'center' });

  // The podium: second, first, third. With a tie the steps are equally high.
  const top = ranking.slice(0, 3), floor = 690;
  if (ranking.length > 1) {
    const order = top.length === 2 ? [[top[1], 0], [top[0], 1]] : [[top[1], 0], [top[0], 1], [top[2], 2]];
    const step = 300, left = (WIDTH - order.length * step) / 2;
    for (const [{ player, total, rank }, slot] of order) {
      const x = left + slot * step, height = { 1: 270, 2: 215, 3: 175 }[rank], y = floor - height, [pen, family] = hand(player, slot);
      g.fillStyle = rank === 1 ? yellow : '#1d5c47';
      g.beginPath();
      g.roundRect(x + 8, y, step - 16, height, [16, 16, 0, 0]);
      g.fill();
      write(nameOf(player), x + step / 2, y - 24, { size: 54, weight: 400, family, colour: pen, align: 'center', width: step - 20 });
      write(String(total), x + step / 2, y + 86, { size: 74, weight: 800, colour: rank === 1 ? '#14251f' : text, align: 'center' });
      write(`${rank}.`, x + step / 2, floor - 22, { size: 40, weight: 800, colour: rank === 1 ? '#7a5a00' : soft, align: 'center' });
      if (rank === 1) {
        g.save();
        g.translate(x + step / 2 - 36, y - 138);
        g.scale(3, 3);
        g.fillStyle = yellow;
        g.fill(new Path2D('M2 4.500 7 9l5-7.500L17 9l5-4.500L20 15H4z'));
        g.fill(new Path2D('M4 16.500h16V19H4z'));
        g.restore();
      }
    }
  } else {
    const [pen, family] = hand(ranking[0].player, 0);
    write(ranking[0].player.name, WIDTH / 2, 380, { size: 84, weight: 400, family, colour: pen, align: 'center' });
    write(String(ranking[0].total), WIDTH / 2, 600, { size: 210, weight: 800, colour: yellow, align: 'center' });
  }
  const others = ranking.slice(3).map((r) => `${r.rank}. ${nameOf(r.player)} ${r.total}`).join('   ');
  if (others) write(others, WIDTH / 2, floor + 58, { size: 38, align: 'center', colour: soft });
  for (const r of ranking) words.push(`${r.rank}. ${nameOf(r.player)}: ${T.points(r.total)}`);

  // Four notes about the game; without a complete list of turns there are none.
  const who = (id) => state.players.find((p) => p.id === id);
  const inRound = (t) => T.inRound(t.round + 1);
  const notes = [
    best && { label: T.bestTurn, value: T.points(best.base + best.extra), player: who(best.playerId), detail: `${T.fields[best.field].name}, ${inRound(best)}` },
    worst && { label: T.worstLuck, value: worst.base + worst.extra ? T.onlyPoints(worst.base + worst.extra) : T.crossedOut, player: who(worst.playerId), detail: `${T.fields[worst.field].name}, ${inRound(worst)}` },
    bonus && { label: T.bestBonus, value: T.bonuses[bonus.bonus].name, icon: bonus.bonus, detail: T.perTurn(bonus.average) },
    leads !== null && { label: T.leadChanges, value: String(leads), detail: leads ? T.leadText : T.leadNone },
  ].filter(Boolean);
  const start = 790, wide = (WIDTH - 2 * EDGE - 24) / 2, high = 212;
  for (const [i, { label, value, player, icon, detail }] of notes.entries()) {
    const alone = i === notes.length - 1 && i % 2 === 0, x = alone ? (WIDTH - wide) / 2 : EDGE + (i % 2) * (wide + 24), y = start + Math.floor(i / 2) * (high + 24), room = wide - 56;
    g.fillStyle = '#212b27';
    g.fillRect(x, y, wide, high);
    write(label, x + 28, y + 52, { size: 34, weight: 700, colour: mint, width: room });
    write(value, x + 28, y + 118, { size: 56, weight: 800, width: icon ? room - 96 : room });
    if (player) {
      const [pen, family] = hand(player, state.players.indexOf(player));
      write(player.name, x + 28, y + 180, { size: 42, weight: 400, family, colour: pen, width: room * .42 });
      const used = Math.min(g.measureText(player.name).width, room * .42);
      write(detail, x + 28 + used + 18, y + 180, { size: 32, colour: soft, width: room - used - 18 });
    } else write(detail, x + 28, y + 178, { size: 34, colour: soft, width: room });
    if (icon) {
      const size = 84, ix = x + wide - size - 28, iy = y + 62;
      g.fillStyle = DICE_COLOURS[colourFor(icon)] ?? yellow;
      g.beginPath();
      g.roundRect(ix, iy, size, size, 18);
      g.fill();
      const svg = bonusSvg(icon).replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ').replaceAll('currentColor', '#14251f');
      g.drawImage(await drawing(svg, 120, 120), ix + 13, iy + 13, size - 26, size - 26);
    }
    words.push(`${label}: ${value}${player ? `, ${nameOf(player)}` : ''}, ${detail}`);
  }
  const die = state.die ? T.modes[state.die].name : T.modes.classic.name;
  write(`knüffel.app  ·  ${die}`, WIDTH / 2, HEIGHT - 58, { size: 38, weight: 700, align: 'center', colour: soft });
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', words.join('. '));
  return canvas;
}
