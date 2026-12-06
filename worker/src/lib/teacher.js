// Teacher dashboard: one class at a glance. Who is practising, who has gone quiet,
// how the class is doing by topic, homework hand-ins and the latest answers.
// Loads with raw D1 queries (one batch) and works in memory: a class is a few dozen
// students and a few thousand recent attempts at most.
import { localDate, addDays, streaks } from './daily.js';
import { taughtClass, ProfileError } from './profile.js';

const fail = (/** @type {number} */ status, /** @type {string} */ code) => {
  throw new ProfileError(status, code);
};

const DAY = 86_400_000;
/** Days of history the dashboard looks at (the activity strip shows the last 14). */
const WINDOW_DAYS = 35;
const STRIP_DAYS = 14;
const SOURCE_TITLE = /** @type {Record<string, string>} */ ({
  daily: 'Daily questions',
  weekly: 'Weekly set',
  topic: 'Topic practice',
  history: 'Fix list',
  free: 'Practice',
  assignment: 'Homework',
});

const pct = (/** @type {number} */ got, /** @type {number} */ of) => (of > 0 ? Math.round((100 * got) / of) : null);

/**
 * @param {D1Database} DB
 * @param {{ id: string, role: string }} user
 * @param {string} classId
 * @param {{ now?: number }} [opts]
 */
export async function buildClassOverview(DB, user, classId, opts = {}) {
  await taughtClass(DB, /** @type {any} */ (user), classId);
  const now = opts.now ?? Date.now();
  const today = localDate(now);
  const since = now - WINDOW_DAYS * DAY;

  const [clsRes, studentsRes, attemptsRes, coverageRes, totalRes, fixRes, hwRes, subsRes] = await DB.batch([
    DB.prepare(
      `SELECT c.id, c.name, c.academic_year AS academicYear, c.join_code AS joinCode, c.school_id AS schoolId,
              c.subject_id AS subjectId, s.code AS subjectCode, s.name AS subjectName
         FROM classes c JOIN subjects s ON s.id = c.subject_id WHERE c.id = ?1`,
    ).bind(classId),
    DB.prepare(
      `SELECT u.id, u.name, u.first_name AS firstName, u.last_name AS lastName, u.email, u.image,
              u.year_level AS yearLevel, u.status, m.joined_at AS joinedAt
         FROM class_members m JOIN users u ON u.id = m.user_id
        WHERE m.class_id = ?1 AND m.role = 'student'
        ORDER BY coalesce(u.last_name, u.name), u.name`,
    ).bind(classId),
    DB.prepare(
      `SELECT a.user_id AS userId, a.question_id AS questionId, a.source, a.marks_awarded AS got, a.marks_available AS of,
              a.solution_viewed AS solutionViewed, a.submitted_at AS at, q.source_ref AS ref,
              t.id AS topicId, t.code AS topicCode, t.title AS topicTitle, ch.title AS chapterTitle
         FROM question_attempts a
         JOIN class_members m ON m.user_id = a.user_id AND m.class_id = ?1 AND m.role = 'student'
         JOIN classes c ON c.id = m.class_id
         JOIN questions q ON q.id = a.question_id AND q.subject_id = c.subject_id
         LEFT JOIN question_topics qt ON qt.question_id = q.id AND qt.is_primary = 1
         LEFT JOIN topics t ON t.id = qt.topic_id
         LEFT JOIN chapters ch ON ch.id = t.chapter_id
        WHERE a.submitted_at >= ?2
        ORDER BY a.submitted_at DESC LIMIT 20000`,
    ).bind(classId, since),
    DB.prepare(
      `SELECT p.user_id AS userId, count(*) AS tried, max(p.last_attempted_at) AS lastAt
         FROM student_progress p
         JOIN class_members m ON m.user_id = p.user_id AND m.class_id = ?1 AND m.role = 'student'
         JOIN classes c ON c.id = m.class_id
         JOIN questions q ON q.id = p.question_id AND q.subject_id = c.subject_id AND q.is_active = 1
        WHERE p.attempts_count > 0
        GROUP BY p.user_id`,
    ).bind(classId),
    DB.prepare(
      `SELECT count(*) AS n FROM questions q JOIN classes c ON c.id = ?1
        WHERE q.subject_id = c.subject_id AND q.is_active = 1 AND q.in_study_design = 1
          AND (q.school_id IS NULL OR q.school_id = c.school_id)`,
    ).bind(classId),
    DB.prepare(
      `SELECT p.user_id AS userId, count(*) AS n
         FROM student_progress p
         JOIN class_members m ON m.user_id = p.user_id AND m.class_id = ?1 AND m.role = 'student'
         JOIN classes c ON c.id = m.class_id
         JOIN questions q ON q.id = p.question_id AND q.subject_id = c.subject_id
        WHERE p.on_fix_list = 1
        GROUP BY p.user_id`,
    ).bind(classId),
    DB.prepare(
      `SELECT a.id, a.title, a.status, a.opens_at AS opensAt, a.due_at AS dueAt,
              (SELECT count(*) FROM assignment_questions x WHERE x.assignment_id = a.id) AS questions
         FROM assignments a
        WHERE a.class_id = ?1 AND a.status <> 'draft'
        ORDER BY coalesce(a.due_at, a.published_at) DESC LIMIT 20`,
    ).bind(classId),
    DB.prepare(
      `SELECT s.assignment_id AS assignmentId, s.student_id AS userId, s.status, s.is_late AS isLate, s.score, s.max_score AS maxScore
         FROM assignment_submissions s JOIN assignments a ON a.id = s.assignment_id
        WHERE a.class_id = ?1 AND a.status <> 'draft'`,
    ).bind(classId),
  ]);

  const cls = /** @type {any} */ (clsRes.results[0]);
  const studentRows = /** @type {any[]} */ (studentsRes.results);
  const attempts = /** @type {any[]} */ (attemptsRes.results);
  const coverage = new Map(/** @type {any[]} */ (coverageRes.results).map((r) => [r.userId, r]));
  const fix = new Map(/** @type {any[]} */ (fixRes.results).map((r) => [r.userId, r.n]));
  const totalQuestions = Number(/** @type {any} */ (totalRes.results[0])?.n ?? 0);
  const subs = /** @type {any[]} */ (subsRes.results);
  const hwRows = /** @type {any[]} */ (hwRes.results);

  const stripStart = addDays(today, -(STRIP_DAYS - 1));
  const stripDays = Array.from({ length: STRIP_DAYS }, (_, i) => addDays(stripStart, i));
  const weekAgo = now - 7 * DAY;
  const fortnightAgo = now - 14 * DAY;

  /** @type {Map<string, any[]>} */
  const byStudent = new Map();
  for (const a of attempts) {
    const list = byStudent.get(a.userId) ?? [];
    list.push(a);
    byStudent.set(a.userId, list);
  }

  // Homework that's live or past due (published, opened): who has handed it in.
  const liveHw = hwRows.filter((h) => (h.opensAt == null || h.opensAt <= now));
  const handedIn = (/** @type {any} */ s) => s && s.status !== 'in_progress';

  const students = studentRows.map((s) => {
    const list = byStudent.get(s.id) ?? [];
    const days = new Set(list.map((a) => localDate(a.at)));
    const dailyDays = new Set(list.filter((a) => a.source === 'daily').map((a) => localDate(a.at)));
    const recent = list.filter((a) => a.at >= fortnightAgo);
    const got = recent.reduce((n, a) => n + a.got, 0);
    const of = recent.reduce((n, a) => n + a.of, 0);
    const cov = coverage.get(s.id);
    const lastAt = Math.max(list[0]?.at ?? 0, cov?.lastAt ?? 0) || null;
    const week = list.filter((a) => a.at >= weekAgo).length;

    // Weakest topic in the window (at least 2 answers there).
    /** @type {Map<string, { title: string, got: number, of: number, n: number }>} */
    const tps = new Map();
    for (const a of list) {
      if (!a.topicId) continue;
      const t = tps.get(a.topicId) ?? { title: a.topicTitle, got: 0, of: 0, n: 0 };
      t.got += a.got;
      t.of += a.of;
      t.n++;
      tps.set(a.topicId, t);
    }
    const weak = [...tps.values()].filter((t) => t.n >= 2).sort((a, b) => a.got / a.of - b.got / b.of)[0];

    let hwDone = 0;
    let hwOverdue = 0;
    for (const h of liveHw) {
      const sub = subs.find((x) => x.assignmentId === h.id && x.userId === s.id);
      if (handedIn(sub)) hwDone++;
      else if (h.dueAt != null && h.dueAt < now) hwOverdue++;
    }

    const marksPct = pct(got, of);
    const daysQuiet = lastAt ? Math.floor((now - lastAt) / DAY) : null;
    /** @type {string | null} */
    let flag = null;
    if (s.status === 'suspended') flag = 'suspended';
    else if (lastAt == null || (daysQuiet ?? 0) >= 7) flag = 'quiet';
    else if (hwOverdue > 0) flag = 'overdue';
    else if (marksPct != null && of >= 4 && marksPct < 50) flag = 'struggling';
    else if (streaks(dailyDays, today).current >= 5 || week >= 20) flag = 'flying';

    return {
      id: s.id,
      name: s.firstName && s.lastName ? `${s.firstName} ${s.lastName}` : s.name,
      email: s.email,
      image: s.image ?? null,
      yearLevel: s.yearLevel ?? null,
      status: s.status,
      lastActiveAt: lastAt,
      daysQuiet,
      streak: streaks(dailyDays, today).current,
      week,
      marksPct,
      coveragePct: totalQuestions ? Math.min(100, Math.round((100 * (cov?.tried ?? 0)) / totalQuestions)) : 0,
      fixCount: Number(fix.get(s.id) ?? 0),
      homework: { done: hwDone, total: liveHw.length, overdue: hwOverdue },
      weakTopic: weak ? { title: weak.title, pct: pct(weak.got, weak.of) } : null,
      activity: stripDays.map((d) => (days.has(d) ? list.filter((a) => localDate(a.at) === d).length : 0)),
      flag,
    };
  });

  // Class by topic: weakest first.
  /** @type {Map<string, any>} */
  const topicMap = new Map();
  for (const a of attempts) {
    if (!a.topicId) continue;
    const t = topicMap.get(a.topicId) ?? { id: a.topicId, code: a.topicCode, title: a.topicTitle, chapter: a.chapterTitle, got: 0, of: 0, answers: 0, students: new Set() };
    t.got += a.got;
    t.of += a.of;
    t.answers++;
    t.students.add(a.userId);
    topicMap.set(a.topicId, t);
  }
  const topics = [...topicMap.values()]
    .map((t) => ({ id: t.id, code: t.code, title: t.title, chapter: t.chapter, pct: pct(t.got, t.of), answers: t.answers, students: t.students.size }))
    .sort((a, b) => (a.pct ?? 101) - (b.pct ?? 101));

  // Class activity over the strip: answers and students active each day.
  const activity = stripDays.map((d) => {
    const day = attempts.filter((a) => localDate(a.at) === d);
    return { date: d, answers: day.length, students: new Set(day.map((a) => a.userId)).size };
  });

  const homework = hwRows.map((h) => {
    const hs = subs.filter((x) => x.assignmentId === h.id);
    const done = hs.filter(handedIn);
    const scored = done.filter((x) => x.score != null && x.maxScore);
    return {
      id: h.id,
      title: h.title,
      status: h.status,
      dueAt: h.dueAt ?? null,
      questions: h.questions,
      handedIn: done.length,
      late: done.filter((x) => x.isLate).length,
      toMark: done.filter((x) => x.status === 'submitted').length,
      students: students.filter((s) => s.status !== 'suspended').length,
      avgPct: scored.length ? Math.round(scored.reduce((n, x) => n + (100 * x.score) / x.maxScore, 0) / scored.length) : null,
    };
  });

  const names = new Map(students.map((s) => [s.id, s.name]));
  const recent = attempts.slice(0, 12).map((a) => ({
    student: names.get(a.userId) ?? '',
    ref: a.ref,
    topic: a.topicTitle ?? null,
    got: a.got,
    of: a.of,
    at: a.at,
    source: SOURCE_TITLE[a.source] ?? 'Practice',
    solutionViewed: !!a.solutionViewed,
  }));

  const active = students.filter((s) => s.status !== 'suspended');
  const twoWeeks = attempts.filter((a) => a.at >= fortnightAgo);
  return {
    today,
    class: { id: cls.id, name: cls.name, academicYear: cls.academicYear, joinCode: cls.joinCode, subjectCode: cls.subjectCode, subjectName: cls.subjectName },
    summary: {
      students: active.length,
      activeThisWeek: active.filter((s) => s.week > 0).length,
      answersThisWeek: attempts.filter((a) => a.at >= weekAgo).length,
      marksPct: pct(twoWeeks.reduce((n, a) => n + a.got, 0), twoWeeks.reduce((n, a) => n + a.of, 0)),
      needAttention: active.filter((s) => s.flag === 'quiet' || s.flag === 'struggling' || s.flag === 'overdue').length,
      toMark: homework.reduce((n, h) => n + h.toMark, 0),
    },
    activity,
    students,
    topics,
    homework,
    recent,
  };
}

/** Weeks of history the student page's activity calendar shows. */
const CAL_WEEKS = 10;

/**
 * One student in a class the teacher teaches: what they've tried, what they got wrong,
 * which topics they struggle with, how often they practise and their homework.
 * Everything is for the class's subject, all time (attempts capped at the latest 5000).
 * @param {D1Database} DB
 * @param {{ id: string, role: string }} user
 * @param {string} classId
 * @param {string} studentId
 * @param {{ now?: number }} [opts]
 */
export async function buildStudentStats(DB, user, classId, studentId, opts = {}) {
  await taughtClass(DB, /** @type {any} */ (user), classId);
  const now = opts.now ?? Date.now();
  const today = localDate(now);

  const [clsRes, stuRes, attRes, chRes, classTopicRes, fixRes, hwRes] = await DB.batch([
    DB.prepare(
      `SELECT c.id, c.name, c.subject_id AS subjectId, s.code AS subjectCode, s.name AS subjectName
         FROM classes c JOIN subjects s ON s.id = c.subject_id WHERE c.id = ?1`,
    ).bind(classId),
    DB.prepare(
      `SELECT u.id, u.name, u.first_name AS firstName, u.last_name AS lastName, u.email, u.image,
              u.year_level AS yearLevel, u.status, m.joined_at AS joinedAt
         FROM class_members m JOIN users u ON u.id = m.user_id
        WHERE m.class_id = ?1 AND m.user_id = ?2 AND m.role = 'student'`,
    ).bind(classId, studentId),
    DB.prepare(
      `SELECT a.question_id AS questionId, a.source, a.marks_awarded AS got, a.marks_available AS of,
              a.solution_viewed AS solutionViewed, a.submitted_at AS at, a.duration_seconds AS secs,
              q.source_ref AS ref, q.format, q.state_pct_correct AS statePct,
              t.id AS topicId, t.code AS topicCode, t.title AS topicTitle, ch.id AS chapterId
         FROM question_attempts a
         JOIN classes c ON c.id = ?1
         JOIN questions q ON q.id = a.question_id AND q.subject_id = c.subject_id
         LEFT JOIN question_topics qt ON qt.question_id = q.id AND qt.is_primary = 1
         LEFT JOIN topics t ON t.id = qt.topic_id
         LEFT JOIN chapters ch ON ch.id = t.chapter_id
        WHERE a.user_id = ?2
        ORDER BY a.submitted_at DESC LIMIT 5000`,
    ).bind(classId, studentId),
    DB.prepare(
      `SELECT ch.id, ch.code, ch.title, ch.position, count(q.id) AS total
         FROM chapters ch JOIN classes c ON c.id = ?1 AND ch.subject_id = c.subject_id
         LEFT JOIN topics t ON t.chapter_id = ch.id
         LEFT JOIN question_topics qt ON qt.topic_id = t.id AND qt.is_primary = 1
         LEFT JOIN questions q ON q.id = qt.question_id AND q.is_active = 1 AND q.in_study_design = 1
                              AND (q.school_id IS NULL OR q.school_id = c.school_id)
        WHERE ch.is_active = 1
        GROUP BY ch.id ORDER BY ch.position`,
    ).bind(classId),
    DB.prepare(
      `SELECT qt.topic_id AS topicId, sum(a.marks_awarded) AS got, sum(a.marks_available) AS of
         FROM question_attempts a
         JOIN class_members m ON m.user_id = a.user_id AND m.class_id = ?1 AND m.role = 'student'
         JOIN classes c ON c.id = m.class_id
         JOIN questions q ON q.id = a.question_id AND q.subject_id = c.subject_id
         JOIN question_topics qt ON qt.question_id = q.id AND qt.is_primary = 1
        GROUP BY qt.topic_id`,
    ).bind(classId),
    DB.prepare(
      `SELECT p.question_id AS questionId FROM student_progress p
         JOIN classes c ON c.id = ?1
         JOIN questions q ON q.id = p.question_id AND q.subject_id = c.subject_id
        WHERE p.user_id = ?2 AND p.on_fix_list = 1`,
    ).bind(classId, studentId),
    DB.prepare(
      `SELECT a.id, a.title, a.status AS hwStatus, a.due_at AS dueAt, a.opens_at AS opensAt,
              (SELECT count(*) FROM assignment_questions x WHERE x.assignment_id = a.id) AS questions,
              s.status, s.is_late AS isLate, s.score, s.max_score AS maxScore, s.submitted_at AS submittedAt
         FROM assignments a
         LEFT JOIN assignment_submissions s ON s.assignment_id = a.id AND s.student_id = ?2
        WHERE a.class_id = ?1 AND a.status <> 'draft'
        ORDER BY coalesce(a.due_at, a.published_at) DESC LIMIT 20`,
    ).bind(classId, studentId),
  ]);

  const cls = /** @type {any} */ (clsRes.results[0]);
  const s = /** @type {any} */ (stuRes.results[0]);
  if (!s) fail(404, 'not_found');
  const attempts = /** @type {any[]} */ (attRes.results);
  const fixSet = new Set(/** @type {any[]} */ (fixRes.results).map((r) => r.questionId));
  const classTopic = new Map(/** @type {any[]} */ (classTopicRes.results).map((r) => [r.topicId, pct(r.got, r.of)]));

  // Each question's latest attempt (attempts are newest first).
  /** @type {Map<string, any>} */
  const byQ = new Map();
  for (const a of attempts) {
    const q = byQ.get(a.questionId);
    if (q) {
      q.attempts++;
      q.best = Math.max(q.best, a.got);
      q.firstAt = a.at;
      if (a.solutionViewed) q.solutionViewed = true;
      continue;
    }
    byQ.set(a.questionId, {
      id: a.questionId, ref: a.ref, format: a.format, topic: a.topicTitle ?? null, topicCode: a.topicCode ?? null, topicId: a.topicId ?? null, chapterId: a.chapterId ?? null,
      got: a.got, of: a.of, best: a.got, attempts: 1, lastAt: a.at, firstAt: a.at, solutionViewed: !!a.solutionViewed, statePct: a.statePct ?? null,
    });
  }
  const resultOf = (/** @type {any} */ q) => (q.got >= q.of ? 'right' : q.got > 0 ? 'partly' : 'wrong');
  const questions = [...byQ.values()].map((q) => ({ ...q, result: resultOf(q), onFixList: fixSet.has(q.id) }));
  const results = { right: 0, partly: 0, wrong: 0 };
  for (const q of questions) results[/** @type {'right'|'partly'|'wrong'} */ (q.result)]++;

  // Topics: marks over every answer, weakest first.
  /** @type {Map<string, any>} */
  const tmap = new Map();
  for (const a of attempts) {
    if (!a.topicId) continue;
    const t = tmap.get(a.topicId) ?? { id: a.topicId, code: a.topicCode, title: a.topicTitle, got: 0, of: 0, answers: 0, qs: new Set(), wrong: 0 };
    t.got += a.got;
    t.of += a.of;
    t.answers++;
    t.qs.add(a.questionId);
    tmap.set(a.topicId, t);
  }
  for (const q of questions) if (q.topicId && q.result !== 'right') tmap.get(q.topicId).wrong++;
  const topics = [...tmap.values()]
    .map((t) => ({ id: t.id, code: t.code, title: t.title, pct: pct(t.got, t.of), classPct: classTopic.get(t.id) ?? null, answers: t.answers, questions: t.qs.size, notRight: t.wrong }))
    .sort((a, b) => (a.pct ?? 101) - (b.pct ?? 101));

  // Chapters: share of the chapter's questions tried.
  const triedByChapter = new Map();
  for (const q of questions) if (q.chapterId) triedByChapter.set(q.chapterId, (triedByChapter.get(q.chapterId) ?? 0) + 1);
  const chapters = /** @type {any[]} */ (chRes.results).map((c) => ({ id: c.id, code: c.code, title: c.title, tried: triedByChapter.get(c.id) ?? 0, total: Number(c.total) }));
  const totalQuestions = chapters.reduce((n, c) => n + c.total, 0);

  // Calendar: answers a day over the last CAL_WEEKS weeks, plus each week's marks.
  const calStart = addDays(today, -(CAL_WEEKS * 7 - 1));
  const calDays = Array.from({ length: CAL_WEEKS * 7 }, (_, i) => addDays(calStart, i));
  /** @type {Map<string, { n: number, got: number, of: number }>} */
  const perDay = new Map();
  for (const a of attempts) {
    const d = localDate(a.at);
    if (d < calStart) break;
    const x = perDay.get(d) ?? { n: 0, got: 0, of: 0 };
    x.n++;
    x.got += a.got;
    x.of += a.of;
    perDay.set(d, x);
  }
  const calendar = calDays.map((d) => ({ date: d, answers: perDay.get(d)?.n ?? 0 }));
  const weeks = Array.from({ length: CAL_WEEKS }, (_, w) => {
    const days = calDays.slice(w * 7, w * 7 + 7).map((d) => perDay.get(d)).filter(Boolean);
    const got = days.reduce((n, x) => n + /** @type {any} */ (x).got, 0);
    const of = days.reduce((n, x) => n + /** @type {any} */ (x).of, 0);
    return { start: calDays[w * 7], answers: days.reduce((n, x) => n + /** @type {any} */ (x).n, 0), pct: pct(got, of) };
  });

  const days = new Set(attempts.map((a) => localDate(a.at)));
  const dailyDays = new Set(attempts.filter((a) => a.source === 'daily').map((a) => localDate(a.at)));
  const got = attempts.reduce((n, a) => n + a.got, 0);
  const of = attempts.reduce((n, a) => n + a.of, 0);
  const timed = attempts.filter((a) => a.secs > 0 && a.secs < 3600);
  const bySource = /** @type {Record<string, number>} */ ({});
  for (const a of attempts) bySource[SOURCE_TITLE[a.source] ?? 'Practice'] = (bySource[SOURCE_TITLE[a.source] ?? 'Practice'] ?? 0) + 1;

  const homework = /** @type {any[]} */ (hwRes.results)
    .filter((h) => h.opensAt == null || h.opensAt <= now)
    .map((h) => {
      const done = h.status && h.status !== 'in_progress';
      return {
        id: h.id, title: h.title, dueAt: h.dueAt ?? null, questions: h.questions,
        state: done ? (h.status === 'submitted' ? 'to_mark' : 'marked') : h.status === 'in_progress' ? 'started' : h.dueAt != null && h.dueAt < now ? 'missing' : 'not_started',
        late: !!h.isLate,
        pct: done && h.score != null && h.maxScore ? Math.round((100 * h.score) / h.maxScore) : null,
      };
    });

  return {
    today,
    class: { id: cls.id, name: cls.name, subjectCode: cls.subjectCode, subjectName: cls.subjectName },
    student: {
      id: s.id,
      name: s.firstName && s.lastName ? `${s.firstName} ${s.lastName}` : s.name,
      email: s.email,
      image: s.image ?? null,
      yearLevel: s.yearLevel ?? null,
      status: s.status,
      joinedAt: s.joinedAt ?? null,
    },
    summary: {
      tried: questions.length,
      totalQuestions,
      coveragePct: totalQuestions ? Math.min(100, Math.round((100 * questions.length) / totalQuestions)) : 0,
      answers: attempts.length,
      marksPct: pct(got, of),
      results,
      fixCount: fixSet.size,
      streak: streaks(dailyDays, today).current,
      bestStreak: streaks(dailyDays, today).best,
      daysActive: days.size,
      lastActiveAt: attempts[0]?.at ?? null,
      solutionViews: attempts.filter((a) => a.solutionViewed).length,
      medianSeconds: timed.length ? timed.map((a) => a.secs).sort((x, y) => x - y)[Math.floor(timed.length / 2)] : null,
      bySource,
    },
    topics,
    chapters,
    calendar,
    weeks,
    questions: questions.slice(0, 300).map(({ topicId, chapterId, ...q }) => q),
    homework,
  };
}
