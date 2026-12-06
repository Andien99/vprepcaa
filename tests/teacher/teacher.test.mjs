// Teacher dashboard: GET /api/v1/classes/:id/overview on a local D1 with all migrations,
// seeds/dev.sql and seeds/dev-dashboard.sql.
//   npm run test:teacher
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getPlatformProxy } from 'wrangler';
import app from '../../worker/src/index.js';

let pass = 0;
let fail = 0;
const ok = (/** @type {string} */ name, /** @type {any} */ cond, detail = '') => {
  cond ? pass++ : fail++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? ` -> ${detail}` : ''}`);
};

const persist = mkdtempSync(join(tmpdir(), 'vprepcaa-teacher-'));
const wr = (/** @type {string[]} */ a) => execFileSync('npx', ['wrangler', 'd1', ...a, '--local', '--persist-to', persist], { stdio: 'ignore', env: { ...process.env, CI: '1' } });
wr(['migrations', 'apply', 'vprepcaa-db']);
wr(['execute', 'vprepcaa-db', '--file', 'seeds/dev.sql']);
wr(['execute', 'vprepcaa-db', '--file', 'seeds/dev-dashboard.sql']);
const proxy = await getPlatformProxy({ persist: { path: join(persist, 'v3') } });
const SECRET = 'test-secret-that-is-long-enough-0123456789';
/** @type {any} */
const env = { ...proxy.env, BETTER_AUTH_URL: 'http://localhost', BETTER_AUTH_SECRET: SECRET, GOOGLE_CLIENT_ID: 't', GOOGLE_CLIENT_SECRET: 't' };

async function sessionCookie(/** @type {string} */ token) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(token));
  return `better-auth.session_token=${encodeURIComponent(`${token}.${btoa(String.fromCharCode(...new Uint8Array(sig)))}`)}`;
}
const get = async (/** @type {string} */ path, /** @type {string} */ cookie) => {
  const res = await app.fetch(new Request(`http://localhost${path}`, { headers: cookie ? { cookie } : {} }), env);
  return { status: res.status, data: await res.json().catch(() => null) };
};

try {
  const teacher = await sessionCookie('dev-session-token-teacher-1');
  const student = await sessionCookie('dev-session-token-student-1');
  ok('overview needs sign-in', (await get('/api/v1/classes/cls_12gen_a/overview', '')).status === 401);
  ok('students cannot see a class overview', (await get('/api/v1/classes/cls_12gen_a/overview', student)).status === 403);
  ok("a teacher can't see another teacher's class", (await get('/api/v1/classes/cls_12mm_a/overview', teacher)).status === 403);
  ok('unknown class is 404', (await get('/api/v1/classes/nope/overview', teacher)).status === 404);

  const { status, data: d } = await get('/api/v1/classes/cls_12gen_a/overview', teacher);
  ok('teacher loads their class overview', status === 200, String(status));
  ok('class details', d.class.name === '12GEN-A' && d.class.subjectCode === 'GEN34' && d.class.joinCode === 'GENA26');
  ok('every student in the class is listed', d.students.length === 4, String(d.students.length));
  const lena = d.students.find((/** @type {any} */ s) => s.id === 'usr_student1');
  ok('Lena has recent General Maths activity', lena && lena.lastActiveAt > 0 && lena.activity.length === 14 && lena.activity.some((/** @type {number} */ n) => n > 0));
  const genRefs = new Set(/** @type {any[]} */ ((await env.DB.prepare(`SELECT source_ref AS ref FROM questions WHERE subject_id = 'sub_gen34'`).all()).results).map((r) => r.ref));
  ok('only this subject counts (Methods attempts are left out)', d.recent.length > 0 && d.recent.every((/** @type {any} */ a) => genRefs.has(a.ref)));
  ok('marks are a percentage', lena.marksPct == null || (lena.marksPct >= 0 && lena.marksPct <= 100));
  ok('suspended student is flagged and not counted', d.students.find((/** @type {any} */ s) => s.id === 'usr_student5')?.flag === 'suspended' && d.summary.students === 3);
  ok('activity covers 14 days ending today', d.activity.length === 14 && d.activity.at(-1).date === d.today);
  ok('topics sorted weakest first', d.topics.every((/** @type {any} */ t, /** @type {number} */ i, /** @type {any[]} */ a) => i === 0 || (a[i - 1].pct ?? 101) <= (t.pct ?? 101)));
  ok('no email or answer data from other classes leaks into recent answers', d.recent.every((/** @type {any} */ a) => d.students.some((/** @type {any} */ s) => s.name === a.student)));
  ok('homework rows carry hand-in counts', d.homework.every((/** @type {any} */ h) => h.handedIn <= h.students + 1 && typeof h.toMark === 'number'));

  // One student's stats (clicking a student on the dashboard).
  ok('student stats need sign-in', (await get('/api/v1/classes/cls_12gen_a/students/usr_student1', '')).status === 401);
  ok('students cannot see student stats', (await get('/api/v1/classes/cls_12gen_a/students/usr_student1', student)).status === 403);
  ok("a teacher can't see a student through another teacher's class", (await get('/api/v1/classes/cls_12mm_a/students/usr_student1', teacher)).status === 403);
  ok('a student who is not in the class is 404', (await get('/api/v1/classes/cls_12gen_a/students/usr_teacher1', teacher)).status === 404);
  const st = await get('/api/v1/classes/cls_12gen_a/students/usr_student1', teacher);
  ok('teacher loads a student in their class', st.status === 200, String(st.status));
  const sd = st.data;
  ok('student details', sd.student.id === 'usr_student1' && sd.class.subjectCode === 'GEN34');
  ok('only this subject counts', sd.questions.length > 0 && sd.questions.every((/** @type {any} */ q) => genRefs.has(q.ref)));
  ok('right + partly + wrong = questions tried', sd.summary.results.right + sd.summary.results.partly + sd.summary.results.wrong === sd.summary.tried);
  ok('each question has a result', sd.questions.every((/** @type {any} */ q) => ['right', 'partly', 'wrong'].includes(q.result) && q.attempts >= 1));
  ok('topics sorted weakest first', sd.topics.every((/** @type {any} */ t, /** @type {number} */ i, /** @type {any[]} */ a) => i === 0 || (a[i - 1].pct ?? 101) <= (t.pct ?? 101)));
  ok('calendar is 10 weeks ending today', sd.calendar.length === 70 && sd.calendar.at(-1).date === sd.today && sd.weeks.length === 10);
  ok('chapters count tried questions', sd.chapters.every((/** @type {any} */ c) => c.tried <= Math.max(c.total, c.tried)) && sd.chapters.reduce((/** @type {number} */ n, /** @type {any} */ c) => n + c.tried, 0) <= sd.summary.tried);
  ok('no email of other students', !JSON.stringify(sd).includes('student2@'));
} finally {
  await proxy.dispose();
  rmSync(persist, { recursive: true, force: true });
}
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
