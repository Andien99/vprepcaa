// Runs before the page paints (a plain script in <head>): light or dark, text size and calm
// motion, from the settings kept on this device by prefs.js. Keeps dark pages from flashing white.
(() => {
  const root = document.documentElement;
  /** @type {any} */ let p = {};
  try {
    p = JSON.parse(localStorage.getItem('vprepcaa.prefs') ?? '{}') ?? {};
  } catch {
    /* private mode: the defaults */
  }
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const apply = (/** @type {any} */ v) => {
    root.dataset.theme = v.look === 'dark' || (v.look === 'auto' && dark.matches) ? 'dark' : 'light';
    root.dataset.text = v.text ?? 'normal';
    root.classList.toggle('calm', !!v.calm);
  };
  apply(p);
  dark.addEventListener('change', () => apply(p));
  // prefs.js sends the new settings here when they change.
  document.addEventListener('prefs:apply', (e) => apply((p = /** @type {CustomEvent} */ (e).detail)));
})();
