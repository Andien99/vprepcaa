// Teachers marking homework (/marking/): every hand-in for one homework, the student's working
// beside the solution, marks and a comment per question, and feedback on the whole thing.
//   sheet    the homework, its questions and each student's answers and marks
//   save     the teacher's marks; the student sees them straight away
//   reopen   gives it back to the student to have another go
import { ProfileError, taughtClass } from './profile.js';
import { optionsFor } from './practice.js';
import { SRS_DAYS } from './daily.js';
import { workedIn } from './working.js';

const DAY = 86_400_000;
const fail = (/** @type {number} */ status, /** @type {string} */ code) => {
  throw new ProfileError(status, code);
};
/** @typedef {{ id: string, role: string }} User */

/**
 * @param {D1Database} DB
 * @param {User} user
 * @param {string} id assignment id
 */
export async function markingSheet(DB, user, id) {
  const a = /** @type {any} */ (
    await DB.prepare(
      `SELECT a.id, a.class_id AS classId, a.title, a.due_at AS dueAt, a.status, a.solutions_visibility AS solutionsVisibility, c.name AS className, s.code AS subjectCode, s.name AS subjectName
         FROM assignments a JOIN classes c ON c.id = a.class_id JOIN subjects s ON s.id = c.subject_id WHERE a.id = ?1`,
    ).bind(id).first()
  );
  if (!a) fail(404, 'not_found');
  await taughtClass(DB, /** @type {any} */ (user), a.classId);
  const [qs, students, attempts] = await DB.batch([
    DB.prepare(
      `SELECT q.id, q.source_ref AS ref, q.format, coalesce(aq.marks_override, q.marks) AS marks, q.correct_option AS correctOption, q.subject_id AS subjectId, q.state_pct_correct AS statePct,
              q.image_key IS NOT NULL AS image, q.solution_key IS NOT NULL AS hasSolution, t.title AS topic
         FROM assignment_questions aq JOIN questions q ON q.id = aq.question_id
         LEFT JOIN question_topics qt ON qt.question_id = q.id AND qt.is_primary = 1 LEFT JOIN topics t ON t.id = qt.topic_id
        WHERE aq.assignment_id = ?1 ORDER BY aq.position`,
    ).bind(id),
    DB.prepare(
      `SELECT u.id, u.name, u.first_name AS firstName, u.last_name AS lastName, s.id AS submissionId, s.status, s.submitted_at AS submittedAt, s.is_late AS late, s.score, s.max_score AS maxScore,
              s.feedback_md AS feedback, s.marked_at AS markedAt
         FROM class_members m JOIN users u ON u.id = m.user_id LEFT JOIN assignment_submissions s ON s.assignment_id = ?1 AND s.student_id = u.id
        WHERE m.class_id = ?2 AND m.role = 'student' AND u.status = 'active' ORDER BY coalesce(u.last_name, u.name), u.first_name`,
    ).bind(id, a.classId),
    DB.prepare(
      `SELECT x.user_id AS userId, x.question_id AS q, x.selected_option AS selected, x.marks_awarded AS marks, x.marked_by AS markedBy, x.response_json AS response
         FROM question_attempts x JOIN assignment_submissions s ON s.id = x.submission_id WHERE s.assignment_id = ?1 ORDER BY x.submitted_at, x.rowid`,
    ).bind(id),
  ]);
  const worked = await workedIn(DB, `hw:${id}`);
  /** @type {Map<string, any>} */ const answers = new Map();
  for (const x of /** @type {any[]} */ (attempts.results)) {
    const r = x.response ? JSON.parse(x.response) : {};
    const before = answers.get(`${x.userId}:${x.q}`);
    // A teacher's mark has no choice of its own, so keep the student's.
    answers.set(`${x.userId}:${x.q}`, { selected: x.selected ?? before?.selected ?? null, marks: x.marks, markedBy: x.markedBy, parts: r.parts ?? null, comment: r.comment ?? null });
  }
  const questions = /** @type {any[]} */ (qs.results).map((q) => ({ ...q, image: q.image ? `/api/v1/questions/${encodeURIComponent(q.id)}/image` : null, hasSolution: !!q.hasSolution, options: q.format === 'multiple_choice' ? optionsFor(q.subjectId) : null }));
  return {
    homework: { ...a, maxScore: questions.reduce((n, q) => n + q.marks, 0) },
    questions,
    students: /** @type {any[]} */ (students.results).map((s) => ({
      id: s.id,
      name: s.firstName && s.lastName ? `${s.firstName} ${s.lastName}` : s.name,
      status: s.status ?? 'not_started',
      submittedAt: s.submittedAt, late: !!s.late, score: s.score, maxScore: s.maxScore, feedback: s.feedback ?? '', markedAt: s.markedAt,
      answers: Object.fromEntries(questions.map((q) => [q.id, answers.get(`${s.id}:${q.id}`) ?? null]).filter(([, v]) => v)),
      worked: worked.filter((w) => w.userId === s.id).map((w) => w.questionId),
    })),
  };
}

async function submission(/** @type {D1Database} */ DB, /** @type {User} */ user, /** @type {string} */ id, /** @type {string} */ studentId) {
  const s = /** @type {any} */ (
    await DB.prepare(`SELECT a.class_id AS classId, s.id, s.status FROM assignments a LEFT JOIN assignment_submissions s ON s.assignment_id = a.id AND s.student_id = ?2 WHERE a.id = ?1`).bind(id, studentId).first()
  );
  if (!s) fail(404, 'not_found');
  await taughtClass(DB, /** @type {any} */ (user), s.classId);
  if (!s.id || s.status === 'in_progress') fail(409, 'not_handed_in');
  return s;
}

/**
 * Saves the teacher's marks and returns the homework to the student.
 * @param {D1Database} DB
 * @param {User} user
 * @param {string} id
 * @param {string} studentId
 * @param {{ marks?: Record<string, { marks: number, parts?: number[] | null, comment?: string | null }>, feedback?: string }} body
 */
export async function saveMarking(DB, user, id, studentId, body, now = Date.now()) {
  const sub = await submission(DB, user, id, studentId);
  const sheet = await markingSheet(DB, user, id);
  const student = /** @type {any} */ (sheet.students.find((s) => s.id === studentId));
  if (!student) fail(404, 'not_found');
  const feedback = String(body?.feedback ?? '').trim();
  if (feedback.length > 4000) fail(400, 'invalid_feedback');

  const prev = new Map(
    /** @type {any[]} */ (
      (await DB.prepare(`SELECT question_id AS q, srs_step AS step FROM student_progress WHERE user_id = ?1 AND question_id IN (SELECT value FROM json_each(?2))`).bind(studentId, JSON.stringify(sheet.questions.map((q) => q.id))).all()).results
    ).map((r) => [r.q, r.step]),
  );
  let score = 0;
  const rows = [];
  for (const q of sheet.questions) {
    const had = student.answers[q.id];
    const m = body?.marks?.[q.id];
    if (!m) {
      // Multiple choice marks itself, and one with no answer gets nothing.
      if (!had && q.format !== 'multiple_choice') fail(400, 'unmarked_questions');
      score += Math.min(q.marks, had?.marks ?? 0);
      continue;
    }
    const v = Math.round(Number(m.marks) * 2) / 2;
    if (!Number.isFinite(v) || v < 0 || v > q.marks) fail(400, 'invalid_marks');
    const comment = String(m.comment ?? '').trim();
    if (comment.length > 1000) fail(400, 'invalid_comment');
    score += v;
    const parts = Array.isArray(m.parts) ? m.parts.slice(0, 30).map((x) => Math.max(0, Number(x) || 0)) : null;
    if (had && had.markedBy === 'teacher' && had.marks === v && (had.comment ?? '') === comment) continue; // nothing new
    if (had && q.format === 'multiple_choice' && had.marks === v && !comment && !had.comment) continue;
    const full = v >= q.marks;
    // Marking isn't another go at the question: the review step only resets when marks were lost.
    const step = full ? Math.max(1, Math.min(prev.get(q.id) ?? 1, SRS_DAYS.length)) : 0;
    const days = full ? SRS_DAYS[step - 1] : 1;
    rows.push({ id: crypto.randomUUID(), q: q.id, m: v, of: q.marks, full: full ? 1 : 0, r: JSON.stringify({ ...(parts ? { parts } : {}), ...(comment ? { comment } : {}) }), step, days, due: now + days * DAY });
  }
  const j = JSON.stringify(rows);
  await DB.batch([
    ...(rows.length
      ? [
          DB.prepare(
            `INSERT INTO question_attempts (id, user_id, question_id, class_id, submission_id, source, response_json, marks_awarded, marks_available, is_correct, marked_by, submitted_at)
             SELECT value ->> 'id', ?1, value ->> 'q', ?4, ?5, 'assignment', value ->> 'r', value ->> 'm', value ->> 'of', value ->> 'full', 'teacher', ?3 FROM json_each(?2)`,
          ).bind(studentId, j, now, sheet.homework.classId, sub.id),
          DB.prepare(
            `INSERT INTO student_progress (user_id, question_id, attempts_count, correct_count, best_marks, last_marks, first_attempted_at, last_attempted_at, srs_step, srs_interval_days, srs_due_at, on_fix_list)
             SELECT ?1, value ->> 'q', 1, value ->> 'full', value ->> 'm', value ->> 'm', ?3, ?3, value ->> 'step', value ->> 'days', value ->> 'due', 1 - (value ->> 'full') FROM json_each(?2) WHERE true
             ON CONFLICT (user_id, question_id) DO UPDATE SET best_marks = max(coalesce(best_marks, 0), excluded.best_marks), last_marks = excluded.last_marks,
               srs_step = excluded.srs_step, srs_interval_days = excluded.srs_interval_days, srs_due_at = excluded.srs_due_at, on_fix_list = excluded.on_fix_list`,
          ).bind(studentId, j, now),
        ]
      : []),
    DB.prepare(`UPDATE assignment_submissions SET status = 'marked', score = ?2, max_score = ?3, feedback_md = ?4, marked_by = ?5, marked_at = ?6 WHERE id = ?1`).bind(sub.id, Math.min(score, sheet.homework.maxScore), sheet.homework.maxScore, feedback || null, user.id, now),
  ]);
  return markingSheet(DB, user, id);
}

/** Gives handed-in homework back so the student can change it and hand it in again. */
export async function reopenHomework(/** @type {D1Database} */ DB, /** @type {User} */ user, /** @type {string} */ id, /** @type {string} */ studentId, /** @type {any} */ body) {
  const sub = await submission(DB, user, id, studentId);
  const note = String(body?.feedback ?? '').trim().slice(0, 4000);
  await DB.prepare(`UPDATE assignment_submissions SET status = 'in_progress', submitted_at = NULL, is_late = 0, score = NULL, marked_at = NULL, marked_by = NULL, feedback_md = ?2 WHERE id = ?1`).bind(sub.id, note || null).run();
  return markingSheet(DB, user, id);
}
