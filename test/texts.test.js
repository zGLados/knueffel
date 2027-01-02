import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { de, en } from '../public/texts.js';
import { BONUSES, FIELDS, MODES } from '../shared/rules.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const shape = (value) => (typeof value === 'function' ? `function(${value.length})`
  : Array.isArray(value) ? value.map(shape)
    : typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map((k) => [k, shape(value[k])])) : typeof value);

test('German and English have the same texts', () => assert.deepEqual(shape(en), shape(de)));

test('every field, bonus, mode and server error has a text', () => {
  const codes = [...(read('server/game.js') + read('server/index.js')).matchAll(/(?:fail|GameError)\('([^']+)'\)/g)].map((m) => m[1]);
  assert.ok(codes.length > 20);
  for (const t of [de, en]) {
    for (const f of FIELDS) assert.ok(t.fields[f.id].name);
    for (const b of BONUSES) assert.ok(t.bonuses[b].text);
    for (const m of MODES) assert.ok(t.modes[m].text);
    for (const code of codes) assert.ok(t.errors[code], code);
  }
});

test('the page uses only texts that exist, and has none of its own', () => {
  const app = read('public/app.js') + read('public/recap.js') + read('public/stats.js');
  for (const [, key] of app.matchAll(/\bT\.(\w+)/g)) assert.ok(key in en, key);
  for (const key of Object.keys(en)) assert.ok(new RegExp(`\\bT\\.${key}\\b`).test(app), `unused: ${key}`);
  assert.doesNotMatch(app.replace(/knüffel/gi, ''), /[äöüÄÖÜß]/);
});
