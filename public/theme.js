// Dark is the default, light is a choice. Loaded in the head, before the first paint, so that nothing flashes.
try { if (localStorage.getItem('knueffel:theme') === 'light') document.documentElement.dataset.theme = 'light'; } catch { /* private mode */ }
document.documentElement.classList.add('wait3d'); // the real dice are on their way, see dice.js
