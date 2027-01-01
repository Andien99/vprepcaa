// Non-stop practice: the student picks topics and questions keep coming until they stop. This
// file has the dashboard card and the topic picker, which also opens on the practice screen
// (/practice/?mode=nonstop) to change topics partway. Teachers see each go (teacher-tests.js).
import { DEMO_STUDENT, demoApi } from './demo-student.js';
import { demoTopics } from './demo-exams.js';
import { $, esc, plural, fmtDay, dayKey, fetchApi } from './util.js';
import { plusUrl } from './plus-gate.js';

/** @typedef {{ topics: string[], format: string, level: string }} Pick topics: [] means all of them */

const api = DEMO_STUDENT ? demoApi : fetchApi;
const KEY = 'vprepcaa.nonstop';
/** @returns {Record<string, Pick>} */
function readPicks() {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {};
  } catch {
    return {};
  }
}
/** What was picked last in a subject, on this device. */
export const lastPick = (/** @type {string} */ code) => readPicks()[code] ?? null;
export function savePick(/** @type {string} */ code, /** @type {Pick} */ pick) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...readPicks(), [code]: pick }));
  } catch {
    /* private window: it just isn't remembered */
  }
}
/** The query both the page address and the API take. */
export const pickQuery = (/** @type {string} */ code, /** @type {Pick} */ p) => new URLSearchParams({ mode: 'nonstop', subject: code, ...(p.topics.length ? { topics: p.topics.join(',') } : {}), ...(p.format !== 'any' ? { format: p.format } : {}), ...(p.level !== 'any' ? { level: p.level } : {}) });

const openChapters = (/** @type {any} */ s) => (DEMO_STUDENT ? demoTopics(s) : s).chapters.filter((/** @type {any} */ c) => c.open && c.topics.length);
/** "The normal distribution and 2 more" */
export function topicLabel(/** @type {any} */ s, /** @type {string[]} */ ids) {
  const names = openChapters(s).flatMap((/** @type {any} */ c) => c.topics).filter((/** @type {any} */ t) => ids.includes(t.id)).map((/** @type {any} */ t) => t.title);
  if (!names.length) return 'All topics';
  return names.length > 2 ? `${names[0]} and ${names.length - 1} more` : names.join(' and ');
}

// ---- The dashboard card --------------------------------------------------------------------

/** @type {Map<string, any[]>} */ const runs = new Map();
let shown = '';

/** @param {any} s the dashboard's subject, with its chapters and topics @param {boolean} locked needs Plus */
export async function renderNonstopCard(s, locked = false) {
  shown = s?.code ?? '';
  $('nonstop-card').hidden = !s;
  if (!s) return;
  const open = openChapters(s).length > 0;
  const start = (/** @type {Pick} */ pick) => {
    savePick(s.code, pick);
    location.href = `/practice/?${pickQuery(s.code, pick)}${DEMO_STUDENT ? '&demo=student' : ''}`;
  };
  const choose = () =>
    openPicker(s, lastPick(s.code), {
      title: 'Non-stop practice',
      go: 'Start',
      onGo: async (pick) => {
        const { status, data } = await api(`/api/v1/practice/session?${pickQuery(s.code, pick)}`);
        if (status !== 200) return 'It did not start. Check your connection and try again.';
        if (!data.items.length) return NONE;
        start(pick);
        return null;
      },
    });
  const draw = () => {
    const last = lastPick(s.code);
    const past = (runs.get(s.code) ?? []).slice(0, 2);
    $('nonstop-body').innerHTML = `<div class="ns-go"><p>${locked ? 'Pick topics and questions keep coming until you stop. Part of vprepcaa Plus.' : !open ? 'This opens once your teacher opens an area of study.' : last ? `<b>${esc(topicLabel(s, last.topics))}</b><small>What you picked last time</small>` : 'Pick topics and questions keep coming until you stop.'}</p>
      ${locked ? `<a class="btn btn-small" href="${plusUrl()}">See Plus</a>` : last && open ? '<span class="row-gap"><button type="button" class="linklike" id="ns-choose">Change topics</button><button type="button" class="btn btn-small" id="ns-again">Keep going</button></span>' : `<button type="button" class="btn btn-small" id="ns-choose" ${open ? '' : 'disabled'}>Choose topics</button>`}</div>
      ${past.length ? `<ul class="ns-past">${past.map((x) => `<li><span>${esc(x.title)}</span><small>${plural(x.questions, 'question')}, ${fmtDay(dayKey(x.startedAt), { day: 'numeric', month: 'short' })}</small><b>${x.pct}%</b></li>`).join('')}</ul>` : ''}`;
    $('ns-choose')?.addEventListener('click', choose);
    $('ns-again')?.addEventListener('click', () => start(last));
  };
  draw();
  const { status, data } = await api(`/api/v1/practice/runs?subject=${encodeURIComponent(s.code)}`);
  if (status !== 200) return;
  runs.set(s.code, data.runs);
  if (shown === s.code) draw();
}

// ---- The topic picker ----------------------------------------------------------------------

export const NONE = 'No questions fit those choices. Try more topics, or change the kind or difficulty.';

/**
 * @param {any} s the subject
 * @param {Pick | null} from what's picked now
 * @param {{ title: string, go: string, onGo: (p: Pick) => Promise<string | null> }} o onGo gives back what went wrong, or null
 */
export function openPicker(s, from, o) {
  let dlg = /** @type {HTMLDialogElement | null} */ ($('nonstop-dialog'));
  if (!dlg) {
    dlg = document.createElement('dialog');
    dlg.id = 'nonstop-dialog';
    dlg.className = 'sheet-dialog ns-dialog';
    dlg.setAttribute('aria-labelledby', 'ns-h');
    dlg.innerHTML = '<form id="ns-form" class="cover-card" novalidate></form>';
    document.body.append(dlg);
  }
  const box = dlg;
  const f = /** @type {HTMLFormElement} */ ($('ns-form'));
  const chapters = openChapters(s);
  const all = chapters.flatMap((/** @type {any} */ c) => c.topics);
  const chosen = new Set(from?.topics ?? []);
  const weak = all.filter((/** @type {any} */ t) => t.mastery != null && t.mastery < 70).sort((/** @type {any} */ a, /** @type {any} */ b) => a.mastery - b.mastery).slice(0, 4);
  const fresh = all.filter((/** @type {any} */ t) => !t.attempted);
  const radio = (/** @type {string} */ name, /** @type {string} */ v, /** @type {string} */ l, /** @type {string} */ on) => `<label class="chip"><input type="radio" name="${name}" value="${v}" ${v === on ? 'checked' : ''}><span>${l}</span></label>`;
  const level = (/** @type {any} */ t) => (t.mastery == null ? 'New' : `${t.mastery}%`);
  f.innerHTML = `<div class="cover-top"><div><h2 id="ns-h">${o.title}</h2><p class="muted small">Questions keep coming until you stop. Your teacher can see how you go.</p></div><button type="button" class="x" id="ns-x" aria-label="Close">×</button></div>
    <div class="ns-scroll">
      <div class="ns-quick"><b>Topics</b><span class="row-gap">${weak.length ? '<button type="button" class="linklike" data-quick="weak">My weakest</button>' : ''}${fresh.length && fresh.length < all.length ? '<button type="button" class="linklike" data-quick="new">Not tried yet</button>' : ''}<button type="button" class="linklike" data-quick="none">Clear</button></span></div>
      ${chapters
        .map((/** @type {any} */ c) => `<fieldset class="ns-area" data-area><legend><label class="ns-all"><input type="checkbox" data-all> ${esc(c.title)}</label></legend><div class="chips">${c.topics.map((/** @type {any} */ t) => `<label class="chip"><input type="checkbox" name="topics" value="${esc(t.id)}" data-n="${t.questions}" ${chosen.has(t.id) ? 'checked' : ''}><span>${esc(t.title)} <small class="${t.mastery == null ? '' : t.mastery < 50 ? 'lo' : t.mastery >= 75 ? 'hi' : ''}">${level(t)}</small></span></label>`).join('')}</div></fieldset>`)
        .join('')}
      <div class="ns-opts">
        <fieldset><legend>Kind</legend><div class="chips">${[['any', 'Both'], ['mc', 'Multiple choice'], ['written', 'Written']].map(([v, l]) => radio('format', v, l, from?.format ?? 'any')).join('')}</div></fieldset>
        <fieldset><legend>Difficulty</legend><div class="chips">${[['any', 'Mixed'], ['easy', 'Easier'], ['medium', 'Medium'], ['hard', 'Harder']].map(([v, l]) => radio('level', v, l, from?.level ?? 'any')).join('')}</div></fieldset>
      </div>
    </div>
    <p class="form-message" id="ns-err" role="alert"></p>
    <div class="cover-foot"><span class="muted small" id="ns-sum" aria-live="polite"></span><span class="grow"></span><button class="btn" id="ns-start">${o.go}</button></div>`;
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
    $('ns-sum').textContent = on.length ? plural(on.length, 'topic') : 'Nothing picked, so all topics';
    $('ns-err').textContent = '';
  };
  f.onchange = (e) => {
    const t = /** @type {HTMLInputElement} */ (e.target);
    if (t.matches('[data-all]')) t.closest('[data-area]')?.querySelectorAll('[name="topics"]').forEach((b) => (/** @type {HTMLInputElement} */ (b).checked = t.checked));
    sync();
  };
  f.querySelectorAll('[data-quick]').forEach((b) =>
    b.addEventListener('click', () => {
      const k = /** @type {HTMLElement} */ (b).dataset.quick;
      const ids = new Set((k === 'weak' ? weak : k === 'new' ? fresh : []).map((/** @type {any} */ t) => t.id));
      boxes().forEach((x) => (x.checked = ids.has(x.value)));
      sync();
    }),
  );
  $('ns-x').addEventListener('click', () => box.close());
  f.onsubmit = async (e) => {
    e.preventDefault();
    const d = new FormData(f);
    const on = boxes().filter((b) => b.checked).map((b) => b.value);
    $('ns-start').disabled = true;
    const wrong = await o.onGo({ topics: on.length === all.length ? [] : on, format: String(d.get('format')), level: String(d.get('level')) });
    $('ns-start').disabled = false;
    if (wrong) $('ns-err').textContent = wrong;
    else box.close();
  };
  sync();
  box.showModal();
}
