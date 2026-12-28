// Teacher dashboard: the practice tests and exams students sat by themselves. The latest on a
// card, all of them in a dialog, and one opened question by question.
import { esc, plural, fmtWhen } from './util.js';

/** Under a "Practice tests" heading the title doesn't need to say it again. */
const short = (/** @type {string} */ title) => title.replace(/^Practice test: /, '');
const band = (/** @type {number | null} */ p) => (p == null ? '' : p >= 75 ? 'good' : p >= 50 ? 'part' : 'bad');
const result = (/** @type {any} */ t) => (!t.submittedAt ? '<span class="tg line">Not handed in</span>' : t.toMark ? `<span class="tg warn" title="Written answers the student hasn't marked yet">${t.toMark} unmarked</span>` : `<span class="score ${band(t.pct)}">${t.pct}%</span>`);

/** Rows that open a test. @param {any[]} tests @param {boolean} named show whose it is */
export const testRows = (tests, named = true) =>
  tests
    .map((t) => `<button type="button" class="res tt-row" data-test="${esc(t.id)}" ${t.submittedAt ? '' : 'disabled'}><span><span class="t">${esc(named ? t.student : short(t.title))}</span><span class="m">${named ? `${esc(short(t.title))} · ` : ''}${plural(t.questions, 'question')} · ${esc(fmtWhen(t.submittedAt ?? t.startedAt))}</span></span>${result(t)}</button>`)
    .join('');

/**
 * @param {{ card: HTMLElement, dialog: HTMLDialogElement, load: (student?: string) => Promise<any[]>, open: (id: string) => Promise<any> }} o
 */
export async function mountTests({ card, dialog, load, open }) {
  const body = /** @type {HTMLElement} */ (dialog.querySelector('.dlg-in'));
  const show = (/** @type {string} */ html) => {
    body.innerHTML = html;
    body.querySelector('[data-x]')?.addEventListener('click', () => dialog.close());
    if (!dialog.open) dialog.showModal();
  };
  const head = (/** @type {string} */ h, /** @type {string} */ sub) => `<div class="cover-top"><div><h2 id="tt-h">${h}</h2><p class="muted small">${sub}</p></div><button type="button" class="x" data-x aria-label="Close">×</button></div>`;
  const wire = (/** @type {HTMLElement} */ el, /** @type {(() => void) | null} */ back) => el.querySelectorAll('[data-test]').forEach((b) => b.addEventListener('click', () => one(/** @type {string} */ (/** @type {HTMLElement} */ (b).dataset.test), back)));
  /** @type {any[]} */ let tests = [];
  const list = () => {
    show(`${head('Practice tests', 'Tests and exams students chose to do themselves')}<div class="tt-list">${testRows(tests)}</div>`);
    wire(body, list);
  };
  async function one(/** @type {string} */ id, /** @type {(() => void) | null} */ back) {
    const d = await open(id).catch(() => null);
    if (!d) return show(`${head('Practice test', '')}<p>This test did not load. Close it and try again.</p>`);
    const t = d.test;
    /** @type {Map<string, { got: number, of: number }>} */ const by = new Map();
    for (const q of d.items) {
      if (q.got == null) continue;
      const x = by.get(q.topic ?? 'Other') ?? { got: 0, of: 0 };
      by.set(q.topic ?? 'Other', { got: x.got + q.got, of: x.of + q.of });
    }
    show(`${head(esc(t.student), `${esc(t.title)} · ${esc(fmtWhen(t.submittedAt))} · ${t.timed ? 'timed' : 'no time limit'}`)}
      <p class="tt-total"><b>${t.score} / ${t.maxScore}</b> ${result(t)}</p>
      ${by.size ? `<h3>By topic</h3><ul class="tt-topics">${[...by].map(([n, x]) => ({ n, p: Math.round((100 * x.got) / x.of), x })).sort((a, b) => a.p - b.p).map(({ n, p, x }) => `<li><span>${esc(n)}</span><span class="tt-bar ${band(p)}"><i style="width:${p}%"></i></span><b>${x.got}/${x.of}</b></li>`).join('')}</ul>` : ''}
      <h3>Questions</h3><ul class="tt-qs">${d.items.map((/** @type {any} */ q) => `<li><span><b>${esc(q.ref)}</b><small>${esc(q.topic ?? '')}${q.format === 'multiple_choice' ? ` · ${q.chose ? `chose ${esc(q.chose)}` : 'no answer'}${q.chose !== q.answer && q.answer ? `, answer ${esc(q.answer)}` : ''}` : q.got == null ? ' · not marked yet' : ' · marked by the student'}</small></span><span class="score ${q.got == null ? '' : band((100 * q.got) / q.of)}">${q.got ?? '–'}/${q.of}</span></li>`).join('')}</ul>
      ${back ? '<div class="actions-row"><button type="button" class="btn btn-secondary btn-small" data-back>All practice tests</button></div>' : ''}`);
    body.scrollTop = 0;
    body.querySelector('[data-back]')?.addEventListener('click', () => back?.());
  }
  const got = await load().catch(() => null);
  if (!card.isConnected) return { one };
  if (!got) card.innerHTML = '<p class="muted small">These did not load. Refresh to try again.</p>';
  else {
    tests = got;
    card.innerHTML = tests.length ? `${testRows(tests.slice(0, 5))}${tests.length > 5 ? `<button type="button" class="linklike tt-more">See all ${tests.length}</button>` : ''}` : '<div class="empty">When students make a practice test or sit a past exam, it shows here with how they went.</div>';
    wire(card, null);
    card.querySelector('.tt-more')?.addEventListener('click', list);
  }
  return { one };
}
