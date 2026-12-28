// Made-up classes and students for previewing the teacher dashboard where nobody can
// sign in (branch previews, localhost): /student/?demo=teacher. Never used on vprepcaa.com.
// Every name, email and number here is invented.

const LIVE_HOSTS = ['vprepcaa.com', 'www.vprepcaa.com'];
export const demoAllowed = () => !LIVE_HOSTS.includes(location.hostname);

const DAY = 86_400_000;
const TZ = 'Australia/Melbourne';
const ymd = (/** @type {number} */ ms) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(ms));

/** Small seeded random so the preview looks the same on every visit. */
function rng(/** @type {string} */ seed) {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => {
    h += 0x6d2b79f5;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const demoMe = {
  id: 'demo-teacher',
  name: 'Ms Rivera',
  firstName: 'Ms Rivera',
  email: 'teacher@example.test',
  image: null,
  role: 'teacher',
  onboarded: true,
  classes: [
    { id: 'demo-gen', name: '12 General A', subjectName: 'General Mathematics Units 3&4', subjectCode: 'GEN34', academicYear: 2026, myRole: 'teacher', joinCode: 'K7Q3MZ', studentCount: 22 },
    { id: 'demo-mm', name: '12 Methods B', subjectName: 'Mathematical Methods Units 3&4', subjectCode: 'MM34', academicYear: 2026, myRole: 'teacher', joinCode: 'MB4T2X', studentCount: 17 },
  ],
};

const NAMES = [
  'Amara Okafor', 'Ben Nguyen', 'Chloe Papadopoulos', 'Daniel Kaur', 'Ella Fitzgerald-Lee', 'Farah Haddad', 'Gus Thompson',
  'Hana Sato', 'Isaac Rossi', 'Jaya Patel', 'Kai Walker', 'Lena Novak', 'Mia Chen', 'Noah Abdi', 'Olivia Tran',
  'Priya Singh', 'Quinn O\'Brien', 'Ruby Martin', 'Sam Kowalski', 'Tara Ahmed', 'Vinh Le', 'Will Harris', 'Zoe Murphy',
  'Aisha Rahman', 'Leo Bianchi', 'Maddie Wright',
];

const TOPICS = /** @type {Record<string, { code: string, title: string, chapter: string, base: number }[]>} */ ({
  GEN34: [
    { code: '1A', title: 'Displaying and describing distributions', chapter: 'Unit 3 AoS 1: Data analysis', base: 0.82 },
    { code: '1F', title: 'The normal distribution', chapter: 'Unit 3 AoS 1: Data analysis', base: 0.66 },
    { code: '2C', title: 'Correlation and the coefficient of determination', chapter: 'Unit 3 AoS 1: Data analysis', base: 0.47 },
    { code: '3B', title: 'Least squares regression', chapter: 'Unit 3 AoS 1: Data analysis', base: 0.58 },
    { code: '4D', title: 'Seasonal indices', chapter: 'Unit 3 AoS 1: Data analysis', base: 0.39 },
    { code: '5A', title: 'Recurrence relations', chapter: 'Unit 3 AoS 2: Recursion and financial modelling', base: 0.72 },
    { code: '5E', title: 'Reducing balance loans', chapter: 'Unit 3 AoS 2: Recursion and financial modelling', base: 0.44 },
  ],
  MM34: [
    { code: '1C', title: 'Transformations of functions', chapter: 'AoS 1: Functions, relations and graphs', base: 0.61 },
    { code: '2B', title: 'Chain rule', chapter: 'AoS 3: Calculus', base: 0.7 },
    { code: '2E', title: 'Product and quotient rules', chapter: 'AoS 3: Calculus', base: 0.52 },
    { code: '3A', title: 'Antiderivatives', chapter: 'AoS 3: Calculus', base: 0.64 },
    { code: '3D', title: 'Area under a curve', chapter: 'AoS 3: Calculus', base: 0.43 },
    { code: '4B', title: 'Discrete random variables', chapter: 'AoS 4: Data analysis, probability and statistics', base: 0.55 },
  ],
});

/** Builds an overview in the same shape GET /api/v1/classes/:id/overview returns. */
export function demoOverview(/** @type {string} */ classId, now = Date.now()) {
  const cls = demoMe.classes.find((c) => c.id === classId) ?? demoMe.classes[0];
  const r = rng(cls.id);
  const topics = TOPICS[cls.subjectCode];
  const names = cls.id === 'demo-gen' ? NAMES.slice(0, cls.studentCount) : NAMES.slice(9, 9 + cls.studentCount);
  const today = ymd(now);
  const days = Array.from({ length: 14 }, (_, i) => ymd(now - (13 - i) * DAY));
  const hwDefs = cls.subjectCode === 'GEN34'
    ? [{ title: 'Regression check-in', due: 2, questions: 6 }, { title: 'Time series revision', due: -3, questions: 8 }, { title: 'Normal distribution warm-up', due: -10, questions: 5 }]
    : [{ title: 'Product rule practice', due: 1, questions: 5 }, { title: 'Integration exam questions', due: -4, questions: 7 }];

  /** @type {any[]} */ const attempts = [];
  /** @type {any[]} */ const hwSubs = hwDefs.map(() => ({ handedIn: 0, late: 0, toMark: 0, scores: /** @type {number[]} */ ([]) }));

  const students = names.map((name, i) => {
    // Personalities: keen, steady, patchy, quiet, struggling.
    const kind = i % 7 === 3 ? 'quiet' : i % 6 === 4 ? 'struggling' : i % 5 === 0 ? 'keen' : i % 3 === 2 ? 'patchy' : 'steady';
    const skill = { keen: 0.12, steady: 0.04, patchy: -0.02, quiet: -0.05, struggling: -0.24 }[kind];
    const pDay = { keen: 0.92, steady: 0.65, patchy: 0.38, quiet: 0.04, struggling: 0.5 }[kind];
    const activity = days.map((_, d) => {
      if (kind === 'quiet' && d < 13 - 9 - (i % 4)) return r() < 0.5 ? 2 + Math.floor(r() * 4) : 0;
      if (kind === 'quiet') return 0;
      return r() < pDay ? 1 + Math.floor(r() * (kind === 'keen' ? 9 : 6)) : 0;
    });
    let got = 0;
    let of = 0;
    /** @type {Map<string, { title: string, got: number, of: number }>} */ const tps = new Map();
    activity.forEach((n, d) => {
      for (let k = 0; k < n; k++) {
        const t = topics[Math.floor(r() * topics.length)];
        const m = 1 + Math.floor(r() * 3);
        const p = Math.max(0.05, Math.min(0.98, t.base + skill + (r() - 0.5) * 0.3));
        const a = Math.round(m * p * (0.6 + r() * 0.8));
        const g = Math.max(0, Math.min(m, a));
        got += g;
        of += m;
        const x = tps.get(t.code) ?? { title: t.title, got: 0, of: 0 };
        x.got += g;
        x.of += m;
        tps.set(t.code, x);
        const at = now - (13 - d) * DAY - Math.floor(r() * 10) * 3600_000 - 60_000 * Math.floor(r() * 50);
        attempts.push({ student: name, ref: `${2019 + Math.floor(r() * 6)} E${1 + Math.floor(r() * 2)} Q${1 + Math.floor(r() * 9)}`, topic: t.title, topicCode: t.code, got: g, of: m, at: Math.min(at, now - 120_000), source: r() < 0.6 ? 'Daily questions' : r() < 0.5 ? 'Topic practice' : 'Fix list', solutionViewed: r() < 0.15 });
      }
    });
    let streak = 0;
    for (let d = 13; d >= 0 && activity[d] > 0; d--) streak++;
    const lastIdx = activity.map((n, d) => (n ? d : -1)).reduce((a, b) => Math.max(a, b), -1);
    const lastActiveAt = lastIdx < 0 ? now - (16 + i) * DAY : now - (13 - lastIdx) * DAY - Math.floor(r() * 8) * 3600_000 - 30 * 60_000;
    let hwDone = 0;
    let hwOverdue = 0;
    hwDefs.forEach((h, j) => {
      const did = kind === 'quiet' ? j === 2 : kind === 'struggling' ? r() < 0.45 : r() < (h.due > 0 ? 0.55 : 0.93);
      if (did) {
        hwDone++;
        hwSubs[j].handedIn++;
        if (h.due < 0 && r() < 0.15) hwSubs[j].late++;
        if (h.due > -5 && r() < 0.5) hwSubs[j].toMark++;
        else hwSubs[j].scores.push(Math.round(100 * Math.max(0.2, Math.min(1, 0.68 + skill + (r() - 0.5) * 0.3))));
      } else if (h.due < 0) hwOverdue++;
    });
    const week = activity.slice(7).reduce((a, b) => a + b, 0);
    const marksPct = of ? Math.round((100 * got) / of) : null;
    const weak = [...tps.values()].filter((t) => t.of >= 3).sort((a, b) => a.got / a.of - b.got / b.of)[0];
    const daysQuiet = Math.floor((now - lastActiveAt) / DAY);
    const flag = daysQuiet >= 7 ? 'quiet' : hwOverdue ? 'overdue' : marksPct != null && marksPct < 50 ? 'struggling' : streak >= 5 || week >= 20 ? 'flying' : null;
    const first = name.split(' ')[0].toLowerCase();
    return {
      id: `demo-s${i}`,
      name,
      email: `${first}.${i + 1}@example.test`,
      image: null,
      yearLevel: i % 9 === 8 ? 11 : 12,
      status: 'active',
      lastActiveAt,
      daysQuiet,
      streak,
      week,
      marksPct,
      coveragePct: Math.min(96, Math.round({ keen: 62, steady: 41, patchy: 26, quiet: 9, struggling: 30 }[kind] + r() * 14)),
      fixCount: kind === 'struggling' ? 6 + Math.floor(r() * 6) : Math.floor(r() * 4),
      homework: { done: hwDone, total: hwDefs.length, overdue: hwOverdue },
      weakTopic: weak ? { title: weak.title, pct: Math.round((100 * weak.got) / weak.of) } : null,
      activity,
      flag,
    };
  });

  /** @type {Map<string, any>} */ const tmap = new Map();
  for (const a of attempts) {
    const t = topics.find((x) => x.code === a.topicCode);
    const x = tmap.get(a.topicCode) ?? { id: a.topicCode, code: a.topicCode, title: a.topic, chapter: t?.chapter ?? null, got: 0, of: 0, answers: 0, students: new Set() };
    x.got += a.got;
    x.of += a.of;
    x.answers++;
    x.students.add(a.student);
    tmap.set(a.topicCode, x);
  }
  const topicRows = [...tmap.values()].map((t) => ({ id: t.id, code: t.code, title: t.title, chapter: t.chapter, pct: Math.round((100 * t.got) / t.of), answers: t.answers, students: t.students.size })).sort((a, b) => a.pct - b.pct);

  const activity = days.map((d, i) => ({ date: d, answers: students.reduce((n, s) => n + s.activity[i], 0), students: students.filter((s) => s.activity[i] > 0).length }));
  const allGot = attempts.reduce((n, a) => n + a.got, 0);
  const allOf = attempts.reduce((n, a) => n + a.of, 0);
  const homework = hwDefs.map((h, j) => ({
    id: `demo-hw${j}`,
    title: h.title,
    status: 'published',
    dueAt: now + h.due * DAY + 3 * 3600_000,
    questions: h.questions,
    handedIn: hwSubs[j].handedIn,
    late: hwSubs[j].late,
    toMark: hwSubs[j].toMark,
    students: students.length,
    avgPct: hwSubs[j].scores.length ? Math.round(hwSubs[j].scores.reduce((/** @type {number} */ a, /** @type {number} */ b) => a + b, 0) / hwSubs[j].scores.length) : null,
  }));
  const recent = attempts.sort((a, b) => b.at - a.at).slice(0, 12).map(({ topicCode, ...a }) => a);
  return {
    today,
    class: { id: cls.id, name: cls.name, academicYear: cls.academicYear, joinCode: cls.joinCode, subjectCode: cls.subjectCode, subjectName: cls.subjectName },
    summary: {
      students: students.length,
      activeThisWeek: students.filter((s) => s.week > 0).length,
      answersThisWeek: students.reduce((n, s) => n + s.week, 0),
      marksPct: allOf ? Math.round((100 * allGot) / allOf) : null,
      needAttention: students.filter((s) => s.flag === 'quiet' || s.flag === 'struggling' || s.flag === 'overdue').length,
      toMark: homework.reduce((n, h) => n + h.toMark, 0),
    },
    activity,
    students,
    topics: topicRows,
    homework,
    recent,
  };
}

/** Roster for the "Students and emails" dialog in demo mode. */
export function demoRoster(/** @type {string} */ classId) {
  const o = demoOverview(classId);
  return {
    invites: [{ id: 'demo-inv', email: 'new.student@example.test', joined: false, joinedAt: null, studentName: null, createdAt: Date.now() - 2 * DAY }],
    students: o.students.map((s, i) => ({ id: s.id, name: s.name, email: s.email, yearLevel: s.yearLevel, joinedAt: Date.now() - (40 + i) * DAY, via: i % 3 ? 'email' : 'code' })),
  };
}

/** Made-up bank rows and chapters for the homework builder in demo mode. */
export function demoBank(/** @type {string} */ subjectCode) {
  const r = rng(`bank-${subjectCode}`);
  const topics = TOPICS[subjectCode] ?? TOPICS.GEN34;
  const chapters = [...new Set(topics.map((t) => t.chapter))].map((title, i) => ({ id: `demo-ch${i}`, title, topics: topics.filter((t) => t.chapter === title).map((t) => ({ id: `demo-tp-${t.code}`, code: t.code, title: t.title })) }));
  /** @type {any[]} */ const questions = [];
  const seen = new Set();
  for (let year = 2024; year >= 2017; year--)
    for (const exam of ['E1', 'E2'])
      for (let n = 1; n <= 4; n++) {
        const t = topics[Math.floor(r() * topics.length)];
        const mc = exam === 'E1' && subjectCode === 'GEN34' ? true : r() < 0.45;
        const name = `${year} ${exam} ${mc ? 'MC' : 'Q'}${n + Math.floor(r() * 6)}`;
        if (seen.has(name)) continue;
        seen.add(name);
        const pct = Math.round(25 + r() * 65);
        questions.push({
          id: `demo-q-${questions.length}`, name, year, exam, format: mc ? 'multiple_choice' : 'short_answer', marks: mc ? 1 : 1 + Math.floor(r() * 4),
          difficulty: pct > 65 ? 'easy' : pct > 45 ? 'medium' : 'hard', statePct: pct, active: true, inStudyDesign: true,
          topicId: `demo-tp-${t.code}`, topic: t.title, chapterId: chapters.find((c) => c.title === t.chapter)?.id, hasImage: false,
        });
      }
  return { chapters, questions };
}

/** One made-up student's stats, in the shape GET /api/v1/classes/:id/students/:studentId returns. */
export function demoStudentStats(/** @type {string} */ classId, /** @type {string} */ studentId, now = Date.now()) {
  const o = demoOverview(classId, now);
  const st = o.students.find((x) => x.id === studentId) ?? o.students[0];
  const cls = demoMe.classes.find((c) => c.id === o.class.id) ?? demoMe.classes[0];
  const r = rng(`${cls.id}-${st.id}`);
  const topics = TOPICS[cls.subjectCode];
  const bank = demoBank(cls.subjectCode).questions;
  const skill = ((st.marksPct ?? 55) - 60) / 100;
  const tried = Math.max(st.lastActiveAt ? 4 : 0, Math.round((bank.length * st.coveragePct) / 100));
  const pool = [...bank].sort(() => r() - 0.5).slice(0, tried);
  const calDays = Array.from({ length: 70 }, (_, i) => ymd(now - (69 - i) * DAY));
  // Older weeks look like the last fortnight, a bit quieter.
  const older = Array.from({ length: 56 }, () => (st.activity.some((n) => n) || st.daysQuiet < 30 ? (r() < 0.45 ? 1 + Math.floor(r() * 5) : 0) : 0));
  const perDay = [...older, ...st.activity];
  /** @type {any[]} */ const attempts = [];
  perDay.forEach((n, d) => {
    for (let k = 0; k < n; k++) {
      const q = pool.length ? pool[Math.floor(r() * pool.length)] : null;
      if (!q) break;
      const t = topics.find((x) => `demo-tp-${x.code}` === q.topicId) ?? topics[0];
      const p = Math.max(0.05, Math.min(0.98, t.base + skill + (r() - 0.5) * 0.35 + d / 700));
      const got = Math.max(0, Math.min(q.marks, Math.round(q.marks * p * (0.6 + r() * 0.8))));
      attempts.push({ q, t, got, of: q.marks, at: now - (69 - d) * DAY - Math.floor(r() * 10) * 3600_000, solutionViewed: r() < 0.18, source: r() < 0.6 ? 'Daily questions' : r() < 0.5 ? 'Topic practice' : r() < 0.6 ? 'Fix list' : 'Homework' });
    }
  });
  attempts.sort((a, b) => b.at - a.at);
  /** @type {Map<string, any>} */ const byQ = new Map();
  for (const a of attempts) {
    const x = byQ.get(a.q.id);
    if (x) { x.attempts++; x.best = Math.max(x.best, a.got); if (a.solutionViewed) x.solutionViewed = true; continue; }
    byQ.set(a.q.id, { id: a.q.id, ref: a.q.name, format: a.q.format, topic: a.t.title, topicCode: a.t.code, got: a.got, of: a.of, best: a.got, attempts: 1, lastAt: a.at, firstAt: a.at, solutionViewed: a.solutionViewed, statePct: a.q.statePct });
  }
  const questions = [...byQ.values()].map((q) => ({ ...q, result: q.got >= q.of ? 'right' : q.got > 0 ? 'partly' : 'wrong', onFixList: q.got < q.of && r() < 0.6 }));
  const results = { right: 0, partly: 0, wrong: 0 };
  for (const q of questions) results[/** @type {'right'|'partly'|'wrong'} */ (q.result)]++;
  const classPct = new Map(o.topics.map((t) => [t.code, t.pct]));
  const topicRows = topics
    .map((t) => {
      const as = attempts.filter((a) => a.t.code === t.code);
      const got = as.reduce((n, a) => n + a.got, 0);
      const of = as.reduce((n, a) => n + a.of, 0);
      return { id: t.code, code: t.code, title: t.title, pct: of ? Math.round((100 * got) / of) : null, classPct: classPct.get(t.code) ?? null, answers: as.length, questions: new Set(as.map((a) => a.q.id)).size, notRight: questions.filter((q) => q.topicCode === t.code && q.result !== 'right').length };
    })
    .filter((t) => t.answers)
    .sort((a, b) => (a.pct ?? 101) - (b.pct ?? 101));
  const chapterTitles = [...new Set(topics.map((t) => t.chapter))];
  const chapters = chapterTitles.map((title, i) => {
    const codes = topics.filter((t) => t.chapter === title).map((t) => t.code);
    const total = bank.filter((q) => codes.some((c) => q.topicId === `demo-tp-${c}`)).length * 6;
    return { id: `demo-ch${i}`, code: String(i + 1), title, tried: questions.filter((q) => codes.includes(q.topicCode)).length, total };
  });
  const got = attempts.reduce((n, a) => n + a.got, 0);
  const of = attempts.reduce((n, a) => n + a.of, 0);
  const bySource = /** @type {Record<string, number>} */ ({});
  for (const a of attempts) bySource[a.source] = (bySource[a.source] ?? 0) + 1;
  let best = 0, run = 0;
  for (const n of perDay) { run = n ? run + 1 : 0; best = Math.max(best, run); }
  const hwDefs = o.homework;
  const homework = hwDefs.map((h, j) => {
    const done = j < st.homework.done || (st.homework.done && j === 0);
    const past = h.dueAt < now;
    return { id: h.id, title: h.title, dueAt: h.dueAt, questions: h.questions, state: done ? (r() < 0.4 ? 'to_mark' : 'marked') : past ? 'missing' : r() < 0.5 ? 'started' : 'not_started', late: done && past && r() < 0.2, pct: done ? Math.round(Math.max(20, Math.min(100, (st.marksPct ?? 60) + (r() - 0.5) * 20))) : null };
  }).map((h) => (h.state === 'to_mark' ? { ...h, pct: null } : h));
  return {
    today: o.today,
    class: { id: cls.id, name: cls.name, subjectCode: cls.subjectCode, subjectName: cls.subjectName },
    student: { id: st.id, name: st.name, email: st.email, image: null, yearLevel: st.yearLevel, status: st.status, joinedAt: now - 60 * DAY },
    summary: {
      tried: questions.length,
      totalQuestions: chapters.reduce((n, c) => n + c.total, 0),
      coveragePct: st.coveragePct,
      answers: attempts.length,
      marksPct: of ? Math.round((100 * got) / of) : null,
      results,
      fixCount: questions.filter((q) => q.onFixList).length,
      streak: st.streak,
      bestStreak: Math.max(best, st.streak),
      daysActive: perDay.filter(Boolean).length,
      lastActiveAt: st.lastActiveAt,
      solutionViews: attempts.filter((a) => a.solutionViewed).length,
      medianSeconds: attempts.length ? 150 + Math.floor(r() * 200) : null,
      bySource,
    },
    topics: topicRows,
    chapters,
    calendar: calDays.map((d, i) => ({ date: d, answers: perDay[i] })),
    weeks: Array.from({ length: 10 }, (_, w) => {
      const as = attempts.filter((a) => a.at >= now - (70 - w * 7) * DAY && a.at < now - (63 - w * 7) * DAY);
      const g = as.reduce((n, a) => n + a.got, 0);
      const f = as.reduce((n, a) => n + a.of, 0);
      return { start: calDays[w * 7], answers: as.length, pct: f ? Math.round((100 * g) / f) : null };
    }),
    questions,
    homework,
  };
}

/** Non-stop practice and exams the made-up students sat, newest first. */
export function demoTests(/** @type {string} */ classId, studentId = '', now = Date.now()) {
  const o = demoOverview(classId, now);
  const topics = TOPICS[o.class.subjectCode];
  const out = o.students.flatMap((/** @type {any} */ s, /** @type {number} */ i) => {
    const r = rng(`tests-${classId}-${i}`);
    return Array.from({ length: i % 4 === 3 ? 0 : 1 + (i % 3) }, (_, k) => {
      const a = topics[(i + k) % topics.length];
      const b = topics[(i + k + 2) % topics.length];
      const exam = k === 2;
      const questions = exam ? 20 : [7, 23, 12, 16][(i + k) % 4];
      const startedAt = now - Math.round((i * 0.55 + k * 5 + r() * 0.5) * DAY) - 50 * 60_000;
      const open = exam && i === 2;
      const toMark = !open && exam && i === 5 ? 2 : 0;
      const got = open ? 0 : demoMarks(`dt-${i}-${k}`, questions - toMark).reduce((n, x) => n + x, 0);
      return { id: `dt-${i}-${k}`, studentId: s.id, student: s.name, title: exam ? '30-minute practice exam' : `${a.title} and ${b.title}`, kind: exam ? 'exam' : 'nonstop', ...(exam ? {} : { minutes: Math.round(questions * 1.8) }), startedAt, submittedAt: open ? null : startedAt + questions * 110_000, timed: exam, questions, score: got, maxScore: questions, toMark, pct: open || toMark ? null : Math.round((100 * got) / questions), topics: [a.title, b.title] };
    });
  });
  return out.filter((/** @type {any} */ t) => !studentId || t.studentId === studentId).sort((/** @type {any} */ a, /** @type {any} */ b) => b.startedAt - a.startedAt);
}
/** @returns {number[]} */
function demoMarks(/** @type {string} */ id, /** @type {number} */ n) {
  const r = rng(id);
  const level = 0.45 + r() * 0.45;
  return Array.from({ length: n }, () => (r() < level ? 1 : 0));
}
/** One of them, question by question. */
export function demoTest(/** @type {string} */ classId, /** @type {string} */ id) {
  const t = /** @type {any} */ (demoTests(classId).find((/** @type {any} */ x) => x.id === id));
  const marks = demoMarks(id, t.questions - t.toMark);
  const items = Array.from({ length: t.questions }, (_, i) => {
    const mc = i < t.questions * 0.7;
    const got = marks[i] ?? null;
    const answer = 'ABCD'[(i * 3 + 1) % 4];
    return { id: `${id}-${i}`, ref: `Demo question ${i + 1}`, topic: t.topics[i % 2], format: mc ? 'multiple_choice' : 'short_answer', of: 1, got, chose: mc ? (got ? answer : 'ABCD'[(i * 3 + 2) % 4]) : null, answer: mc ? answer : null };
  });
  return { test: t, items };
}
