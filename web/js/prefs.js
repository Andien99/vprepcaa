// The student's or teacher's settings (/settings/), the same on every device they sign in on.
// This device keeps a copy so pages paint the right way straight away (look.js) and work
// without a connection. The server's copy wins on load, unless something was changed here
// that hasn't been sent yet.
//   subject colours and "what we've covered" live in subjects.js, Wattle's quiet mode in
//   wattle.js; this file carries all three to and from the server with the rest.
import { getThemes, allCovered, replaceThemes, replaceCovered, prefsDirty, markPrefsDirty } from './subjects.js';
import { isQuiet, setQuiet } from './wattle.js';

const KEY = 'vprepcaa.prefs';

/**
 * @typedef {{ look: 'light' | 'dark' | 'auto', text: 'small' | 'normal' | 'large' | 'larger', calm: boolean, hidden: string[],
 *   practice: { timer: boolean, stats: boolean, next: boolean }, exam: { extra: number, reading: boolean, warnings: boolean },
 *   dates: { id: string, title: string, date: string, subject: string | null }[], user?: string }} Prefs
 */
export const EXTRA_TIME = [0, 10, 15, 20, 25, 30, 50];

/** @returns {Prefs} */
export function getPrefs() {
  /** @type {any} */ let p = {};
  try {
    p = JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {};
  } catch {
    /* the defaults */
  }
  return {
    look: 'light', text: 'normal', calm: false, hidden: [], dates: [], ...p,
    practice: { timer: true, stats: true, next: false, ...p.practice },
    exam: { extra: 0, reading: true, warnings: true, ...p.exam },
  };
}

function keep(/** @type {Prefs} */ p) {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* private mode: for this page only */
  }
  document.dispatchEvent(new CustomEvent('prefs:apply', { detail: p }));
}

/** Everything that goes to the server. */
const everything = () => {
  const { user, ...p } = getPrefs();
  return { ...p, themes: getThemes(), covered: allCovered(), quiet: isQuiet() };
};

let signedIn = false;
/** @type {any} */ let timer = 0;
/** @type {((state: 'saving' | 'saved' | 'offline') => void) | null} */ let onState = null;
/** Settings page: hear how saving is going. */
export const watchSaving = (/** @type {(state: 'saving' | 'saved' | 'offline') => void} */ f) => (onState = f);

async function push() {
  clearTimeout(timer);
  timer = 0;
  const res = await fetch('/api/v1/me/prefs', { method: 'PUT', credentials: 'same-origin', keepalive: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify(everything()) }).catch(() => null);
  if (res?.ok && !timer) markPrefsDirty(false);
  onState?.(res?.ok ? 'saved' : 'offline');
}
function changed() {
  markPrefsDirty(true);
  if (!signedIn) return onState?.('saved'); // previews: this device only
  onState?.('saving');
  clearTimeout(timer);
  timer = setTimeout(push, 600);
}
addEventListener('pagehide', () => {
  if (timer) push();
});
document.addEventListener('prefs:changed', changed);
document.addEventListener('wattle:quiet', () => applying || changed());

/** Changes some settings, here and on the server. @param {Partial<Prefs>} patch */
export function setPrefs(patch) {
  keep({ ...getPrefs(), ...patch });
  changed();
}

let applying = false;
/** Brings the server's copy in once we know who's signed in. @param {any} me */
export function syncPrefs(me) {
  if (!me) return;
  signedIn = true;
  const local = getPrefs();
  const other = local.user && local.user !== me.id;
  if (other) {
    // Someone else used this device: start from their own settings, not the last person's.
    markPrefsDirty(false);
    replaceThemes({});
    replaceCovered({});
    keep({ ...DEFAULTS, user: me.id });
  } else keep({ ...local, user: me.id });
  if (!me.prefs) {
    // Nothing saved yet: what this device already has (colours, covered) goes up.
    if (!other && (Object.keys(getThemes()).length || Object.keys(allCovered()).length || prefsDirty())) push();
    return;
  }
  if (prefsDirty() && !other) return void push();
  const { themes, covered, quiet, ...rest } = me.prefs;
  applying = true;
  replaceThemes(themes ?? {});
  replaceCovered(covered ?? {});
  if (quiet !== isQuiet()) setQuiet(quiet);
  keep({ ...getPrefs(), ...rest, user: me.id });
  applying = false;
}
const DEFAULTS = /** @type {Prefs} */ ({ look: 'light', text: 'normal', calm: false, hidden: [], dates: [], practice: { timer: true, stats: true, next: false }, exam: { extra: 0, reading: true, warnings: true } });
/** Every setting back to how it started (colours and covered ticks stay). */
export function resetPrefs() {
  setPrefs(structuredClone(DEFAULTS));
  if (isQuiet()) setQuiet(false);
}
