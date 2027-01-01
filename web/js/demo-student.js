// Made-up student data for previewing the student pages, and Wattle on them, where nobody
// can sign in (branch previews, localhost): /student/?demo=student and
// /practice/?demo=student. Never used on vprepcaa.com. Every name and number is invented,
// and the questions are written for the demo, not taken from VCAA papers.
import { demoAllowed } from './demo-teacher.js';
import { demoExamApi, demoExamMark, demoRunMark } from './demo-exams.js';

export const DEMO_STUDENT = new URLSearchParams(location.search).get('demo') === 'student' && demoAllowed();
/** Which made-up situation the dashboard shows: today | streak | new | done */
export const demoState = () => new URLSearchParams(location.search).get('state') ?? 'today';

const DAY = 86_400_000;
const TZ = 'Australia/Melbourne';
const ymd = (/** @type {number} */ ms) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(ms));
const utc = (/** @type {string} */ d) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
const addDays = (/** @type {string} */ d, /** @type {number} */ n) => new Date(utc(d) + n * DAY).toISOString().slice(0, 10);

/** The paywall, off unless ?plan=free (no Plus) or ?plan=plus is in the address. Kept for the tab, so links between pages keep it; ?plan=off puts it back. */
function demoPlus() {
  let plan = new URLSearchParams(location.search).get('plan');
  try {
    if (plan) sessionStorage.setItem('vp-demo-plan', plan);
    plan ??= sessionStorage.getItem('vp-demo-plan');
  } catch {
    /* private mode */
  }
  return plan === 'free' ? { on: true, has: false, via: null } : plan === 'plus' ? { on: true, has: true, via: 'subscription' } : { on: false, has: true, via: null };
}

export const demoStudentMe = {
  plus: demoPlus(),
  id: 'demo-student', name: 'Lena Nguyen', email: 'student@example.test', image: null, role: 'student', onboarded: true, joinedByEmail: [],
  classes: [
    { id: 'demo-gen', name: '12GEN-A', academicYear: 2026, subjectName: 'General Mathematics Units 3&4', myRole: 'student', joinCode: null, studentCount: null },
    { id: 'demo-mm', name: '12MM-A', academicYear: 2026, subjectName: 'Mathematical Methods Units 3&4', myRole: 'student', joinCode: null, studentCount: null },
  ],
};

/** A dashboard captured from the local test data, moved so its "today" is today. */
const TEMPLATE = {"today":"2026-12-05","generatedAt":0,"subjects":[{"subjectId":"sub_gen34","code":"GEN34","name":"General Mathematics Units 3&4","classes":["12GEN-A"],"weakTypes":[],"questions":10,"attempted":7,"coveragePct":70,"scorePct":77,"masteryPct":68,"chaptersCompleted":1,"chaptersOpen":1,"chaptersTotal":3,"fixDue":3,"chapters":[{"id":"ch_gen_1","code":"U3A1","title":"Unit 3 AoS 1: Data analysis","status":"completed","open":true,"questions":8,"attempted":7,"coveragePct":88,"scorePct":77,"topics":[{"id":"tp_gen_1a","code":"T1","title":"Displaying and describing distributions","questions":5,"attempted":4,"mastery":96},{"id":"tp_gen_1f","code":"T1","title":"The normal distribution","questions":3,"attempted":3,"mastery":41}]},{"id":"ch_gen_2","code":"U3A2","title":"Unit 3 AoS 2: Recursion and financial modelling","status":"locked","open":false,"questions":1,"attempted":0,"coveragePct":0,"scorePct":null,"topics":[{"id":"tp_gen_2c","code":"T2","title":"Recurrence relations","questions":1,"attempted":0,"mastery":null}]},{"id":"ch_gen_3","code":"U4A1","title":"Unit 4 AoS 1: Matrices","status":"locked","open":false,"questions":1,"attempted":0,"coveragePct":0,"scorePct":null,"topics":[{"id":"tp_gen_3d","code":"T3","title":"Matrix arithmetic","questions":1,"attempted":0,"mastery":null}]}]},{"subjectId":"sub_mm34","code":"MM34","name":"Mathematical Methods Units 3&4","classes":["12MM-A"],"weakTypes":[],"questions":7,"attempted":4,"coveragePct":57,"scorePct":86,"masteryPct":63,"chaptersCompleted":1,"chaptersOpen":2,"chaptersTotal":3,"fixDue":1,"chapters":[{"id":"ch_mm_1","code":"AOS1","title":"AoS 1: Functions, relations and graphs","status":"completed","open":true,"questions":2,"attempted":2,"coveragePct":100,"scorePct":100,"topics":[{"id":"tp_mm_1a","code":"T1","title":"Transformations of functions","questions":2,"attempted":2,"mastery":90}]},{"id":"ch_mm_2","code":"AOS3","title":"AoS 3: Calculus","status":"in_progress","open":true,"questions":4,"attempted":2,"coveragePct":50,"scorePct":67,"topics":[{"id":"tp_mm_2a","code":"T1","title":"Chain, product and quotient rules","questions":2,"attempted":1,"mastery":100},{"id":"tp_mm_2b","code":"T1","title":"Tangents and stationary points","questions":2,"attempted":1,"mastery":0}]},{"id":"ch_mm_3","code":"AOS4","title":"AoS 4: Data analysis, probability and statistics","status":"locked","open":false,"questions":1,"attempted":0,"coveragePct":0,"scorePct":null,"topics":[{"id":"tp_mm_3a","code":"T1","title":"Expected value and variance","questions":1,"attempted":0,"mastery":null}]}]}],"overall":{"questions":17,"attempted":11,"coveragePct":65},"daily":[{"subjectId":"sub_gen34","subjectCode":"GEN34","subjectName":"General Mathematics Units 3&4","total":6,"done":0,"marks":10,"items":[{"questionId":"q_gen_05","ref":"TEST SAC 1 Q3","kind":"fix","marks":4,"topic":"Displaying and describing distributions","done":false},{"questionId":"q_gen_07","ref":"TEST 2022 E1 Q7","kind":"fix","marks":1,"topic":"The normal distribution","done":false},{"questionId":"q_gen_01","ref":"TEST 2024 E1 Q1","kind":"retrieval","marks":1,"topic":"Displaying and describing distributions","done":false},{"questionId":"q_gen_02","ref":"TEST 2024 E1 Q5","kind":"retrieval","marks":1,"topic":"The normal distribution","done":false},{"questionId":"q_gen_08","ref":"TEST 2022 E2 Q1","kind":"strengthen","marks":2,"topic":"The normal distribution","done":false},{"questionId":"q_gen_09","ref":"TEST 2021 E1 Q9","kind":"stretch","marks":1,"topic":"Displaying and describing distributions","done":false}]},{"subjectId":"sub_mm34","subjectCode":"MM34","subjectName":"Mathematical Methods Units 3&4","total":6,"done":0,"marks":12,"items":[{"questionId":"q_mm_06","ref":"TEST 2021 E2 Q9","kind":"fix","marks":1,"topic":"Tangents and stationary points","done":false},{"questionId":"q_mm_01","ref":"TEST 2024 E1 Q2","kind":"retrieval","marks":2,"topic":"Chain, product and quotient rules","done":false},{"questionId":"q_mm_05","ref":"TEST 2022 E2 Q6","kind":"retrieval","marks":1,"topic":"Transformations of functions","done":false},{"questionId":"q_mm_04","ref":"TEST 2022 E1 Q1","kind":"retrieval","marks":3,"topic":"Transformations of functions","done":false},{"questionId":"q_mm_02","ref":"TEST 2024 E2 Q4","kind":"strengthen","marks":1,"topic":"Tangents and stationary points","done":false},{"questionId":"q_mm_07","ref":"TEST 2021 E1 Q4","kind":"new","marks":4,"topic":"Chain, product and quotient rules","done":false}]}],"streak":{"current":5,"best":5,"today":false,"calendar":[{"date":"2026-11-01","level":"none","done":0,"total":0},{"date":"2026-11-02","level":"none","done":0,"total":0},{"date":"2026-11-03","level":"none","done":0,"total":0},{"date":"2026-11-04","level":"none","done":0,"total":0},{"date":"2026-11-05","level":"none","done":0,"total":0},{"date":"2026-11-06","level":"none","done":0,"total":0},{"date":"2026-11-07","level":"none","done":0,"total":0},{"date":"2026-11-08","level":"none","done":0,"total":0},{"date":"2026-11-09","level":"none","done":0,"total":0},{"date":"2026-11-10","level":"none","done":0,"total":0},{"date":"2026-11-11","level":"none","done":0,"total":0},{"date":"2026-11-12","level":"none","done":0,"total":0},{"date":"2026-11-13","level":"none","done":0,"total":0},{"date":"2026-11-14","level":"none","done":0,"total":0},{"date":"2026-11-15","level":"some","done":0,"total":0},{"date":"2026-11-16","level":"none","done":0,"total":0},{"date":"2026-11-17","level":"none","done":0,"total":0},{"date":"2026-11-18","level":"none","done":0,"total":0},{"date":"2026-11-19","level":"none","done":0,"total":0},{"date":"2026-11-20","level":"none","done":0,"total":0},{"date":"2026-11-21","level":"none","done":0,"total":0},{"date":"2026-11-22","level":"none","done":0,"total":0},{"date":"2026-11-23","level":"none","done":0,"total":0},{"date":"2026-11-24","level":"none","done":0,"total":0},{"date":"2026-11-25","level":"none","done":0,"total":0},{"date":"2026-11-26","level":"none","done":0,"total":0},{"date":"2026-11-27","level":"none","done":0,"total":0},{"date":"2026-11-28","level":"none","done":0,"total":0},{"date":"2026-11-29","level":"none","done":0,"total":0},{"date":"2026-11-30","level":"some","done":0,"total":0},{"date":"2026-12-01","level":"some","done":0,"total":0},{"date":"2026-12-02","level":"some","done":0,"total":0},{"date":"2026-12-03","level":"some","done":0,"total":0},{"date":"2026-12-04","level":"some","done":0,"total":0},{"date":"2026-12-05","level":"none","done":0,"total":12}]},"homework":[{"id":"asg_01","title":"Data distributions check-in","className":"12GEN-A","subjectCode":"GEN34","dueAt":1794920340000,"questionCount":3,"totalMarks":6,"answered":3,"state":"marked","canStillSubmit":false,"isLate":false,"score":5,"maxScore":6,"scorePct":83,"feedback":"Good comparison of spread; mention outliers."},{"id":"asg_03","title":"Transformations practice","className":"12MM-A","subjectCode":"MM34","dueAt":1796509866000,"questionCount":3,"totalMarks":8,"answered":1,"state":"in_progress","canStillSubmit":true,"isLate":false,"score":null,"maxScore":null,"scorePct":null,"feedback":null},{"id":"asg_04","title":"Normal distribution revision","className":"12GEN-A","subjectCode":"GEN34","dueAt":1796941866000,"questionCount":3,"totalMarks":4,"answered":0,"state":"not_started","canStillSubmit":true,"isLate":false,"score":null,"maxScore":null,"scorePct":null,"feedback":null}],"recent":[{"title":"Transformations practice","kind":"assignment","subjectCode":"MM34","date":"2026-12-04","at":1796337666000,"questions":1,"marks":3,"outOf":3,"pct":100,"markedByTeacher":false,"feedback":null,"refs":["TEST 2022 E1 Q1"]},{"title":"Daily questions","kind":"daily","subjectCode":"MM34","date":"2026-12-04","at":1796337246000,"questions":1,"marks":0,"outOf":1,"pct":0,"markedByTeacher":false,"feedback":null,"refs":["TEST 2021 E2 Q9"]},{"title":"Daily questions","kind":"daily","subjectCode":"GEN34","date":"2026-12-04","at":1796337066000,"questions":1,"marks":1,"outOf":2,"pct":50,"markedByTeacher":false,"feedback":null,"refs":["TEST 2022 E2 Q1"]},{"title":"Daily questions","kind":"daily","subjectCode":"GEN34","date":"2026-12-03","at":1796250666000,"questions":1,"marks":3,"outOf":3,"pct":100,"markedByTeacher":false,"feedback":null,"refs":["TEST 2021 E2 Q2"]},{"title":"Data distributions check-in","kind":"assignment","subjectCode":"GEN34","date":"2026-12-02","at":1796164266000,"questions":3,"marks":5,"outOf":6,"pct":83,"markedByTeacher":true,"feedback":"Good comparison of spread; mention outliers.","refs":["TEST SAC 1 Q3","TEST 2024 E1 Q5","TEST 2024 E1 Q1"]},{"title":"Daily questions","kind":"daily","subjectCode":"MM34","date":"2026-12-02","at":1796164266000,"questions":1,"marks":1,"outOf":1,"pct":100,"markedByTeacher":false,"feedback":null,"refs":["TEST 2022 E2 Q6"]},{"title":"Daily questions","kind":"daily","subjectCode":"GEN34","date":"2026-12-01","at":1796077866000,"questions":1,"marks":0,"outOf":1,"pct":0,"markedByTeacher":false,"feedback":null,"refs":["TEST 2022 E1 Q7"]},{"title":"Daily questions","kind":"daily","subjectCode":"MM34","date":"2026-11-30","at":1795991766000,"questions":1,"marks":2,"outOf":3,"pct":67,"markedByTeacher":false,"feedback":null,"refs":["TEST 2022 E1 Q1"]}],"recommended":{"next":{"kind":"homework","urgency":"high","title":"Finish Transformations practice","detail":"12MM-A \u00b7 due Sun, 6 Dec \u00b7 3 questions","href":"/practice/?assignment=asg_03","cta":"Continue"},"also":[{"kind":"daily","urgency":"normal","title":"Today's General Mathematics questions","detail":"6 of 6 left \u00b7 about 10 marks","href":"/practice/?mode=daily&subject=GEN34","cta":"Start"},{"kind":"daily","urgency":"normal","title":"Today's Mathematical Methods questions","detail":"6 of 6 left \u00b7 about 12 marks","href":"/practice/?mode=daily&subject=MM34","cta":"Start"}]}};

/** Moves every date and timestamp in the template by the same number of days. @returns {any} */
function rebase(/** @type {any} */ v, /** @type {number} */ days) {
  if (Array.isArray(v)) return v.map((/** @type {any} */ x) => rebase(x, days));
  if (v && typeof v === 'object') {
    /** @type {any} */ const o = {};
    for (const [k, x] of Object.entries(v)) o[k] = (k === 'dueAt' || k === 'at') && typeof x === 'number' ? x + days * DAY : rebase(x, days);
    return o;
  }
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) return addDays(v, days);
  return v;
}

export function demoDashboard() {
  const today = ymd(Date.now());
  const days = Math.round((utc(today) - utc(TEMPLATE.today)) / DAY);
  const d = rebase(structuredClone(TEMPLATE), days);
  d.generatedAt = Date.now();
  // The daily-question set-up previewed on /welcome/daily/?demo=student is kept in this browser.
  let kept = null;
  try {
    kept = JSON.parse(localStorage.getItem('vprepcaa.demoPlan') ?? 'null');
  } catch {
    /* ignore */
  }
  d.plan = kept ? { saved: true, cadence: kept.cadence, perDay: kept.perDay, perWeek: kept.perWeek, days: kept.days, restToday: false } : { saved: false, cadence: 'daily', perDay: 6, perWeek: 20, days: [0, 1, 2, 3, 4, 5, 6], restToday: false };
  const due = (/** @type {number} */ n, /** @type {number} */ h = 21) => utc(addDays(today, n)) + (h - 11) * 3_600_000; // ~h o'clock in Melbourne (AEDT)
  // Homework due dates relative to now, so "due tomorrow" stays true.
  for (const h of d.homework) if (h.canStillSubmit) h.dueAt = h.id === 'asg_03' ? due(1) : due(5);
  d.recommended.next.detail = '12MM-A · due tomorrow · 3 questions';
  // Class dates, plus the student's own from settings.
  /** @type {any[]} */ let own = [];
  try {
    own = JSON.parse(localStorage.getItem('vprepcaa.prefs') ?? '{}').dates ?? [];
  } catch {
    /* ignore */
  }
  d.upcoming = [
    { id: 'u1', kind: 'sac', title: 'Matrices SAC', body: 'Two lessons. Bring your bound reference and CAS.', date: addDays(today, 6), className: '12GEN-A', subjectCode: 'GEN34' },
    { id: 'u2', kind: 'exam', title: 'Trial Exam 1', body: null, date: addDays(today, 33), className: '12MM-A', subjectCode: 'MM34' },
    ...own.filter((x) => x.date >= today).map((x) => ({ ...x, kind: 'own', body: null, className: null, subjectCode: x.subject })),
    { id: 'u3', kind: 'notice', title: 'Lunchtime help moves to room 14', body: null, date: null, className: '12GEN-A', subjectCode: 'GEN34' },
  ].sort((a, b) => (a.date ?? '9').localeCompare(b.date ?? '9'));
  const state = demoState();
  const fillStreak = (/** @type {number} */ n, /** @type {boolean} */ incToday) => {
    for (const c of d.streak.calendar) {
      const back = Math.round((utc(today) - utc(c.date)) / DAY);
      const on = incToday ? back < n : back >= 1 && back <= n;
      Object.assign(c, on ? { level: 'full', done: 6, total: 6 } : { level: 'none', done: 0, total: back < 0 ? 0 : 6 });
    }
    Object.assign(d.streak, { current: n, best: Math.max(n, 9), today: incToday });
  };
  const finishDaily = () => {
    for (const s of d.daily) {
      s.done = s.total;
      for (const i of s.items) i.done = true;
    }
  };

  if (state === 'streak') {
    // Seven days in a row, today included: Wattle marks the milestone.
    fillStreak(7, true);
    finishDaily();
    d.recommended = { next: { kind: 'homework', urgency: 'normal', title: 'Finish Transformations practice', detail: '12MM-A · due tomorrow · 3 questions', href: '/practice/?demo=student&set=homework', cta: 'Continue' }, also: [] };
  } else if (state === 'done') {
    // Everything for today is done and no homework is open.
    fillStreak(4, true);
    finishDaily();
    d.homework = d.homework.filter((/** @type {any} */ h) => !h.canStillSubmit);
    d.recommended = { next: null, also: [] };
  } else if (state === 'new') {
    // Just joined: nothing answered yet, so the empty states show.
    fillStreak(0, false);
    d.streak.best = 0;
    d.homework = [];
    d.recent = [];
    d.overall = { ...d.overall, attempted: 0, coveragePct: 0 };
    for (const s of d.subjects) {
      Object.assign(s, { attempted: 0, coveragePct: 0, scorePct: null, masteryPct: null, chaptersCompleted: 0, fixDue: 0 });
      for (const c of s.chapters) {
        Object.assign(c, { attempted: 0, coveragePct: 0, scorePct: null, status: c.open ? 'not_started' : 'locked' });
        for (const t of c.topics) Object.assign(t, { attempted: 0, mastery: null });
      }
    }
    for (const s of d.daily) for (const i of s.items) i.kind = 'new';
    d.recommended = { next: { kind: 'daily', urgency: 'normal', title: "Today's General Mathematics questions", detail: '6 questions · about 10 marks', href: '/practice/?demo=student', cta: 'Start' }, also: [] };
  } else {
    fillStreak(5, false);
  }
  // Practice links stay inside the demo.
  const demoHref = (/** @type {string} */ h) => (h.startsWith('/practice/') ? `/practice/?demo=student${h.includes('assignment=') ? '&set=homework' : ''}` : h);
  if (d.recommended.next) d.recommended.next.href = demoHref(d.recommended.next.href);
  for (const a of d.recommended.also) a.href = demoHref(a.href);
  return d;
}

// ---- Practice: a short made-up set, answered against an in-page stand-in for the API ----

/** A question drawn as an exam-style image (SVG). */
function qImage(/** @type {string} */ ref, /** @type {string[]} */ lines, /** @type {string[] | null} */ options) {
  const esc = (/** @type {string} */ s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  let y = 70;
  const body = lines.map((l) => `<text x="40" y="${(y += 30)}" font-size="19">${esc(l)}</text>`).join('');
  const opts = (options ?? []).map((o) => `<text x="60" y="${(y += 34)}" font-size="19"><tspan font-weight="700">${o.slice(0, 1)}.</tspan>${esc(o.slice(1))}</text>`).join('');
  const h = y + 50;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="${h}" viewBox="0 0 800 ${h}" font-family="Georgia, serif" fill="#111"><rect width="800" height="${h}" fill="#fff"/><text x="40" y="52" font-size="21" font-weight="700">${esc(ref)}</text><text x="760" y="52" font-size="14" fill="#888" text-anchor="end">Made-up preview question</text>${body}${opts}</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

const Q = [
  { id: 'dq1', ref: 'DEMO Q1', marks: 1, format: 'multiple_choice', options: ['A', 'B', 'C', 'D', 'E'], correct: 'C', split: { A: 6, B: 11, C: 78, D: 4, E: 1 }, topic: 'Displaying and describing distributions', difficulty: 'easy', statePct: 78, kind: 'retrieval',
    text: ['The heights of 9 seedlings (cm) are:', '4, 6, 7, 7, 8, 9, 10, 12, 18', 'The median height is'], opts: ['A 7', 'B 7.5', 'C 8', 'D 9', 'E 9.6'],
    sol: 'There are 9 values, so the median is the 5th: **8 cm**. Answer **C**.' },
  { id: 'dq2', ref: 'DEMO Q2', marks: 1, format: 'multiple_choice', options: ['A', 'B', 'C', 'D', 'E'], correct: 'B', split: { A: 9, B: 54, C: 18, D: 14, E: 5 }, topic: 'The normal distribution', difficulty: 'medium', statePct: 54, kind: 'fix',
    text: ['Test scores are normally distributed with mean 60 and', 'standard deviation 8. The percentage of scores above 76 is closest to'], opts: ['A 0.15%', 'B 2.5%', 'C 5%', 'D 16%', 'E 34%'],
    sol: '76 is 2 standard deviations above the mean. By the 68–95–99.7% rule, **2.5%** of scores are above it. Answer **B**.' },
  { id: 'dq3', ref: 'DEMO Q3', marks: 3, format: 'extended_response', options: null, topic: 'Least squares regression', difficulty: 'hard', statePct: 29, kind: 'stretch',
    text: ['The least squares line for predicting weekly sales ($) from', 'advertising spend ($) is  sales = 420 + 3.1 × spend.', '', 'a. Interpret the slope.  (1 mark)', 'b. Predict sales when $150 is spent on advertising.  (1 mark)', 'c. Explain why predicting sales for a spend of $2000 may be unreliable,', '    given spends in the data ranged from $50 to $400.  (1 mark)'],
    parts: [
      { label: 'a', marks: 1, solution: 'On average, weekly sales increase by **$3.10** for each additional dollar spent on advertising.', notes: 'Say "on average" and give both variables with units.', avg: 0.6, zeroPct: 38 },
      { label: 'b', marks: 1, solution: '420 + 3.1 × 150 = **$885**', notes: '', avg: 0.8, zeroPct: 20 },
      { label: 'c', marks: 1, solution: 'It is **extrapolation**: $2000 is well outside the range of the data, so the linear relationship may not hold.', notes: 'Must name extrapolation or say it is outside the data range.', avg: 0.4, zeroPct: 60 },
    ] },
  { id: 'dq4', ref: 'DEMO Q4', marks: 1, format: 'multiple_choice', options: ['A', 'B', 'C', 'D', 'E'], correct: 'B', split: { A: 22, B: 47, C: 13, D: 12, E: 6 }, topic: 'Recurrence relations', difficulty: 'medium', statePct: 47, kind: 'strengthen',
    text: ['A recurrence relation is  V0 = 2000,  Vn+1 = 1.05 Vn − 100.', 'The value of V2 is'], opts: ['A 1900', 'B 2000', 'C 2005', 'D 2010', 'E 2100'],
    sol: 'V1 = 1.05 × 2000 − 100 = 2000, then V2 = 1.05 × 2000 − 100 = **2000**. Answer **B**.' },
  { id: 'dq5', ref: 'DEMO Q5', marks: 2, format: 'extended_response', options: null, topic: 'Reducing balance loans', difficulty: 'medium', statePct: 41, kind: 'new',
    text: ['Sam borrows $12 000 at 6% per annum, compounding monthly,', 'and repays $400 at the end of each month.', '', 'a. Write a recurrence relation for the balance Bn after n months.  (1 mark)', 'b. Find the balance after 2 months, to the nearest cent.  (1 mark)'],
    parts: [
      { label: 'a', marks: 1, solution: 'B0 = 12 000,  Bn+1 = 1.005 Bn − 400', notes: 'Monthly rate is 6 ÷ 12 = 0.5%.', avg: 0.7, zeroPct: 28 },
      { label: 'b', marks: 1, solution: 'B1 = 11 660, B2 = 1.005 × 11 660 − 400 = **$11 318.30**', notes: '', avg: 0.5, zeroPct: 47 },
    ] },
];
/** Extra made-up questions that "Try a similar question" can bring in, matched on topic. */
const EXTRA = [
  { id: 'dq6', ref: 'DEMO Q6', marks: 1, format: 'multiple_choice', options: ['A', 'B', 'C', 'D', 'E'], correct: 'D', split: { A: 7, B: 12, C: 15, D: 61, E: 5 }, topic: 'The normal distribution', difficulty: 'medium', statePct: 61,
    text: ['Reaction times are normally distributed with mean 250 ms and', 'standard deviation 20 ms. The percentage of times between', '230 ms and 290 ms is closest to'], opts: ['A 47.5%', 'B 68%', 'C 34%', 'D 81.5%', 'E 95%'],
    sol: '230 is 1 sd below the mean (34%) and 290 is 2 sd above (47.5%). Together **81.5%**. Answer **D**.' },
  { id: 'dq7', ref: 'DEMO Q7', marks: 1, format: 'multiple_choice', options: ['A', 'B', 'C', 'D', 'E'], correct: 'A', split: { A: 70, B: 10, C: 9, D: 8, E: 3 }, topic: 'Displaying and describing distributions', difficulty: 'easy', statePct: 70,
    text: ['The ages of 8 people are:', '15, 17, 18, 20, 21, 24, 26, 39', 'The range of the ages is'], opts: ['A 24', 'B 20.5', 'C 21', 'D 39', 'E 15'],
    sol: 'Range = largest − smallest = 39 − 15 = **24**. Answer **A**.' },
  { id: 'dq8', ref: 'DEMO Q8', marks: 1, format: 'multiple_choice', options: ['A', 'B', 'C', 'D', 'E'], correct: 'C', split: { A: 14, B: 21, C: 52, D: 9, E: 4 }, topic: 'Recurrence relations', difficulty: 'medium', statePct: 52,
    text: ['A recurrence relation is  P0 = 50,  Pn+1 = 2 Pn − 30.', 'The value of P3 is'], opts: ['A 70', 'B 110', 'C 170', 'D 190', 'E 310'],
    sol: 'P1 = 70, P2 = 110, P3 = 2 × 110 − 30 = **170**. Answer **C**.' },
  { id: 'dq9', ref: 'DEMO Q9', marks: 2, format: 'extended_response', options: null, topic: 'Least squares regression', difficulty: 'medium', statePct: 44,
    text: ['The least squares line for predicting a car\'s value ($) from its', 'age (years) is  value = 31 000 − 2400 × age.', '', 'a. Interpret the intercept.  (1 mark)', 'b. Predict the value of a 5-year-old car.  (1 mark)'],
    parts: [
      { label: 'a', marks: 1, solution: 'A new car (age 0) is predicted to be worth **$31 000**.', notes: 'Give the context: age 0, value in dollars.', avg: 0.6, zeroPct: 40 },
      { label: 'b', marks: 1, solution: '31 000 − 2400 × 5 = **$19 000**', notes: '', avg: 0.8, zeroPct: 18 },
    ] },
  { id: 'dq10', ref: 'DEMO Q10', marks: 2, format: 'extended_response', options: null, topic: 'Reducing balance loans', difficulty: 'medium', statePct: 38,
    text: ['Ali borrows $8000 at 4.8% per annum, compounding monthly,', 'and repays $300 at the end of each month.', '', 'a. Find the monthly interest rate.  (1 mark)', 'b. Find the balance after 1 month.  (1 mark)'],
    parts: [
      { label: 'a', marks: 1, solution: '4.8 ÷ 12 = **0.4%** per month', notes: '', avg: 0.8, zeroPct: 15 },
      { label: 'b', marks: 1, solution: '1.004 × 8000 − 300 = **$7732**', notes: '', avg: 0.6, zeroPct: 35 },
    ] },
];
export const ALL = [...Q, ...EXTRA];
/** Question view, the shape the worker sends. */
export const view = (/** @type {any} */ q, /** @type {boolean} */ hw = false) => ({
  id: q.id, ref: q.ref, subjectId: 'demo-gen', exam: 'E1', marks: q.marks, format: q.format, options: q.options, topic: q.topic, difficulty: q.difficulty,
  statePct: q.statePct, image: qImage(q.ref, q.text, q.opts ?? null), hasSolution: true, kind: hw ? null : (q.kind ?? null), done: false, last: null, ...(hw ? { answer: null } : {}),
});
/** The demo's bound reference (question id -> item id), for this visit. */
const demoRefs = new Map();
/** The preview homework: answers and hand-in kept for this visit, like the worker would. */
const HW = { submitted: false, submittedAt: 0, answers: /** @type {Map<string, { selectedOption: string | null, marks: number | null }>} */ (new Map()) };
export function demoHomeworkReset() {
  HW.submitted = false;
  HW.answers.clear();
}
/** Answers every multiple-choice question: two right, one wrong. */
export function demoHomeworkFill() {
  if (HW.submitted) return;
  for (const [id, o] of /** @type {[string, string][]} */ ([['dq1', 'C'], ['dq2', 'D'], ['dq4', 'B']])) HW.answers.set(id, { selectedOption: o, marks: null });
}
const hwMark = (/** @type {any} */ q, /** @type {any} */ a) => (q.format === 'multiple_choice' ? (a.selectedOption === q.correct ? q.marks : 0) : a.marks);

function demoSession() {
  const hw = new URLSearchParams(location.search).get('set') === 'homework';
  const hwAnswer = (/** @type {any} */ q) => {
    const a = HW.answers.get(q.id);
    if (!a) return null;
    return { selectedOption: a.selectedOption, ...(HW.submitted ? { marks: hwMark(q, a), of: q.marks } : {}) };
  };
  const items = Q.map((q) => ({ ...view(q, hw), ...(hw ? { done: HW.answers.has(q.id), answer: hwAnswer(q) } : {}) }));
  return {
    mode: hw ? 'assignment' : 'daily', source: hw ? 'assignment' : 'daily',
    title: hw ? 'Transformations practice' : "Today's General Mathematics questions",
    subject: { code: 'GEN34', name: 'General Mathematics Units 3&4' },
    assignment: hw ? { id: 'demo-hw', className: '12GEN-A', dueAt: Date.now() + DAY, overdue: false, submitted: HW.submitted, submittedAt: HW.submitted ? HW.submittedAt : null, canSubmit: !HW.submitted, solutionsVisible: HW.submitted, solutionsVisibility: 'after_submit', instructions: null, feedback: null } : null,
    items,
  };
}

/** Stands in for the API on /practice/?demo=student. Same shapes as the worker's replies. */
export async function demoApi(/** @type {string} */ path, /** @type {RequestInit} */ init = {}) {
  await new Promise((r) => setTimeout(r, 120));
  const url = new URL(path, location.origin);
  const ok = (/** @type {any} */ data) => ({ status: 200, data });
  const fromExams = await demoExamApi(url, init);
  if (fromExams) return fromExams;
  if (url.pathname === '/api/v1/practice/session') return ok(demoSession());
  if (url.pathname === '/api/v1/reference/ids') return ok({ allowed: true, rule: 'One bound reference is allowed in both exams.', exams: ['E1', 'E2'], items: [...demoRefs].map(([questionId, id]) => ({ questionId, id })) });
  if (url.pathname === '/api/v1/reference/items' && init.method === 'POST') {
    const b = JSON.parse(String(init.body));
    const id = demoRefs.get(b.questionId) ?? `demo-ref-${demoRefs.size + 1}`;
    demoRefs.set(b.questionId, id);
    return ok({ item: { id, examAllowed: true } });
  }
  if (/^\/api\/v1\/reference\/items\/[^/]+\/working$/.test(url.pathname)) return ok({ ok: true });
  const sim = url.pathname.match(/^\/api\/v1\/questions\/([^/]+)\/similar$/);
  if (sim) {
    const from = ALL.find((x) => x.id === decodeURIComponent(sim[1]));
    const skip = new Set([from?.id, ...(url.searchParams.get('exclude') ?? '').split(',')]);
    const next = ALL.find((x) => !skip.has(x.id) && x.topic === from?.topic);
    return ok({ item: next ? { ...view(next), kind: 'similar', similarTo: from?.id } : null });
  }
  const sol = url.pathname.match(/^\/api\/v1\/questions\/([^/]+)\/solution$/);
  if (sol) {
    const q = ALL.find((x) => x.id === decodeURIComponent(sol[1]));
    if (!q) return { status: 404, data: { error: 'not_found' } };
    return ok({
      correctOption: q.correct ?? null,
      optionSplit: q.split ? { pcts: q.split, full: true } : null,
      sec: [{ t: 'Worked solution', md: q.sol ?? (q.parts ?? []).map((p) => `**${p.label}.** ${p.solution}`).join('\n\n') }],
      parts: q.parts ?? [],
    });
  }
  if (url.pathname === '/api/v1/attempts' && init.method === 'POST') {
    const b = JSON.parse(String(init.body));
    const q = ALL.find((x) => x.id === b.questionId);
    if (!q) return { status: 404, data: { error: 'not_found' } };
    if (b.assignmentId && !HW.submitted) {
      HW.answers.set(q.id, { selectedOption: b.selectedOption ?? null, marks: null });
      return ok({ hidden: true });
    }
    if (b.assignmentId && q.format === 'multiple_choice') return { status: 409, data: { error: 'already_submitted' } };
    const m = q.format === 'multiple_choice' ? (b.selectedOption === q.correct ? 1 : 0) : (b.partMarks ?? []).reduce((/** @type {number} */ n, /** @type {number} */ x) => n + x, 0);
    if (b.assignmentId) HW.answers.set(q.id, { selectedOption: null, marks: m });
    if (b.examId) demoExamMark(b.examId, q.id, m);
    if (b.runId) demoRunMark(b.runId, q, m);
    const back = m >= q.marks ? 7 : 1;
    return ok({ marksAwarded: m, marksAvailable: q.marks, isCorrect: m >= q.marks, correctOption: q.correct ?? null, optionSplit: q.split ? { pcts: q.split, full: true } : undefined, nextDue: addDays(ymd(Date.now()), back) });
  }
  if (/\/api\/v1\/assignments\/[^/]+\/submit$/.test(url.pathname)) {
    if (HW.submitted) return ok({ status: 'already_submitted' });
    HW.submitted = true;
    HW.submittedAt = Date.now();
    return ok({ status: 'submitted' });
  }
  return { status: 404, data: { error: 'not_found' } };
}
