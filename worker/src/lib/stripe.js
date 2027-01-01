// The few Stripe calls the site makes, with fetch (no SDK). Needs STRIPE_SECRET_KEY.

/** Pinned, so a change of the account's default version can't change what comes back. */
const API_VERSION = '2025-03-31.basil';
/** How old a signed webhook may be (Stripe's own libraries use five minutes). */
const TOLERANCE_S = 300;

export class StripeError extends Error {
  constructor(/** @type {number} */ status, /** @type {string} */ code, /** @type {string} */ message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** { a: { b: [1] } } -> a[b][0]=1, the form encoding Stripe takes. */
function encode(/** @type {any} */ value, /** @type {string} */ key, /** @type {URLSearchParams} */ out) {
  if (value == null) return out;
  if (typeof value === 'object') for (const [k, v] of Object.entries(value)) encode(v, key ? `${key}[${k}]` : k, out);
  else out.append(key, String(value));
  return out;
}

/**
 * @param {import('./env.js').Env} env
 * @param {'GET' | 'POST'} method
 * @param {string} path e.g. 'checkout/sessions'
 * @param {any} [params]
 * @param {string} [idempotencyKey]
 * @returns {Promise<any>}
 */
export async function stripe(env, method, path, params, idempotencyKey) {
  const form = encode(params ?? {}, '', new URLSearchParams()).toString();
  const res = await fetch(`https://api.stripe.com/v1/${path}${method === 'GET' && form ? `?${form}` : ''}`, {
    method,
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      'Stripe-Version': API_VERSION,
      ...(method === 'POST' ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
      ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
    },
    body: method === 'POST' ? form : undefined,
  });
  const data = /** @type {any} */ (await res.json().catch(() => ({})));
  if (!res.ok) throw new StripeError(res.status, data?.error?.code ?? 'stripe_error', data?.error?.message ?? `Stripe answered ${res.status}`);
  return data;
}

const hexBytes = (/** @type {string} */ hex) => (/^([0-9a-f]{2})+$/i.test(hex) ? new Uint8Array((hex.match(/../g) ?? []).map((h) => parseInt(h, 16))) : null);

/**
 * Checks a webhook's Stripe-Signature against its raw body and returns the event, or null if it
 * wasn't signed by Stripe or is too old.
 * @param {string} body the raw request body
 * @param {string | undefined} header
 * @param {string} secret the endpoint's signing secret (whsec_...)
 * @returns {Promise<any | null>}
 */
export async function readWebhook(body, header, secret, now = Date.now()) {
  const parts = String(header ?? '').split(',').map((p) => p.trim().split('='));
  const t = parts.find(([k]) => k === 't')?.[1] ?? '';
  if (!/^\d+$/.test(t) || Math.abs(now / 1000 - Number(t)) > TOLERANCE_S) return null;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  // There can be several v1 signatures while the secret is being rolled. verify() is constant-time.
  for (const [k, v] of parts) {
    const sig = k === 'v1' ? hexBytes(v ?? '') : null;
    if (sig && (await crypto.subtle.verify('HMAC', key, sig, enc.encode(`${t}.${body}`)))) {
      try {
        return JSON.parse(body);
      } catch {
        return null;
      }
    }
  }
  return null;
}
