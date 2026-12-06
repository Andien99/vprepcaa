// Daily-question set-up (study plans): the rules on their own, then GET/PUT
// /api/v1/me/study-plan and the dashboard / practice set that follow it, on a local D1
// with all migrations, seeds/dev.sql and seeds/dev-dashboard.sql.
//   npm run test:plan
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getPlatformProxy } from 'wrangler';
import app from '../../worker/src/index.js';
import { pickDailySet, streaks, localDate } from '../../worker/src/lib/daily.js';
import { normalisePlan, weekStart, isRestDay, setDateFor, focusQuestions, DEFAULT_PLAN } from '../../worker/src/lib/plan.js';

let pass = 0;
let fail = 0;
const ok = (/** @type {string} */ name, /** @type {any} */ cond, detail = '') => {
  cond ? pass++ : fail++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? ` -> ${detail}` : ''}`);
};
const DAY = 86_400_000;

// ---- Pure rules ------------------------------------------------------------------
{
  const p = normalisePlan({ cadence: 'weekly', perDay: 7, perWeek: 99, days: [1, 1, 9, 3, 'x'], level: 'brutal', mistakes: false, subjects: { GEN34: { on: true, areas: ['DATA', 'bad code!', 'RECUR'] }, 'no good': { on: false } }, extra: 1 });
  ok('plan: cadence kept, numbers snap to the choices', p.cadence === 'weekly' && p.perDay === 6 && p.perWeek === 40, JSON.stringify(p));
  ok('plan: days cleaned and sorted', JSON.stringify(p.days) === '[1,3]');
  ok('plan: unknown level -> mixed, mistakes off kept, review defaults on', p.level === 'mixed' && p.mistakes === false && p.review === true);
  ok('plan: bad subject codes and areas dropped', JSON.stringify(p.subjects) === '{"GEN34":{"on":true,"areas":["DATA","RECUR"]}}');
  ok('plan: unknown keys dropped', !('extra' in p));
  ok('plan: no days -> every day', normalisePlan({ days: [] }).days.length === 7);
  ok('plan: nothing sent -> the defaults', JSON.stringify(normalisePlan(null)) === JSON.stringify(normalisePlan(DEFAULT_PLAN)) && normalisePlan(null).perDay === 6);

  ok('week starts on Monday', weekStart('2026-12-06') === '2026-11-30' && weekStart('2026-12-07') === '2026-12-07' && weekStart('2026-12-09') === '2026-12-07');
  const weekdays = normalisePlan({ days: [1, 2, 3, 4, 5] });
  ok('Saturday is a rest day on a weekday plan', isRestDay(weekdays, '2026-12-05') && !isRestDay(weekdays, '2026-12-07'));
  ok('weekly plans have no rest days', !isRestDay(normalisePlan({ cadence: 'weekly', days: [1] }), '2026-12-05'));
  ok('weekly set stored under Monday', setDateFor(normalisePlan({ cadence: 'weekly' }), '2026-12-10') === '2026-12-07' && setDateFor(weekdays, '2026-12-10') === '2026-12-10');

  const qs = [{ id: 'a', areas: ['DATA'] }, { id: 'b', areas: ['RECUR'] }, { id: 'c', areas: [] }];
  ok('focus keeps the chosen areas', focusQuestions(qs, ['DATA']).map((q) => q.id).join() === 'a');
  ok('focus with nothing chosen keeps everything', focusQuestions(qs, []).length === 3);
  ok('focus that matches nothing falls back to everything', focusQuestions(qs, ['MATRIX']).length === 3);

  // pickDailySet options
  const now = Date.UTC(2026, 10, 18, 2);
  const today = localDate(now);
  /** @type {any[]} */
  const questions = [];
  for (const t of ['t1', 't2', 't3', 't4'])
    for (let i = 1; i <= 10; i++)
      questions.push({ id: `${t}-${i}`, subjectId: 's', marks: (i % 3) + 1, difficulty: i <= 3 ? 'easy' : i <= 6 ? 'medium' : 'hard', statePct: 90 - i * 7, topicId: t, chapterId: 'c' });
  /** @type {Map<string, any>} */
  const stats = new Map();
  for (const id of ['t1-1', 't1-2', 't1-3', 't2-1']) stats.set(id, { attempts: 1, best: 0, last: 0, marks: 2, lastAt: now - 2 * DAY, dueDate: '2026-11-17', fix: true });
  for (const id of ['t3-1', 't3-2', 't3-3']) stats.set(id, { attempts: 1, best: 2, last: 2, marks: 2, lastAt: now - 3 * DAY, dueDate: '2026-11-18', fix: false });
  const topics = new Map([['t3', { mastery: 1, attempts: 3, lastAt: now - 3 * DAY }], ['t1', { mastery: 0.1, attempts: 3, lastAt: now - 2 * DAY }]]);
  const base = { questions, stats, topics, today, seed: 's' };
  const dflt = pickDailySet(base);
  ok('default set: 2 fix, 2 review, 1 stretch', dflt.filter((i) => i.k === 'fix').length === 2 && dflt.filter((i) => i.k === 'retrieval').length === 2 && dflt.filter((i) => i.k === 'stretch').length <= 1, dflt.map((i) => i.k).join());
  const noMistakes = pickDailySet({ ...base, mistakes: false, review: false });
  ok('mistakes and review off: none of either', !noMistakes.some((i) => i.k === 'fix' || i.k === 'retrieval'), noMistakes.map((i) => i.k).join());
  const big = pickDailySet({ ...base, size: 15 });
  ok('15 a day: 15 questions, more fix questions', big.length === 15 && big.filter((i) => i.k === 'fix').length === 4, big.map((i) => i.k).join());
  const easy = pickDailySet({ ...base, level: 'easier' });
  ok('ease me in: no stretch', !easy.some((i) => i.k === 'stretch'));
  const freshHard = pickDailySet({ questions, stats: new Map(), topics: new Map(), today, seed: 's', level: 'harder' });
  ok('challenge me: new questions start with hard ones', freshHard.every((i) => questions.find((q) => q.id === i.q).difficulty === 'hard'));

  // Streaks with rest days (weekdays only: 2026-11-14/15 are Sat/Sun)
  const rest = (/** @type {string} */ d) => isRestDay(weekdays, d);
  const days = new Set(['2026-11-12', '2026-11-13', '2026-11-16', '2026-11-17']);
  const st = streaks(days, '2026-11-18', rest);
  ok('weekend rest days keep the streak going', st.current === 4 && st.best === 4, JSON.stringify(st));
  ok('without rest days the weekend breaks it', streaks(days, '2026-11-18').current === 2);
  ok('today a rest day: streak still shows', streaks(new Set(['2026-11-13']), '2026-11-14', rest).current === 1);
}

// ---- API on a local D1 ----------------------------------------------------------------
const persist = mkdtempSync(join(tmpdir(), 'vprepcaa-plan-'));
const wr = (/** @type {string[]} */ a) => execFileSync('npx', ['wrangler', 'd1', ...a, '--local', '--persist-to', persist], { stdio: 'ignore', env: { ...process.env, CI: '1' } });
wr(['migrations', 'apply', 'vprepcaa-db']);
wr(['execute', 'vprepcaa-db', '--file', 'seeds/dev.sql']);
wr(['execute', 'vprepcaa-db', '--file', 'seeds/dev-dashboard.sql']);
const proxy = await getPlatformProxy({ persist: { path: join(persist, 'v3') } });
const SECRET = 'test-secret-that-is-long-enough-0123456789';
/** @type {any} */
const env = { ...proxy.env, BETTER_AUTH_URL: 'http://localhost', BETTER_AUTH_SECRET: SECRET, GOOGLE_CLIENT_ID: 't', GOOGLE_CLIENT_SECRET: 't' };
const db = env.DB;

async function sessionCookie(/** @type {string} */ token) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(token));
  return `better-auth.session_token=${encodeURIComponent(`${token}.${btoa(String.fromCharCode(...new Uint8Array(sig)))}`)}`;
}
const call = async (/** @type {string} */ path, /** @type {string} */ cookie, /** @type {any} */ body = undefined, origin = 'http://localhost') => {
  /** @type {Record<string, string>} */ const headers = cookie ? { cookie } : {};
  if (body !== undefined) Object.assign(headers, { 'content-type': 'application/json', origin });
  const res = await app.fetch(new Request(`http://localhost${path}`, { method: body === undefined ? 'GET' : 'PUT', headers, body: body === undefined ? undefined : JSON.stringify(body) }), env);
  return { status: res.status, data: await res.json().catch(() => null) };
};

try {
  await db.batch([
    db.prepare(`INSERT INTO study_areas (id, subject_id, code, name, colour, position) VALUES ('sa_data', 'sub_gen34', 'DATA', 'Data analysis', 'blue', 1), ('sa_recur', 'sub_gen34', 'RECUR', 'Recursion and financial modelling', 'green', 2)`),
    db.prepare(`INSERT INTO question_area_tags (question_id, study_area_id) SELECT id, 'sa_data' FROM questions WHERE subject_id = 'sub_gen34' AND id IN ('q_gen_01', 'q_gen_02', 'q_gen_03')`),
  ]);
  const student = await sessionCookie('dev-session-token-student-1');
  const teacher = await sessionCookie('dev-session-token-teacher-1');

  const first = await call('/api/v1/me/study-plan', student);
  ok('GET study plan: defaults, not saved yet', first.status === 200 && first.data.saved === false && first.data.plan.perDay === 6, JSON.stringify(first.data?.plan));
  const gen = first.data.subjects.find((/** @type {any} */ s) => s.code === 'GEN34');
  ok('GET lists the subjects with their areas of study', gen && gen.areas.map((/** @type {any} */ a) => a.code).join() === 'DATA,RECUR' && gen.areas[0].questions === 3, JSON.stringify(gen));
  ok('teachers get 403', (await call('/api/v1/me/study-plan', teacher)).status === 403);
  ok('signed out gets 401', (await call('/api/v1/me/study-plan', '')).status === 401);
  ok('PUT from another site is refused', (await call('/api/v1/me/study-plan', student, { perDay: 3 }, 'https://evil.example')).status === 403);

  // Nothing set: the dashboard is as before (6 a day) and says the plan isn't saved.
  const before = (await call('/api/v1/dashboard', student)).data;
  ok('dashboard before set-up: plan not saved, daily sets', before.plan?.saved === false && before.daily.every((/** @type {any} */ s) => s.period === 'day'));
  const genBefore = before.daily.find((/** @type {any} */ s) => s.subjectCode === 'GEN34');

  // Save: 3 a day, General focused on Data analysis, Methods off.
  const put = await call('/api/v1/me/study-plan', student, { cadence: 'daily', perDay: 3, days: [0, 1, 2, 3, 4, 5, 6], subjects: { GEN34: { on: true, areas: ['DATA'] }, MM34: { on: false, areas: [] } } });
  ok('PUT saves and answers with the cleaned plan', put.status === 200 && put.data.plan.perDay === 3 && put.data.saved, JSON.stringify(put.data));
  const after = (await call('/api/v1/dashboard', student)).data;
  const g = after.daily.find((/** @type {any} */ s) => s.subjectCode === 'GEN34');
  const startedBefore = genBefore && genBefore.done > 0;
  ok('an unstarted set is replaced straight away', startedBefore || (g && g.total <= 3), `${genBefore?.done} done before; now ${g?.total}`);
  ok('a subject switched off gets no set', !after.daily.some((/** @type {any} */ s) => s.subjectCode === 'MM34') || before.daily.find((/** @type {any} */ s) => s.subjectCode === 'MM34')?.done > 0);
  if (!startedBefore) {
    const dataIds = new Set(['q_gen_01', 'q_gen_02', 'q_gen_03']);
    ok('the set sticks to the focus area', g.items.every((/** @type {any} */ i) => dataIds.has(i.questionId)), g.items.map((/** @type {any} */ i) => i.questionId).join());
  }
  ok('dashboard reports the saved plan', after.plan.saved === true && after.plan.perDay === 3);
  const again = (await call('/api/v1/me/study-plan', student)).data;
  ok('GET returns the saved plan', again.saved === true && again.plan.subjects.GEN34.areas[0] === 'DATA');

  // Weekly: the set is stored under Monday and practice finds it.
  await call('/api/v1/me/study-plan', student, { cadence: 'weekly', perWeek: 10 });
  const weekly = (await call('/api/v1/dashboard', student)).data;
  const monday = weekStart(weekly.today);
  const row = await db.prepare(`SELECT count(*) n FROM daily_sets WHERE user_id = 'usr_student1' AND set_date = ?1`).bind(monday).first();
  ok('weekly plan: sets marked as weekly and stored under Monday', weekly.daily.length > 0 && weekly.daily.every((/** @type {any} */ s) => s.period === 'week') && row.n > 0, `${monday} ${row.n}`);
  ok('weekly plan: recommended says "This week\'s"', [weekly.recommended.next, ...weekly.recommended.also].some((/** @type {any} */ r) => r?.kind === 'daily' && r.title.startsWith("This week's")) || weekly.daily.every((/** @type {any} */ s) => s.done === s.total));
  const sess = await call(`/api/v1/practice/session?mode=daily&subject=${weekly.daily[0].subjectCode}`, student);
  ok('practice opens the weekly set', sess.status === 200 && sess.data.title.startsWith("This week's") && sess.data.items.length === weekly.daily[0].total, `${sess.status} ${sess.data?.title} ${sess.data?.items?.length}`);

  // Rest day: a plan whose only study day isn't today gives no set today.
  const todayDow = new Date(`${weekly.today}T00:00:00Z`).getUTCDay();
  const other = (todayDow + 1) % 7;
  await db.prepare(`DELETE FROM daily_sets WHERE user_id = 'usr_student1'`).run();
  await call('/api/v1/me/study-plan', student, { cadence: 'daily', perDay: 5, days: [other] });
  const restD = (await call('/api/v1/dashboard', student)).data;
  ok('rest day: no daily set, plan says restToday', restD.daily.length === 0 && restD.plan.restToday === true);
  ok('rest days marked on the calendar', restD.streak.calendar.some((/** @type {any} */ c) => c.rest));
} finally {
  await proxy.dispose();
  rmSync(persist, { recursive: true, force: true });
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
