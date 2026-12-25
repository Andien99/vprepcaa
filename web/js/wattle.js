// Wattle, the study buddy, around the site. Styles: /css/wattle.css.
//
// Rules that keep Wattle helpful rather than annoying:
//   - Only on the pages where a student is working (dashboard, practice, question bank),
//     never on sign-in, privacy or teacher pages.
//   - Static stills everywhere; an animated clip only when a set is finished.
//   - One speech bubble on screen at a time. Every nudge can be closed, and each one
//     shows at most once per set, per day or ever (remembered in localStorage).
//   - "Fewer tips from Wattle" turns the nudges off. Empty states and the end-of-set
//     reaction stay, since they replace text that would be there anyway.
//   - Reduced motion: no clips or slide-ins.

const KEY = 'vp-wattle';
/** @typedef {'wave' | 'happy' | 'cheer' | 'confused' | 'thinking' | 'you-got-this' | 'hug' | 'breathe' | 'sleepy' | 'checklist'} Mood */

/** Animated clips (the onboarding's), for the end-of-set reaction. */
const CLIP = /** @type {Record<string, string>} */ ({ happy: 'happy', 'you-got-this': 'you_got_this', hug: 'hug_heart', cheer: 'happy' });

const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.classList.contains('calm');
/* Transparent WebM everywhere it renders properly. Safari and iOS ignore WebM alpha, so
   they get the MP4 with its white background knocked out by blending on a white card. */
const UA = navigator.userAgent;
const ALPHA =
  !/iP(hone|ad|od)/.test(UA) &&
  !(/Safari/.test(UA) && !/Chrome|Chromium|Edg|Firefox|OPR/.test(UA)) &&
  !(navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) &&
  !!document.createElement('video').canPlayType('video/webm; codecs="vp9"');
document.documentElement.classList.toggle('wattle-alpha', ALPHA);

// ---- Remembering what Wattle has said -------------------------------------------------------

/** @returns {{ quiet?: boolean, seen: Record<string, string> }} */
function load() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '');
    return { seen: {}, ...v };
  } catch {
    return { seen: {} };
  }
}
function save(/** @type {any} */ v) {
  try {
    localStorage.setItem(KEY, JSON.stringify(v));
  } catch {
    /* private mode: Wattle just forgets */
  }
}
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Melbourne' }).format(new Date());

export const isQuiet = () => !!load().quiet;
export function setQuiet(/** @type {boolean} */ quiet) {
  save({ ...load(), quiet });
  if (quiet) closeNudge();
  document.dispatchEvent(new CustomEvent('wattle:quiet', { detail: quiet }));
}

/**
 * Has this moment been used up? 'day' resets each Melbourne day, 'ever' never resets,
 * 'session' lasts until the tab is closed.
 */
export function seen(/** @type {string} */ id, /** @type {'session' | 'day' | 'ever'} */ scope = 'day') {
  if (scope === 'session') return sessionStorage.getItem(`${KEY}:${id}`) === '1';
  const at = load().seen[`${scope}:${id}`];
  return scope === 'ever' ? !!at : at === today();
}
export function markSeen(/** @type {string} */ id, /** @type {'session' | 'day' | 'ever'} */ scope = 'day') {
  if (scope === 'session') {
    try { sessionStorage.setItem(`${KEY}:${id}`, '1'); } catch { /* ignore */ }
    return;
  }
  const v = load();
  v.seen[`${scope}:${id}`] = today();
  // Keep the list short: drop day-scoped entries from earlier days.
  for (const [k, d] of Object.entries(v.seen)) if (d !== today() && !k.startsWith('ever:')) delete v.seen[k];
  save(v);
}

export function forget(/** @type {string} */ id, /** @type {'session' | 'day' | 'ever'} */ scope = 'day') {
  if (scope === 'session') {
    try { sessionStorage.removeItem(`${KEY}:${id}`); } catch { /* ignore */ }
    return;
  }
  const v = load();
  delete v.seen[`${scope}:${id}`];
  save(v);
}

/** Forget everything (previews). */
export function resetWattle() {
  save({ seen: {} });
  try {
    for (const k of Object.keys(sessionStorage)) if (k.startsWith(KEY)) sessionStorage.removeItem(k);
  } catch { /* ignore */ }
}

// ---- Pieces of HTML -------------------------------------------------------------------------

const ALT = /** @type {Record<Mood, string>} */ ({
  wave: 'Wattle waving', happy: 'Wattle cheering', cheer: 'Wattle jumping for joy', confused: 'Wattle looking puzzled', thinking: 'Wattle thinking',
  'you-got-this': 'Wattle winking', hug: 'Wattle hugging a heart', breathe: 'Wattle taking a deep breath', sleepy: 'Wattle napping', checklist: 'Wattle holding a checklist',
});
export const wattleImg = (/** @type {Mood} */ mood, decorative = true) =>
  `<img class="wattle-img" src="/wattle/${mood}.webp" alt="${decorative ? '' : ALT[mood]}" width="240" height="${mood === 'cheer' ? 288 : 240}" loading="lazy" decoding="async">`;

/** A friendly empty state: Wattle plus one or two lines. `html` is trusted markup. */
export const emptyState = (/** @type {Mood} */ mood, /** @type {string} */ html, center = false) =>
  `<div class="empty wattle-empty ${center ? 'center' : ''}">${wattleImg(mood)}<p>${html}</p></div>`;

// ---- Corner nudge ---------------------------------------------------------------------------

/** @type {HTMLElement | null} */ let current = null;

export function closeNudge() {
  const el = current;
  current = null;
  if (!el) return;
  document.dispatchEvent(new CustomEvent('wattle:nudge', { detail: false }));
  if (reduceMotion()) return el.remove();
  el.classList.add('out');
  setTimeout(() => el.remove(), 300);
}
export const nudgeOpen = () => !!current;

/**
 * Wattle pops up in the corner with something to say. Returns false if it was not shown
 * (quiet mode, already seen, or another bubble is up).
 * @param {{ id: string, mood: Mood, title?: string, text: string, scope?: 'session' | 'day' | 'ever',
 *   actions?: { label: string, href?: string, onClick?: () => void, secondary?: boolean }[], force?: boolean }} o
 *   `text` and `title` are plain text.
 */
export function nudge(o) {
  const scope = o.scope ?? 'session';
  if (!o.force && (isQuiet() || seen(o.id, scope) || current)) return false;
  if (current) current.remove();
  markSeen(o.id, scope);
  const el = document.createElement('aside');
  el.className = 'wattle-nudge';
  el.setAttribute('role', 'status');
  el.setAttribute('aria-label', 'A tip from Wattle');
  const bubble = document.createElement('div');
  bubble.className = 'wn-bubble';
  const p = document.createElement('p');
  if (o.title) {
    const t = document.createElement('span');
    t.className = 'wn-title';
    t.textContent = o.title;
    p.append(t);
  }
  p.append(o.text);
  const x = document.createElement('button');
  x.type = 'button';
  x.className = 'wn-x';
  x.setAttribute('aria-label', 'Close');
  x.textContent = '×';
  x.addEventListener('click', closeNudge);
  bubble.append(x, p);
  if (o.actions?.length) {
    const row = document.createElement('div');
    row.className = 'wn-actions';
    for (const a of o.actions) {
      const b = document.createElement(a.href ? 'a' : 'button');
      b.className = `btn ${a.secondary ? 'btn-secondary' : ''}`;
      b.textContent = a.label;
      if (a.href) /** @type {HTMLAnchorElement} */ (b).href = a.href;
      else /** @type {HTMLButtonElement} */ (b).type = 'button';
      b.addEventListener('click', () => {
        closeNudge();
        a.onClick?.();
      });
      row.append(b);
    }
    bubble.append(row);
  }
  const q = document.createElement('button');
  q.type = 'button';
  q.className = 'wn-quiet';
  q.textContent = 'Fewer tips from Wattle';
  q.addEventListener('click', () => setQuiet(true));
  bubble.append(q);
  el.append(bubble);
  el.insertAdjacentHTML('beforeend', wattleImg(o.mood));
  document.body.append(el);
  current = el;
  document.dispatchEvent(new CustomEvent('wattle:nudge', { detail: true }));
  return true;
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && current) closeNudge();
});

// ---- End-of-set reaction --------------------------------------------------------------------

/** Wattle's reaction, played once (a still with reduced motion). `lead` and `line` are trusted markup. */
export function reactionHTML(/** @type {Mood} */ mood, /** @type {string} */ line, lead = '') {
  const clip = CLIP[mood];
  const media =
    clip && !reduceMotion()
      ? `<video muted playsinline autoplay preload="auto" poster="/wattle/${mood}.webp" src="/welcome/buddy/${clip}.${ALPHA ? 'webm' : 'mp4'}" aria-hidden="true"></video>`
      : wattleImg(mood);
  return `<div class="wattle-react"><div class="stage">${media}</div><div>${lead}<p class="line">${line}</p></div></div>`;
}

/** Wattle's line and mood for a finished set, from the percentage of marks. */
export function reactionFor(/** @type {number} */ pct, /** @type {number} */ answered) {
  if (!answered) return { mood: /** @type {Mood} */ ('thinking'), line: "No answers yet. Pick any question to start: I'll be here." };
  if (pct >= 80) return { mood: /** @type {Mood} */ ('happy'), line: '<b>Ripper effort!</b> That set is in the bag.' };
  if (pct >= 50) return { mood: /** @type {Mood} */ ('you-got-this'), line: "<b>Solid work.</b> A few more goes at the tricky ones and they'll stick." };
  return { mood: /** @type {Mood} */ ('hug'), line: "<b>That was a tough set, and you finished it.</b> That's the hard part. It gets easier from here." };
}

// ---- Previews: a panel to try each moment ------------------------------------------------------

/**
 * @param {{ title: string, note?: string, links?: { label: string, href: string }[], actions?: { label: string, run: () => void }[] }} o
 */
export function mountDemoPanel(o) {
  const d = document.createElement('details');
  d.className = 'wattle-demo';
  // Open the first time; after that it stays the way the person left it.
  const remembered = sessionStorage.getItem('vp-wattle-demo');
  d.open = remembered ? remembered === 'open' : !matchMedia('(max-width: 700px)').matches;
  d.addEventListener('toggle', () => sessionStorage.setItem('vp-wattle-demo', d.open ? 'open' : 'closed'));
  const here = location.pathname + location.search;
  d.innerHTML = `<summary>${o.title}</summary><div class="wd-body">${o.note ? `<p>${o.note}</p>` : ''}${
    o.links?.length ? `<h4>Pages</h4>${o.links.map((l) => `<a href="${l.href}" ${l.href === here ? 'aria-current="page"' : ''}>${l.label}</a>`).join('')}` : ''
  }${o.actions?.length ? '<h4>Wattle moments</h4>' : ''}</div>`;
  const body = /** @type {HTMLElement} */ (d.querySelector('.wd-body'));
  for (const a of o.actions ?? []) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = a.label;
    b.addEventListener('click', a.run);
    body.append(b);
  }
  const reset = document.createElement('button');
  reset.type = 'button';
  reset.textContent = 'Reset: Wattle forgets what it said';
  reset.addEventListener('click', () => {
    resetWattle();
    location.reload();
  });
  body.append(reset);
  document.body.append(d);
}
