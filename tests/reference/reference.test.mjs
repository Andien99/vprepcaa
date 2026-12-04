// Bound reference: the API end to end on a local D1 + R2 (all migrations, seeds/dev.sql,
// seeds/dev-dashboard.sql, and two study design areas for General).
//   npm run test:reference
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getPlatformProxy } from 'wrangler';
import app from '../../worker/src/index.js';
import { pngSize } from '../../worker/src/lib/reference.js';

let pass = 0;
let fail = 0;
const ok = (/** @type {string} */ name, /** @type {any} */ cond, detail = '') => {
  cond ? pass++ : fail++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? ` -> ${detail}` : ''}`);
};

/** A real (tiny) PNG header: 300 x 120. */
const png = (w = 300, h = 120) => {
  const b = new Uint8Array(40);
  b.set([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]);
  const dv = new DataView(b.buffer);
  dv.setUint32(16, w);
  dv.setUint32(20, h);
  return b;
};
ok('PNG size read from the header', pngSize(png(300, 120))?.w === 300 && pngSize(png(300, 120))?.h === 120 && pngSize(new Uint8Array([1, 2, 3])) === null);

const persist = mkdtempSync(join(tmpdir(), 'vprepcaa-reference-'));
const wr = (/** @type {string[]} */ a) => execFileSync('npx', ['wrangler', 'd1', ...a, '--local', '--persist-to', persist], { stdio: 'ignore', env: { ...process.env, CI: '1' } });
wr(['migrations', 'apply', 'vprepcaa-db']);
wr(['execute', 'vprepcaa-db', '--file', 'seeds/dev.sql']);
wr(['execute', 'vprepcaa-db', '--file', 'seeds/dev-dashboard.sql']);
const proxy = await getPlatformProxy({ persist: { path: join(persist, 'v3') } });
const SECRET = 'test-secret-that-is-long-enough-0123456789';
/** @type {any} */
const env = { ...proxy.env, BETTER_AUTH_URL: 'http://localhost', BETTER_AUTH_SECRET: SECRET, GOOGLE_CLIENT_ID: 't', GOOGLE_CLIENT_SECRET: 't' };
const db = env.DB;
await env.CONTENT.put('dev/placeholder-q.png', png(), { httpMetadata: { contentType: 'image/png' } });
await env.CONTENT.put('dev/placeholder-s.json', JSON.stringify({ sec: [{ t: 'Worked solution', md: '<b>a</b> (1 mark) x' }], parts: [{ label: 'a', marks: 1, solution: 'x', notes: '' }] }));
await db.batch([
  db.prepare(`INSERT INTO sessions (id, token, user_id, expires_at) VALUES ('ses_s2', 'dev-session-token-student-2', 'usr_student2', 4102444800000)`),
  db.prepare(`INSERT INTO study_areas (id, subject_id, code, name, colour, position) VALUES ('sa_data', 'sub_gen34', 'DATA', 'Data analysis', 'blue', 1), ('sa_rec', 'sub_gen34', 'REC', 'Recursion and financial modelling', 'green', 2)`),
  db.prepare(`INSERT INTO question_area_tags (question_id, study_area_id) VALUES ('q_gen_09', 'sa_data'), ('q_gen_06', 'sa_rec'), ('q_gen_10', 'sa_data'), ('q_gen_10', 'sa_rec')`),
]);

async function sessionCookie(/** @type {string} */ token) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(token));
  return `better-auth.session_token=${encodeURIComponent(`${token}.${btoa(String.fromCharCode(...new Uint8Array(sig)))}`)}`;
}
/** @returns {Promise<{ status: number, data: any, res: Response }>} */
const call = async (/** @type {string} */ method, /** @type {string} */ path, /** @type {string} */ cookie, /** @type {any} */ body = undefined, /** @type {Record<string, string>} */ extra = {}) => {
  const raw = body instanceof Uint8Array;
  const headers = { ...(cookie ? { cookie } : {}), ...(body && !raw ? { 'content-type': 'application/json' } : {}), ...extra };
  const res = await app.fetch(new Request(`http://localhost${path}`, { method, headers, body: body ? (raw ? body : JSON.stringify(body)) : undefined }), env);
  const ct = res.headers.get('content-type') ?? '';
  return { status: res.status, data: ct.includes('json') ? await res.json() : null, res };
};

try {
  const lena = await sessionCookie('dev-session-token-student-1');
  const teacher = await sessionCookie('dev-session-token-teacher-1');

  // Empty to start, with the subject's rule
  let list = await call('GET', '/api/v1/reference?subject=GEN34', lena);
  ok('empty reference, with the subject rule and areas', list.status === 200 && list.data.items.length === 0 && /both exams/.test(list.data.rule) && list.data.areas.map((a) => a.code).join() === 'DATA,REC');
  ok('defaults: two columns, A4, flow on, 100%', list.data.settings.layout === 'two' && list.data.settings.paper === 'A4' && list.data.settings.flow && list.data.settings.size === 1);
  ok('subjects that allow a reference only (no Chemistry)', list.data.subjects.map((s) => s.code).join() === 'GEN34,MM34');
  ok('Chemistry has no bound reference', (await call('GET', '/api/v1/reference?subject=CHEM34', lena)).data.error === 'not_allowed_for_subject');
  ok('teachers have no bound reference', (await call('GET', '/api/v1/reference?subject=GEN34', teacher)).status === 403);
  ok('sign-in needed', (await call('GET', '/api/v1/reference?subject=GEN34', '')).status === 401);

  const first = await call('GET', '/api/v1/reference', lena);
  ok('no subject asked for -> their first subject that allows one', first.status === 200 && first.data.subject.code === 'GEN34');
  // One-tap add
  const add = await call('POST', '/api/v1/reference/items', lena, { questionId: 'q_gen_09' });
  const it1 = add.data.item;
  ok('add files the question under its study design area, titled with its name', add.status === 200 && add.data.created && it1.areaId === 'sa_data' && it1.areaIsAuto && it1.title === 'TEST 2021 E1 Q9');
  ok('everything prints by default, at 100%', Object.values(it1.show).every(Boolean) && it1.scale === 1);
  ok('solution locked until the question is answered', it1.solution === 'locked' && it1.answer === null);
  ok('adding again returns the same item', (await call('POST', '/api/v1/reference/items', lena, { questionId: 'q_gen_09' })).data.created === false);
  const it3 = (await call('POST', '/api/v1/reference/items', lena, { questionId: 'q_gen_10' })).data.item;
  ok('tagged in two areas -> first area in the bank order', it3.areaId === 'sa_data');
  const it2 = (await call('POST', '/api/v1/reference/items', lena, { questionId: 'q_gen_06' })).data.item;
  ok('next one goes to the end', it2.position > it3.position && it3.position > it1.position);
  ok('locked question -> 404', (await call('POST', '/api/v1/reference/items', lena, { questionId: 'q_gen_04' })).status === 404);
  ok('teachers can\'t add', (await call('POST', '/api/v1/reference/items', teacher, { questionId: 'q_gen_01' })).status === 403);
  ok('another site can\'t add', (await call('POST', '/api/v1/reference/items', lena, { questionId: 'q_gen_06' }, { origin: 'https://evil.example' })).status === 403);
  const mm = (await call('POST', '/api/v1/reference/items', lena, { questionId: 'q_mm_01' })).data.item;
  ok('Methods Exam 1 question: added, flagged as not allowed in that exam', mm.exam === 'E1' && mm.examAllowed === false);
  const ids = await call('GET', '/api/v1/reference/ids?subject=GEN34', lena);
  ok('ids for the practice screen', ids.data.allowed && ids.data.items.length === 3);
  ok('ids: Chemistry not allowed', (await call('GET', '/api/v1/reference/ids?subject=CHEM34', lena)).data.allowed === false);

  // Solution after answering; hidden while homework holds it
  await call('POST', '/api/v1/attempts', lena, { questionId: 'q_gen_09', mode: 'daily', selectedOption: 'A' });
  list = await call('GET', '/api/v1/reference?subject=GEN34', lena);
  const a1 = list.data.items.find((x) => x.id === it1.id);
  ok('answered -> solution ready, with the MC answer', a1.solution === 'ready' && a1.answer === 'B');
  const hw = (await call('POST', '/api/v1/reference/items', lena, { questionId: 'q_gen_07' })).data.item;
  await db.prepare(`INSERT OR IGNORE INTO student_progress (user_id, question_id, attempts_count, correct_count) VALUES ('usr_student1', 'q_gen_07', 1, 0)`).run();
  ok('homework still holding the solution -> hidden', (await call('GET', '/api/v1/reference?subject=GEN34', lena)).data.items.find((x) => x.id === hw.id).solution === 'hidden');

  // Editing
  let up = await call('PATCH', `/api/v1/reference/items/${it1.id}`, lena, { title: 'Boxplots', note: 'Outliers: 1.5 × IQR', show: { solution: false }, scale: 0.85, areaId: 'sa_rec' });
  ok('edit title, note, area, what prints, size', up.status === 200 && up.data.item.title === 'Boxplots' && up.data.item.note === 'Outliers: 1.5 × IQR' && !up.data.item.show.solution && up.data.item.scale === 0.85 && up.data.item.areaId === 'sa_rec' && !up.data.item.areaIsAuto);
  up = await call('PATCH', `/api/v1/reference/items/${it1.id}`, lena, { title: '', areaId: null });
  ok('blank title and no area go back to automatic', up.data.item.title === 'TEST 2021 E1 Q9' && up.data.item.areaId === 'sa_data' && up.data.item.areaIsAuto);
  ok('size outside 60–160% -> 400', (await call('PATCH', `/api/v1/reference/items/${it1.id}`, lena, { scale: 2 })).status === 400);
  ok('area from another subject -> 400', (await call('PATCH', `/api/v1/reference/items/${it1.id}`, lena, { areaId: 'nope' })).status === 400);
  ok('note over 500 characters -> 400', (await call('PATCH', `/api/v1/reference/items/${it1.id}`, lena, { note: 'x'.repeat(501) })).status === 400);
  await call('PATCH', `/api/v1/reference/items/${it3.id}`, lena, { move: 'up' });
  list = await call('GET', '/api/v1/reference?subject=GEN34', lena);
  const data = list.data.items.filter((x) => x.areaId === 'sa_data').map((x) => x.id);
  ok('move up swaps with the question above in the same area', data[0] === it3.id && data[1] === it1.id, data.join());
  const other = await sessionCookie('dev-session-token-student-2');
  ok('someone else\'s item -> 404', (await call('PATCH', `/api/v1/reference/items/${it1.id}`, other, { note: 'x' })).status === 404);

  // Working snapshots
  const put = await call('PUT', `/api/v1/reference/items/${it1.id}/working`, lena, png(640, 220), { 'content-type': 'image/png' });
  ok('working saved, with its size', put.status === 200 && put.data.working.w === 640 && put.data.working.h === 220);
  const img = await call('GET', `/api/v1/reference/items/${it1.id}/working`, lena);
  ok('working streams to its owner', img.status === 200 && img.res.headers.get('content-type') === 'image/png');
  ok('nobody else gets it', (await call('GET', `/api/v1/reference/items/${it1.id}/working`, other)).status === 404);
  ok('not a PNG -> 415', (await call('PUT', `/api/v1/reference/items/${it1.id}/working`, lena, png(), { 'content-type': 'image/jpeg' })).status === 415);
  ok('PNG type but not a PNG -> 400', (await call('PUT', `/api/v1/reference/items/${it1.id}/working`, lena, new Uint8Array(40), { 'content-type': 'image/png' })).status === 400);

  // Print settings
  const st = await call('PUT', '/api/v1/reference/settings?subject=GEN34', lena, { layout: 'cards', paper: 'A5', flow: false, size: 0.8, show: { note: false } });
  ok('settings saved', st.status === 200 && st.data.settings.layout === 'cards' && st.data.settings.paper === 'A5' && !st.data.settings.flow && st.data.settings.size === 0.8 && !st.data.settings.show.note && st.data.settings.show.solution);
  ok('settings come back with the list', (await call('GET', '/api/v1/reference?subject=GEN34', lena)).data.settings.layout === 'cards');
  ok('bad layout -> 400', (await call('PUT', '/api/v1/reference/settings?subject=GEN34', lena, { layout: 'poster' })).status === 400);
  ok('size outside 60–140% -> 400', (await call('PUT', '/api/v1/reference/settings?subject=GEN34', lena, { size: 1.5 })).status === 400);

  // Removing
  const del = await call('DELETE', `/api/v1/reference/items/${it1.id}`, lena);
  ok('remove', del.status === 200 && !(await call('GET', '/api/v1/reference?subject=GEN34', lena)).data.items.some((x) => x.id === it1.id));
  ok('its working is deleted from the bucket', !(await env.CONTENT.get(`reference/usr_student1/${it1.id}.png`)));
} finally {
  await proxy.dispose();
  rmSync(persist, { recursive: true, force: true });
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
