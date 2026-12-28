// "Make a practice test" on the student dashboard: pick topics, and a test is put together from
// them. It runs like a practice exam (/practice/?exam=<id>), and teachers see how it went.
import { DEMO_STUDENT, demoApi } from './demo-student.js';
import { getPrefs } from './prefs.js';
import { $, esc, plural, fmtDay, dayKey, fetchApi } from './util.js';

const api = DEMO_STUDENT ? demoApi : fetchApi;
const runUrl = (/** @type {string} */ id) => `/practice/?exam=${encodeURIComponent(id)}${DEMO_STUDENT ? '&demo=student' : ''}`;
const COUNTS = [5, 10, 15, 20, 30];
/** What was picked last, kept for this visit. */
const pick = { count: 10, format: 'any', level: 'any', fresh: true, timed: false, topics: /** @type {Map<string, Set<string>>} */ (new Map()) };
/** @type {Map<string, any[]>} */ const sittings = new Map();
let shown = '';

/** The card. @param {any} s the dashboard's subject, with its chapters and topics */
export async function renderTestCard(s) {
  shown = s?.code ?? '';
  const host = $('test-card');
  host.hidden = !s;
  if (!s) return;
  const open = s.chapters.some((/** @type {any} */ c) => c.open && c.topics.length);
  const draw = () => {
    const list = sittings.get(s.code) ?? [];
    const now = list.find((x) => !x.submittedAt && !x.timeUp);
    const past = list.filter((x) => x.submittedAt && !x.paperId).slice(0, 2);
    $('test-body').innerHTML = `${
      now
        ? `<p class="tb-now"><span><b>${esc(now.title)}</b><small>Not handed in yet</small></span><a class="btn btn-small" href="${runUrl(now.id)}">Keep going</a></p>`
        : `<div class="tb-go"><p>${open ? 'Pick the topics you want and get a test made for you.' : 'This opens once your teacher opens an area of study.'}</p><button type="button" class="btn btn-small" id="tb-open" ${open ? '' : 'disabled'}>Choose topics</button></div>`
    }${past.length ? `<ul class="tb-past">${past.map((x) => `<li><a href="${runUrl(x.id)}"><span>${esc(x.title.replace(/^Practice test: /, ''))}</span><small>${fmtDay(dayKey(x.submittedAt), { day: 'numeric', month: 'short' })}</small><b>${x.toMark ? `${x.toMark} to mark` : `${x.pct}%`}</b></a></li>`).join('')}</ul>` : ''}`;
    $('tb-open')?.addEventListener('click', () => openBuilder(s));
  };
  draw();
  const { status, data } = await api(`/api/v1/exams?subject=${encodeURIComponent(s.code)}`);
  if (status !== 200) return;
  sittings.set(s.code, data.sittings);
  if (shown === s.code) draw();
}

function openBuilder(/** @type {any} */ s) {
  const f = /** @type {HTMLFormElement} */ ($('test-form'));
  const chapters = s.chapters.filter((/** @type {any} */ c) => c.open && c.topics.length);
  const all = chapters.flatMap((/** @type {any} */ c) => c.topics);
  const chosen = new Set([...(pick.topics.get(s.code) ?? [])].filter((id) => all.some((/** @type {any} */ t) => t.id === id)));
  const weak = all.filter((/** @type {any} */ t) => t.mastery != null && t.mastery < 70).sort((/** @type {any} */ a, /** @type {any} */ b) => a.mastery - b.mastery).slice(0, 4);
  const fresh = all.filter((/** @type {any} */ t) => !t.attempted);
  const radio = (/** @type {string} */ name, /** @type {any} */ v, /** @type {string} */ l, /** @type {any} */ on) => `<label class="chip"><input type="radio" name="${name}" value="${v}" ${v === on ? 'checked' : ''}><span>${l}</span></label>`;
  const level = (/** @type {any} */ t) => (t.mastery == null ? 'New' : `${t.mastery}%`);
  f.innerHTML = `<div class="cover-top"><div><h2 id="test-h">Make a practice test</h2><p class="muted small">Your teacher can see how you went. Questions from homework you still have to do are left out.</p></div><button type="button" class="x" id="tb-x" aria-label="Close">×</button></div>
    <div class="tb-scroll">
      <div class="tb-quick"><b>Topics</b><span class="row-gap">${weak.length ? '<button type="button" class="linklike" data-quick="weak">My weakest</button>' : ''}${fresh.length ? '<button type="button" class="linklike" data-quick="new">Not tried yet</button>' : ''}<button type="button" class="linklike" data-quick="all">All</button><button type="button" class="linklike" data-quick="none">Clear</button></span></div>
      ${chapters
        .map((/** @type {any} */ c) => `<fieldset class="tb-area" data-area><legend><label class="tb-all"><input type="checkbox" data-all> ${esc(c.title)}</label></legend><div class="chips">${c.topics.map((/** @type {any} */ t) => `<label class="chip"><input type="checkbox" name="topics" value="${esc(t.id)}" data-n="${t.questions}" ${chosen.has(t.id) ? 'checked' : ''}><span>${esc(t.title)} <small class="${t.mastery == null ? '' : t.mastery < 50 ? 'lo' : t.mastery >= 75 ? 'hi' : ''}">${level(t)}</small></span></label>`).join('')}</div></fieldset>`)
        .join('')}
      <div class="tb-opts">
        <fieldset><legend>How many questions</legend><div class="chips">${COUNTS.map((n) => radio('count', n, String(n), pick.count)).join('')}</div></fieldset>
        <fieldset><legend>Kind</legend><div class="chips">${[['any', 'Both'], ['mc', 'Multiple choice'], ['written', 'Written']].map(([v, l]) => radio('format', v, l, pick.format)).join('')}</div></fieldset>
        <fieldset><legend>Difficulty</legend><div class="chips">${[['any', 'Mixed'], ['easy', 'Easier'], ['medium', 'Medium'], ['hard', 'Harder']].map(([v, l]) => radio('level', v, l, pick.level)).join('')}</div></fieldset>
        <div class="tb-sw"><label class="switch"><input type="checkbox" name="fresh" ${pick.fresh ? 'checked' : ''}><i></i><span>Questions I haven't seen first</span></label>
        <label class="switch"><input type="checkbox" name="timed" ${pick.timed ? 'checked' : ''}><i></i><span>Time it at exam pace</span></label></div>
      </div>
    </div>
    <p class="form-message" id="tb-err" role="alert"></p>
    <div class="cover-foot"><span class="muted small" id="tb-sum" aria-live="polite"></span><span class="grow"></span><button class="btn" id="tb-start">Start test</button></div>`;
  const boxes = () => /** @type {HTMLInputElement[]} */ (/** @type {unknown} */ (Array.from(f.querySelectorAll('[name="topics"]'))));
  const sync = () => {
    const on = boxes().filter((b) => b.checked);
    f.querySelectorAll('[data-area]').forEach((a) => {
      const bs = /** @type {HTMLInputElement[]} */ (/** @type {unknown} */ (Array.from(a.querySelectorAll('[name="topics"]'))));
      const n = bs.filter((b) => b.checked).length;
      const m = /** @type {HTMLInputElement} */ (a.querySelector('[data-all]'));
      m.checked = n === bs.length;
      m.indeterminate = n > 0 && n < bs.length;
    });
    const d = new FormData(f);
    Object.assign(pick, { count: Number(d.get('count')), format: String(d.get('format')), level: String(d.get('level')), fresh: d.has('fresh'), timed: d.has('timed') });
    pick.topics.set(s.code, new Set(on.map((b) => b.value)));
    const have = on.reduce((n, b) => n + Number(b.dataset.n), 0);
    $('tb-sum').textContent = on.length ? `${plural(on.length, 'topic')}, up to ${plural(have, 'question')}${have < pick.count ? ', so a shorter test' : ''}` : 'Pick at least one topic';
    $('tb-start').disabled = !on.length;
    $('tb-err').textContent = '';
  };
  f.onchange = (e) => {
    const t = /** @type {HTMLInputElement} */ (e.target);
    if (t.matches('[data-all]')) t.closest('[data-area]')?.querySelectorAll('[name="topics"]').forEach((b) => (/** @type {HTMLInputElement} */ (b).checked = t.checked));
    sync();
  };
  f.querySelectorAll('[data-quick]').forEach((b) =>
    b.addEventListener('click', () => {
      const k = /** @type {HTMLElement} */ (b).dataset.quick;
      const ids = new Set((k === 'all' ? all : k === 'weak' ? weak : k === 'new' ? fresh : []).map((/** @type {any} */ t) => t.id));
      boxes().forEach((x) => (x.checked = ids.has(x.value)));
      sync();
    }),
  );
  const dlg = /** @type {HTMLDialogElement} */ ($('test-dialog'));
  $('tb-x').addEventListener('click', () => dlg.close());
  f.onsubmit = async (e) => {
    e.preventDefault();
    sync();
    $('tb-start').disabled = true;
    const custom = { topics: [...(pick.topics.get(s.code) ?? [])], count: pick.count, format: pick.format, level: pick.level, fresh: pick.fresh };
    const { status, data } = await api('/api/v1/exams', { method: 'POST', body: JSON.stringify({ subject: s.code, custom, timed: pick.timed, reading: false, extra: getPrefs().exam.extra }) });
    if (status === 200) return void (location.href = runUrl(data.id));
    $('tb-start').disabled = false;
    $('tb-err').textContent = data?.error === 'no_questions' ? 'No questions fit those choices. Try more topics, or change the kind or difficulty.' : 'It did not start. Check your connection and try again.';
  };
  sync();
  dlg.showModal();
}
