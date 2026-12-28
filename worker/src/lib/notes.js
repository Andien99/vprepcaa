// A student's private notes on questions, and reports that something is wrong with one
// (migration 0014). Reports go to the people who can fix the question: admins for the shared
// bank, teachers for their school's own questions.
import { PracticeError, questionAccess } from './practice.js';

const KINDS = ['image', 'answer', 'solution', 'other'];
const fail = (/** @type {number} */ status, /** @type {string} */ code) => {
  throw new PracticeError(status, code);
};

async function visible(/** @type {D1Database} */ DB, /** @type {any} */ user, /** @type {string} */ questionId) {
  const acc = await questionAccess(DB, user, questionId);
  if (!acc?.canSee) fail(404, 'not_found');
}

export async function getNote(/** @type {D1Database} */ DB, /** @type {any} */ user, /** @type {string} */ questionId) {
  const row = /** @type {any} */ (await DB.prepare(`SELECT body, updated_at AS updatedAt FROM question_notes WHERE user_id = ?1 AND question_id = ?2`).bind(user.id, questionId).first());
  return { note: row?.body ?? '', updatedAt: row?.updatedAt ?? null };
}

/** Saves the note; an empty one is deleted. */
export async function saveNote(/** @type {D1Database} */ DB, /** @type {any} */ user, /** @type {string} */ questionId, /** @type {any} */ body) {
  await visible(DB, user, questionId);
  const text = String(body?.note ?? '').trim();
  if (text.length > 2000) fail(400, 'too_long');
  if (!text) await DB.prepare(`DELETE FROM question_notes WHERE user_id = ?1 AND question_id = ?2`).bind(user.id, questionId).run();
  else
    await DB.prepare(
      `INSERT INTO question_notes (user_id, question_id, body) VALUES (?1, ?2, ?3)
       ON CONFLICT (user_id, question_id) DO UPDATE SET body = excluded.body, updated_at = (unixepoch() * 1000)`,
    ).bind(user.id, questionId, text).run();
  return getNote(DB, user, questionId);
}

export async function reportQuestion(/** @type {D1Database} */ DB, /** @type {any} */ user, /** @type {string} */ questionId, /** @type {any} */ body, now = Date.now()) {
  await visible(DB, user, questionId);
  if (!KINDS.includes(body?.kind)) fail(400, 'invalid_kind');
  const text = String(body?.body ?? '').trim();
  if (text.length > 1000) fail(400, 'too_long');
  const today = /** @type {any} */ (await DB.prepare(`SELECT count(*) AS n FROM question_reports WHERE user_id = ?1 AND created_at > ?2`).bind(user.id, now - 86_400_000).first());
  if (today.n >= 20) fail(429, 'too_many');
  await DB.prepare(`INSERT INTO question_reports (id, user_id, question_id, kind, body, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)`).bind(crypto.randomUUID(), user.id, questionId, body.kind, text || null, now).run();
  return { saved: true };
}

/** Which questions this user looks after: SQL on `q`, with ?1 as their id. */
const mine = (/** @type {any} */ user) => (user.role === 'admin' ? '?1 IS NOT NULL' : `q.school_id IN (SELECT school_id FROM school_members WHERE user_id = ?1 AND role IN ('teacher', 'school_admin'))`);

/** Open reports on questions this user can fix, newest first. */
export async function listReports(/** @type {D1Database} */ DB, /** @type {any} */ user) {
  if (!['teacher', 'admin'].includes(user.role)) fail(403, 'forbidden');
  const r = await DB.prepare(
    `SELECT r.id, r.kind, r.body, r.created_at AS createdAt, q.id AS questionId, q.source_ref AS ref, s.code AS subjectCode, s.name AS subjectName, u.name AS reporter
       FROM question_reports r JOIN questions q ON q.id = r.question_id JOIN subjects s ON s.id = q.subject_id LEFT JOIN users u ON u.id = r.user_id
      WHERE r.status = 'open' AND ${mine(user)} ORDER BY r.created_at DESC LIMIT 200`,
  ).bind(user.id).all();
  return { reports: r.results };
}

export async function resolveReport(/** @type {D1Database} */ DB, /** @type {any} */ user, /** @type {string} */ id, now = Date.now()) {
  if (!['teacher', 'admin'].includes(user.role)) fail(403, 'forbidden');
  const r = await DB.prepare(
    `UPDATE question_reports SET status = 'resolved', resolved_by = ?1, resolved_at = ?3
      WHERE id = ?2 AND question_id IN (SELECT q.id FROM questions q WHERE ${mine(user)})`,
  ).bind(user.id, id, now).run();
  if (!r.meta.changes) fail(404, 'not_found');
  return listReports(DB, user);
}
