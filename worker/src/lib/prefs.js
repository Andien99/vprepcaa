// Settings that follow a user to any device (/settings/, web/js/prefs.js): subject colours,
// what the class has covered, light or dark, text size, Wattle, practice and exam options,
// and the student's own dates. One JSON object per user in user_preferences (migration 0014).
import { ProfileError } from './profile.js';

const HEX = /^#[0-9a-f]{6}$/i;
const CODE = /^[A-Z0-9_]{2,16}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const EXTRA_TIME = [0, 10, 15, 20, 25, 30, 50];
/** Dashboard panels a student can hide. */
export const PANELS = ['upcoming', 'streak', 'recent', 'homework'];

const realDate = (/** @type {unknown} */ d) => typeof d === 'string' && DATE.test(d) && !Number.isNaN(Date.parse(d)) && new Date(Date.parse(d)).toISOString().slice(0, 10) === d;
const oneOf = (/** @type {any[]} */ list, /** @type {any} */ v, /** @type {any} */ dflt) => (list.includes(v) ? v : dflt);

/**
 * Checks settings, whatever was sent: unknown keys are dropped, bad values fall back.
 * @param {any} raw
 */
export function normalisePrefs(raw) {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  /** @type {Record<string, string>} */ const themes = {};
  for (const [k, v] of Object.entries(r.themes ?? {}).slice(0, 12)) if (CODE.test(k) && HEX.test(String(v))) themes[k] = String(v).toLowerCase();
  /** @type {Record<string, boolean[][]>} */ const covered = {};
  for (const [k, v] of Object.entries(r.covered ?? {}).slice(0, 12))
    if (CODE.test(k) && Array.isArray(v)) covered[k] = v.slice(0, 12).map((a) => (Array.isArray(a) ? a.slice(0, 20).map(Boolean) : []));
  const p = r.practice ?? {};
  const e = r.exam ?? {};
  const dates = (Array.isArray(r.dates) ? r.dates : [])
    .filter((/** @type {any} */ d) => d && realDate(d.date) && String(d.title ?? '').trim())
    .slice(0, 20)
    .map((/** @type {any} */ d) => ({ id: String(d.id ?? crypto.randomUUID()).slice(0, 40), title: String(d.title).replace(/\s+/g, ' ').trim().slice(0, 60), date: d.date, subject: CODE.test(String(d.subject ?? '')) ? d.subject : null }));
  return {
    themes,
    covered,
    look: oneOf(['light', 'dark', 'auto'], r.look, 'light'),
    text: oneOf(['small', 'normal', 'large', 'larger'], r.text, 'normal'),
    calm: !!r.calm, // less movement
    quiet: !!r.quiet, // fewer tips from Wattle
    hidden: (Array.isArray(r.hidden) ? r.hidden : []).filter((/** @type {any} */ x, /** @type {number} */ i, /** @type {any[]} */ a) => PANELS.includes(x) && a.indexOf(x) === i),
    practice: { timer: p.timer !== false, stats: p.stats !== false, next: !!p.next },
    exam: { extra: oneOf(EXTRA_TIME, Number(e.extra), 0), reading: e.reading !== false, warnings: e.warnings !== false },
    dates,
  };
}

/** The user's saved settings, or null when they haven't saved any (or the table isn't there yet). */
export async function getPrefs(/** @type {D1Database} */ DB, /** @type {string} */ userId) {
  try {
    const row = /** @type {any} */ (await DB.prepare(`SELECT settings_json AS s FROM user_preferences WHERE user_id = ?1`).bind(userId).first());
    return row ? normalisePrefs(JSON.parse(row.s)) : null;
  } catch {
    return null;
  }
}

/** Replaces the user's settings. */
export async function savePrefs(/** @type {D1Database} */ DB, /** @type {string} */ userId, /** @type {any} */ body) {
  const prefs = normalisePrefs(body);
  const json = JSON.stringify(prefs);
  if (json.length > 30_000) throw new ProfileError(400, 'too_big');
  await DB.prepare(
    `INSERT INTO user_preferences (user_id, settings_json) VALUES (?1, ?2)
     ON CONFLICT (user_id) DO UPDATE SET settings_json = excluded.settings_json, updated_at = (unixepoch() * 1000)`,
  ).bind(userId, json).run();
  return { prefs };
}
