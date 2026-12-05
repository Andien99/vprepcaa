// Teachers setting homework: pick questions from the bank for one of their classes,
// give it a title and due date, and publish it. Students see published homework on
// their dashboard and do it in /practice/?assignment=<id> (practice.js).
//   list     the class's homework, newest first, with hand-in counts
//   get      one homework with its questions, for editing
//   create   publish (or save as a draft) a new homework
//   update   change the details; questions only until somebody has started it
//   close    stop taking hand-ins (re-open by publishing again)
//   remove   delete it, only while nobody has handed it in
import { ProfileError, taughtClass } from './profile.js';

export const MAX_QUESTIONS = 40;
const VISIBILITY = ['after_submit', 'after_due', 'never'];
const DAY = 86_400_000;

const fail = (/** @type {number} */ status, /** @type {string} */ code) => {
  throw new ProfileError(status, code);
};
const clean = (/** @type {unknown} */ v) => String(v ?? '').replace(/\s+/g, ' ').trim();

/** @typedef {{ id: string, role: string, name?: string, email?: string }} User */

/** The homework and its class, if this user teaches that class (or is an admin). */
async function ownHomework(/** @type {D1Database} */ DB, /** @type {User} */ user, /** @type {string} */ id) {
  /** @type {any} */
  const a = await DB.prepare(
    `SELECT a.id, a.class_id AS classId, a.title, a.instructions_md AS instructions, a.status, a.opens_at AS opensAt, a.due_at AS dueAt,
            a.allow_late AS allowLate, a.solutions_visibility AS solutionsVisibility, a.published_at AS publishedAt,
            (SELECT count(*) FROM assignment_submissions s WHERE s.assignment_id = a.id) AS started,
            (SELECT count(*) FROM assignment_submissions s WHERE s.assignment_id = a.id AND s.status <> 'in_progress') AS handedIn
       FROM assignments a WHERE a.id = ?1`,
  )
    .bind(id)
    .first();
  if (!a) fail(404, 'not_found');
  await taughtClass(DB, /** @type {any} */ (user), a.classId);
  return a;
}

/**
 * Checks the homework fields. `partial` allows leaving fields out (updates).
 * @param {any} b
 * @param {number} now
 */
function readFields(b, now, partial = false) {
  /** @type {Record<string, any>} */
  const out = {};
  if (!partial || b.title !== undefined) {
    const title = clean(b.title);
    if (!title || title.length > 80) fail(400, 'invalid_title');
    out.title = title;
  }
  if (!partial || b.instructions !== undefined) {
    const ins = String(b.instructions ?? '').trim();
    if (ins.length > 2000) fail(400, 'invalid_instructions');
    out.instructions = ins || null;
  }
  if (!partial || b.dueAt !== undefined) {
    const due = b.dueAt == null || b.dueAt === '' ? null : Number(b.dueAt);
    if (due != null && (!Number.isFinite(due) || due < now - DAY || due > now + 366 * DAY)) fail(400, 'invalid_due');
    out.dueAt = due;
  }
  if (!partial || b.solutionsVisibility !== undefined) {
    const v = String(b.solutionsVisibility ?? 'after_submit');
    if (!VISIBILITY.includes(v)) fail(400, 'invalid_solutions');
    out.solutionsVisibility = v;
  }
  if (!partial || b.allowLate !== undefined) out.allowLate = b.allowLate === undefined ? true : !!b.allowLate;
  return out;
}

/** Questions the class may be given: its subject, active, shared or the class's school's. */
async function checkQuestions(/** @type {D1Database} */ DB, /** @type {string} */ classId, /** @type {unknown} */ raw) {
  if (!Array.isArray(raw)) fail(400, 'questions_required');
  const ids = [...new Set(/** @type {unknown[]} */ (raw).map((x) => String(x)))];
  if (!ids.length) fail(400, 'questions_required');
  if (ids.length > MAX_QUESTIONS) fail(400, 'too_many_questions');
  const marks = ids.map(() => '?').join(',');
  const rows = /** @type {any[]} */ (
    (
      await DB.prepare(
        `SELECT q.id FROM questions q JOIN classes c ON c.id = ?1
          WHERE q.id IN (${marks}) AND q.subject_id = c.subject_id AND q.is_active = 1
            AND (q.school_id IS NULL OR q.school_id = c.school_id)`,
      )
        .bind(classId, ...ids)
        .all()
    ).results
  );
  if (rows.length !== ids.length) fail(400, 'invalid_questions');
  return ids;
}

const questionInserts = (/** @type {D1Database} */ DB, /** @type {string} */ assignmentId, /** @type {string[]} */ ids) =>
  ids.map((q, i) => DB.prepare(`INSERT INTO assignment_questions (id, assignment_id, question_id, position) VALUES (?1, ?2, ?3, ?4)`).bind(crypto.randomUUID(), assignmentId, q, i + 1));

/**
 * The class's homework, newest first.
 * @param {D1Database} DB
 */
export async function listHomework(DB, /** @type {User} */ user, /** @type {string} */ classId) {
  await taughtClass(DB, /** @type {any} */ (user), classId);
  const r = await DB.prepare(
    `SELECT a.id, a.title, a.status, a.due_at AS dueAt, a.published_at AS publishedAt, a.created_at AS createdAt,
            (SELECT count(*) FROM assignment_questions x WHERE x.assignment_id = a.id) AS questions,
            (SELECT coalesce(sum(coalesce(x.marks_override, q.marks)), 0) FROM assignment_questions x JOIN questions q ON q.id = x.question_id WHERE x.assignment_id = a.id) AS marks,
            (SELECT count(*) FROM assignment_submissions s WHERE s.assignment_id = a.id AND s.status <> 'in_progress') AS handedIn,
            (SELECT count(*) FROM assignment_submissions s WHERE s.assignment_id = a.id) AS started,
            (SELECT count(*) FROM class_members m WHERE m.class_id = a.class_id AND m.role = 'student') AS students
       FROM assignments a WHERE a.class_id = ?1
      ORDER BY a.status = 'draft' DESC, coalesce(a.due_at, a.created_at) DESC LIMIT 100`,
  )
    .bind(classId)
    .all();
  return { homework: r.results };
}

/**
 * One homework with its questions in order.
 * @param {D1Database} DB
 */
export async function getHomework(DB, /** @type {User} */ user, /** @type {string} */ id) {
  const a = await ownHomework(DB, user, id);
  const q = await DB.prepare(
    `SELECT q.id, q.source_ref AS ref, q.marks, q.format, q.difficulty, t.title AS topic
       FROM assignment_questions x JOIN questions q ON q.id = x.question_id
       LEFT JOIN question_topics qt ON qt.question_id = q.id AND qt.is_primary = 1
       LEFT JOIN topics t ON t.id = qt.topic_id
      WHERE x.assignment_id = ?1 ORDER BY x.position`,
  )
    .bind(id)
    .all();
  return { homework: { ...a, allowLate: !!a.allowLate, locked: a.started > 0, questions: q.results } };
}

/**
 * Creates homework for a class. Published straight away unless `draft` is set.
 * @param {D1Database} DB
 * @param {any} body { title, instructions?, dueAt?, solutionsVisibility?, allowLate?, questionIds: string[], draft? }
 */
export async function createHomework(DB, /** @type {User} */ user, /** @type {string} */ classId, body, now = Date.now()) {
  const cls = await taughtClass(DB, /** @type {any} */ (user), classId);
  if (cls.archived) fail(409, 'class_archived');
  const f = readFields(body ?? {}, now);
  const ids = await checkQuestions(DB, classId, body?.questionIds);
  const id = crypto.randomUUID();
  const draft = !!body?.draft;
  await DB.batch([
    DB.prepare(
      `INSERT INTO assignments (id, class_id, created_by, title, instructions_md, status, opens_at, due_at, allow_late, solutions_visibility, published_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)`,
    ).bind(id, classId, user.id, f.title, f.instructions, draft ? 'draft' : 'published', draft ? null : now, f.dueAt, f.allowLate ? 1 : 0, f.solutionsVisibility, draft ? null : now),
    ...questionInserts(DB, id, ids),
  ]);
  return getHomework(DB, user, id);
}

/**
 * Changes homework. Questions can change only until a student has started it.
 * `status`: 'published' publishes a draft (or re-opens closed homework), 'closed' stops hand-ins.
 * @param {D1Database} DB
 * @param {any} body
 */
export async function updateHomework(DB, /** @type {User} */ user, /** @type {string} */ id, body, now = Date.now()) {
  const a = await ownHomework(DB, user, id);
  const f = readFields(body ?? {}, now, true);
  /** @type {D1PreparedStatement[]} */
  const stmts = [];
  const sets = [];
  /** @type {any[]} */
  const vals = [];
  const col = /** @type {Record<string, string>} */ ({ title: 'title', instructions: 'instructions_md', dueAt: 'due_at', solutionsVisibility: 'solutions_visibility', allowLate: 'allow_late' });
  for (const [k, v] of Object.entries(f)) {
    vals.push(k === 'allowLate' ? (v ? 1 : 0) : v);
    sets.push(`${col[k]} = ?${vals.length}`);
  }
  if (body?.status !== undefined) {
    if (!['published', 'closed'].includes(body.status)) fail(400, 'invalid_status');
    if (body.status === 'closed' && a.status === 'draft') fail(409, 'not_published');
    vals.push(body.status);
    sets.push(`status = ?${vals.length}`);
    if (body.status === 'published' && !a.publishedAt) {
      vals.push(now);
      sets.push(`published_at = ?${vals.length}`, `opens_at = ?${vals.length}`);
    }
  }
  if (sets.length) {
    vals.push(now);
    sets.push(`updated_at = ?${vals.length}`);
    vals.push(id);
    stmts.push(DB.prepare(`UPDATE assignments SET ${sets.join(', ')} WHERE id = ?${vals.length}`).bind(...vals));
  }
  if (body?.questionIds !== undefined) {
    if (a.started > 0) fail(409, 'already_started');
    const ids = await checkQuestions(DB, a.classId, body.questionIds);
    stmts.push(DB.prepare(`DELETE FROM assignment_questions WHERE assignment_id = ?1`).bind(id), ...questionInserts(DB, id, ids));
  }
  if (stmts.length) await DB.batch(stmts);
  return getHomework(DB, user, id);
}

/** Deletes homework nobody has handed in yet. */
export async function removeHomework(/** @type {D1Database} */ DB, /** @type {User} */ user, /** @type {string} */ id) {
  const a = await ownHomework(DB, user, id);
  if (a.handedIn > 0) fail(409, 'has_hand_ins');
  await DB.prepare(`DELETE FROM assignments WHERE id = ?1`).bind(id).run();
  return { deleted: true };
}
