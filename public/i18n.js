// Picks the language: the player's own choice, otherwise German for German browsers and English for all others.
import { de, en } from '/texts.js';

const KEY = 'knueffel:lang';
let chosen = null;
try { chosen = localStorage.getItem(KEY); } catch { /* private mode */ }
let lang = ['de', 'en'].includes(chosen) ? chosen : /^de\b/i.test(navigator.language) ? 'de' : 'en';

export let T = lang === 'de' ? de : en; // a live binding: importers see the change
document.documentElement.lang = lang;

export function switchLanguage() {
  lang = lang === 'de' ? 'en' : 'de';
  T = lang === 'de' ? de : en;
  document.documentElement.lang = lang;
  try { localStorage.setItem(KEY, lang); } catch { /* private mode */ }
}
