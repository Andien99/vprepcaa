// Small helpers shared by the newer pages (exams, settings, marking, notices).

/** @template {HTMLElement} [T=any] */
export const $ = (/** @type {string} */ id) => /** @type {any} */ (document.getElementById(id));
/** Escapes text for innerHTML. */
export const esc = (/** @type {unknown} */ s) => String(s ?? '').replace(/[&<>"']/g, (c) => /** @type {Record<string, string>} */ ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const TZ = 'Australia/Melbourne';
/** The Melbourne date of a time, as YYYY-MM-DD. */
export const dayKey = (/** @type {number} */ ms) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(ms));
const utc = (/** @type {string} */ d) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
/** Whole days from today (Melbourne) to a date. */
export const daysTo = (/** @type {string} */ d) => Math.round((utc(d) - utc(dayKey(Date.now()))) / 86_400_000);
export const fmtDay = (/** @type {string} */ d, /** @type {Intl.DateTimeFormatOptions} */ o = { weekday: 'short', day: 'numeric', month: 'short' }) => new Intl.DateTimeFormat('en-AU', { timeZone: 'UTC', ...o }).format(new Date(utc(d)));
export const fmtWhen = (/** @type {number} */ ms) => new Intl.DateTimeFormat('en-AU', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(ms));
export const plural = (/** @type {number} */ n, /** @type {string} */ one, /** @type {string} */ many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** "today", "tomorrow", "in 12 days" */
export const inDays = (/** @type {number} */ n) => (n === 0 ? 'today' : n === 1 ? 'tomorrow' : n < 0 ? `${plural(-n, 'day')} ago` : `in ${n} days`);

/** A message at the top of the page for a few seconds (needs #banner). */
export function toast(/** @type {string} */ text, ok = true) {
  const b = $('banner');
  b.textContent = text;
  b.classList.toggle('banner-error', !ok);
  b.hidden = false;
  clearTimeout(/** @type {any} */ (toast).t);
  /** @type {any} */ (toast).t = setTimeout(() => (b.hidden = true), 5000);
}

/** Fetch JSON; a signed-out visitor is sent to sign in. Never throws: a lost connection is status 0. */
export async function fetchApi(/** @type {string} */ path, /** @type {RequestInit} */ init = {}) {
  try {
    const res = await fetch(path, { credentials: 'same-origin', ...init, headers: { ...(typeof init.body === 'string' ? { 'Content-Type': 'application/json' } : {}), ...(init.headers ?? {}) } });
    if (res.status === 401) location.replace(`/?next=${encodeURIComponent(location.pathname + location.search)}`);
    return { status: res.status, data: /** @type {any} */ (await res.json().catch(() => ({}))) };
  } catch {
    return { status: 0, data: /** @type {any} */ ({ error: 'offline' }) };
  }
}
