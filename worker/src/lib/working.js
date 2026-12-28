// Saved working for homework and practice exams (migration 0014): ink, a typed answer and
// photos of paper working. Rows in question_workings, files in the private bucket:
//   w/<user>/<context>/<question>/ink.json   w/<user>/<context>/<question>/<photo id>
// A context is 'hw:<assignment id>' or 'ex:<sitting id>'. Students write their own until it's
// handed in; the teacher of the homework's class can read it.
import { PracticeError } from './practice.js';
import { taughtClass } from './profile.js';

export const MAX_INK = 2_000_000;
export const MAX_PHOTO = 4_000_000;
export const MAX_PHOTOS = 4;
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const fail = (/** @type {number} */ status, /** @type {string} */ code) => {
  throw new PracticeError(status, code);
};
/** @typedef {{ DB: D1Database, CONTENT: R2Bucket }} Env */
/** @typedef {{ kind: string, id: string, questionId: string, studentId?: string | null }} Ref */

const contextOf = (/** @type {Ref} */ r) => (r.kind === 'homework' ? `hw:${r.id}` : r.kind === 'exam' ? `ex:${r.id}` : fail(404, 'not_found'));

/** Checks who's asking; returns whose working it is. */
async function access(/** @type {Env} */ env, /** @type {any} */ user, /** @type {Ref} */ r, write = false, now = Date.now()) {
  const { DB } = env;
  const context = /** @type {string} */ (contextOf(r));
  if (r.studentId && r.studentId !== user.id) {
    // A teacher looking at a student's homework.
    if (write || r.kind !== 'homework') fail(403, 'forbidden');
    const a = /** @type {any} */ (await DB.prepare(`SELECT class_id AS classId FROM assignments WHERE id = ?1`).bind(r.id).first());
    if (!a) fail(404, 'not_found');
    await taughtClass(DB, user, a.classId);
    return { context, owner: r.studentId };
  }
  if (r.kind === 'exam') {
    const s = /** @type {any} */ (await DB.prepare(`SELECT submitted_at AS submittedAt, questions_json AS questions FROM exam_sittings WHERE id = ?1 AND user_id = ?2`).bind(r.id, user.id).first());
    if (!s || !JSON.parse(s.questions).includes(r.questionId)) fail(404, 'not_found');
    if (write && s.submittedAt) fail(409, 'already_submitted');
    return { context, owner: user.id };
  }
  const a = /** @type {any} */ (
    await DB.prepare(
      `SELECT a.id, a.due_at AS dueAt, a.allow_late AS allowLate, a.status, s.status AS submission
         FROM assignments a JOIN assignment_questions aq ON aq.assignment_id = a.id AND aq.question_id = ?2
         JOIN classes c ON c.id = a.class_id AND c.is_archived = 0
         JOIN class_members m ON m.class_id = a.class_id AND m.user_id = ?3 AND m.role = 'student'
         LEFT JOIN assignment_submissions s ON s.assignment_id = a.id AND s.student_id = ?3
        WHERE a.id = ?1 AND a.status IN ('published', 'closed') AND (a.opens_at IS NULL OR a.opens_at <= ?4)`,
    ).bind(r.id, r.questionId, user.id, now).first()
  );
  if (!a) fail(404, 'not_found');
  if (write) {
    if (a.submission && a.submission !== 'in_progress') fail(409, 'already_submitted');
    if (a.dueAt != null && a.dueAt < now && !a.allowLate) fail(409, 'homework_closed');
    if (!a.submission)
      await DB.prepare(`INSERT INTO assignment_submissions (id, assignment_id, student_id, status, started_at) VALUES (?1, ?2, ?3, 'in_progress', ?4) ON CONFLICT (assignment_id, student_id) DO NOTHING`).bind(crypto.randomUUID(), r.id, user.id, now).run();
  }
  return { context, owner: user.id };
}

const rowFor = (/** @type {D1Database} */ DB, /** @type {string} */ owner, /** @type {string} */ context, /** @type {string} */ q) =>
  /** @type {Promise<any>} */ (DB.prepare(`SELECT ink_key AS inkKey, typed, photos_json AS photos, updated_at AS updatedAt FROM question_workings WHERE user_id = ?1 AND context = ?2 AND question_id = ?3`).bind(owner, context, q).first());
const base = (/** @type {string} */ owner, /** @type {string} */ context, /** @type {string} */ q) => `w/${owner}/${context}/${q}`;

export async function getWork(/** @type {Env} */ env, /** @type {any} */ user, /** @type {Ref} */ r) {
  const { context, owner } = await access(env, user, r);
  const row = await rowFor(env.DB, owner, context, r.questionId);
  if (!row) return { strokes: [], typed: '', photos: [], updatedAt: null };
  const obj = row.inkKey ? await env.CONTENT.get(row.inkKey) : null;
  return { strokes: obj ? await obj.json() : [], typed: row.typed ?? '', photos: JSON.parse(row.photos).map((/** @type {any} */ p) => ({ id: p.id })), updatedAt: row.updatedAt };
}

/** Ink strokes in the shape InkPad draws, rounded and checked. */
function cleanStrokes(/** @type {unknown} */ raw) {
  if (!Array.isArray(raw)) return [];
  const n = (/** @type {any} */ v, /** @type {number} */ dp) => Math.round((Number(v) || 0) * 10 ** dp) / 10 ** dp;
  return raw
    .slice(0, 5000)
    .filter((s) => Array.isArray(s?.p) && s.p.length)
    .map((s) => ({ c: /^#[0-9a-f]{6}$/i.test(s.c) ? s.c : '#14243A', w: Math.min(12, Math.max(0.5, Number(s.w) || 2.2)), p: s.p.filter(Array.isArray).map((/** @type {any[]} */ p) => [n(p[0], 4), n(p[1], 4), n(p[2], 2)]) }));
}

export async function saveWork(/** @type {Env} */ env, /** @type {any} */ user, /** @type {Ref} */ r, /** @type {string} */ text) {
  if (user.role !== 'student') fail(403, 'students_only');
  if (text.length > MAX_INK) fail(413, 'too_big');
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    fail(400, 'bad_json');
  }
  const typed = String(body?.typed ?? '').trim();
  if (typed.length > 8000) fail(400, 'too_long');
  const strokes = cleanStrokes(body?.strokes);
  const { context, owner } = await access(env, user, r, true);
  const key = strokes.length ? `${base(owner, context, r.questionId)}/ink.json` : null;
  if (key) await env.CONTENT.put(key, JSON.stringify(strokes), { httpMetadata: { contentType: 'application/json' } });
  await env.DB.prepare(
    `INSERT INTO question_workings (user_id, context, question_id, ink_key, typed) VALUES (?1, ?2, ?3, ?4, ?5)
     ON CONFLICT (user_id, context, question_id) DO UPDATE SET ink_key = excluded.ink_key, typed = excluded.typed, updated_at = (unixepoch() * 1000)`,
  ).bind(owner, context, r.questionId, key, typed || null).run();
  return { saved: true };
}

export async function addPhoto(/** @type {Env} */ env, /** @type {any} */ user, /** @type {Ref} */ r, /** @type {ArrayBuffer} */ data, /** @type {string} */ type) {
  if (user.role !== 'student') fail(403, 'students_only');
  if (!PHOTO_TYPES.includes(type)) fail(415, 'not_an_image');
  if (!data.byteLength || data.byteLength > MAX_PHOTO) fail(413, 'too_big');
  const { context, owner } = await access(env, user, r, true);
  const id = crypto.randomUUID();
  const key = `${base(owner, context, r.questionId)}/${id}`;
  await env.CONTENT.put(key, data, { httpMetadata: { contentType: type } });
  // Appended in one statement, so two photos added at once are both kept.
  const res = await env.DB.prepare(
    `INSERT INTO question_workings (user_id, context, question_id, photos_json) VALUES (?1, ?2, ?3, json_array(json(?4)))
     ON CONFLICT (user_id, context, question_id) DO UPDATE SET photos_json = json_insert(photos_json, '$[#]', json(?4)), updated_at = (unixepoch() * 1000)
       WHERE json_array_length(photos_json) < ?5`,
  ).bind(owner, context, r.questionId, JSON.stringify({ id, key, type }), MAX_PHOTOS).run();
  if (!res.meta.changes) {
    await env.CONTENT.delete(key);
    fail(409, 'too_many_photos');
  }
  return { photo: { id } };
}

export async function removePhoto(/** @type {Env} */ env, /** @type {any} */ user, /** @type {Ref} */ r, /** @type {string} */ photoId) {
  const { context, owner } = await access(env, user, r, true);
  const row = await rowFor(env.DB, owner, context, r.questionId);
  const list = /** @type {any[]} */ (JSON.parse(row?.photos ?? '[]'));
  const p = list.find((x) => x.id === photoId);
  if (!p) fail(404, 'not_found');
  await env.DB.prepare(`UPDATE question_workings SET photos_json = ?4, updated_at = (unixepoch() * 1000) WHERE user_id = ?1 AND context = ?2 AND question_id = ?3`).bind(owner, context, r.questionId, JSON.stringify(list.filter((x) => x !== p))).run();
  await env.CONTENT.delete(p.key);
  return { photos: list.filter((x) => x !== p).map((x) => ({ id: x.id })) };
}

/** The photo's object from the bucket. */
export async function getPhoto(/** @type {Env} */ env, /** @type {any} */ user, /** @type {Ref} */ r, /** @type {string} */ photoId) {
  const { context, owner } = await access(env, user, r);
  const row = await rowFor(env.DB, owner, context, r.questionId);
  const p = /** @type {any[]} */ (JSON.parse(row?.photos ?? '[]')).find((x) => x.id === photoId);
  const obj = p ? await env.CONTENT.get(p.key) : null;
  if (!obj) fail(404, 'not_found');
  return { obj: /** @type {R2ObjectBody} */ (obj), type: p.type };
}

/** Question ids that have any saved working in a context, per student. */
export async function workedIn(/** @type {D1Database} */ DB, /** @type {string} */ context, /** @type {string | null} */ userId = null) {
  const r = await DB.prepare(
    `SELECT user_id AS userId, question_id AS questionId FROM question_workings
      WHERE context = ?1 AND (?2 IS NULL OR user_id = ?2) AND (ink_key IS NOT NULL OR typed IS NOT NULL OR photos_json <> '[]')`,
  ).bind(context, userId).all();
  return /** @type {{ userId: string, questionId: string }[]} */ (r.results);
}

/** Deletes everything saved in a context (a practice exam that was thrown away). */
export async function clearWork(/** @type {Env} */ env, /** @type {string} */ owner, /** @type {string} */ context) {
  const r = await env.DB.prepare(`SELECT ink_key AS inkKey, photos_json AS photos FROM question_workings WHERE user_id = ?1 AND context = ?2`).bind(owner, context).all();
  const keys = /** @type {any[]} */ (r.results).flatMap((x) => [x.inkKey, ...JSON.parse(x.photos).map((/** @type {any} */ p) => p.key)]).filter(Boolean);
  await env.DB.prepare(`DELETE FROM question_workings WHERE user_id = ?1 AND context = ?2`).bind(owner, context).run();
  for (let i = 0; i < keys.length; i += 1000) await env.CONTENT.delete(keys.slice(i, i + 1000));
}
