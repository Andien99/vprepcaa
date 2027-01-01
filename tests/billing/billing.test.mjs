// vprepcaa Plus (migration 0016): who has it, what's refused without it, checkout, the portal and
// webhooks, on a local D1 with a stand-in for Stripe's API. Nothing here reaches Stripe.
//   npm run test:billing
import { execFileSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getPlatformProxy } from 'wrangler';
import app from '../../worker/src/index.js';

let pass = 0;
let fail = 0;
const ok = (/** @type {string} */ name, /** @type {any} */ cond, detail = '') => {
  cond ? pass++ : fail++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${!cond && detail ? ` -> ${detail}` : ''}`);
};

const persist = mkdtempSync(join(tmpdir(), 'vprepcaa-billing-'));
const wr = (/** @type {string[]} */ a) => execFileSync('npx', ['wrangler', 'd1', ...a, '--local', '--persist-to', persist], { stdio: 'ignore', env: { ...process.env, CI: '1' } });
wr(['migrations', 'apply', 'vprepcaa-db']);
wr(['execute', 'vprepcaa-db', '--file', 'seeds/dev.sql']);
wr(['execute', 'vprepcaa-db', '--file', 'seeds/dev-dashboard.sql']);
const proxy = await getPlatformProxy({ persist: { path: join(persist, 'v3') } });
const SECRET = 'test-secret-that-is-long-enough-0123456789';
const WHSEC = 'whsec_test';
/** @type {any} */
const off = { ...proxy.env, BETTER_AUTH_URL: 'http://localhost', BETTER_AUTH_SECRET: SECRET, GOOGLE_CLIENT_ID: 't', GOOGLE_CLIENT_SECRET: 't' };
/** @type {any} */
const on = { ...off, BILLING: 'on', STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_WEBHOOK_SECRET: WHSEC, STRIPE_PRICE_MONTH: 'price_m', STRIPE_PRICE_YEAR: 'price_y' };

// ---- A stand-in for Stripe ---------------------------------------------------------------------
const realFetch = globalThis.fetch;
/** @type {{ method: string, path: string, body: URLSearchParams, headers: any }[]} */ const calls = [];
/** @type {Record<string, any>} */ const subs = {};
let stripeDown = false;
let customers = 0;
const gone = new Set();
globalThis.fetch = /** @type {any} */ (async (/** @type {any} */ url, /** @type {any} */ init = {}) => {
  const u = new URL(String(url?.url ?? url));
  if (u.hostname !== 'api.stripe.com') return realFetch(url, init);
  const path = u.pathname.replace('/v1/', '');
  const body = new URLSearchParams(init.body ?? '');
  calls.push({ method: init.method, path, body, headers: init.headers });
  const json = (/** @type {any} */ d, status = 200) => new Response(JSON.stringify(d), { status });
  if (stripeDown) return json({ error: { message: 'down' } }, 500);
  if (path === 'prices/price_m') return json({ id: 'price_m', active: true, unit_amount: 1000, currency: 'aud', recurring: { interval: 'month', interval_count: 1 } });
  if (path === 'prices/price_y') return json({ id: 'price_y', active: true, unit_amount: 8000, currency: 'aud', recurring: { interval: 'year', interval_count: 1 } });
  if (path === 'customers') return json({ id: `cus_${++customers}` });
  if (path === 'checkout/sessions') return gone.has(body.get('customer')) ? json({ error: { code: 'resource_missing', message: 'No such customer' } }, 400) : json({ url: 'https://checkout.stripe.com/c/x' });
  if (path === 'billing_portal/sessions') return json({ url: 'https://billing.stripe.com/p/x' });
  const s = subs[path.replace('subscriptions/', '')];
  return s ? json(s) : json({ error: { code: 'resource_missing', message: 'none' } }, 404);
});
const DAY = 86_400;
const nowS = () => Math.floor(Date.now() / 1000);
const makeSub = (/** @type {string} */ id, /** @type {any} */ o = {}) =>
  (subs[id] = { id, customer: 'cus_1', status: 'active', created: nowS(), cancel_at: null, cancel_at_period_end: false, metadata: { user_id: 'usr_student1' }, items: { data: [{ current_period_end: nowS() + 30 * DAY, price: { unit_amount: 1000, currency: 'aud', recurring: { interval: 'month' } } }] }, ...o });

async function cookie(/** @type {string} */ token) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(token));
  return `better-auth.session_token=${encodeURIComponent(`${token}.${btoa(String.fromCharCode(...new Uint8Array(sig)))}`)}`;
}
const call = async (/** @type {any} */ env, /** @type {string} */ method, /** @type {string} */ path, /** @type {string} */ who, /** @type {any} */ body = undefined, headers = {}) => {
  const res = await app.fetch(new Request(`http://localhost/api/v1${path}`, { method, headers: { cookie: who, ...(body ? { 'content-type': 'application/json' } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined }), env);
  return { status: res.status, data: /** @type {any} */ (await res.json().catch(() => null)) };
};
let evt = 0;
const hook = async (/** @type {string} */ type, /** @type {any} */ object, { id = `evt_${++evt}`, secret = WHSEC, t = nowS(), env = on, tamper = false } = {}) => {
  const body = JSON.stringify({ id, type, data: { object } });
  const sig = createHmac('sha256', secret).update(`${t}.${body}`).digest('hex');
  const res = await app.fetch(new Request('http://localhost/api/v1/billing/webhook', { method: 'POST', headers: { 'Stripe-Signature': `t=${t},v1=${sig}` }, body: tamper ? body.replace('evt_', 'evt_x') : body }), env);
  return { status: res.status, data: /** @type {any} */ (await res.json()) };
};

await off.DB.prepare(`INSERT INTO sessions (id, token, user_id, expires_at, user_agent) VALUES ('ses_s2', 'dev-session-token-student-2x', 'usr_student2', ?1, 'test'), ('ses_ad', 'dev-session-token-admin-x', 'usr_admin', ?1, 'test')`).bind(Date.UTC(2030, 0, 1)).run();

try {
  const student = await cookie('dev-session-token-student-1');
  const student2 = await cookie('dev-session-token-student-2x');
  const teacher = await cookie('dev-session-token-teacher-1');
  const admin = await cookie('dev-session-token-admin-x');
  const plus = async (/** @type {string} */ who = student, env = on) => (await call(env, 'GET', '/me', who)).data.plus;
  const nonstop = (/** @type {string} */ who = student, env = on) => call(env, 'GET', '/practice/session?mode=nonstop&subject=GEN34', who);
  const custom = { subject: 'GEN34', custom: { minutes: 15 }, timed: false };

  // ---- Off -------------------------------------------------------------------------------------
  const p0 = await plus(student, off);
  ok('off: everyone has everything', p0.on === false && p0.has === true);
  ok('off: nothing is refused', (await nonstop(student, off)).status === 200);
  ok('off: nobody can be charged', (await call(off, 'POST', '/billing/checkout', student, { interval: 'month' })).data.error === 'billing_off');
  ok('off: the webhook is closed', (await hook('x', {}, { env: off })).status === 503);
  ok('"on" without a Stripe key counts as off', (await plus(student, { ...on, STRIPE_SECRET_KEY: undefined })).on === false);
  ok('off: Stripe is never called', calls.length === 0);

  // ---- Classes that cover their students -----------------------------------------------------------
  const p1 = await plus();
  ok('on: a class covers its students to begin with', p1.on && p1.has && p1.via === 'class', JSON.stringify(p1));
  ok('and they are not charged', (await call(on, 'POST', '/billing/checkout', student, { interval: 'month' })).data.error === 'already_included');
  ok('staff always have it', (await plus(teacher)).via === 'staff');
  ok('teachers cannot change which classes pay', (await call(on, 'PUT', '/billing/classes/cls_12gen_a', teacher, { included: false })).status === 403);
  ok('nor students', (await call(on, 'GET', '/billing/classes', student)).status === 403);
  const cl = (await call(on, 'GET', '/billing/classes', admin)).data.classes;
  ok('an admin sees every class', cl.length >= 3 && cl.every((/** @type {any} */ c) => c.included === true), JSON.stringify(cl));
  ok('a class that does not exist', (await call(on, 'PUT', '/billing/classes/nope', admin, { included: false })).status === 404);
  ok('a bad answer', (await call(on, 'PUT', '/billing/classes/cls_12gen_a', admin, { included: 'no' })).status === 400);
  await call(on, 'PUT', '/billing/classes/cls_12gen_a', admin, { included: false });
  const mine = (await on.DB.prepare(`SELECT class_id AS id FROM class_members WHERE user_id = 'usr_student1'`).all()).results.map((/** @type {any} */ x) => x.id);
  ok('another class of theirs still covers them', mine.length < 2 || (await plus()).via === 'class');
  for (const c of cl) await call(on, 'PUT', `/billing/classes/${c.id}`, admin, { included: false });
  const p2 = await plus();
  ok('with no class covering them they do not have Plus', p2.on && !p2.has && p2.via === null, JSON.stringify(p2));

  // ---- What needs it -----------------------------------------------------------------------------------
  const ns = await nonstop();
  ok('non-stop practice is refused', ns.status === 402 && ns.data.error === 'plus_required', JSON.stringify(ns));
  const ce = await call(on, 'POST', '/exams', student, custom);
  ok('building an exam is refused', ce.status === 402 && ce.data.error === 'plus_required');
  ok('a custom exam cannot be passed off as a paper', (await call(on, 'POST', '/exams', student, { ...custom, paperId: 'nope' })).status === 404);
  ok('daily questions stay free', (await call(on, 'GET', '/practice/session?mode=daily&subject=GEN34', student)).status === 200);
  ok('the list of papers stays free', (await call(on, 'GET', '/exams?subject=GEN34', student)).status === 200);
  ok('the question bank stays free', (await call(on, 'GET', '/bank/questions?subject=GEN34', student)).status === 200);

  // ---- Checkout --------------------------------------------------------------------------------------------
  const page = (await call(on, 'GET', '/billing', student)).data;
  ok('the page shows what Stripe will charge', page.prices.map((/** @type {any} */ x) => `${x.interval}${x.amount}`).join() === 'month1000,year8000' && page.subscription === null, JSON.stringify(page));
  ok('prices do not leak ids', !JSON.stringify(page).includes('price_'));
  ok('sign in first', (await call(on, 'POST', '/billing/checkout', '', { interval: 'month' })).status === 401);
  ok('not from another site', (await call(on, 'POST', '/billing/checkout', student, { interval: 'month' }, { Origin: 'https://evil.test' })).status === 403);
  ok('teachers do not subscribe', (await call(on, 'POST', '/billing/checkout', teacher, { interval: 'month' })).status === 403);
  ok('only the plans on offer', (await call(on, 'POST', '/billing/checkout', student, { interval: 'week' })).status === 400);
  ok('no portal before there is a plan', (await call(on, 'POST', '/billing/portal', student)).status === 404);
  const co = await call(on, 'POST', '/billing/checkout', student, { interval: 'year' });
  const sent = calls.findLast((c) => c.path === 'checkout/sessions');
  ok('checkout gives a Stripe page', co.status === 200 && co.data.url.startsWith('https://checkout.stripe.com/'));
  ok('with the right price, customer and student', sent?.body.get('line_items[0][price]') === 'price_y' && sent.body.get('mode') === 'subscription' && sent.body.get('customer') === 'cus_1' && sent.body.get('subscription_data[metadata][user_id]') === 'usr_student1' && sent.body.get('success_url') === 'http://localhost/plus/?done=1', String(sent?.body));
  await call(on, 'POST', '/billing/checkout', student, { interval: 'month' });
  ok('the same customer is used again', customers === 1);
  gone.add('cus_1');
  ok('a customer deleted in Stripe is replaced', (await call(on, 'POST', '/billing/checkout', student, { interval: 'month' })).status === 200 && customers === 2);
  ok('going to checkout gives nothing by itself', !(await plus()).has);
  stripeDown = true;
  ok('Stripe being down is said plainly', (await call(on, 'POST', '/billing/checkout', student, { interval: 'month' })).data.error === 'payment_unavailable');
  stripeDown = false;

  // ---- Webhooks ----------------------------------------------------------------------------------------------------
  makeSub('sub_1', { customer: 'cus_2' });
  ok('a wrong signature is refused', (await hook('customer.subscription.created', { id: 'sub_1' }, { secret: 'whsec_other' })).status === 400);
  ok('a changed body is refused', (await hook('customer.subscription.created', { id: 'sub_1' }, { tamper: true })).status === 400);
  ok('an old one is refused', (await hook('customer.subscription.created', { id: 'sub_1' }, { t: nowS() - 3600 })).status === 400);
  ok('and none of those gave Plus', !(await plus()).has);
  stripeDown = true;
  ok('when Stripe cannot be read the event fails, so it is sent again', (await hook('checkout.session.completed', { subscription: 'sub_1' }, { id: 'evt_retry' })).status === 502);
  stripeDown = false;
  ok('the retry works', (await hook('checkout.session.completed', { subscription: 'sub_1' }, { id: 'evt_retry' })).data.handled === true);
  ok('paying gives Plus', (await plus()).via === 'subscription');
  ok('a repeat does nothing', (await hook('checkout.session.completed', { subscription: 'sub_1' }, { id: 'evt_retry' })).data.handled === false);
  ok('non-stop practice opens', (await nonstop()).status === 200);
  ok('and so does building an exam', (await call(on, 'POST', '/exams', student, custom)).status === 200);
  ok('only for the one who paid', !(await plus(student2)).has);
  ok('no paying twice', (await call(on, 'POST', '/billing/checkout', student, { interval: 'month' })).data.error === 'already_subscribed');
  ok('the portal opens', (await call(on, 'POST', '/billing/portal', student)).data.url.startsWith('https://billing.stripe.com/'));

  makeSub('sub_1', { customer: 'cus_2', cancel_at_period_end: true });
  await hook('customer.subscription.updated', { id: 'sub_1' });
  const cancelled = (await call(on, 'GET', '/billing', student)).data;
  ok('cancelling keeps Plus to the end of the period', cancelled.has && cancelled.subscription.cancelAt === cancelled.subscription.periodEnd, JSON.stringify(cancelled.subscription));
  makeSub('sub_1', { customer: 'cus_2', status: 'past_due' });
  await hook('customer.subscription.updated', { id: 'sub_1' });
  ok('a failed payment keeps Plus while Stripe retries', (await plus()).has);
  makeSub('sub_1', { customer: 'cus_2', status: 'unpaid' });
  await hook('customer.subscription.updated', { id: 'sub_1' });
  ok('until Stripe gives up', !(await plus()).has);
  ok('then the card is fixed in the portal, not by a second plan', (await call(on, 'POST', '/billing/checkout', student, { interval: 'month' })).data.error === 'already_subscribed');
  makeSub('sub_1', { customer: 'cus_2', status: 'canceled' });
  // An out-of-date "active" event that arrives late: what Stripe says now wins.
  await hook('customer.subscription.updated', { id: 'sub_1', status: 'active' });
  ok('a late event cannot bring it back', !(await plus()).has);
  ok('an ended plan can be started again', (await call(on, 'POST', '/billing/checkout', student, { interval: 'month' })).status === 200);

  makeSub('sub_2', { customer: 'cus_2' });
  await hook('customer.subscription.created', { id: 'sub_2' });
  await hook('customer.subscription.deleted', { id: 'sub_1' });
  ok("an old plan ending doesn't end the new one", (await plus()).has);
  subs.sub_2.items.data[0].current_period_end = nowS() - 4 * DAY;
  await hook('customer.subscription.updated', { id: 'sub_2' });
  ok('a plan whose renewal never arrived runs out', !(await plus()).has);
  makeSub('sub_x', { customer: 'cus_unknown', metadata: {} });
  ok("someone else's subscription is ignored", (await hook('customer.subscription.created', { id: 'sub_x' })).status === 200 && (await on.DB.prepare(`SELECT count(*) AS n FROM billing_subscriptions`).first()).n === 2);
  ok('other events are accepted and ignored', (await hook('invoice.paid', { id: 'in_1' })).data.handled === false);

  await call(on, 'PUT', '/billing/classes/cls_12gen_a', admin, { included: true });
  ok('switching the class back on covers them again', (await plus()).via === 'class');

  await on.DB.prepare(`DROP TABLE billing_paid_classes`).run();
  ok('without the migration the site still works and nothing is locked', (await plus()).has === true && (await nonstop()).status === 200);
} finally {
  globalThis.fetch = realFetch;
  await proxy.dispose();
  rmSync(persist, { recursive: true, force: true });
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
