// Practice exams (/exams/): sit a past paper or SAC, or a set built to a length, timed like
// the real thing or with no clock (migration 0014).
//   list      the papers the student can sit, how they went, and any exam in progress
//   start     one sitting: its questions, reading time and time limit are fixed then
//   session   the same shape the practice screen gets for homework, plus `exam`
//   answer    a choice or a flag, kept on the sitting only
//   submit    multiple choice is marked and written to the student's record in one go;
//             written questions are self-marked afterwards against the solutions
// A student only ever gets questions in areas of study their teacher has opened, so a paper
// can be shorter than the original. The time limit shrinks with the marks.
import { PracticeError, QUESTION_COLS, QUESTION_FROM, questionView, optionsFor } from './practice.js';
import { SRS_DAYS } from './daily.js';
import { EXTRA_TIME } from './prefs.js';
import { clearWork, workedIn } from './working.js';
import { taughtClass } from './profile.js';

const DAY = 86_400_000;
/** Answers still count this long after time is up (a slow connection). */
export const GRACE_MS = 30_000;
export const READING_SECONDS = 15 * 60;
/** Minutes per mark: writing time over total marks in each VCAA exam. */
const PACE = /** @type {Record<string, Record<string, number>>} */ ({
  GEN34: { E1: 90 / 40, E2: 90 / 60 },
  MM34: { E1: 60 / 40, E2: 120 / 80 },
  SM34: { E1: 60 / 40, E2: 120 / 80 },
  CHEM34: { E1: 150 / 120, E2: 150 / 120 },
});
export const paceFor = (/** @type {string} */ code, /** @type {string | null} */ exam) => PACE[code]?.[exam ?? 'E2'] ?? 1.5;
export const CUSTOM_MINUTES = [15, 30, 45, 60, 90, 120];
/** How many questions a practice test by topic can have. */
export const TEST_COUNTS = [5, 10, 15, 20, 30];

const fail = (/** @type {number} */ status, /** @type {string} */ code) => {
  throw new PracticeError(status, code);
};
/** @typedef {{ id: string, role: string }} User */

const OPEN = `JOIN v_student_chapter_access v ON v.chapter_id = t.chapter_id AND v.student_id = ?1 AND v.can_access = 1`;
const SCHOOL = `(q.school_id IS NULL OR q.school_id IN (SELECT school_id FROM school_members WHERE user_id = ?1))`;
/** Paper order: Section A before B, MC before Q, Q2 before Q10. */
export const paperOrder = (/** @type {{ ref: string }} */ a, /** @type {{ ref: string }} */ b) => a.ref.localeCompare(b.ref, 'en', { numeric: true });

const deadline = (/** @type {any} */ s) => (s.limitSeconds == null ? null : s.startedAt + (s.readingSeconds + s.limitSeconds) * 1000);

/** The student's subjects (from their classes). */
async function mySubject(/** @type {D1Database} */ DB, /** @type {User} */ user, /** @type {string} */ code) {
  const s = /** @type {any} */ (
    await DB.prepare(
      `SELECT s.id, s.code, s.name FROM subjects s WHERE s.code = ?2 AND EXISTS (
         SELECT 1 FROM class_members m JOIN classes c ON c.id = m.class_id AND c.is_archived = 0 WHERE m.user_id = ?1 AND m.role = 'student' AND c.subject_id = s.id)`,
    ).bind(user.id, code).first()
  );
  if (!s) fail(404, 'not_found');
  return s;
}

/**
 * Papers and past sittings for one of the student's subjects.
 * @param {D1Database} DB
 * @param {User} user
 * @param {string} code subject code
 */
export async function listExams(DB, user, code, now = Date.now()) {
  if (user.role !== 'student') fail(403, 'students_only');
  const s = await mySubject(DB, user, code);
  const [papers, areas, sittings] = await DB.batch([
    DB.prepare(
      `SELECT p.id, p.name, p.code, p.source, p.year, p.exam,
              (SELECT count(*) FROM questions x WHERE x.paper_id = p.id AND x.is_active = 1) AS total,
              count(q.id) AS open, coalesce(sum(q.marks), 0) AS marks,
              coalesce(sum(q.format = 'multiple_choice'), 0) AS mc,
              count(sp.question_id) AS tried
         FROM papers p
         JOIN questions q ON q.paper_id = p.id AND q.is_active = 1 AND q.in_study_design = 1
         JOIN question_topics qt ON qt.question_id = q.id AND qt.is_primary = 1
         JOIN topics t ON t.id = qt.topic_id ${OPEN}
         LEFT JOIN student_progress sp ON sp.question_id = q.id AND sp.user_id = ?1
        WHERE p.subject_id = ?2 AND p.is_published = 1 AND (p.school_id IS NULL OR p.school_id IN (SELECT school_id FROM school_members WHERE user_id = ?1))
        GROUP BY p.id ORDER BY p.year DESC, p.exam, p.name`,
    ).bind(user.id, s.id),
    DB.prepare(
      `SELECT a.id, a.code, a.name, a.colour, count(DISTINCT q.id) AS open
         FROM study_areas a JOIN question_area_tags x ON x.study_area_id = a.id
         JOIN questions q ON q.id = x.question_id AND q.is_active = 1 AND q.in_study_design = 1
         JOIN question_topics qt ON qt.question_id = q.id AND qt.is_primary = 1
         JOIN topics t ON t.id = qt.topic_id ${OPEN}
        WHERE a.subject_id = ?2 AND ${SCHOOL} GROUP BY a.id ORDER BY a.position, a.name`,
    ).bind(user.id, s.id),
    DB.prepare(
      `SELECT id, paper_id AS paperId, title, started_at AS startedAt, submitted_at AS submittedAt, limit_seconds AS limitSeconds, reading_seconds AS readingSeconds,
              max_score AS maxScore, marks_json AS marks, json_array_length(questions_json) AS questions
         FROM exam_sittings WHERE user_id = ?1 AND subject_id = ?2 ORDER BY started_at DESC LIMIT 100`,
    ).bind(user.id, s.id),
  ]);
  const goes = /** @type {any[]} */ (sittings.results).map((x) => {
    const marks = /** @type {Record<string, number>} */ (JSON.parse(x.marks));
    const score = Object.values(marks).reduce((a, b) => a + b, 0);
    const toMark = x.submittedAt ? x.questions - Object.keys(marks).length : 0;
    const ends = deadline(x);
    return { id: x.id, paperId: x.paperId, title: x.title, startedAt: x.startedAt, submittedAt: x.submittedAt, endsAt: ends, timed: x.limitSeconds != null, timeUp: !x.submittedAt && ends != null && ends < now, score, maxScore: x.maxScore, questions: x.questions, toMark, pct: x.submittedAt && !toMark ? Math.round((100 * score) / x.maxScore) : null };
  });
  return {
    subject: { code: s.code, name: s.name },
    papers: /** @type {any[]} */ (papers.results).map((p) => ({ ...p, minutes: Math.max(5, Math.round(p.marks * paceFor(s.code, p.exam))) })),
    areas: areas.results,
    sittings: goes,
    custom: { minutes: CUSTOM_MINUTES },
  };
}

/**
 * Starts a sitting. Only one can be open at a time per subject.
 * @param {D1Database} DB
 * @param {User} user
 * @param {{ subject?: string, paperId?: string, custom?: { minutes?: number, count?: number, topics?: string[], level?: string, areas?: string[], format?: string, fresh?: boolean }, timed?: boolean, reading?: boolean, extra?: number }} b
 */
export async function startExam(DB, user, b, now = Date.now()) {
  if (user.role !== 'student') fail(403, 'students_only');
  const s = await mySubject(DB, user, String(b?.subject ?? ''));
  const open = /** @type {any} */ (await DB.prepare(`SELECT id, started_at AS startedAt, limit_seconds AS limitSeconds, reading_seconds AS readingSeconds FROM exam_sittings WHERE user_id = ?1 AND subject_id = ?2 AND submitted_at IS NULL LIMIT 1`).bind(user.id, s.id).first());
  if (open) {
    // One whose time ran out while they were away is handed in, and doesn't block a new one.
    const ends = deadline(open);
    if (ends == null || ends + GRACE_MS >= now) return { id: open.id, resumed: true };
    await submitExam(DB, user, open.id, now);
  }

  /** @type {any[]} */ let qs;
  let title;
  let minutes;
  let paperId = null;
  if (b.paperId) {
    const p = /** @type {any} */ (await DB.prepare(`SELECT id, name, exam, is_published AS live FROM papers WHERE id = ?1 AND subject_id = ?2`).bind(b.paperId, s.id).first());
    if (!p?.live) fail(404, 'not_found');
    qs = /** @type {any[]} */ (
      (await DB.prepare(`SELECT ${QUESTION_COLS} ${QUESTION_FROM} ${OPEN} WHERE q.paper_id = ?2 AND q.is_active = 1 AND q.in_study_design = 1 AND ${SCHOOL}`).bind(user.id, p.id).all()).results
    ).sort(paperOrder);
    paperId = p.id;
    title = p.name;
    minutes = qs.reduce((n, q) => n + q.marks, 0) * paceFor(s.code, p.exam);
  } else {
    const c = b.custom ?? {};
    minutes = CUSTOM_MINUTES.includes(Number(c.minutes)) ? Number(c.minutes) : 30;
    // A practice test by topic (from the dashboard) has a number of questions, not a length.
    const count = TEST_COUNTS.includes(Number(c.count)) ? Number(c.count) : 0;
    const topics = count && Array.isArray(c.topics) ? c.topics.map(String).slice(0, 100) : [];
    const level = count && ['easy', 'medium', 'hard'].includes(String(c.level)) ? String(c.level) : 'any';
    const areas = Array.isArray(c.areas) ? c.areas.map(String).slice(0, 20) : [];
    const pool = /** @type {any[]} */ (
      (
        await DB.prepare(
          `SELECT ${QUESTION_COLS}, sp.last_attempted_at AS lastAt ${QUESTION_FROM} ${OPEN} LEFT JOIN student_progress sp ON sp.question_id = q.id AND sp.user_id = ?1
            WHERE q.subject_id = ?2 AND q.is_active = 1 AND q.in_study_design = 1 AND ${SCHOOL}
              AND (?3 = '[]' OR EXISTS (SELECT 1 FROM question_area_tags x WHERE x.question_id = q.id AND x.study_area_id IN (SELECT value FROM json_each(?3))))
              AND (?4 = 'any' OR (?4 = 'mc') = (q.format = 'multiple_choice'))
              AND (?5 = '[]' OR t.id IN (SELECT value FROM json_each(?5)))
              AND (?6 = 'any' OR q.difficulty = ?6)
              -- Not while it's in homework they still have to do, or whose solutions are locked.
              AND NOT EXISTS (
                SELECT 1 FROM assignment_questions aq
                  JOIN assignments a ON a.id = aq.assignment_id AND a.status = 'published' AND (a.opens_at IS NULL OR a.opens_at <= ?7) AND (a.due_at IS NULL OR a.due_at > ?7)
                  JOIN class_members cm ON cm.class_id = a.class_id AND cm.user_id = ?1 AND cm.role = 'student'
                  LEFT JOIN assignment_submissions sb ON sb.assignment_id = a.id AND sb.student_id = ?1
                 WHERE aq.question_id = q.id AND NOT (coalesce(sb.status, 'in_progress') <> 'in_progress' AND a.solutions_visibility = 'after_submit'))`,
        ).bind(user.id, s.id, JSON.stringify(areas), ['mc', 'written'].includes(String(c.format)) ? c.format : 'any', JSON.stringify(topics), level, now).all()
      ).results
    );
    // Not tried yet first (when asked), then the ones left longest; shuffled within that.
    const rank = (/** @type {any} */ q) => (c.fresh === false ? 0 : q.lastAt ? 1 + q.lastAt / 1e14 : 0);
    const mixed = pool.map((q) => ({ q, r: rank(q), x: Math.random() })).sort((a, z) => a.r - z.r || a.x - z.x).map((x) => x.q);
    qs = [];
    let left = minutes;
    if (count) {
      // A turn for each topic, so every topic picked gets its share.
      /** @type {Map<string, any[]>} */ const piles = new Map();
      for (const q of mixed) piles.set(q.topicId, [...(piles.get(q.topicId) ?? []), q]);
      const turns = [...piles.values()];
      for (let i = 0; qs.length < count && turns.some((p) => p.length > i); i++) for (const p of turns) if (p[i] && qs.length < count) qs.push(p[i]);
      minutes = Math.max(5, Math.round(qs.reduce((n, q) => n + q.marks * paceFor(s.code, q.exam), 0)));
    } else for (const q of mixed) {
      const need = q.marks * paceFor(s.code, q.exam);
      if (need > left + 0.75) continue;
      qs.push(q);
      left -= need;
      if (left < 1 || qs.length >= 80) break;
    }
    // Multiple choice first, as in an exam, then written from short to long.
    qs.sort((a, z) => Number(z.format === 'multiple_choice') - Number(a.format === 'multiple_choice') || a.marks - z.marks);
    title = count ? testTitle(topics.length ? qs.map((q) => q.topic) : []) : `${minutes}-minute practice exam`;
  }
  if (!qs.length) fail(409, 'no_questions');
  const extra = EXTRA_TIME.includes(Number(b.extra)) ? Number(b.extra) : 0;
  const timed = b.timed !== false;
  const id = crypto.randomUUID();
  await DB.prepare(
    `INSERT INTO exam_sittings (id, user_id, subject_id, paper_id, title, questions_json, reading_seconds, limit_seconds, max_score, started_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`,
  ).bind(id, user.id, s.id, paperId, title, JSON.stringify(qs.map((q) => q.id)), timed && b.reading ? READING_SECONDS : 0, timed ? Math.max(300, Math.round(minutes * 60 * (1 + extra / 100))) : null, qs.reduce((n, q) => n + q.marks, 0), now).run();
  return { id, resumed: false };
}

/** "The normal distribution and 2 more", from the topics that made it in. */
function testTitle(/** @type {string[]} */ names) {
  const t = [...new Set(names.filter(Boolean))];
  if (!t.length) return 'Mixed practice test';
  return `Practice test: ${t[0]}${t.length === 2 ? ` and ${t[1]}` : t.length > 2 ? ` and ${t.length - 1} more` : ''}`;
}

async function own(/** @type {D1Database} */ DB, /** @type {User} */ user, /** @type {string} */ id) {
  const s = /** @type {any} */ (
    await DB.prepare(
      `SELECT e.id, e.title, e.paper_id AS paperId, e.questions_json AS questions, e.answers_json AS answers, e.marks_json AS marks, e.reading_seconds AS readingSeconds,
              e.limit_seconds AS limitSeconds, e.max_score AS maxScore, e.started_at AS startedAt, e.submitted_at AS submittedAt, s.code AS subjectCode, s.name AS subjectName
         FROM exam_sittings e JOIN subjects s ON s.id = e.subject_id WHERE e.id = ?1 AND e.user_id = ?2`,
    ).bind(id, user.id).first()
  );
  if (!s) fail(404, 'not_found');
  return { ...s, questions: /** @type {string[]} */ (JSON.parse(s.questions)), answers: /** @type {Record<string, { o?: string, f?: number }>} */ (JSON.parse(s.answers)), marks: /** @type {Record<string, number>} */ (JSON.parse(s.marks)) };
}

const questionsOf = async (/** @type {D1Database} */ DB, /** @type {string[]} */ ids) => {
  const r = await DB.prepare(`SELECT ${QUESTION_COLS}, q.state_avg AS stateAvg ${QUESTION_FROM} WHERE q.id IN (SELECT value FROM json_each(?1))`).bind(JSON.stringify(ids)).all();
  const by = new Map(/** @type {any[]} */ (r.results).map((q) => [q.id, q]));
  return ids.map((id) => by.get(id)).filter(Boolean);
};

/** The sitting for the practice screen. One left open past its time is handed in first. */
export async function examSession(/** @type {D1Database} */ DB, /** @type {User} */ user, /** @type {string} */ id, now = Date.now()) {
  let s = await own(DB, user, id);
  const ends = deadline(s);
  if (!s.submittedAt && ends != null && ends + GRACE_MS < now) {
    await submitExam(DB, user, id, now);
    s = await own(DB, user, id);
  }
  const done = !!s.submittedAt;
  const qs = await questionsOf(DB, s.questions);
  const worked = new Set((await workedIn(DB, `ex:${id}`, user.id)).map((x) => x.questionId));
  // The state's average over the questions the examiners' reports give one for.
  let stateGot = 0;
  let stateOf = 0;
  for (const q of qs) {
    const avg = q.stateAvg ?? (q.statePct != null && (q.format === 'multiple_choice' || q.marks === 1) ? (q.statePct / 100) * q.marks : null);
    if (avg == null) continue;
    stateGot += Math.min(q.marks, avg);
    stateOf += q.marks;
  }
  return {
    mode: 'assignment',
    source: 'free',
    title: s.title,
    subject: { code: s.subjectCode, name: s.subjectName },
    assignment: {
      id, exam: true, className: s.paperId ? 'Practice exam' : 'Practice test', instructions: null, feedback: null, dueAt: null, overdue: false,
      submitted: done, submittedAt: s.submittedAt, canSubmit: !done, solutionsVisible: done, solutionsVisibility: 'after_submit',
      score: done ? Object.values(s.marks).reduce((a, b) => a + b, 0) : null, maxScore: s.maxScore,
    },
    exam: {
      startedAt: s.startedAt, readingEndsAt: s.limitSeconds != null && s.readingSeconds ? s.startedAt + s.readingSeconds * 1000 : null, endsAt: ends, now,
      state: done && stateOf ? { got: Math.round(stateGot * 10) / 10, of: stateOf, pct: Math.round((100 * stateGot) / stateOf) } : null,
    },
    items: qs.map((q) => {
      const a = s.answers[q.id];
      const view = questionView(q);
      return {
        ...view,
        // The state average gives away how hard it is, so it waits until hand-in, like the exam.
        statePct: done ? view.statePct : null,
        kind: null, last: null, done: !!a?.o || s.marks[q.id] != null, flagged: !!a?.f, worked: worked.has(q.id),
        answer: a?.o || s.marks[q.id] != null ? { selectedOption: a?.o ?? null, ...(done && s.marks[q.id] != null ? { marks: s.marks[q.id], of: q.marks } : {}) } : null,
      };
    }),
  };
}

/** Saves a choice or a flag: { questionId, selectedOption?, flagged? }. */
export async function answerExam(/** @type {D1Database} */ DB, /** @type {User} */ user, /** @type {string} */ id, /** @type {any} */ b, now = Date.now()) {
  const s = await own(DB, user, id);
  const q = String(b?.questionId ?? '');
  if (!s.questions.includes(q)) fail(404, 'not_found');
  if (s.submittedAt) fail(409, 'already_submitted');
  const ends = deadline(s);
  if (ends != null && now > ends + GRACE_MS) fail(409, 'time_up');
  /** @type {[string, string][]} */ const sets = [];
  if (b.selectedOption !== undefined) {
    if (s.readingSeconds && s.limitSeconds != null && now < s.startedAt + s.readingSeconds * 1000 - 5000) fail(409, 'reading_time');
    const row = /** @type {any} */ (await DB.prepare(`SELECT subject_id AS subjectId, format FROM questions WHERE id = ?1`).bind(q).first());
    const o = String(b.selectedOption ?? '').toUpperCase();
    if (row?.format !== 'multiple_choice' || (o && !optionsFor(row.subjectId).includes(o))) fail(400, 'bad_option');
    sets.push(['o', o]);
  }
  if (b.flagged !== undefined) sets.push(['f', b.flagged ? '1' : '']);
  // One key at a time in SQL, so two quick saves can't overwrite each other.
  for (const [k, v] of sets)
    await DB.prepare(
      `UPDATE exam_sittings SET answers_json = json_patch(answers_json, ?3), updated_at = ?4 WHERE id = ?1 AND user_id = ?2 AND submitted_at IS NULL`,
    ).bind(id, user.id, JSON.stringify({ [q]: { [k]: v === '' ? null : k === 'f' ? 1 : v } }), now).run();
  return { saved: true };
}

/** Hands the exam in: marks the multiple choice and adds it to the student's record. */
export async function submitExam(/** @type {D1Database} */ DB, /** @type {User} */ user, /** @type {string} */ id, now = Date.now()) {
  const s = await own(DB, user, id);
  if (s.submittedAt) return { status: 'already_submitted' };
  const qs = await questionsOf(DB, s.questions);
  const ends = deadline(s);
  const at = ends != null ? Math.min(now, ends) : now;
  const prev = new Map(
    /** @type {any[]} */ (
      (await DB.prepare(`SELECT question_id AS q, srs_step AS step FROM student_progress WHERE user_id = ?1 AND question_id IN (SELECT value FROM json_each(?2))`).bind(user.id, JSON.stringify(s.questions)).all()).results
    ).map((r) => [r.q, r.step]),
  );
  /** @type {Record<string, number>} */ const marks = {};
  const rows = [];
  for (const q of qs) {
    if (q.format !== 'multiple_choice') continue;
    const o = s.answers[q.id]?.o;
    if (!o || !q.correctOption) {
      marks[q.id] = 0;
      continue;
    }
    const full = o === q.correctOption;
    marks[q.id] = full ? q.marks : 0;
    const step = full ? Math.min((prev.get(q.id) ?? 0) + 1, SRS_DAYS.length) : 0;
    const days = full ? SRS_DAYS[step - 1] : 1;
    rows.push({ id: crypto.randomUUID(), q: q.id, o, m: marks[q.id], of: q.marks, full: full ? 1 : 0, redo: prev.has(q.id) ? 1 : 0, step, days, due: at + days * DAY });
  }
  const j = JSON.stringify(rows);
  const claimed = await DB.prepare(`UPDATE exam_sittings SET submitted_at = ?3, marks_json = ?4, updated_at = ?3 WHERE id = ?1 AND user_id = ?2 AND submitted_at IS NULL`).bind(id, user.id, at, JSON.stringify(marks)).run();
  if (!claimed.meta.changes) return { status: 'already_submitted' };
  if (rows.length)
    await DB.batch([
      DB.prepare(
        `INSERT INTO question_attempts (id, user_id, question_id, source, selected_option, marks_awarded, marks_available, is_correct, marked_by, is_redo, submitted_at)
         SELECT value ->> 'id', ?1, value ->> 'q', 'free', value ->> 'o', value ->> 'm', value ->> 'of', value ->> 'full', 'auto', value ->> 'redo', ?3 FROM json_each(?2)`,
      ).bind(user.id, j, at),
      DB.prepare(
        `INSERT INTO student_progress (user_id, question_id, attempts_count, correct_count, best_marks, last_marks, first_attempted_at, last_attempted_at, srs_step, srs_interval_days, srs_due_at, on_fix_list)
         SELECT ?1, value ->> 'q', 1, value ->> 'full', value ->> 'm', value ->> 'm', ?3, ?3, value ->> 'step', value ->> 'days', value ->> 'due', 1 - (value ->> 'full') FROM json_each(?2) WHERE true
         ON CONFLICT (user_id, question_id) DO UPDATE SET
           attempts_count = attempts_count + 1, correct_count = correct_count + excluded.correct_count,
           best_marks = max(coalesce(best_marks, 0), excluded.best_marks), last_marks = excluded.last_marks, last_attempted_at = excluded.last_attempted_at,
           srs_step = excluded.srs_step, srs_interval_days = excluded.srs_interval_days, srs_due_at = excluded.srs_due_at, on_fix_list = excluded.on_fix_list`,
      ).bind(user.id, j, at),
    ]);
  return { status: 'submitted' };
}

/** After hand-in, a written question's self-mark also counts towards the exam's score. */
export async function markExam(/** @type {D1Database} */ DB, /** @type {User} */ user, /** @type {string} */ id, /** @type {string} */ questionId, /** @type {number} */ marks) {
  await DB.prepare(`UPDATE exam_sittings SET marks_json = json_patch(marks_json, ?3), updated_at = (unixepoch() * 1000) WHERE id = ?1 AND user_id = ?2 AND submitted_at IS NOT NULL`)
    .bind(id, user.id, JSON.stringify({ [questionId]: marks }))
    .run();
}
/** Checks a self-mark belongs to a handed-in exam of theirs. */
export async function examTakesMark(/** @type {D1Database} */ DB, /** @type {User} */ user, /** @type {string} */ id, /** @type {string} */ questionId) {
  const s = await own(DB, user, id);
  if (!s.questions.includes(questionId)) fail(404, 'not_found');
  if (!s.submittedAt) fail(409, 'not_handed_in');
}

/** Throws an unfinished exam away. Once it's handed in it stays, because it's on the record teachers see. */
export async function removeExam(/** @type {{ DB: D1Database, CONTENT: R2Bucket }} */ env, /** @type {User} */ user, /** @type {string} */ id) {
  if ((await own(env.DB, user, id)).submittedAt) fail(409, 'already_submitted');
  await clearWork(env, user.id, `ex:${id}`);
  await env.DB.prepare(`DELETE FROM exam_sittings WHERE id = ?1 AND user_id = ?2`).bind(id, user.id).run();
  return { deleted: true };
}

// ---- For teachers: the tests and exams students sat by themselves ----------------------------

/**
 * What a class's students have built or sat, newest first. All of a student's, or the class's
 * latest. Only the class's subject.
 * @param {D1Database} DB
 * @param {User} user
 * @param {string} classId
 * @param {string} [studentId]
 */
export async function listClassTests(DB, user, classId, studentId = '') {
  await taughtClass(DB, /** @type {any} */ (user), classId);
  const r = await DB.prepare(
    `SELECT e.id, e.user_id AS studentId, coalesce(u.first_name || ' ' || u.last_name, u.name) AS student, e.paper_id AS paperId, e.title, e.started_at AS startedAt,
            e.submitted_at AS submittedAt, e.limit_seconds AS limitSeconds, e.reading_seconds AS readingSeconds, e.max_score AS maxScore, e.marks_json AS marks, json_array_length(e.questions_json) AS questions
       FROM exam_sittings e
       JOIN classes c ON c.id = ?1 AND c.subject_id = e.subject_id
       JOIN class_members m ON m.class_id = c.id AND m.user_id = e.user_id AND m.role = 'student'
       JOIN users u ON u.id = e.user_id
      WHERE ?2 = '' OR e.user_id = ?2
      ORDER BY e.started_at DESC LIMIT 200`,
  ).bind(classId, studentId).all();
  return { tests: /** @type {any[]} */ (r.results).map(testView) };
}

function testView(/** @type {any} */ x) {
  const marks = Object.values(/** @type {Record<string, number>} */ (JSON.parse(x.marks)));
  const score = marks.reduce((a, b) => a + b, 0);
  const toMark = x.submittedAt ? x.questions - marks.length : 0;
  return {
    id: x.id, studentId: x.studentId, student: x.student, title: x.title, kind: x.paperId ? 'paper' : 'test', startedAt: x.startedAt, submittedAt: x.submittedAt, timed: x.limitSeconds != null,
    questions: x.questions, score, maxScore: x.maxScore, toMark, pct: x.submittedAt && !toMark ? Math.round((100 * score) / x.maxScore) : null,
  };
}

/** One of those tests, question by question. Nothing is shown until the student hands it in. */
export async function classTest(/** @type {D1Database} */ DB, /** @type {User} */ user, /** @type {string} */ classId, /** @type {string} */ id) {
  await taughtClass(DB, /** @type {any} */ (user), classId);
  const e = /** @type {any} */ (
    await DB.prepare(
      `SELECT e.id, e.user_id AS studentId, coalesce(u.first_name || ' ' || u.last_name, u.name) AS student, e.paper_id AS paperId, e.title, e.started_at AS startedAt, e.submitted_at AS submittedAt,
              e.limit_seconds AS limitSeconds, e.max_score AS maxScore, e.marks_json AS marks, e.answers_json AS answers, e.questions_json AS ids, json_array_length(e.questions_json) AS questions
         FROM exam_sittings e JOIN classes c ON c.id = ?1 AND c.subject_id = e.subject_id
         JOIN class_members m ON m.class_id = c.id AND m.user_id = e.user_id AND m.role = 'student'
         JOIN users u ON u.id = e.user_id WHERE e.id = ?2`,
    ).bind(classId, id).first()
  );
  if (!e) fail(404, 'not_found');
  const marks = /** @type {Record<string, number>} */ (JSON.parse(e.marks));
  const answers = /** @type {Record<string, { o?: string }>} */ (JSON.parse(e.answers));
  const qs = await questionsOf(DB, JSON.parse(e.ids));
  const done = !!e.submittedAt;
  return {
    test: testView(e),
    items: qs.map((q) => ({
      id: q.id, ref: q.ref, topic: q.topic ?? null, format: q.format, of: q.marks,
      ...(done ? { got: marks[q.id] ?? null, chose: answers[q.id]?.o ?? null, answer: q.format === 'multiple_choice' ? (q.correctOption ?? null) : null } : { got: null, chose: null, answer: null }),
    })),
  };
}
