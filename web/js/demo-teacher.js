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
    { code: '1A', title: 'Displaying and describing distributions', chapter: 'Investigating data distributions', base: 0.82 },
    { code: '1F', title: 'The normal distribution', chapter: 'Investigating data distributions', base: 0.66 },
    { code: '2C', title: 'Correlation and the coefficient of determination', chapter: 'Associations between two variables', base: 0.47 },
    { code: '3B', title: 'Least squares regression', chapter: 'Investigating and modelling linear associations', base: 0.58 },
    { code: '4D', title: 'Seasonal indices', chapter: 'Time series', base: 0.39 },
    { code: '5A', title: 'Recurrence relations', chapter: 'Recursion and financial modelling', base: 0.72 },
    { code: '5E', title: 'Reducing balance loans', chapter: 'Recursion and financial modelling', base: 0.44 },
  ],
  MM34: [
    { code: '1C', title: 'Transformations of functions', chapter: 'Functions and graphs', base: 0.61 },
    { code: '2B', title: 'Chain rule', chapter: 'Differentiation', base: 0.7 },
    { code: '2E', title: 'Product and quotient rules', chapter: 'Differentiation', base: 0.52 },
    { code: '3A', title: 'Antiderivatives', chapter: 'Integration', base: 0.64 },
    { code: '3D', title: 'Area under a curve', chapter: 'Integration', base: 0.43 },
    { code: '4B', title: 'Discrete random variables', chapter: 'Probability', base: 0.55 },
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
