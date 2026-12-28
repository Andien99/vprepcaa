// Previews: practice exams, saved working, notes and reports, answered in the page
// (/exams/?demo=student and /practice/?demo=student&exam=…). Same shapes as the worker's
// replies (worker/src/lib/exams.js). Kept in this tab only.
import { ALL, view, demoDashboard } from './demo-student.js';

const KEY = 'vprepcaa.demoExams';
const DAY = 86_400_000;
const PAPERS = [
  { id: 'dp-25-1', name: 'Demo Exam 1, 2025', year: 2025, exam: 'E1', source: 'vcaa', total: 40, open: 32, marks: 32, mc: 32, tried: 3, minutes: 72 },
  { id: 'dp-25-2', name: 'Demo Exam 2, 2025', year: 2025, exam: 'E2', source: 'vcaa', total: 15, open: 12, marks: 48, mc: 0, tried: 0, minutes: 72 },
  { id: 'dp-24-1', name: 'Demo Exam 1, 2024', year: 2024, exam: 'E1', source: 'vcaa', total: 40, open: 32, marks: 32, mc: 32, tried: 32, minutes: 72 },
  { id: 'dp-24-2', name: 'Demo Exam 2, 2024', year: 2024, exam: 'E2', source: 'vcaa', total: 14, open: 11, marks: 45, mc: 0, tried: 11, minutes: 68 },
  { id: 'dp-23-1', name: 'Demo Exam 1, 2023', year: 2023, exam: 'E1', source: 'vcaa', total: 40, open: 32, marks: 32, mc: 32, tried: 32, minutes: 72 },
  { id: 'dp-23-2', name: 'Demo Exam 2, 2023', year: 2023, exam: 'E2', source: 'vcaa', total: 14, open: 11, marks: 44, mc: 0, tried: 0, minutes: 66 },
];
const AREAS = [
  { id: 'da', code: 'DATA', name: 'Data analysis', colour: 'blue', open: 120 },
  { id: 'dr', code: 'RECUR', name: 'Recursion and financial modelling', colour: 'green', open: 64 },
  { id: 'dm', code: 'MATRIX', name: 'Matrices', colour: 'purple', open: 58 },
];
const SET = ['dq1', 'dq2', 'dq4', 'dq6', 'dq3', 'dq5'];
const q = (/** @type {string} */ id) => /** @type {any} */ (ALL.find((x) => x.id === id));

/** @returns {any[]} */
function read() {
  try {
    const v = JSON.parse(sessionStorage.getItem(KEY) ?? 'null');
    if (v) return v;
  } catch {
    /* start again */
  }
  const past = (/** @type {string} */ id, /** @type {string} */ paperId, /** @type {string} */ title, /** @type {number} */ days, /** @type {number} */ score, /** @type {number} */ max) => ({ id, paperId, title, startedAt: Date.now() - days * DAY, submittedAt: Date.now() - days * DAY + 66 * 60_000, limit: 72 * 60, reading: 0, fixed: { score, max }, answers: {}, marks: {} });
  return [past('dx-3', 'dp-24-2', 'Demo Exam 2, 2024', 3, 34, 45), past('dx-2', 'dp-24-1', 'Demo Exam 1, 2024', 9, 25, 32), past('dx-1', 'dp-23-1', 'Demo Exam 1, 2023', 21, 20, 32)];
}
const write = (/** @type {any[]} */ v) => sessionStorage.setItem(KEY, JSON.stringify(v));
const ends = (/** @type {any} */ s) => (s.limit ? s.startedAt + (s.reading + s.limit) * 1000 : null);

const summary = (/** @type {any} */ s) => {
  const marks = Object.values(s.marks);
  const score = s.fixed ? s.fixed.score : marks.reduce((/** @type {number} */ a, /** @type {any} */ b) => a + b, 0);
  const max = s.fixed ? s.fixed.max : SET.reduce((n, id) => n + q(id).marks, 0);
  const toMark = s.fixed || !s.submittedAt ? 0 : SET.length - marks.length;
  return { id: s.id, paperId: s.paperId, title: s.title, startedAt: s.startedAt, submittedAt: s.submittedAt, endsAt: ends(s), timed: !!s.limit, timeUp: false, score, maxScore: max, questions: s.fixed ? 32 : SET.length, toMark, pct: s.submittedAt && !toMark ? Math.round((100 * score) / max) : null };
};
function submit(/** @type {any} */ s) {
  s.submittedAt = Math.min(Date.now(), ends(s) ?? Infinity);
  for (const id of SET) if (q(id).format === 'multiple_choice') s.marks[id] = s.answers[id]?.o === q(id).correct ? 1 : 0;
}

/** @type {Map<string, any>} */ const works = new Map();
const notes = new Map([['dq2', 'Draw the curve first and mark the 68, 95 and 99.7 bands.']]);

/** Answers the paths this file knows, or null. */
export async function demoExamApi(/** @type {URL} */ url, /** @type {RequestInit} */ init) {
  const path = url.pathname.replace('/api/v1/', '');
  const method = init.method ?? 'GET';
  const body = typeof init.body === 'string' ? JSON.parse(init.body) : {};
  const ok = (/** @type {any} */ data) => ({ status: 200, data });
  const no = (/** @type {number} */ status, /** @type {string} */ error) => ({ status, data: { error } });
  const all = read();

  let m = path.match(/^questions\/([^/]+)\/(note|report)$/);
  if (m) {
    if (m[2] === 'report') return ok({ saved: true });
    if (method === 'PUT') notes.set(m[1], body.note);
    return ok({ note: notes.get(m[1]) ?? '', updatedAt: null });
  }
  m = path.match(/^working\/[^/]+\/([^/]+)\/([^/]+)(?:\/photos(?:\/(.+))?)?$/);
  if (m) {
    const key = `${m[1]}/${m[2]}`;
    const w = works.get(key) ?? { strokes: [], typed: '', photos: [] };
    works.set(key, w);
    if (method === 'PUT') Object.assign(w, body);
    else if (method === 'POST') {
      const id = URL.createObjectURL(/** @type {Blob} */ (init.body));
      w.photos = [...w.photos, { id }];
      return ok({ photo: { id } });
    } else if (method === 'DELETE') w.photos = w.photos.filter((/** @type {any} */ p) => encodeURIComponent(p.id) !== m?.[3]);
    return ok(structuredClone(w));
  }
  if (path === 'dashboard') return ok(demoDashboard());
  if (path === 'practice/runs') return ok({ runs: url.searchParams.get('subject') === 'GEN34' ? readRuns() : [] });
  if (path === 'practice/session' && url.searchParams.get('mode') === 'nonstop') return ok(demoNext(url.searchParams));
  if (!path.startsWith('exams')) return null;
  if (path === 'exams' && method === 'GET')
    return ok({ subject: { code: 'GEN34', name: 'General Mathematics Units 3&4' }, papers: PAPERS, areas: AREAS, sittings: all.map(summary).sort((a, b) => b.startedAt - a.startedAt), custom: { minutes: [15, 30, 45, 60, 90, 120] } });
  if (path === 'exams') {
    const open = all.find((s) => !s.submittedAt);
    if (open) return ok({ id: open.id, resumed: true });
    const p = PAPERS.find((x) => x.id === body.paperId);
    const s = { id: `dx-${Date.now()}`, paperId: p?.id ?? null, title: p?.name ?? `${body.custom?.minutes ?? 30}-minute practice exam`, startedAt: Date.now(), submittedAt: null, reading: body.timed !== false && body.reading ? 900 : 0, limit: body.timed === false ? 0 : Math.round((p?.minutes ?? body.custom?.minutes ?? 30) * 60 * (1 + (body.extra ?? 0) / 100)), answers: {}, marks: {} };
    write([...all, s]);
    return ok({ id: s.id, resumed: false });
  }
  m = path.match(/^exams\/([^/]+)(?:\/(\w+))?$/);
  const s = m && all.find((x) => x.id === m?.[1]);
  if (!m || !s) return no(404, 'not_found');
  if (method === 'DELETE') {
    if (s.submittedAt) return no(409, 'already_submitted');
    write(all.filter((x) => x !== s));
    return ok({ deleted: true });
  }
  if (m[2] === 'answer') {
    const a = (s.answers[body.questionId] ??= {});
    if ('selectedOption' in body) a.o = body.selectedOption;
    if ('flagged' in body) a.f = body.flagged;
    write(all);
    return ok({ saved: true });
  }
  if (m[2] === 'submit') {
    submit(s);
    write(all);
    return ok({ status: 'submitted' });
  }
  if (s.fixed) {
    // An older made-up result: give it answers that add up to something sensible.
    for (const id of SET) {
      const x = q(id);
      if (x.format === 'multiple_choice') s.answers[id] = { o: id === 'dq2' ? 'D' : x.correct };
      s.marks[id] = x.format === 'multiple_choice' ? (id === 'dq2' ? 0 : 1) : x.marks - 1;
    }
  }
  const done = !!s.submittedAt;
  return ok({
    mode: 'assignment', source: 'free', title: s.title, subject: { code: 'GEN34', name: 'General Mathematics Units 3&4' },
    assignment: { id: s.id, exam: true, className: 'Practice exam', instructions: null, feedback: null, dueAt: null, overdue: false, submitted: done, submittedAt: s.submittedAt, canSubmit: !done, solutionsVisible: done, solutionsVisibility: 'after_submit', score: null, maxScore: 9 },
    exam: { startedAt: s.startedAt, readingEndsAt: s.reading ? s.startedAt + s.reading * 1000 : null, endsAt: ends(s), now: Date.now(), state: done ? { got: 4.9, of: 9, pct: 54 } : null },
    items: SET.map((id) => {
      const a = s.answers[id];
      const v = view(q(id), true);
      const marked = s.marks[id] != null;
      return { ...v, statePct: done ? v.statePct : null, flagged: !!a?.f, worked: works.has(`${s.id}/${id}`), done: !!a?.o, answer: a?.o || marked ? { selectedOption: a?.o ?? null, ...(marked ? { marks: s.marks[id], of: q(id).marks } : {}) } : null };
    }),
  });
}
/** A written question from a demo exam, marked by the student. */
export function demoExamMark(/** @type {string} */ examId, /** @type {string} */ id, /** @type {number} */ marks) {
  const all = read();
  const s = all.find((x) => x.id === examId);
  if (s) s.marks[id] = marks;
  write(all);
}

// ---- Non-stop practice ----------------------------------------------------------------------------

/** The demo dashboard has few topics open; the picker gets the ones the made-up questions cover. */
export function demoTopics(/** @type {any} */ s) {
  if (s.code !== 'GEN34') return s;
  const t = (/** @type {string} */ id, /** @type {string} */ title, /** @type {number} */ attempted, /** @type {number | null} */ mastery) => ({ id, title, questions: 2, attempted, mastery });
  const [data, recursion, ...rest] = s.chapters;
  return { ...s, chapters: [{ ...data, topics: [...data.topics, t('dt-ls', 'Least squares regression', 2, 58)] }, { ...recursion, open: true, topics: [t('dt-rr', 'Recurrence relations', 1, 80), t('dt-rl', 'Reducing balance loans', 0, null)] }, ...rest] };
}
function demoNext(/** @type {URLSearchParams} */ p) {
  const s = demoTopics(demoDashboard().subjects[0]);
  const topics = s.chapters.filter((/** @type {any} */ c) => c.open).flatMap((/** @type {any} */ c) => c.topics);
  const ids = (p.get('topics') ?? '').split(',').filter(Boolean);
  const names = topics.filter((/** @type {any} */ t) => !ids.length || ids.includes(t.id)).map((/** @type {any} */ t) => t.title);
  const skip = (p.get('skip') ?? '').split(',');
  const pool = ALL.filter((x) => names.includes(x.topic) && (!p.get('format') || (p.get('format') === 'mc') === (x.format === 'multiple_choice')) && (!p.get('level') || x.difficulty === p.get('level')));
  return { mode: 'nonstop', source: 'free', title: 'Non-stop practice', subject: { code: 'GEN34', name: 'General Mathematics Units 3&4' }, assignment: null, total: pool.length, items: pool.filter((x) => !skip.includes(x.id)).slice(0, 6).map((x) => view(x)) };
}
const RUNS = 'vprepcaa.demoRuns';
/** @returns {any[]} */
function readRuns() {
  try {
    const v = JSON.parse(sessionStorage.getItem(RUNS) ?? 'null');
    if (v) return v;
  } catch {
    /* start again */
  }
  return [{ id: 'dr-1', title: 'The normal distribution', topics: ['The normal distribution'], startedAt: Date.now() - DAY, questions: 14, score: 13, maxScore: 18, pct: 72 }];
}
/** An answer given in non-stop practice. */
export function demoRunMark(/** @type {string} */ id, /** @type {any} */ x, /** @type {number} */ marks) {
  const all = readRuns();
  let r = all.find((v) => v.id === id);
  if (!r) all.unshift((r = { id, topics: [], startedAt: Date.now(), questions: 0, score: 0, maxScore: 0 }));
  if (!r.topics.includes(x.topic)) r.topics.push(x.topic);
  Object.assign(r, { questions: r.questions + 1, score: r.score + marks, maxScore: r.maxScore + x.marks });
  r.pct = Math.round((100 * r.score) / r.maxScore);
  r.title = r.topics.length > 2 ? `${r.topics[0]} and ${r.topics.length - 1} more` : r.topics.join(' and ');
  sessionStorage.setItem(RUNS, JSON.stringify(all));
}
