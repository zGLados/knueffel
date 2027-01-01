// Dark is the default, light is a choice. Loaded in the head, before the first paint, so that nothing flashes.
try { if (localStorage.getItem('knueffel:theme') === 'light') document.documentElement.dataset.theme = 'light'; } catch { /* private mode */ }
// Streamer mode hides the code of the table, see app.js.
try { if (localStorage.getItem('knueffel:streamer') === 'on') document.documentElement.dataset.streamer = ''; } catch { /* private mode */ }
