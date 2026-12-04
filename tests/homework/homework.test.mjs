// Setting homework: /api/v1/classes/:id/homework and /api/v1/homework/:id on a local D1 with all migrations,
// seeds/dev.sql and seeds/dev-dashboard.sql.
//   npm run test:homework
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

const persist = mkdtempSync(join(tmpdir(), 'vprepcaa-homework-'));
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
const send = async (/** @type {string} */ method, /** @type {string} */ path, /** @type {string} */ cookie, /** @type {any} */ body = undefined) => {
  const res = await app.fetch(new Request(`http://localhost${path}`, { method, headers: { cookie, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }), env);
  return { status: res.status, data: await res.json().catch(() => null) };
};

// A session for the second teacher (the seed only has teacher1's).
await env.DB.prepare(`INSERT INTO sessions (id, token, user_id, expires_at, user_agent) VALUES ('ses_teacher2', 'dev-session-token-teacher-2', 'usr_teacher2', ?1, 'test')`).bind(Date.UTC(2030, 0, 1)).run();

try {
  const teacher = await sessionCookie('dev-session-token-teacher-1');
  const teacher2 = await sessionCookie('dev-session-token-teacher-2');
  const student = await sessionCookie('dev-session-token-student-1');
  const now = Date.now();
  const due = now + 3 * 86_400_000;
  const base = { title: 'Regression check-in', dueAt: due, questionIds: ['q_gen_03', 'q_gen_01'], instructions: 'Show working.' };

  ok('setting homework needs sign-in', (await send('POST', '/api/v1/classes/cls_12gen_a/homework', '', base)).status === 401);
  ok('students cannot set homework', (await send('POST', '/api/v1/classes/cls_12gen_a/homework', student, base)).status === 403);
  ok("a teacher can't set homework for another teacher's class", (await send('POST', '/api/v1/classes/cls_12mm_a/homework', teacher, { ...base, questionIds: ['q_mm_01'] })).status === 403);
  const wrong = await send('POST', '/api/v1/classes/cls_12gen_a/homework', teacher, { ...base, questionIds: ['q_gen_01', 'q_mm_01'] });
  ok("questions from another subject are refused", wrong.status === 400 && wrong.data.error === 'invalid_questions', JSON.stringify(wrong.data));
  ok('a title is required', (await send('POST', '/api/v1/classes/cls_12gen_a/homework', teacher, { ...base, title: '  ' })).data.error === 'invalid_title');
  ok('at least one question is required', (await send('POST', '/api/v1/classes/cls_12gen_a/homework', teacher, { ...base, questionIds: [] })).data.error === 'questions_required');
  ok('a due date years away is refused', (await send('POST', '/api/v1/classes/cls_12gen_a/homework', teacher, { ...base, dueAt: now + 900 * 86_400_000 })).data.error === 'invalid_due');
  ok('writes from another site are refused', (await app.fetch(new Request('http://localhost/api/v1/classes/cls_12gen_a/homework', { method: 'POST', headers: { cookie: teacher, origin: 'https://evil.example', 'content-type': 'application/json' }, body: JSON.stringify(base) }), env)).status === 403);

  const made = await send('POST', '/api/v1/classes/cls_12gen_a/homework', teacher, base);
  ok('teacher sets homework', made.status === 200 && made.data.homework.status === 'published', JSON.stringify(made.data).slice(0, 200));
  const hw = made.data.homework;
  ok('questions keep the chosen order', hw.questions.map((/** @type {any} */ q) => q.id).join() === 'q_gen_03,q_gen_01');
  ok('published straight away', hw.publishedAt > 0 && hw.dueAt === due && hw.allowLate === true && hw.locked === false);

  const listed = await send('GET', '/api/v1/classes/cls_12gen_a/homework', teacher);
  const row = listed.data.homework.find((/** @type {any} */ h) => h.id === hw.id);
  ok('it shows in the class homework list', row && row.questions === 2 && row.marks > 0 && row.students === 4 && row.handedIn === 0);
  ok("another teacher can't read it", (await send('GET', `/api/v1/homework/${hw.id}`, teacher2)).status === 403);
  ok("students can't use the teacher view", (await send('GET', `/api/v1/homework/${hw.id}`, student)).status === 403);

  const dash = await send('GET', '/api/v1/dashboard', student);
  ok('the student sees it on their dashboard', dash.data.homework.some((/** @type {any} */ h) => h.id === hw.id && h.title === 'Regression check-in'));
  const sess = await send('GET', `/api/v1/practice/session?assignment=${hw.id}`, student);
  ok('the student can open it in practice, in order', sess.status === 200 && sess.data.items.map((/** @type {any} */ i) => i.id).join() === 'q_gen_03,q_gen_01', JSON.stringify(sess.data).slice(0, 200));

  const ed = await send('PATCH', `/api/v1/homework/${hw.id}`, teacher, { title: 'Regression check-in (v2)', questionIds: ['q_gen_02', 'q_gen_03', 'q_gen_04'], allowLate: false });
  ok('teacher edits title and questions', ed.status === 200 && ed.data.homework.title === 'Regression check-in (v2)' && ed.data.homework.questions.length === 3 && ed.data.homework.allowLate === false);

  const draft = await send('POST', '/api/v1/classes/cls_12gen_a/homework', teacher, { ...base, title: 'Draft one', draft: true });
  ok('drafts are saved unpublished', draft.data.homework.status === 'draft' && draft.data.homework.publishedAt == null);
  const dash2 = await send('GET', '/api/v1/dashboard', student);
  ok('students do not see drafts', !dash2.data.homework.some((/** @type {any} */ h) => h.id === draft.data.homework.id));
  ok("a draft can't be closed", (await send('PATCH', `/api/v1/homework/${draft.data.homework.id}`, teacher, { status: 'closed' })).status === 409);
  const pub = await send('PATCH', `/api/v1/homework/${draft.data.homework.id}`, teacher, { status: 'published' });
  ok('publishing a draft sets when it opened', pub.data.homework.status === 'published' && pub.data.homework.publishedAt > 0);

  // A student starts it: questions are then fixed, and once handed in it can't be deleted.
  await env.DB.prepare(`INSERT INTO assignment_submissions (id, assignment_id, student_id, status, submitted_at) VALUES ('sub_t1', ?1, 'usr_student1', 'submitted', ?2)`).bind(hw.id, now).run();
  const locked = await send('PATCH', `/api/v1/homework/${hw.id}`, teacher, { questionIds: ['q_gen_01'] });
  ok('questions are fixed once a student has started', locked.status === 409 && locked.data.error === 'already_started');
  ok('details can still change after that', (await send('PATCH', `/api/v1/homework/${hw.id}`, teacher, { dueAt: due + 86_400_000 })).data.homework.dueAt === due + 86_400_000);
  ok('homework with hand-ins cannot be deleted', (await send('DELETE', `/api/v1/homework/${hw.id}`, teacher)).data.error === 'has_hand_ins');
  const closed = await send('PATCH', `/api/v1/homework/${hw.id}`, teacher, { status: 'closed' });
  ok('teacher closes it', closed.data.homework.status === 'closed');

  const del = await send('DELETE', `/api/v1/homework/${draft.data.homework.id}`, teacher);
  ok('homework nobody handed in can be deleted', del.status === 200 && (await send('GET', `/api/v1/homework/${draft.data.homework.id}`, teacher)).status === 404);
  ok("another teacher can't delete it", (await send('DELETE', `/api/v1/homework/${hw.id}`, teacher2)).status === 403);
} finally {
  await proxy.dispose();
  rmSync(persist, { recursive: true, force: true });
}
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
