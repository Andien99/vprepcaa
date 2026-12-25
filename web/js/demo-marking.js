// Previews: a made-up homework to mark (/marking/?homework=demo-hw0&demo=teacher), answered in
// the page with the shapes of worker/src/lib/marking.js. Every student and answer is invented.
import { ALL, view } from './demo-student.js';

const IDS = ['dq1', 'dq2', 'dq3', 'dq5'];
const DAY = 86_400_000;
/** A shaky handwritten-looking line of strokes. */
function scribble(/** @type {number} */ rows, /** @type {number} */ seed) {
  const strokes = [];
  let r = seed;
  const rnd = () => ((r = (r * 16807) % 2147483647) / 2147483647);
  for (let y = 0; y < rows; y++) {
    let x = 0.05 + rnd() * 0.02;
    const words = 3 + Math.floor(rnd() * 3);
    for (let w = 0; w < words; w++) {
      /** @type {number[][]} */ const p = [];
      const n = 14 + Math.floor(rnd() * 22);
      for (let i = 0; i < n; i++) p.push([x + i * 0.0042, 0.05 + y * 0.062 + Math.sin(i * 1.25 + rnd()) * 0.011 * (0.5 + rnd()), 0.5]);
      strokes.push({ c: '#14243A', w: 2.2, p });
      x += n * 0.0042 + 0.022;
    }
  }
  return strokes;
}
const student = (/** @type {string} */ id, /** @type {string} */ name, /** @type {any} */ o) => ({ id, name, status: 'submitted', submittedAt: Date.now() - DAY, late: false, score: null, maxScore: null, feedback: '', markedAt: null, answers: {}, worked: ['dq3', 'dq5'], ...o });
const mc = (/** @type {string} */ a, /** @type {string} */ b) => ({ dq1: { selected: a, marks: a === 'C' ? 1 : 0, markedBy: 'auto', parts: null, comment: null }, dq2: { selected: b, marks: b === 'B' ? 1 : 0, markedBy: 'auto', parts: null, comment: null } });
const students = [
  student('d1', 'Amara Okafor', { answers: mc('C', 'B') }),
  student('d2', 'Ben Nguyen', { answers: mc('C', 'D'), late: true }),
  student('d3', 'Chloe Papadopoulos', { answers: mc('B', 'B') }),
  student('d4', 'Daniel Kaur', { status: 'marked', score: 6, maxScore: 7, markedAt: Date.now(), feedback: 'Clear working. Watch the wording when you interpret a slope.', answers: { ...mc('C', 'B'), dq3: { selected: null, marks: 2, markedBy: 'teacher', parts: [0, 1, 1], comment: 'Say “on average”.' }, dq5: { selected: null, marks: 2, markedBy: 'teacher', parts: [1, 1], comment: null } } }),
  student('d5', 'Farah Haddad', { status: 'in_progress', submittedAt: null, worked: [] }),
  student('d6', 'Gus Thompson', { status: 'not_started', submittedAt: null, worked: [] }),
];
const typed = /** @type {Record<string, string>} */ ({ 'd2/dq3': 'a. sales go up 3.1 for every dollar\nb. 420 + 3.1 x 150 = 885\nc. it is outside the data so it is extrapolating', 'd3/dq5': 'B(n+1) = 1.005 B(n) - 400,  B0 = 12000\nB2 = 11318.30' });

export async function demoMarkingApi(/** @type {string} */ path, /** @type {RequestInit} */ init = {}) {
  await new Promise((r) => setTimeout(r, 120));
  const url = new URL(path, location.origin);
  const p = url.pathname;
  const ok = (/** @type {any} */ data) => ({ status: 200, data });
  let m = p.match(/questions\/([^/]+)\/solution$/);
  if (m) {
    const q = /** @type {any} */ (ALL.find((x) => x.id === m?.[1]));
    return ok({ parts: q?.parts ?? [], sec: [] });
  }
  m = p.match(/working\/homework\/[^/]+\/([^/]+)$/);
  if (m) {
    const s = url.searchParams.get('student') ?? '';
    const t = typed[`${s}/${m[1]}`];
    return ok({ strokes: t ? [] : scribble(m[1] === 'dq3' ? 4 : 3, s.charCodeAt(1) * 7919 + m[1].charCodeAt(2)), typed: t ?? '', photos: [] });
  }
  m = p.match(/marking\/([^/]+?)(\/reopen)?$/);
  const s = m && students.find((x) => x.id === m?.[1]);
  if (s && init.method) {
    const b = JSON.parse(String(init.body));
    if (m?.[2]) Object.assign(s, { status: 'in_progress', submittedAt: null, score: null, feedback: b.feedback });
    else {
      for (const [q, v] of Object.entries(b.marks)) s.answers[q] = { selected: null, markedBy: 'teacher', .../** @type {any} */ (v) };
      Object.assign(s, { status: 'marked', feedback: b.feedback, maxScore: 7, score: Object.values(s.answers).reduce((/** @type {number} */ n, /** @type {any} */ a) => n + a.marks, 0), markedAt: Date.now() });
    }
  }
  const questions = IDS.map((id) => {
    const q = /** @type {any} */ (ALL.find((x) => x.id === id));
    return { ...view(q), correctOption: q.correct ?? null };
  });
  return ok(structuredClone({ homework: { id: 'demo-hw0', title: 'Regression and loans', className: '12 General A', classId: 'demo-gen', dueAt: Date.now() - DAY / 2, status: 'published', maxScore: 7, subjectCode: 'GEN34' }, questions, students }));
}
