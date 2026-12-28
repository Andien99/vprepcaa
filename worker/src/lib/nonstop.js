// Non-stop practice: questions keep coming from the topics the student picked until they stop,
// and the topics can change at any point. Each go is a practice_runs row (migration 0015) that
// starts with its first answer; the answers are ordinary question_attempts with its run_id.
import { PracticeError, QUESTION_COLS, QUESTION_FROM, questionView } from './practice.js';
import { NOT_IN_OPEN_HOMEWORK } from './exams.js';

/** @typedef {{ id: string, role: string }} User */

/** How many questions are sent at a time. */
const BATCH = 6;
const LEVELS = ['easy', 'medium', 'hard'];

/**
 * The next few questions. Not tried yet first, then the ones left longest, with the topics
 * taking turns. `items` is empty once everything has come up in this go (`skip`).
 * @param {D1Database} DB
 * @param {User} user
 * @param {{ subject?: string, topics?: string, format?: string, level?: string, skip?: string }} p comma-separated ids
 */
export async function nextQuestions(DB, user, p, now = Date.now()) {
  if (user.role !== 'student') throw new PracticeError(403, 'students_only');
  const s = /** @type {any} */ (await DB.prepare(`SELECT id, code, name FROM subjects WHERE code = ?1`).bind(p.subject ?? '').first());
  if (!s) throw new PracticeError(404, 'not_found');
  const ids = (/** @type {string | undefined} */ x) => String(x ?? '').split(',').map((v) => v.trim()).filter(Boolean).slice(0, 400);
  const pool = /** @type {any[]} */ (
    (
      await DB.prepare(
        `SELECT ${QUESTION_COLS}, sp.last_attempted_at AS lastAt, sp.on_fix_list AS onFix ${QUESTION_FROM}
           JOIN v_student_chapter_access v ON v.chapter_id = t.chapter_id AND v.student_id = ?1 AND v.can_access = 1
           LEFT JOIN student_progress sp ON sp.question_id = q.id AND sp.user_id = ?1
          WHERE q.subject_id = ?2 AND q.is_active = 1 AND q.in_study_design = 1
            AND (q.school_id IS NULL OR q.school_id IN (SELECT school_id FROM school_members WHERE user_id = ?1))
            AND (?4 = '[]' OR t.id IN (SELECT value FROM json_each(?4)))
            AND (?5 = 'any' OR (?5 = 'mc') = (q.format = 'multiple_choice'))
            AND (?6 = 'any' OR q.difficulty = ?6)
            AND ${NOT_IN_OPEN_HOMEWORK('?3')}`,
      ).bind(user.id, s.id, now, JSON.stringify(ids(p.topics)), ['mc', 'written'].includes(String(p.format)) ? p.format : 'any', LEVELS.includes(String(p.level)) ? p.level : 'any').all()
    ).results
  );
  const skip = new Set(ids(p.skip));
  const mixed = pool.filter((q) => !skip.has(q.id)).map((q) => ({ q, r: q.lastAt ?? 0, x: Math.random() })).sort((a, z) => a.r - z.r || a.x - z.x).map((x) => x.q);
  /** @type {Map<string, any[]>} */ const piles = new Map();
  for (const q of mixed) piles.set(q.topicId, [...(piles.get(q.topicId) ?? []), q]);
  const turns = [...piles.values()].map((v) => ({ v, x: Math.random() })).sort((a, z) => a.x - z.x).map((x) => x.v);
  const out = [];
  for (let i = 0; out.length < BATCH && turns.some((t) => t.length > i); i++) for (const t of turns) if (t[i] && out.length < BATCH) out.push(t[i]);
  return {
    mode: 'nonstop',
    source: 'free',
    title: 'Non-stop practice',
    subject: { code: s.code, name: s.name },
    assignment: null,
    total: pool.length,
    items: out.map((q) => ({ ...questionView(q), topicId: q.topicId, kind: q.onFix ? 'fix' : q.lastAt ? 'retrieval' : 'new', done: false, last: null })),
  };
}

const RUN_COLS = `r.id, r.user_id AS studentId, r.started_at AS startedAt, r.last_at AS lastAt, count(a.id) AS questions, sum(a.marks_awarded) AS score, sum(a.marks_available) AS maxScore,
  sum(coalesce(a.duration_seconds, 0)) AS seconds, json_group_array(DISTINCT t.title) AS topics`;
const RUN_FROM = `FROM practice_runs r JOIN question_attempts a ON a.run_id = r.id LEFT JOIN question_topics qt ON qt.question_id = a.question_id AND qt.is_primary = 1 LEFT JOIN topics t ON t.id = qt.topic_id`;

function runView(/** @type {any} */ x) {
  const t = /** @type {string[]} */ (JSON.parse(x.topics)).filter(Boolean);
  return {
    id: x.id, studentId: x.studentId, student: x.student ?? '', kind: 'nonstop', title: t.length > 2 ? `${t[0]} and ${t.length - 1} more` : t.join(' and ') || 'Mixed topics', startedAt: x.startedAt, submittedAt: x.lastAt, timed: false,
    minutes: Math.max(1, Math.round(x.seconds / 60)), questions: x.questions, score: x.score, maxScore: x.maxScore, toMark: 0, pct: Math.round((100 * x.score) / x.maxScore),
  };
}

/** The student's own latest goes in a subject, for the dashboard. */
export async function myRuns(/** @type {D1Database} */ DB, /** @type {User} */ user, /** @type {string} */ code) {
  const r = await DB.prepare(`SELECT ${RUN_COLS} ${RUN_FROM} JOIN subjects s ON s.id = r.subject_id AND s.code = ?2 WHERE r.user_id = ?1 GROUP BY r.id ORDER BY r.started_at DESC LIMIT 3`).bind(user.id, code).all();
  return { runs: r.results.map(runView) };
}

/** A class's goes, newest first (the caller has checked the teacher). @param {string} studentId '' for everyone */
export async function classRuns(/** @type {D1Database} */ DB, /** @type {string} */ classId, /** @type {string} */ studentId) {
  const r = await DB.prepare(
    `SELECT ${RUN_COLS}, coalesce(u.first_name || ' ' || u.last_name, u.name) AS student ${RUN_FROM}
       JOIN classes c ON c.id = ?1 AND c.subject_id = r.subject_id
       JOIN class_members m ON m.class_id = c.id AND m.user_id = r.user_id AND m.role = 'student'
       JOIN users u ON u.id = r.user_id
      WHERE ?2 = '' OR r.user_id = ?2 GROUP BY r.id ORDER BY r.started_at DESC LIMIT 200`,
  ).bind(classId, studentId).all();
  return r.results.map(runView);
}

/** One go, answer by answer, or null. */
export async function classRun(/** @type {D1Database} */ DB, /** @type {string} */ classId, /** @type {string} */ id) {
  const [run, answers] = await DB.batch([
    DB.prepare(
      `SELECT ${RUN_COLS}, coalesce(u.first_name || ' ' || u.last_name, u.name) AS student ${RUN_FROM}
         JOIN classes c ON c.id = ?1 AND c.subject_id = r.subject_id
         JOIN class_members m ON m.class_id = c.id AND m.user_id = r.user_id AND m.role = 'student'
         JOIN users u ON u.id = r.user_id WHERE r.id = ?2 GROUP BY r.id`,
    ).bind(classId, id),
    DB.prepare(`SELECT ${QUESTION_COLS}, a.marks_awarded AS got, a.marks_available AS outOf, a.selected_option AS chose ${QUESTION_FROM} JOIN question_attempts a ON a.question_id = q.id WHERE a.run_id = ?1 ORDER BY a.submitted_at, a.rowid`).bind(id),
  ]);
  if (!run.results.length) return null;
  return {
    test: runView(run.results[0]),
    items: /** @type {any[]} */ (answers.results).map((q) => ({ id: q.id, ref: q.ref, topic: q.topic ?? null, format: q.format, of: q.outOf, got: q.got, chose: q.chose ?? null, answer: q.format === 'multiple_choice' ? (q.correctOption ?? null) : null })),
  };
}
