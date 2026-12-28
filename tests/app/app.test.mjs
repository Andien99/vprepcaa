// Exams, saved working, marking, settings, notices, notes and reports (migration 0014) on a local
// D1 and R2 with all migrations, seeds/dev.sql and seeds/dev-dashboard.sql.
//   npm run test:app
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

const persist = mkdtempSync(join(tmpdir(), 'vprepcaa-app-'));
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


await env.DB.batch([
  env.DB.prepare(`INSERT INTO sessions (id, token, user_id, expires_at, user_agent) VALUES ('ses_t2', 'dev-session-token-teacher-2', 'usr_teacher2', ?1, 'test'), ('ses_s2', 'dev-session-token-student-2x', 'usr_student2', ?1, 'test'), ('ses_ad', 'dev-session-token-admin-x', 'usr_admin', ?1, 'test')`).bind(Date.UTC(2030, 0, 1)),
  env.DB.prepare(`INSERT INTO papers (id, subject_id, code, name, year, exam) VALUES ('pap_1', 'sub_gen34', 'TEST_E1', 'TEST Exam 1', 2024, 'E1')`),
  env.DB.prepare(`UPDATE questions SET paper_id = 'pap_1' WHERE id IN ('q_gen_01', 'q_gen_02', 'q_gen_04', 'q_gen_08')`),
]);

try {
  const teacher = await sessionCookie('dev-session-token-teacher-1');
  const teacher2 = await sessionCookie('dev-session-token-teacher-2');
  const student = await sessionCookie('dev-session-token-student-1');
  const student2 = await sessionCookie('dev-session-token-student-2x');
  const admin = await sessionCookie('dev-session-token-admin-x');
  const count = async (/** @type {string} */ sql) => /** @type {any} */ (await env.DB.prepare(sql).first()).n;

  // ---- Settings ----------------------------------------------------------------------------
  ok('no settings yet', (await send('GET', '/api/v1/me', student)).data.prefs === null);
  const p = await send('PUT', '/api/v1/me/prefs', student, { themes: { GEN34: '#ABCDEF', bad: 'red' }, look: 'dark', text: 'huge', covered: { GEN34: [[1, 0], 'x'] }, exam: { extra: 25 }, dates: [{ title: ' SAC 2 ', date: '2099-02-30' }, { title: 'Exam 1', date: '2099-10-30', subject: 'GEN34' }], hidden: ['streak', 'today'], nope: 1 });
  ok('settings are checked when saved', p.status === 200 && p.data.prefs.themes.GEN34 === '#abcdef' && !p.data.prefs.themes.bad && p.data.prefs.text === 'normal' && p.data.prefs.exam.extra === 25 && p.data.prefs.dates.length === 1 && p.data.prefs.hidden.join() === 'streak' && !('nope' in p.data.prefs), JSON.stringify(p.data));
  ok('settings come back with /me', (await send('GET', '/api/v1/me', student)).data.prefs.look === 'dark');
  ok("another student doesn't get them", (await send('GET', '/api/v1/me', student2)).data.prefs === null);

  // ---- Notices ---------------------------------------------------------------------------------
  ok('students cannot post notices', (await send('POST', '/api/v1/classes/cls_12gen_a/notices', student, { title: 'x' })).status === 403);
  ok("nor another class's teacher", (await send('POST', '/api/v1/classes/cls_12gen_a/notices', teacher2, { title: 'x' })).status === 403);
  ok('a SAC needs a date', (await send('POST', '/api/v1/classes/cls_12gen_a/notices', teacher, { kind: 'sac', title: 'SAC 1' })).data.error === 'date_required');
  ok('a date that does not exist is refused', (await send('POST', '/api/v1/classes/cls_12gen_a/notices', teacher, { kind: 'sac', title: 'SAC 1', date: '2099-02-30' })).data.error === 'invalid_date');
  await send('POST', '/api/v1/classes/cls_12gen_a/notices', teacher, { kind: 'sac', title: 'SAC 1', date: '2099-03-01', body: 'Data analysis' });
  await send('POST', '/api/v1/classes/cls_12gen_a/notices', teacher, { kind: 'exam', title: 'Long gone', date: '2020-01-01' });
  const ns = await send('POST', '/api/v1/classes/cls_12gen_a/notices', teacher, { title: 'Bring your CAS' });
  ok('the teacher sees all of them', ns.data.notices.length === 3);
  const up = (await send('GET', '/api/v1/dashboard', student)).data.upcoming;
  ok('the student sees what is coming up, soonest first, with their own dates', up.map((/** @type {any} */ x) => x.title).join() === 'SAC 1,Exam 1,Bring your CAS', JSON.stringify(up));
  const nid = ns.data.notices.find((/** @type {any} */ x) => x.title === 'Bring your CAS').id;
  ok('notices can be edited', (await send('PATCH', `/api/v1/notices/${nid}`, teacher, { title: 'Bring your CAS charged' })).data.notices.some((/** @type {any} */ x) => x.title === 'Bring your CAS charged'));
  ok("and not by another teacher", (await send('DELETE', `/api/v1/notices/${nid}`, teacher2)).status === 403);
  ok('and removed', (await send('DELETE', `/api/v1/notices/${nid}`, teacher)).data.notices.length === 2);

  // ---- Notes and reports ---------------------------------------------------------------------------
  await send('PUT', '/api/v1/questions/q_gen_01/note', student, { note: '  Check the median  ' });
  ok('a note is kept for that student', (await send('GET', '/api/v1/questions/q_gen_01/note', student)).data.note === 'Check the median' && (await send('GET', '/api/v1/questions/q_gen_01/note', student2)).data.note === '');
  await send('PUT', '/api/v1/questions/q_gen_01/note', student, { note: '' });
  ok('an empty note is deleted', (await count('SELECT count(*) AS n FROM question_notes')) === 0);
  ok('no notes on questions they cannot see', (await send('PUT', '/api/v1/questions/q_mm_03/note', student2, { note: 'x' })).status === 404);
  ok('a report needs a kind', (await send('POST', '/api/v1/questions/q_gen_01/report', student, { kind: 'x' })).status === 400);
  await send('POST', '/api/v1/questions/q_gen_01/report', student, { kind: 'image', body: 'Option E is cut off' });
  await send('POST', '/api/v1/questions/q_gen_05/report', student, { kind: 'answer' });
  ok('students cannot read reports', (await send('GET', '/api/v1/reports', student)).status === 403);
  const tr = (await send('GET', '/api/v1/reports', teacher)).data.reports;
  ok("teachers get reports on their school's questions only", tr.length === 1 && tr[0].questionId === 'q_gen_05', JSON.stringify(tr));
  const ar = (await send('GET', '/api/v1/reports', admin)).data.reports;
  ok('admins get every report', ar.length === 2);
  const shared = ar.find((/** @type {any} */ r) => r.questionId === 'q_gen_01');
  ok("a teacher can't close one on the shared bank", (await send('POST', `/api/v1/reports/${shared.id}/resolve`, teacher)).status === 404);
  ok('an admin can', (await send('POST', `/api/v1/reports/${shared.id}/resolve`, admin)).data.reports.length === 1);

  // ---- Exams --------------------------------------------------------------------------------------------
  const list = await send('GET', '/api/v1/exams?subject=GEN34', student);
  const pap = list.data.papers?.[0];
  ok('papers list only what is open to the student', list.status === 200 && pap.total === 4 && pap.open === 3 && pap.marks > 0 && pap.minutes >= 5, JSON.stringify(list.data).slice(0, 400));
  ok('no exams in a subject they do not take', (await send('GET', '/api/v1/exams?subject=CHEM34', student)).status === 404);
  ok('exams are for students', (await send('GET', '/api/v1/exams?subject=GEN34', teacher)).status === 403);
  const ex = await send('POST', '/api/v1/exams', student, { subject: 'GEN34', paperId: 'pap_1', timed: true, reading: false, extra: 25 });
  ok('an exam starts', ex.status === 200 && ex.data.resumed === false, JSON.stringify(ex.data));
  const eid = ex.data.id;
  ok('starting again picks up the open one', (await send('POST', '/api/v1/exams', student, { subject: 'GEN34', custom: { minutes: 30 } })).data.id === eid);
  let es = (await send('GET', `/api/v1/exams/${eid}`, student)).data;
  ok('its questions are in paper order', es.items.map((/** @type {any} */ i) => i.id).join() === 'q_gen_08,q_gen_01,q_gen_02', es.items.map((/** @type {any} */ i) => i.ref).join());
  ok('extra time is added', es.exam.endsAt - es.exam.startedAt >= 300_000 && es.exam.readingEndsAt === null);
  ok('nothing gives the answers away', !JSON.stringify(es.items).includes('correctOption') && es.items.every((/** @type {any} */ i) => i.statePct === null));
  ok("another student can't open it", (await send('GET', `/api/v1/exams/${eid}`, student2)).status === 404);
  const before = await count(`SELECT count(*) AS n FROM question_attempts WHERE user_id = 'usr_student1'`);
  await send('PUT', `/api/v1/exams/${eid}/answer`, student, { questionId: 'q_gen_01', selectedOption: 'C' });
  await send('PUT', `/api/v1/exams/${eid}/answer`, student, { questionId: 'q_gen_01', flagged: true });
  await send('PUT', `/api/v1/exams/${eid}/answer`, student, { questionId: 'q_gen_02', selectedOption: 'A' });
  ok('a bad option is refused', (await send('PUT', `/api/v1/exams/${eid}/answer`, student, { questionId: 'q_gen_02', selectedOption: 'Z' })).status === 400);
  es = (await send('GET', `/api/v1/exams/${eid}`, student)).data;
  const it = (/** @type {string} */ id) => es.items.find((/** @type {any} */ i) => i.id === id);
  ok('answers and flags are kept', it('q_gen_01').answer.selectedOption === 'C' && it('q_gen_01').flagged === true && it('q_gen_01').answer.marks === undefined);
  ok('and stay off the record until hand-in', (await count(`SELECT count(*) AS n FROM question_attempts WHERE user_id = 'usr_student1'`)) === before);
  ok('no self-marking before hand-in', (await send('POST', '/api/v1/attempts', student, { examId: eid, questionId: 'q_gen_08', partMarks: [1] })).status === 409);
  ok('working is saved during the exam', (await send('PUT', `/api/v1/working/exam/${eid}/q_gen_08`, student, { strokes: [{ c: '#14243A', w: 2.2, p: [[0.123456, 0.2, 0.5], [0.2, 0.3, 0.5]] }], typed: 'x = 4' })).status === 200);
  const sub = await send('POST', `/api/v1/exams/${eid}/submit`, student);
  ok('it hands in', sub.data.status === 'submitted', JSON.stringify(sub.data));
  ok('handing in twice is harmless', (await send('POST', `/api/v1/exams/${eid}/submit`, student)).data.status === 'already_submitted');
  ok('multiple choice goes on the record once', (await count(`SELECT count(*) AS n FROM question_attempts WHERE user_id = 'usr_student1'`)) === before + 2);
  es = (await send('GET', `/api/v1/exams/${eid}`, student)).data;
  ok('and is marked', it('q_gen_01').answer.marks === 1 && it('q_gen_02').answer.marks === 0 && it('q_gen_08').worked === true);
  ok('the wrong one goes on the fix list', (await count(`SELECT on_fix_list AS n FROM student_progress WHERE user_id = 'usr_student1' AND question_id = 'q_gen_02'`)) === 1);
  ok('answers lock after hand-in', (await send('PUT', `/api/v1/exams/${eid}/answer`, student, { questionId: 'q_gen_02', selectedOption: 'B' })).status === 409 && (await send('PUT', `/api/v1/working/exam/${eid}/q_gen_08`, student, { typed: 'late' })).status === 409);
  ok('a question in open homework stays locked, even through an exam', (await send('POST', '/api/v1/attempts', student, { examId: eid, questionId: 'q_gen_08', partMarks: [1] })).status === 409);
  await env.DB.prepare(`DELETE FROM assignment_questions WHERE question_id = 'q_gen_08'`).run();
  ok('written questions are self-marked after', (await send('POST', '/api/v1/attempts', student, { examId: eid, questionId: 'q_gen_08', partMarks: [1] })).status === 200);
  const after = (await send('GET', '/api/v1/exams?subject=GEN34', student)).data.sittings[0];
  ok('the score adds up', after.score === 2 && after.toMark === 0 && after.pct != null, JSON.stringify(after));
  // Time runs out while they're away.
  const e2 = (await send('POST', '/api/v1/exams', student, { subject: 'GEN34', custom: { minutes: 15, format: 'mc' }, timed: true })).data.id;
  await env.DB.prepare(`UPDATE exam_sittings SET started_at = started_at - 7200000 WHERE id = ?1`).bind(e2).run();
  ok('no answers once time is up', (await send('PUT', `/api/v1/exams/${e2}/answer`, student, { questionId: (await env.DB.prepare('SELECT questions_json ->> 0 AS q FROM exam_sittings WHERE id = ?1').bind(e2).first('q')), selectedOption: 'A' })).data.error === 'time_up');
  const e2s = (await send('GET', `/api/v1/exams/${e2}`, student)).data;
  ok('it hands itself in', e2s.assignment.submitted === true && e2s.assignment.submittedAt === e2s.exam.endsAt);
  ok('a custom exam only holds what was asked for', e2s.items.length > 0 && e2s.items.every((/** @type {any} */ i) => i.format === 'multiple_choice'));
  const e3 = (await send('POST', '/api/v1/exams', student, { subject: 'GEN34', custom: { minutes: 30 }, timed: true, reading: true })).data.id;
  const e3s = (await send('GET', `/api/v1/exams/${e3}`, student)).data;
  const mcq = e3s.items.find((/** @type {any} */ i) => i.format === 'multiple_choice');
  ok('no answering in reading time', e3s.exam.readingEndsAt - e3s.exam.startedAt === 900_000 && (await send('PUT', `/api/v1/exams/${e3}/answer`, student, { questionId: mcq.id, selectedOption: 'A' })).data.error === 'reading_time');
  ok('an exam can be thrown away', (await send('DELETE', `/api/v1/exams/${e3}`, student)).data.deleted === true && (await send('GET', `/api/v1/exams/${e3}`, student)).status === 404);

  // ---- Non-stop practice -------------------------------------------------------------------------------------
  {
    const next = async (q = '', who = student) => (await send('GET', `/api/v1/practice/session?mode=nonstop&subject=GEN34${q}`, who)).data;
    const topicOf = async (/** @type {string} */ id) => /** @type {string} */ (await env.DB.prepare('SELECT topic_id AS t FROM question_topics WHERE question_id = ?1 AND is_primary = 1').bind(id).first('t'));
    const tp = await topicOf('q_gen_01');
    const seen = new Set();
    let s1 = await next(`&topics=${tp}`);
    ok('non-stop practice sends questions', s1.items.length > 0 && s1.items.length <= 6 && !JSON.stringify(s1.items).includes('correctOption'));
    const first = s1.items[0];
    let own = true;
    while (s1.items.length) {
      for (const i of s1.items) {
        own &&= !seen.has(i.id) && (await topicOf(i.id)) === tp;
        seen.add(i.id);
      }
      s1 = await next(`&topics=${tp}&skip=${[...seen].join(',')}`);
    }
    ok('from the topics picked, each once, until they have all come up', own && seen.size === s1.total, `${seen.size} of ${s1.total}`);
    ok('no topics means all of them', (await next()).total > seen.size);
    ok('kind and difficulty are respected', (await next('&format=mc')).items.every((/** @type {any} */ i) => i.format === 'multiple_choice') && (await next('&level=hard')).items.every((/** @type {any} */ i) => i.difficulty === 'hard'));
    ok('nothing for topics that do not exist', (await next('&topics=nope')).total === 0);

    const run = crypto.randomUUID();
    const mc = (await next(`&topics=${tp}&format=mc`)).items[0] ?? first;
    const answer = (/** @type {any} */ b, who = student) => send('POST', '/api/v1/attempts', who, { mode: 'mixed', runId: run, durationSeconds: 60, ...b });
    ok('an answer is marked straight away', (await answer({ questionId: mc.id, selectedOption: 'A' })).data.correctOption != null);
    const other = (await next(`&format=mc&skip=${mc.id}`)).items.find((/** @type {any} */ i) => i.topicId !== tp);
    if (other) await answer({ questionId: other.id, selectedOption: 'A' });
    const n = other ? 2 : 1;
    await answer({ questionId: mc.id, selectedOption: 'B' }, student2);
    const testList = async (/** @type {string} */ who, q = '') => send('GET', `/api/v1/classes/cls_12gen_a/tests${q}`, who);
    const mine = (await testList(teacher, '?student=usr_student1')).data.tests.find((/** @type {any} */ t) => t.id === run);
    ok('the teacher sees it as one go, across topics', mine?.kind === 'nonstop' && mine.questions === n && mine.minutes === n && mine.pct != null && mine.student.length > 0, JSON.stringify(mine));
    const detail = (await send('GET', `/api/v1/classes/cls_12gen_a/tests/${run}`, teacher)).data;
    ok('and answer by answer', detail.items.length === n && detail.items[0].chose === 'A' && detail.items[0].answer != null);
    ok("nobody else's answers can join it", (await count(`SELECT count(*) AS n FROM question_attempts WHERE run_id = '${run}'`)) === n);
    ok('the student sees their latest', (await send('GET', '/api/v1/practice/runs?subject=GEN34', student)).data.runs[0].id === run && (await send('GET', '/api/v1/practice/runs?subject=GEN34', student2)).data.runs.every((/** @type {any} */ r) => r.id !== run));
    const tests = (await testList(teacher)).data.tests;
    ok('practice exams are listed too', tests.some((/** @type {any} */ t) => t.id === eid && t.kind === 'exam'));
    ok('question by question', (await send('GET', `/api/v1/classes/cls_12gen_a/tests/${eid}`, teacher)).data.items.length === 3);
    ok("students and other teachers can't look", (await testList(student)).status === 403 && (await testList(teacher2)).status === 403 && (await send('GET', `/api/v1/classes/cls_12gen_a/tests/${run}`, teacher2)).status === 403);
    // Homework they still have to do stays out of it.
    const hw0 = (await send('POST', '/api/v1/classes/cls_12gen_a/homework', teacher, { title: 'Held back', dueAt: Date.now() + 86_400_000, questionIds: ['q_gen_01'], solutionsVisibility: 'after_submit' })).data.homework.id;
    const before2 = seen.has('q_gen_01');
    ok('questions in open homework are left out', before2 && (await next(`&topics=${tp}`)).total === seen.size - 1);
    await env.DB.prepare('DELETE FROM assignment_questions WHERE assignment_id = ?1').bind(hw0).run();
    await env.DB.prepare('DELETE FROM assignments WHERE id = ?1').bind(hw0).run();

    ok('a handed-in exam stays on the record', (await send('DELETE', `/api/v1/exams/${eid}`, student)).data.error === 'already_submitted');
    const old = (await send('POST', '/api/v1/exams', student, { subject: 'GEN34', custom: { minutes: 15 }, timed: true })).data.id;
    const early = (await send('GET', `/api/v1/classes/cls_12gen_a/tests/${old}`, teacher)).data;
    ok('no answers from an exam before hand-in', early.test.submittedAt === null && early.items.every((/** @type {any} */ i) => i.got === null && i.chose === null && i.answer === null));
    await env.DB.prepare(`UPDATE exam_sittings SET started_at = started_at - 7200000 WHERE id = ?1`).bind(old).run();
    const again = (await send('POST', '/api/v1/exams', student, { subject: 'GEN34', custom: { minutes: 15 } })).data;
    ok('one that ran out of time is handed in, not reopened', again.resumed === false && again.id !== old && (await count(`SELECT count(*) AS n FROM exam_sittings WHERE id = '${old}' AND submitted_at IS NOT NULL`)) === 1);
    await send('DELETE', `/api/v1/exams/${again.id}`, student);
  }

  // ---- Working and marking -----------------------------------------------------------------------------------
  const hw = (await send('POST', '/api/v1/classes/cls_12gen_a/homework', teacher, { title: 'Marking test', dueAt: Date.now() + 3 * 86_400_000, questionIds: ['q_gen_01', 'q_gen_05'], solutionsVisibility: 'never' })).data.homework.id;
  const w = `/api/v1/working/homework/${hw}/q_gen_05`;
  ok('working saves', (await send('PUT', w, student, { strokes: [{ c: 'red;}', w: 99, p: [[0.1, 0.1, 0.5], [0.2, 0.2, 0.5]] }], typed: 'IQR = 4' })).status === 200);
  const back = (await send('GET', w, student)).data;
  ok('and comes back clean', back.typed === 'IQR = 4' && back.strokes[0].c === '#14243A' && back.strokes[0].w === 12);
  ok('not for a question outside the homework', (await send('PUT', `/api/v1/working/homework/${hw}/q_gen_02`, student, { typed: 'x' })).status === 404);
  const photo = async (/** @type {string} */ cookie, type = 'image/jpeg') => {
    const r = await app.fetch(new Request(`http://localhost${w}/photos`, { method: 'POST', headers: { cookie, 'content-type': type }, body: new Uint8Array([255, 216, 255, 1]) }), env);
    return { status: r.status, data: /** @type {any} */ (await r.json()) };
  };
  ok('only images', (await photo(student, 'text/html')).status === 415);
  const ph = (await photo(student)).data.photo.id;
  await photo(student);
  await photo(student);
  await photo(student);
  ok('at most four photos', (await photo(student)).data.error === 'too_many_photos');
  ok('a photo can be removed', (await send('DELETE', `${w}/photos/${(await send('GET', w, student)).data.photos[3].id}`, student)).data.photos.length === 3);
  ok('it shows as worked on', (await send('GET', `/api/v1/practice/session?assignment=${hw}`, student)).data.items.find((/** @type {any} */ i) => i.id === 'q_gen_05').worked === true);
  await send('POST', '/api/v1/attempts', student, { questionId: 'q_gen_01', assignmentId: hw, mode: 'assignment', selectedOption: 'A' });
  ok("it can't be marked before it's handed in", (await send('PUT', `/api/v1/homework/${hw}/marking/usr_student1`, teacher, { marks: {} })).data.error === 'not_handed_in');
  await send('POST', `/api/v1/assignments/${hw}/submit`, student);
  ok('working locks at hand-in', (await send('PUT', w, student, { typed: 'late' })).status === 409);
  const asT = `${w}?student=usr_student1`;
  ok('the teacher can read the working', (await send('GET', asT, teacher)).data.typed === 'IQR = 4');
  const img = await app.fetch(new Request(`http://localhost${w}/photos/${ph}?student=usr_student1`, { headers: { cookie: teacher } }), env);
  ok('and the photos', img.status === 200 && img.headers.get('content-type') === 'image/jpeg');
  await img.arrayBuffer();
  ok("another teacher or student can't", (await send('GET', asT, teacher2)).status === 403 && (await send('GET', asT, student2)).status === 403);
  const sheet = await send('GET', `/api/v1/homework/${hw}/marking`, teacher);
  const me = sheet.data.students.find((/** @type {any} */ x) => x.id === 'usr_student1');
  ok('the marking sheet has the answers and who has working', me.status === 'submitted' && me.answers.q_gen_01.selected === 'A' && me.worked.join() === 'q_gen_05' && sheet.data.questions.length === 2, JSON.stringify(me));
  ok('students cannot open it', (await send('GET', `/api/v1/homework/${hw}/marking`, student)).status === 403);
  const put = (/** @type {any} */ b) => send('PUT', `/api/v1/homework/${hw}/marking/usr_student1`, teacher, b);
  ok('every written question needs a mark', (await put({ marks: {} })).data.error === 'unmarked_questions');
  ok('marks stay within the question', (await put({ marks: { q_gen_05: { marks: 5 } } })).data.error === 'invalid_marks');
  const saved = await put({ marks: { q_gen_05: { marks: 2.5, parts: [1, 1.5], comment: 'Name the outlier' } }, feedback: 'Good start.' });
  const got = saved.data.students.find((/** @type {any} */ x) => x.id === 'usr_student1');
  ok('marking adds up and returns it', got.status === 'marked' && got.score === 2.5 && got.maxScore === 5 && got.feedback === 'Good start.', JSON.stringify(got));
  const n1 = await count(`SELECT count(*) AS n FROM question_attempts WHERE marked_by = 'teacher'`);
  await put({ marks: { q_gen_05: { marks: 2.5, parts: [1, 1.5], comment: 'Name the outlier' } }, feedback: 'Good start!' });
  ok('saving again without a change adds nothing', (await count(`SELECT count(*) AS n FROM question_attempts WHERE marked_by = 'teacher'`)) === n1);
  const seen = (await send('GET', `/api/v1/practice/session?assignment=${hw}`, student)).data;
  const q5 = seen.items.find((/** @type {any} */ i) => i.id === 'q_gen_05');
  ok('the student sees the mark, comment and feedback', q5.answer.marks === 2.5 && q5.answer.comment === 'Name the outlier' && seen.assignment.feedback === 'Good start!' && seen.assignment.score === 2.5);
  ok('and their multiple choice pick is still there', seen.items[0].answer.selectedOption === 'A');
  const re = await send('POST', `/api/v1/homework/${hw}/marking/usr_student1/reopen`, teacher, { feedback: 'Try part b again' });
  ok('the teacher can give it back', re.data.students.find((/** @type {any} */ x) => x.id === 'usr_student1').status === 'in_progress');
  ok('and the student can work on it again', (await send('PUT', w, student, { typed: 'IQR = 5' })).status === 200 && (await send('POST', `/api/v1/assignments/${hw}/submit`, student)).data.status === 'submitted');
} finally {
  await proxy.dispose();
  rmSync(persist, { recursive: true, force: true });
}
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
