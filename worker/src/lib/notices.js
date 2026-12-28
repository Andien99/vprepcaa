// Class notices: messages, SAC dates and exam dates a teacher posts to a class. Students see
// them under "Coming up" on the dashboard, counted down (migration 0014).
import { ProfileError, taughtClass } from './profile.js';
import { addDays } from './daily.js';

const KINDS = ['notice', 'sac', 'exam'];
/** A notice with no date stays on the dashboard this long. */
export const NOTICE_DAYS = 14;
const fail = (/** @type {number} */ status, /** @type {string} */ code) => {
  throw new ProfileError(status, code);
};

/** @param {any} b */
function read(b) {
  const kind = KINDS.includes(b?.kind) ? b.kind : 'notice';
  const title = String(b?.title ?? '').replace(/\s+/g, ' ').trim();
  if (!title || title.length > 80) fail(400, 'invalid_title');
  const text = String(b?.body ?? '').trim();
  if (text.length > 1000) fail(400, 'invalid_body');
  const date = b?.date ? String(b.date) : null;
  if (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)) || new Date(Date.parse(date)).toISOString().slice(0, 10) !== date)) fail(400, 'invalid_date');
  if (kind !== 'notice' && !date) fail(400, 'date_required');
  return { kind, title, body: text || null, date };
}

const COLS = `n.id, n.class_id AS classId, n.kind, n.title, n.body, n.event_date AS date, n.created_at AS createdAt`;

/** The class's notices, soonest date first, then the undated ones, newest first. */
export async function listNotices(/** @type {D1Database} */ DB, /** @type {any} */ user, /** @type {string} */ classId) {
  await taughtClass(DB, user, classId);
  const r = await DB.prepare(`SELECT ${COLS} FROM class_notices n WHERE n.class_id = ?1 ORDER BY n.event_date IS NULL, n.event_date, n.created_at DESC LIMIT 100`).bind(classId).all();
  return { notices: r.results };
}

export async function addNotice(/** @type {D1Database} */ DB, /** @type {any} */ user, /** @type {string} */ classId, /** @type {any} */ body) {
  await taughtClass(DB, user, classId);
  const n = read(body);
  await DB.prepare(`INSERT INTO class_notices (id, class_id, created_by, kind, title, body, event_date) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`)
    .bind(crypto.randomUUID(), classId, user.id, n.kind, n.title, n.body, n.date)
    .run();
  return listNotices(DB, user, classId);
}

/** The notice's class, if this user teaches it. */
async function ownNotice(/** @type {D1Database} */ DB, /** @type {any} */ user, /** @type {string} */ id) {
  const n = /** @type {any} */ (await DB.prepare(`SELECT class_id AS classId FROM class_notices WHERE id = ?1`).bind(id).first());
  if (!n) fail(404, 'not_found');
  await taughtClass(DB, user, n.classId);
  return n.classId;
}
export async function editNotice(/** @type {D1Database} */ DB, /** @type {any} */ user, /** @type {string} */ id, /** @type {any} */ body) {
  const classId = await ownNotice(DB, user, id);
  const n = read(body);
  await DB.prepare(`UPDATE class_notices SET kind = ?2, title = ?3, body = ?4, event_date = ?5, updated_at = (unixepoch() * 1000) WHERE id = ?1`).bind(id, n.kind, n.title, n.body, n.date).run();
  return listNotices(DB, user, classId);
}
export async function removeNotice(/** @type {D1Database} */ DB, /** @type {any} */ user, /** @type {string} */ id) {
  const classId = await ownNotice(DB, user, id);
  await DB.prepare(`DELETE FROM class_notices WHERE id = ?1`).bind(id).run();
  return listNotices(DB, user, classId);
}

/**
 * What a student sees: notices from their classes that are still to come (or undated and
 * recent), plus their own dates from settings. Never fails: no table yet means no notices.
 * @param {D1Database} DB
 * @param {string} userId
 * @param {string} today YYYY-MM-DD
 * @param {any} prefs
 */
export async function upcomingFor(DB, userId, today, prefs) {
  /** @type {any[]} */ let rows = [];
  try {
    rows = (
      await DB.prepare(
        `SELECT ${COLS}, c.name AS className, s.code AS subjectCode
           FROM class_notices n JOIN classes c ON c.id = n.class_id AND c.is_archived = 0
           JOIN class_members m ON m.class_id = c.id AND m.user_id = ?1 AND m.role = 'student'
           JOIN subjects s ON s.id = c.subject_id
          WHERE n.event_date >= ?2 OR (n.event_date IS NULL AND n.created_at >= ?3)
          ORDER BY n.event_date IS NULL, n.event_date, n.created_at DESC LIMIT 40`,
      )
        .bind(userId, today, Date.parse(addDays(today, -NOTICE_DAYS)))
        .all()
    ).results;
  } catch {
    /* no class_notices table yet */
  }
  const own = (prefs?.dates ?? []).filter((/** @type {any} */ d) => d.date >= today).map((/** @type {any} */ d) => ({ id: d.id, kind: 'own', title: d.title, body: null, date: d.date, className: null, subjectCode: d.subject, createdAt: 0 }));
  return [...rows, ...own].sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999') || b.createdAt - a.createdAt);
}
