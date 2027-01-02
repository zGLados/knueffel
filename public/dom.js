// Small DOM helpers. Text always goes in as text nodes, never as HTML.
export function h(tag, props = {}, ...children) {
  const [name, ...classes] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (classes.length) el.className = classes.join(' ');
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key === 'class') el.className += ` ${value}`;
    else if (key === 'value') el.value = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  el.append(...children.flat(9).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

const PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
export const pips = (value) => Array.from({ length: 9 }, (_, i) => h('i', { class: PIPS[value]?.includes(i) ? 'on' : '' }));

const ICONS = {
  joker: '<path d="m12 2.500 2.900 6.200 6.800.8-5 4.600 1.300 6.700-6-3.300-6 3.300 1.300-6.700-5-4.600 6.800-.8z"/>',
  hunt: '<circle cx="12" cy="12" r="9.500"/><circle cx="12" cy="12" r="4.800"/><path d="M12 12v.01" stroke-width="3"/>',
  upper: '<path d="M4 3h16M12 21V8M6.500 13.500 12 8l5.500 5.500"/>',
  lower: '<path d="M4 21h16M12 3v13M6.500 10.500 12 16l5.500-5.500"/>',
  three: '<rect x="8" y="2.5" width="8" height="8" rx="1.500" fill="currentColor" stroke="none"/><rect x="3" y="13" width="8" height="8" rx="1.500" fill="currentColor" stroke="none"/><rect x="13" y="13" width="8" height="8" rx="1.500" fill="currentColor" stroke="none"/>',
  four: '<rect x="3" y="3" width="8" height="8" rx="1.500" fill="currentColor" stroke="none"/><rect x="13" y="3" width="8" height="8" rx="1.500" fill="currentColor" stroke="none"/><rect x="3" y="13" width="8" height="8" rx="1.500" fill="currentColor" stroke="none"/><rect x="13" y="13" width="8" height="8" rx="1.500" fill="currentColor" stroke="none"/>',
  house: '<path d="M3 11.500 12 3.500l9 8M5.500 10v10.500h13V10M12 20.500v-5"/>',
  small: '<rect x="1" y="15" width="4" height="6" rx="1" fill="currentColor" stroke="none"/><rect x="7" y="11" width="4" height="10" rx="1" fill="currentColor" stroke="none"/><rect x="13" y="7" width="4" height="14" rx="1" fill="currentColor" stroke="none"/><rect x="19" y="3" width="4" height="18" rx="1" fill="currentColor" stroke="none"/>',
  large: '<rect x="1" y="16" width="3.2" height="6" rx="1" fill="currentColor" stroke="none"/><rect x="5.7" y="12" width="3.2" height="10" rx="1" fill="currentColor" stroke="none"/><rect x="10.4" y="8" width="3.2" height="14" rx="1" fill="currentColor" stroke="none"/><rect x="15.1" y="4" width="3.2" height="18" rx="1" fill="currentColor" stroke="none"/><rect x="19.8" y="0" width="3.2" height="22" rx="1" fill="currentColor" stroke="none"/>',
  knueffel: '<rect x="1.5" y="1.5" width="7" height="7" rx="1.500" fill="currentColor" stroke="none"/><rect x="15.5" y="1.5" width="7" height="7" rx="1.500" fill="currentColor" stroke="none"/><rect x="8.5" y="8.5" width="7" height="7" rx="1.500" fill="currentColor" stroke="none"/><rect x="1.5" y="15.5" width="7" height="7" rx="1.500" fill="currentColor" stroke="none"/><rect x="15.5" y="15.5" width="7" height="7" rx="1.500" fill="currentColor" stroke="none"/>',
  unknown: '<path d="M8 8.500a4 4 0 1 1 5.800 3.600c-1.300.7-1.800 1.400-1.800 2.900M12 19.500v.01" stroke-width="2.800"/>',
  six: '<rect x="2" y="2" width="20" height="20" rx="4"/><path d="M8 6.500v.01M16 6.500v.01M8 12v.01M16 12v.01M8 17.500v.01M16 17.500v.01" stroke-width="3.400"/>',
  reroll: '<path d="M20 12a8 8 0 1 1-2.500-5.800M20 2.500v5h-5"/>',
  nudge: '<path d="M12 2.500v19M6.500 8 12 2.500 17.500 8M6.500 16l5.500 5.500 5.500-5.500"/>',
  flat: '<path d="M2.500 12h8M6.500 8v8"/><path d="M14 7h7.500l-4.500 10.500"/>',
  percent: '<path d="M19 5 5 19"/><circle cx="6.500" cy="6.500" r="3"/><circle cx="17.500" cy="17.500" r="3"/>',
  colour: '<path d="M5 8h14l-1.500 13.500h-11zM8.500 8V5.500a3.500 3.500 0 0 1 7 0V8"/><path d="M10 13v.01M14 13v.01M12 17v.01" stroke-width="3"/>',
};
ICONS.mix = '<path d="M4 9.5 7.500 6.500v12M15.500 11.200a3 3 0 1 0-.01 0M15.500 11.200a3.700 3.700 0 1 0 .01 0"/>'; // 18, for the lobby
// The die that draws the bonus die of a game: ordinary pips.
for (const [value, on] of Object.entries(PIPS)) ICONS[`draw${value}`] = on.map((i) => `<circle cx="${4.5 + (i % 3) * 7.5}" cy="${4.5 + Math.floor(i / 3) * 7.5}" r="2.900" fill="currentColor" stroke="none"/>`).join('');

export const bonusSvg = (bonus) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.400" stroke-linecap="round" stroke-linejoin="round">${ICONS[bonus] ?? ''}</svg>`;
export function bonusDie(bonus, className = '') {
  const el = h('span.k-die', { class: className, 'aria-hidden': 'true' });
  // Static markup from the table above, no user input.
  el.innerHTML = bonusSvg(bonus);
  return el;
}

export function soundIcon(muted) {
  const el = h('span', { 'aria-hidden': 'true' });
  el.innerHTML = `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500z"/>${muted ? '<path d="m16 9.500 5 5M21 9.500l-5 5"/>' : '<path d="M15.500 9a4 4 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11"/>'}</svg>`;
  return el;
}

export function musicIcon(off) {
  const el = h('span', { 'aria-hidden': 'true' });
  el.innerHTML = `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 17.500V6l10-2v11.500"/><circle cx="6.500" cy="17.500" r="2.500"/><circle cx="16.500" cy="15.500" r="2.500"/>${off ? '<path d="M3 3l18 18"/>' : ''}</svg>`;
  return el;
}

export function statsIcon() {
  const el = h('span', { 'aria-hidden': 'true' });
  el.innerHTML = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4v16h16M8.500 16v-4M13 16V8M17.500 16v-6"/></svg>';
  return el;
}

export function chatIcon() {
  const el = h('span', { 'aria-hidden': 'true' });
  el.innerHTML = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5h16v11h-9l-4.500 4v-4H4zM8 9h8M8 12h5"/></svg>';
  return el;
}

export function themeIcon(dark) { // the sun leads to the light mode, the moon back
  const el = h('span', { 'aria-hidden': 'true' });
  el.innerHTML = `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${dark ? '<circle cx="12" cy="12" r="4.200"/><path d="M12 2.500v2M12 19.500v2M2.500 12h2M19.500 12h2M5.300 5.300l1.400 1.400M17.300 17.300l1.400 1.400M18.700 5.300l-1.400 1.400M6.700 17.300l-1.400 1.400"/>' : '<path d="M20 14.500A8.500 8.500 0 0 1 9.500 4a8.500 8.500 0 1 0 10.500 10.500z"/>'}</svg>`;
  return el;
}

// The same colours as in logo.svg: Safari looks for them in the page and not in the file.
const LOGO_COLOURS = '<defs><linearGradient id="logo-top" x1=".2" y1="0" x2=".5" y2="1"><stop offset="0" stop-color="#ffd75f"/><stop offset=".5" stop-color="#ffc629"/><stop offset="1" stop-color="#f6b70f"/></linearGradient><linearGradient id="logo-edge" x1="0" y1="0" x2="0" y2="1"><stop offset=".8" stop-color="#e3a313"/><stop offset="1" stop-color="#b47b00"/></linearGradient><linearGradient id="logo-shine" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".6"/><stop offset=".4" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>';
/** The logo from logo.svg. The die smiles, and winks while the mouse is over it (see .knueffel-logo in style.css). */
export function logo() {
  const el = h('span.knueffel-logo', { role: 'img', 'aria-label': 'Knüffel' });
  const part = (id) => `<use href="/logo.svg#${id}" class="logo-${id}"/>`;
  el.innerHTML = `<svg viewBox="60 -50 3532 790" aria-hidden="true">${LOGO_COLOURS}${part('letters')}<g class="logo-cube">${part('die')}${part('smile')}${part('wink')}</g></svg>`;
  return el;
}
