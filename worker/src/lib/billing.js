// vprepcaa Plus: the subscription and what it unlocks.
//
// Off unless BILLING is "on" and STRIPE_SECRET_KEY is set; while it's off everything is free and
// none of the billing tables are read. When it's on, a student has Plus if one of their classes
// covers it (every class does until an admin says otherwise) or they have a live subscription.
// Staff always have it. Stripe takes the payment and holds the card; webhooks keep our copy of
// the subscription up to date.
import { stripe, StripeError } from './stripe.js';

/**
 * What needs Plus. To make something free, take it out of this list; to make something else paid,
 * add a name here and call requirePlus() where the server hands it out.
 * @type {readonly string[]}
 */
export const PLUS_FEATURES = ['nonstop', 'custom_exam'];

/** Statuses that keep Plus. past_due stays in while Stripe retries the card. */
const LIVE = ['active', 'trialing', 'past_due'];
/** Statuses that will never charge again. Anything else is dealt with in Stripe's portal. */
const ENDED = ['canceled', 'incomplete_expired'];
/** If a renewal's webhook never arrives, Plus ends this long after the period that was paid for. */
const SLACK_MS = 3 * 86_400_000;

/** @typedef {{ id: string, role: string, email: string, name: string }} User */
/** @typedef {import('./env.js').Env} Env */

export class BillingError extends Error {
  constructor(/** @type {number} */ status, /** @type {string} */ code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

export const billingOn = (/** @type {Env} */ env) => env.BILLING === 'on' && !!env.STRIPE_SECRET_KEY;

/**
 * Whether this user has Plus, and why.
 * @param {Env} env
 * @param {{ id: string, role: string }} user
 * @returns {Promise<{ on: boolean, has: boolean, via: 'class' | 'subscription' | 'staff' | null }>}
 */
export async function plusFor(env, user, now = Date.now()) {
  if (!billingOn(env)) return { on: false, has: true, via: null };
  if (user.role !== 'student') return { on: true, has: true, via: 'staff' };
  const r = /** @type {any} */ (
    await env.DB.prepare(
      `SELECT EXISTS (SELECT 1 FROM billing_subscriptions s WHERE s.user_id = ?1 AND s.status IN (SELECT value FROM json_each(?2)) AND (s.current_period_end IS NULL OR s.current_period_end > ?3)) AS sub,
              EXISTS (SELECT 1 FROM class_members m JOIN classes c ON c.id = m.class_id AND c.is_archived = 0
                       WHERE m.user_id = ?1 AND m.role = 'student' AND c.id NOT IN (SELECT class_id FROM billing_paid_classes)) AS cls`,
    ).bind(user.id, JSON.stringify(LIVE), now - SLACK_MS).first().catch((/** @type {any} */ e) => {
      // Every page asks this, so a missing table (migration 0016 not applied) mustn't stop the site.
      console.error('billing: access check', e?.message);
      return null;
    })
  );
  if (!r) return { on: false, has: true, via: null };
  return { on: true, has: !!(r.sub || r.cls), via: r.sub ? 'subscription' : r.cls ? 'class' : null };
}

/** Refuses (402 plus_required) a paid feature to someone without Plus. */
export async function requirePlus(/** @type {Env} */ env, /** @type {{ id: string, role: string }} */ user, /** @type {string} */ feature) {
  if (!PLUS_FEATURES.includes(feature)) return;
  if (!(await plusFor(env, user)).has) throw new BillingError(402, 'plus_required');
}

// ---- Prices ---------------------------------------------------------------------------------

/** @typedef {{ id: string, interval: 'month' | 'year', amount: number, currency: string }} Price */
/** @type {{ key: string, at: number, prices: Price[] } | null} */ let priceCache = null;

/** The prices on offer, read from Stripe so the page always shows what will be charged. */
async function prices(/** @type {Env} */ env, now = Date.now()) {
  const ids = [env.STRIPE_PRICE_MONTH, env.STRIPE_PRICE_YEAR].filter(Boolean);
  const key = ids.join();
  if (priceCache?.key === key && now - priceCache.at < 10 * 60_000) return priceCache.prices;
  const got = await Promise.all(ids.map((id) => stripe(env, 'GET', `prices/${encodeURIComponent(String(id))}`)));
  const list = got
    .filter((p) => p.active && p.unit_amount != null && ['month', 'year'].includes(p.recurring?.interval) && p.recurring.interval_count === 1)
    .map((p) => ({ id: p.id, interval: p.recurring.interval, amount: p.unit_amount, currency: p.currency }));
  priceCache = { key, at: now, prices: list };
  return list;
}

// ---- The /plus/ page ---------------------------------------------------------------------------

/** The subscription to show: a live one first, then the newest. */
const currentSub = (/** @type {Env} */ env, /** @type {string} */ userId) =>
  env.DB.prepare(
    `SELECT id, status, interval, amount, currency, current_period_end AS periodEnd, cancel_at AS cancelAt FROM billing_subscriptions WHERE user_id = ?1
      ORDER BY status IN (SELECT value FROM json_each(?2)) DESC, status NOT IN (SELECT value FROM json_each(?3)) DESC, created_at DESC LIMIT 1`,
  ).bind(userId, JSON.stringify(LIVE), JSON.stringify(ENDED)).first();

/** Everything /plus/ and Settings show. */
export async function billingPage(/** @type {Env} */ env, /** @type {User} */ user) {
  const plus = await plusFor(env, user);
  if (!plus.on) return { ...plus, features: PLUS_FEATURES, subscription: null, prices: [] };
  const sub = /** @type {any} */ (await currentSub(env, user.id));
  let list = /** @type {Price[]} */ ([]);
  try {
    list = await prices(env);
  } catch (e) {
    // The page still works for someone who already has Plus.
    console.error('billing: prices', e instanceof Error ? e.message : e);
  }
  return {
    ...plus,
    features: PLUS_FEATURES,
    subscription: sub ? { status: sub.status, interval: sub.interval, amount: sub.amount, currency: sub.currency, periodEnd: sub.periodEnd, cancelAt: sub.cancelAt, ended: ENDED.includes(sub.status) } : null,
    prices: list.map(({ interval, amount, currency }) => ({ interval, amount, currency })),
  };
}

/** The student's Stripe customer, made on their first checkout. */
async function customerId(/** @type {Env} */ env, /** @type {User} */ user, fresh = false) {
  const row = /** @type {any} */ (await env.DB.prepare(`SELECT stripe_customer_id AS id FROM billing_customers WHERE user_id = ?1`).bind(user.id).first());
  if (row && !fresh) return String(row.id);
  // The key stops a double click making two customers.
  const c = await stripe(env, 'POST', 'customers', { email: user.email, name: user.name, metadata: { user_id: user.id } }, `customer-${user.id}-${row?.id ?? 'first'}`);
  await env.DB.prepare(`INSERT INTO billing_customers (user_id, stripe_customer_id) VALUES (?1, ?2) ON CONFLICT (user_id) DO UPDATE SET stripe_customer_id = excluded.stripe_customer_id`).bind(user.id, c.id).run();
  return String(c.id);
}

/**
 * Starts Stripe Checkout and returns where to send the browser.
 * @param {Env} env
 * @param {User} user
 * @param {any} body { interval: 'month' | 'year' }
 * @param {string} origin this site, for the way back
 */
export async function startCheckout(env, user, body, origin) {
  const plus = await plusFor(env, user);
  if (!plus.on) throw new BillingError(409, 'billing_off');
  if (user.role !== 'student') throw new BillingError(403, 'students_only');
  // Nobody pays for something their class already gives them, or twice.
  if (plus.via === 'class') throw new BillingError(409, 'already_included');
  const sub = /** @type {any} */ (await currentSub(env, user.id));
  if (sub && !ENDED.includes(sub.status)) throw new BillingError(409, 'already_subscribed');
  const price = (await prices(env)).find((p) => p.interval === body?.interval);
  if (!price) throw new BillingError(400, 'invalid_interval');
  const open = (/** @type {string} */ customer) =>
    stripe(env, 'POST', 'checkout/sessions', {
      mode: 'subscription',
      customer,
      client_reference_id: user.id,
      line_items: [{ price: price.id, quantity: 1 }],
      subscription_data: { metadata: { user_id: user.id } },
      allow_promotion_codes: true,
      success_url: `${origin}/plus/?done=1`,
      cancel_url: `${origin}/plus/`,
    });
  let session;
  try {
    session = await open(await customerId(env, user));
  } catch (e) {
    // The saved customer was deleted in Stripe, or came from test mode: make a new one.
    if (!(e instanceof StripeError) || e.code !== 'resource_missing') throw e;
    session = await open(await customerId(env, user, true));
  }
  return { url: session.url };
}

/** Stripe's own page for changing the card, seeing invoices and cancelling. */
export async function openPortal(/** @type {Env} */ env, /** @type {User} */ user, /** @type {string} */ origin) {
  if (!billingOn(env)) throw new BillingError(409, 'billing_off');
  const row = /** @type {any} */ (await env.DB.prepare(`SELECT stripe_customer_id AS id FROM billing_customers WHERE user_id = ?1`).bind(user.id).first());
  if (!row) throw new BillingError(404, 'no_subscription');
  return { url: (await stripe(env, 'POST', 'billing_portal/sessions', { customer: row.id, return_url: `${origin}/plus/` })).url };
}

// ---- Webhooks --------------------------------------------------------------------------------------

/**
 * Handles one checked event. It only says which subscription to look at: the subscription is read
 * from Stripe again, so events that come late, twice or out of order can't leave the wrong answer.
 * Throws if Stripe can't be reached, so the event is sent again.
 */
export async function handleEvent(/** @type {Env} */ env, /** @type {any} */ event) {
  const seen = await env.DB.prepare(`SELECT 1 FROM billing_events WHERE id = ?1`).bind(event.id).first();
  if (seen) return { handled: false };
  const o = event.data?.object ?? {};
  const id = event.type === 'checkout.session.completed' ? o.subscription : String(event.type).startsWith('customer.subscription.') ? o.id : null;
  if (id) await syncSubscription(env, String(id));
  await env.DB.prepare(`INSERT INTO billing_events (id, type) VALUES (?1, ?2) ON CONFLICT (id) DO NOTHING`).bind(event.id, String(event.type)).run();
  return { handled: !!id };
}

async function syncSubscription(/** @type {Env} */ env, /** @type {string} */ id) {
  const s = await stripe(env, 'GET', `subscriptions/${encodeURIComponent(id)}`);
  const customer = typeof s.customer === 'string' ? s.customer : s.customer?.id;
  const owner = /** @type {any} */ (
    await env.DB.prepare(`SELECT coalesce((SELECT user_id FROM billing_customers WHERE stripe_customer_id = ?1), (SELECT id FROM users WHERE id = ?2)) AS id`).bind(customer ?? '', s.metadata?.user_id ?? '').first()
  );
  // Something else sold from the same Stripe account, or an account that has been deleted.
  if (!owner?.id) return;
  const item = s.items?.data?.[0];
  const ms = (/** @type {number | null | undefined} */ t) => (t ? t * 1000 : null);
  const end = ms(item?.current_period_end ?? s.current_period_end);
  await env.DB.prepare(
    `INSERT INTO billing_subscriptions (id, user_id, status, interval, amount, currency, current_period_end, cancel_at, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
     ON CONFLICT (id) DO UPDATE SET status = excluded.status, interval = excluded.interval, amount = excluded.amount, currency = excluded.currency,
       current_period_end = excluded.current_period_end, cancel_at = excluded.cancel_at, updated_at = (unixepoch() * 1000)`,
  ).bind(s.id, owner.id, s.status, item?.price?.recurring?.interval ?? null, item?.price?.unit_amount ?? null, item?.price?.currency ?? null, end, ms(s.cancel_at) ?? (s.cancel_at_period_end ? end : null), ms(s.created) ?? Date.now()).run();
}

// ---- Which classes cover their students (admins) -----------------------------------------------------

export async function listBillingClasses(/** @type {Env} */ env, /** @type {{ role: string }} */ user) {
  if (user.role !== 'admin') throw new BillingError(403, 'forbidden');
  if (!billingOn(env)) return { on: false, classes: [] };
  const r = await env.DB.prepare(
    `SELECT c.id, c.name, c.academic_year AS academicYear, (SELECT count(*) FROM class_members m WHERE m.class_id = c.id AND m.role = 'student') AS students,
            c.id NOT IN (SELECT class_id FROM billing_paid_classes) AS included
       FROM classes c WHERE c.is_archived = 0 ORDER BY c.academic_year DESC, c.name`,
  ).all();
  return { on: true, classes: r.results.map((/** @type {any} */ c) => ({ ...c, included: !!c.included })) };
}

/** Says whether a class covers Plus for its students: { included: boolean }. */
export async function setClassIncluded(/** @type {Env} */ env, /** @type {{ role: string }} */ user, /** @type {string} */ classId, /** @type {any} */ body) {
  if (user.role !== 'admin') throw new BillingError(403, 'forbidden');
  if (!billingOn(env)) throw new BillingError(409, 'billing_off');
  if (typeof body?.included !== 'boolean') throw new BillingError(400, 'invalid_included');
  if (!(await env.DB.prepare(`SELECT 1 FROM classes WHERE id = ?1`).bind(classId).first())) throw new BillingError(404, 'not_found');
  await env.DB.prepare(body.included ? `DELETE FROM billing_paid_classes WHERE class_id = ?1` : `INSERT INTO billing_paid_classes (class_id) VALUES (?1) ON CONFLICT (class_id) DO NOTHING`).bind(classId).run();
  return listBillingClasses(env, user);
}
