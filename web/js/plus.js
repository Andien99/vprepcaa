// /plus/: what vprepcaa Plus adds, what it costs, and the student's own subscription. Paying and
// changing the card happen on Stripe's pages; Stripe sends people back here (?done=1).
import { initHeader, renderAccountNav } from './header.js';
import { DEMO_STUDENT, demoStudentMe } from './demo-student.js';
import { PLUS_DEMO_LINKS } from './plus-gate.js';
import { mountDemoPanel, wattleImg } from './wattle.js';
import { $, esc, dayKey, fmtDay, toast, fetchApi } from './util.js';

const el = $('plus');
/** @type {any} */ let B = null;
let interval = 'year';

/** What each paid feature is called here; the server says which ones are paid. */
const FEATURES = /** @type {Record<string, [string, string]>} */ ({
  nonstop: ['Non-stop practice', 'Pick topics and questions keep coming until you stop. Change topics partway.'],
  custom_exam: ['Build your own exams', 'Any length, any areas of study, multiple choice or written, fresh each time.'],
});
const FREE = ['Past papers', 'Daily questions', 'Homework from your teacher', 'The question bank and worked solutions', 'Your bound reference'];

const money = (/** @type {number} */ cents, /** @type {string} */ currency) => {
  const s = new Intl.NumberFormat('en-AU', { style: 'currency', currency: currency.toUpperCase(), minimumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100);
  return currency.toLowerCase() === 'aud' ? `A${s}` : s;
};
const day = (/** @type {number} */ ms) => fmtDay(dayKey(ms), { day: 'numeric', month: 'long', year: 'numeric' });
const per = (/** @type {any} */ p) => `${money(p.amount, p.currency)} a ${p.interval}`;
const features = () => `<ul class="plus-list">${B.features.map((/** @type {string} */ f) => FEATURES[f]).filter(Boolean).map((/** @type {string[]} */ [t, d]) => `<li><b>${t}</b><small>${d}</small></li>`).join('')}</ul>`;
const back = () => `/student/${DEMO_STUDENT ? '?demo=student' : ''}`;

function note(/** @type {import('./wattle.js').Mood} */ mood, /** @type {string} */ title, /** @type {string} */ html, extra = '') {
  el.innerHTML = `<section class="card plus-note">${wattleImg(mood)}<div><h1>${title}</h1>${html}<div class="plus-acts">${extra}<a class="btn btn-secondary" href="${back()}">My dashboard</a></div></div></section>`;
}

function render() {
  const s = B.subscription;
  if (!B.on) return note('happy', 'Everything is free right now', '<p>There is nothing to pay for on vprepcaa at the moment.</p>');
  if (B.via === 'staff') return note('happy', 'Plus is for students', '<p>Teachers can use everything without it.</p>');
  // Someone whose class now covers Plus may still be paying, so a live plan always shows first.
  if (s && !s.ended) return mine(s);
  if (B.via === 'class') return note('cheer', 'Your class includes Plus', `<p>You have all of it already, and there's nothing to pay.</p>${features()}`);
  offer(s);
}

function mine(/** @type {any} */ s) {
  const line = s.cancelAt
    ? `<p>You cancelled, so you won't be charged again. You have Plus until <b>${day(s.cancelAt)}</b>.</p>`
    : s.status === 'past_due'
      ? '<p class="plus-warn">Your last payment did not go through. Update your card to keep Plus.</p>'
      : B.via === 'class'
        ? '<p>Your class now includes Plus, so you can cancel this plan and keep everything.</p>'
      : B.has
        ? `<p>${s.amount != null ? `${per(s)}. ` : ''}${s.periodEnd ? `Renews on <b>${day(s.periodEnd)}</b>.` : ''}</p>`
        : '<p class="plus-warn">Your plan is on hold because of a payment problem. Update your card to get Plus back.</p>';
  note(
    B.has ? 'cheer' : 'confused',
    B.has ? 'You have Plus' : 'Your plan is on hold',
    `${line}${B.via === 'class' || (B.has && s.status !== 'past_due') ? features() : ''}<p class="muted small">Change your card, see invoices or cancel on Stripe's page.</p>`,
    '<button type="button" class="btn" id="p-manage">Manage my plan</button>',
  );
  $('p-manage').addEventListener('click', () => leave($('p-manage'), '/api/v1/billing/portal', {}));
}

function offer(/** @type {any} */ ended) {
  const prices = [...B.prices].sort((a, b) => (a.interval === 'year' ? -1 : 1) - (b.interval === 'year' ? -1 : 1));
  if (!prices.some((p) => p.interval === interval)) interval = prices[0]?.interval ?? '';
  const month = prices.find((p) => p.interval === 'month');
  const year = prices.find((p) => p.interval === 'year');
  const save = month && year && month.currency === year.currency ? Math.floor(100 * (1 - year.amount / (12 * month.amount))) : 0;
  el.innerHTML = `<div class="pg-head"><div><h1>vprepcaa Plus</h1><p class="muted">${ended ? 'Your last plan has ended. You can start again whenever you like.' : 'More ways to practise, on top of everything that is free.'}</p></div></div>
    <div class="plus-grid">
      <section class="card" aria-labelledby="p-get"><h2 id="p-get">What Plus adds</h2>${features()}
        <h2 class="plus-free">Free for everyone</h2><ul class="plus-ticks">${FREE.map((x) => `<li>${x}</li>`).join('')}</ul></section>
      <section class="card" aria-labelledby="p-pay"><h2 id="p-pay">Choose a plan</h2>${
        prices.length
          ? `<form id="p-form"><div class="plus-plans">${prices
              .map((p) => `<label><input type="radio" name="interval" value="${esc(p.interval)}" ${p.interval === interval ? 'checked' : ''}><span><b>${p.interval === 'year' ? 'Yearly' : 'Monthly'}</b><strong>${esc(money(p.amount, p.currency))}<small> a ${esc(p.interval)}</small></strong>${p.interval === 'year' && save > 0 ? `<em class="tg good">Save ${save}%</em>` : ''}</span></label>`)
              .join('')}</div>
            <p class="small" id="p-terms"></p>
            <button class="btn btn-block" id="p-go">Go to payment</button>
            <p class="muted small">You pay on Stripe's secure page. We never see your card. <a href="/privacy">Privacy</a></p>
            <p class="muted small">Under 18? Ask a parent or guardian before you subscribe, and use their card only if they say yes.</p></form>`
          : '<p>Plans did not load. Try again in a few minutes.</p>'
      }</section>
    </div>`;
  const f = $('p-form');
  if (!f) return;
  const terms = () => {
    interval = String(new FormData(f).get('interval'));
    const p = prices.find((x) => x.interval === interval);
    $('p-terms').textContent = `${per(p)}, charged today and then every ${p.interval} until you cancel. Cancel any time from this page.`;
  };
  f.onchange = terms;
  terms();
  f.onsubmit = (/** @type {SubmitEvent} */ e) => {
    e.preventDefault();
    leave($('p-go'), '/api/v1/billing/checkout', { interval });
  };
}

/** Asks the server for a Stripe page and goes there. */
async function leave(/** @type {HTMLButtonElement} */ button, /** @type {string} */ path, /** @type {any} */ body) {
  if (DEMO_STUDENT) return toast("This is a preview, so it stops here. On the real site this opens Stripe's page.");
  button.disabled = true;
  const { status, data } = await fetchApi(path, { method: 'POST', body: JSON.stringify(body) });
  if (status === 200 && data.url) return void (location.href = data.url);
  button.disabled = false;
  // Paid or joined a class in another tab: show how things are now.
  if (['already_subscribed', 'already_included', 'billing_off'].includes(data.error)) return load();
  toast(data.error === 'payment_unavailable' ? 'Payments are not working right now. You have not been charged. Try again in a few minutes.' : 'That did not work. Check your connection and try again.', false);
}

async function load() {
  const { status, data } = await fetchApi('/api/v1/billing');
  if (status === 401) return false; // on the way to sign in
  if (status !== 200) {
    note('confused', 'This page did not load', '<p>Check your connection and try again.</p>', '<button type="button" class="btn" id="p-again">Try again</button>');
    $('p-again').addEventListener('click', load);
    return false;
  }
  B = data;
  render();
  return true;
}

/** Back from paying. Stripe tells our server separately, usually within a few seconds. */
async function finish() {
  note('thinking', 'Setting up Plus', '<p role="status">Your payment went through to Stripe. This takes a few seconds.</p>');
  for (let i = 0; i < 12; i++) {
    const { status, data } = await fetchApi('/api/v1/billing');
    if (status === 401) return;
    if (status === 200 && data.subscription && !data.subscription.ended && data.has) {
      history.replaceState(null, '', '/plus/');
      B = data;
      render();
      return toast('Plus is on. Thank you!');
    }
    await new Promise((r) => setTimeout(r, 2500));
  }
  note('thinking', 'Still setting up', '<p>This is taking longer than usual. Plus turns on by itself once Stripe confirms the payment, so you don\'t need to pay again. If it isn\'t on in an hour, email <a href="mailto:vprepcaa@gmail.com">vprepcaa@gmail.com</a>.</p>');
}

async function start() {
  if (DEMO_STUDENT) {
    renderAccountNav(/** @type {any} */ (demoStudentMe));
    mountDemoPanel({ title: 'Preview: Plus', note: 'Made-up prices, no sign-in. Nothing can be charged.', links: PLUS_DEMO_LINKS });
    const p = demoStudentMe.plus;
    B = {
      ...p,
      features: ['nonstop', 'custom_exam'],
      subscription: p.via ? { status: 'active', interval: 'year', amount: 8000, currency: 'aud', periodEnd: Date.now() + 200 * 86_400_000, cancelAt: null, ended: false } : null,
      prices: [{ interval: 'month', amount: 1000, currency: 'aud' }, { interval: 'year', amount: 8000, currency: 'aud' }],
    };
    return render();
  }
  const me = await initHeader();
  if (!me) return location.replace('/?next=/plus/');
  if (new URLSearchParams(location.search).has('done')) return finish();
  load();
}
start();
