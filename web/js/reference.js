// /reference/: a student's bound reference. Questions arrive with one tap from the practice
// screen, filed under their study design area; here the student lays them out and prints.
//   Left:  questions by section (move up or down, edit, remove with undo)
//   Right: print preview at real page size: full page, two columns, cards or summary; A4 or
//          A5; flow sections on or start each on a new page; contents page; section tabs;
//          a size for all questions, and each question resizes from its corners.
//          Hover a solution, note or working to remove it from that question.
// Pages are filled by measuring the real content (images loaded, maths typeset), so nothing
// is cut off; a card shrinks to fit and anything too big for a page says so.
import { initHeader } from './header.js';
import { renderMarkdown, typeset } from './md.js';

const $ = (/** @type {string} */ id) => /** @type {any} */ (document.getElementById(id));
const esc = (/** @type {unknown} */ s) => String(s ?? '').replace(/[&<>"']/g, (c) => /** @type {Record<string, string>} */ ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const params = new URLSearchParams(location.search);
const COLOUR = /** @type {Record<string, string>} */ ({ default: '#9b9a97', gray: '#787774', brown: '#64473a', orange: '#d9730d', yellow: '#cb912f', green: '#0f7b6c', blue: '#0b6e99', purple: '#6940a5', pink: '#ad1a72', red: '#e03e3e' });
const OTHER = { id: '', name: 'Other questions', colour: 'gray' };
const LAYOUTS = [['full', 'Full page'], ['two', 'Two columns'], ['cards', 'Cards'], ['summary', 'Summary']];
const SHOW = [['question', 'Questions'], ['solution', 'Solutions'], ['working', 'My working'], ['note', 'Notes']];
const LABEL = /** @type {Record<string, string>} */ ({ solution: 'solution', note: 'note', working: 'working' });
const IC = {
  up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m6 15 6-6 6 6"/></svg>',
  down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>',
  edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>',
  del: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 7h14M10 11v6M14 11v6M7 7l1 13h8l1-13M9 7V4h6v3"/></svg>',
  x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M7 7l10 10M17 7 7 17"/></svg>',
  reset: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12a8 8 0 1 0 2.5-5.8"/><path d="M4 4v4h4"/></svg>',
};

/** @type {any} */ let D = null; // GET /api/v1/reference
/** @type {Map<string, any>} */ const solutions = new Map(); // question id -> solution bundle
/** Items removed but not yet deleted on the server (undo window). */
/** @type {Map<string, { item: any, at: number, timer: any }>} */ const pendingRemove = new Map();
let flashId = params.get('item');

function toast(/** @type {string} */ text, ok = true, /** @type {[string, () => void] | null} */ action = null) {
  const b = $('banner');
  b.textContent = text;
  b.classList.toggle('banner-error', !ok);
  if (action) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'linkbtn';
    btn.style.marginLeft = '10px';
    btn.textContent = action[0];
    btn.addEventListener('click', () => {
      b.hidden = true;
      action[1]();
    });
    b.append(btn);
  }
  b.hidden = false;
  clearTimeout(/** @type {any} */ (toast).t);
  /** @type {any} */ (toast).t = setTimeout(() => (b.hidden = true), action ? 6000 : 4000);
}

async function api(/** @type {string} */ path, /** @type {RequestInit} */ init = {}) {
  const res = await fetch(path, { credentials: 'same-origin', ...init, headers: { ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(init.headers ?? {}) } });
  if (res.status === 401) {
    location.replace(`/?next=${encodeURIComponent(location.pathname + location.search)}`);
    throw new Error('signed_out');
  }
  return { status: res.status, data: await res.json().catch(() => ({})) };
}
const saveFailed = () => toast('Could not save that change. Check your connection.', false);

// ---- Data helpers ---------------------------------------------------------------------------

const areas = () => [...D.areas, OTHER];
const areaOf = (/** @type {any} */ it) => areas().find((a) => a.id === (it.areaId ?? '')) ?? OTHER;
const colourOf = (/** @type {any} */ a) => COLOUR[a.colour] ?? COLOUR.gray;
const visible = () => D.items.filter((/** @type {any} */ it) => !pendingRemove.has(it.id));
/** Items grouped by section, in study design order, each in the student's order. */
const groups = () =>
  areas()
    .map((a) => /** @type {[any, any[]]} */ ([a, visible().filter((/** @type {any} */ it) => (it.areaId ?? '') === a.id)]))
    .filter(([, its]) => its.length);
const on = (/** @type {any} */ it, /** @type {string} */ k) => D.settings.show[k] && it.show[k];
const sc = (/** @type {any} */ it) => (it.scale >= 0.6 && it.scale <= 1.6 ? it.scale : 1);
const pct = (/** @type {number} */ v) => `${Math.round(v * 100)}%`;
const examNote = (/** @type {any} */ it) => (it.examAllowed ? '' : ` · <b>not allowed in ${esc(it.exam === 'E1' ? 'Exam 1' : it.exam)}</b>`);

async function patchItem(/** @type {any} */ it, /** @type {any} */ body) {
  const { status, data } = await api(`/api/v1/reference/items/${encodeURIComponent(it.id)}`, { method: 'PATCH', body: JSON.stringify(body) });
  if (status !== 200) {
    saveFailed();
    return null;
  }
  Object.assign(it, data.item);
  return data.item;
}

let settingsTimer = 0;
function saveSettings() {
  clearTimeout(settingsTimer);
  settingsTimer = setTimeout(async () => {
    const s = D.settings;
    const { status } = await api(`/api/v1/reference/settings?subject=${encodeURIComponent(D.subject.code)}`, { method: 'PUT', body: JSON.stringify(s) });
    if (status !== 200) saveFailed();
  }, 400);
}

// ---- Left: the list ----------------------------------------------------------------------------

function renderHead() {
  $('subjects').innerHTML = D.subjects
    .map((/** @type {any} */ s) => `<a role="tab" href="/reference/?subject=${encodeURIComponent(s.code)}" aria-selected="${s.code === D.subject.code}">${esc(s.name.replace(/ Units 3&4$/, ''))} · ${s.code === D.subject.code ? visible().length : s.count}</a>`)
    .join('');
  $('rule').textContent = `${D.rule} Bound references must be A4 or smaller, with pages firmly attached and no fold-outs.`;
}

function renderList() {
  const gs = groups();
  $('items').innerHTML = gs.length
    ? gs
        .map(
          ([a, its]) => `<div class="rf-sec"><i style="background:${colourOf(a)}"></i>${esc(a.name)}<span>${its.length}</span></div>` +
            its
              .map((/** @type {any} */ it, /** @type {number} */ k) => {
                const missing = ['solution', 'note', 'working'].filter((x) => !it.show[x] && (x !== 'working' || it.working) && (x !== 'note' || it.note) && (x !== 'solution' || it.solution !== 'none'));
                return `<div class="rf-item ${it.id === flashId ? 'flash' : ''}" data-id="${esc(it.id)}"><div class="t">${esc(it.title)}</div>
                  <div class="acts"><button type="button" data-mv="up" aria-label="Move up" ${k ? '' : 'disabled'}>${IC.up}</button><button type="button" data-mv="down" aria-label="Move down" ${k < its.length - 1 ? '' : 'disabled'}>${IC.down}</button><button type="button" data-ed aria-label="Edit">${IC.edit}</button><button type="button" data-rm aria-label="Remove">${IC.del}</button></div>
                  <div class="m">${esc(it.ref)} · ${it.marks} mark${it.marks === 1 ? '' : 's'}${it.working && it.show.working ? ' · with working' : ''}${missing.map((x) => ` · no ${LABEL[x]}`).join('')}${sc(it) !== 1 ? ` · ${pct(sc(it))} size` : ''}${examNote(it)}</div></div>`;
              })
              .join(''),
        )
        .join('')
    : `<div class="empty rf-empty">Nothing here yet. On any question in practice, tap <b>Add to bound reference</b> and it files itself here under its study design area.</div>`;
  const f = /** @type {HTMLElement | null} */ ($('items').querySelector('.flash'));
  if (f) f.scrollIntoView({ block: 'nearest' });
}

$('items').addEventListener('click', async (/** @type {MouseEvent} */ e) => {
  const b = /** @type {HTMLButtonElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('button'));
  const row = /** @type {HTMLElement | null} */ (b?.closest('[data-id]'));
  if (!b || !row) return;
  const it = D.items.find((/** @type {any} */ x) => x.id === row.dataset.id);
  if (!it) return;
  if (b.dataset.mv) {
    b.disabled = true;
    const { status } = await api(`/api/v1/reference/items/${encodeURIComponent(it.id)}`, { method: 'PATCH', body: JSON.stringify({ move: b.dataset.mv }) });
    if (status !== 200) return saveFailed();
    await reload();
  } else if (b.hasAttribute('data-ed')) openEdit(it);
  else if (b.hasAttribute('data-rm')) removeItem(it);
});

/** Removes a question, with a few seconds to undo before the server deletes it. */
function removeItem(/** @type {any} */ it) {
  const timer = setTimeout(async () => {
    pendingRemove.delete(it.id);
    const { status } = await api(`/api/v1/reference/items/${encodeURIComponent(it.id)}`, { method: 'DELETE' });
    if (status !== 200) return saveFailed();
    D.items = D.items.filter((/** @type {any} */ x) => x.id !== it.id);
  }, 6000);
  pendingRemove.set(it.id, { item: it, at: Date.now(), timer });
  renderAll();
  toast(`Removed “${it.title}”.`, true, [
    'Undo',
    () => {
      clearTimeout(pendingRemove.get(it.id)?.timer);
      pendingRemove.delete(it.id);
      renderAll();
    },
  ]);
}
// Leaving the page inside the undo window still removes it.
addEventListener('pagehide', () => {
  for (const [id, p] of pendingRemove) {
    clearTimeout(p.timer);
    fetch(`/api/v1/reference/items/${encodeURIComponent(id)}`, { method: 'DELETE', credentials: 'same-origin', keepalive: true });
  }
});

// ---- Edit dialog ---------------------------------------------------------------------------------

/** @type {any} */ let editing = null;
function openEdit(/** @type {any} */ it) {
  editing = { it, show: { ...it.show } };
  $('edit-title').value = it.customTitle ?? '';
  $('edit-title').placeholder = it.ref;
  const own = it.areaIsAuto ? areaOf(it) : null;
  $('edit-area').innerHTML =
    `<option value="">Automatic${own ? `: ${esc(own.name)}` : ''}</option>` + D.areas.map((/** @type {any} */ a) => `<option value="${esc(a.id)}" ${!it.areaIsAuto && a.id === it.areaId ? 'selected' : ''}>${esc(a.name)}</option>`).join('');
  $('edit-note').value = it.note ?? '';
  renderEditShow();
  const warn = [];
  if (!it.examAllowed) warn.push(`${D.rule} This one is ${it.exam === 'E1' ? 'Exam 1' : esc(it.exam)} style, so it's for revision rather than the exam room.`);
  if (it.solution === 'locked') warn.push('The solution prints once you have answered this question.');
  if (it.solution === 'hidden') warn.push('The solution prints once your homework with this question allows it.');
  $('edit-warn').hidden = !warn.length;
  $('edit-warn').textContent = warn.join(' ');
  $('edit').showModal();
}
function renderEditShow() {
  const it = editing.it;
  $('edit-show').innerHTML = SHOW.map(([k, l]) => {
    const none = (k === 'working' && !it.working) || (k === 'solution' && it.solution === 'none');
    return `<button type="button" class="rf-chip" data-k="${k}" aria-pressed="${editing.show[k] && !none}" ${none ? `disabled title="${k === 'working' ? 'Nothing written in the working space yet' : 'No worked solution for this question yet'}"` : ''}><i>✓</i>${k === 'note' ? 'My note' : k === 'working' ? 'My working' : k === 'question' ? 'Question' : 'Worked solution'}</button>`;
  }).join('');
}
$('edit-show').addEventListener('click', (/** @type {MouseEvent} */ e) => {
  const b = /** @type {HTMLButtonElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('[data-k]'));
  if (!b || b.disabled) return;
  const k = /** @type {string} */ (b.dataset.k);
  editing.show[k] = !editing.show[k];
  b.setAttribute('aria-pressed', String(editing.show[k]));
});
$('edit-cancel').addEventListener('click', () => $('edit').close());
$('edit-remove').addEventListener('click', () => {
  $('edit').close();
  removeItem(editing.it);
});
$('edit-form').addEventListener('submit', async (/** @type {SubmitEvent} */ e) => {
  e.preventDefault();
  const it = editing.it;
  $('edit-save').disabled = true;
  const r = await patchItem(it, { title: $('edit-title').value, areaId: $('edit-area').value || null, note: $('edit-note').value, show: editing.show });
  $('edit-save').disabled = false;
  if (!r) return;
  $('edit').close();
  flashId = it.id;
  renderAll();
});

// ---- Left: print settings ----------------------------------------------------------------------

function renderControls() {
  const s = D.settings;
  const chip = (/** @type {string} */ k, /** @type {string} */ l, /** @type {boolean} */ pressed, /** @type {string} */ attr = '') => `<button type="button" class="rf-chip" ${attr} aria-pressed="${pressed}"><i>✓</i>${l}</button>`;
  $('controls').innerHTML = `
    <div class="rf-grp"><span class="lab">Layout</span><div class="rf-seg">${LAYOUTS.map(([k, l]) => `<button type="button" data-layout="${k}" aria-pressed="${s.layout === k}">${l}</button>`).join('')}</div></div>
    <div class="rf-grp"><span class="lab">Paper</span><div class="rf-seg">${['A4', 'A5'].map((k) => `<button type="button" data-paper="${k}" aria-pressed="${s.paper === k}">${k}</button>`).join('')}</div></div>
    <div class="rf-grp"><span class="lab">Include</span><div class="rf-chips">${SHOW.map(([k, l]) => chip(k, l, s.show[k], `data-show="${k}"`)).join('')}</div></div>
    <div class="rf-grp"><span class="lab">Pages</span><div class="rf-chips">
      ${chip('flow', 'Flow questions', s.flow && s.layout !== 'full', `data-opt="flow" ${s.layout === 'full' ? 'disabled title="Full page keeps one question per page, with room for notes"' : 'title="Run sections on without starting a new page"'}`)}
      ${chip('contents', 'Contents page', s.contents, 'data-opt="contents"')}${chip('tabs', 'Section tabs', s.tabs, 'data-opt="tabs"')}</div></div>
    <div class="rf-grp"><label class="lab" for="gsize">All questions</label><div class="rf-size"><input type="range" id="gsize" min="60" max="140" step="5" value="${Math.round(s.size * 100)}"><output id="gout">${pct(s.size)}</output>${s.size !== 1 ? '<button type="button" data-greset title="Back to 100%">Reset</button>' : ''}</div></div>`;
}

$('controls').addEventListener('click', (/** @type {MouseEvent} */ e) => {
  const b = /** @type {HTMLButtonElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('button'));
  if (!b || b.disabled) return;
  const s = D.settings;
  if (b.dataset.layout) s.layout = b.dataset.layout;
  else if (b.dataset.paper) s.paper = b.dataset.paper;
  else if (b.dataset.show) s.show[b.dataset.show] = !s.show[b.dataset.show];
  else if (b.dataset.opt) s[b.dataset.opt] = !s[b.dataset.opt];
  else if (b.hasAttribute('data-greset')) s.size = 1;
  else return;
  saveSettings();
  renderControls();
  renderPages();
});
$('controls').addEventListener('input', (/** @type {Event} */ e) => {
  const t = /** @type {HTMLInputElement} */ (e.target);
  if (t.id !== 'gsize') return;
  $('gout').textContent = `${t.value}%`;
  $('pages').style.setProperty('--g', String(Number(t.value) / 100));
});
$('controls').addEventListener('change', (/** @type {Event} */ e) => {
  const t = /** @type {HTMLInputElement} */ (e.target);
  if (t.id !== 'gsize') return;
  D.settings.size = Number(t.value) / 100;
  saveSettings();
  renderControls();
  renderPages();
  $('gsize')?.focus();
});

// ---- Right: the pages ------------------------------------------------------------------------------

const xb = (/** @type {any} */ it, /** @type {string} */ k) => `<button type="button" class="xb" data-hide="${esc(it.id)}:${k}" aria-label="Remove the ${LABEL[k]} from ${esc(it.title)}" title="Remove the ${LABEL[k]} from this question">${IC.x}</button>`;

/** The worked solution as it prints: MC answer, then the solution split by part when it can be. */
function solutionHTML(/** @type {any} */ it, compact = false) {
  if (it.solution === 'locked') return `<div class="psol lock">${xb(it, 'solution')}The solution prints once you've answered this question.</div>`;
  if (it.solution === 'hidden') return `<div class="psol lock">${xb(it, 'solution')}The solution prints once your homework with this question allows it.</div>`;
  const sol = solutions.get(it.questionId);
  const answer = it.answer ? `<div><b>Answer ${esc(it.answer)}</b></div>` : '';
  if (compact) return `<div class="psol">${xb(it, 'solution')}${answer || `<b>Answer</b>${(sol?.parts?.length ? `<div class="md">${sol.parts.map((/** @type {any} */ p) => `<b>${esc(p.label)}</b> ${renderMarkdown(lastLine(p.solution))}`).join('')}</div>` : '<div class="md">See the worked solution.</div>')}`}</div>`;
  let body = '';
  if (sol?.parts?.length > 1) body = sol.parts.map((/** @type {any} */ p) => `<div class="pp"><b>${esc(p.label)}</b> <span class="mk">${p.marks} mark${p.marks === 1 ? '' : 's'}</span><div class="md">${renderMarkdown(p.solution)}</div></div>`).join('');
  else if (sol?.sec?.length) {
    const main = sol.sec.find((/** @type {any} */ x) => /worked|accepted|answer/i.test(x.t)) ?? sol.sec[0];
    body = `<div class="md">${renderMarkdown(main.md)}</div>`;
  }
  return `<div class="psol">${xb(it, 'solution')}<b>Solution</b>${answer}${body}</div>`;
}
const lastLine = (/** @type {string} */ md) => String(md ?? '').trim().split(/\n{2,}/).pop() ?? '';

function itemHTML(/** @type {any} */ it, compact = false) {
  let h = `<div class="pi"><h5>${esc(it.title)}</h5><p class="psrc">${esc(it.ref)} · ${it.marks} mark${it.marks === 1 ? '' : 's'}${it.examAllowed ? '' : ` · <b>${it.exam === 'E1' ? 'Exam 1' : esc(it.exam)} style</b>`}</p>`;
  if (on(it, 'question') && it.image) h += `<img class="qi" src="${esc(it.image)}" alt="${esc(it.ref)}">`;
  if (on(it, 'solution') && it.solution !== 'none') h += solutionHTML(it, compact);
  if (!compact && on(it, 'working') && it.working) h += `<div class="pwork">${xb(it, 'working')}<img src="${esc(it.working.url)}" width="${Number(it.working.w) || 300}" height="${Number(it.working.h) || 150}" alt="Your working"></div>`;
  if (on(it, 'note') && it.note) h += `<div class="pnote">${xb(it, 'note')}${esc(it.note)}</div>`;
  return `${h}</div>`;
}

function summaryHTML(/** @type {any} */ it) {
  const sol = solutions.get(it.questionId);
  const key = it.solution === 'locked' ? '<i>Solution after you answer it</i>' : it.solution === 'hidden' ? '<i>Solution after your homework</i>' : it.answer ? `Answer ${esc(it.answer)}` : sol?.parts?.length ? sol.parts.map((/** @type {any} */ p) => `<b>${esc(p.label)}</b> ${renderMarkdown(lastLine(p.solution)).replace(/^<p>|<\/p>$/g, '')}`).join(' · ') : 'Worked solution in the other layouts';
  return `<div class="srow"><b>${esc(it.title)}</b>${on(it, 'solution') && it.solution !== 'none' ? `<div class="k md">${xb(it, 'solution')}${key}</div>` : ''}${on(it, 'note') && it.note ? `<div class="n">${xb(it, 'note')}${esc(it.note)}</div>` : ''}</div>`;
}

const rzWrap = (/** @type {any} */ it, /** @type {string} */ inner) =>
  `<div class="rz ${sc(it) !== 1 ? 'sized' : ''}" data-rid="${esc(it.id)}" style="--s:${sc(it)}" tabindex="0" aria-label="${esc(it.title)}, size ${pct(sc(it))}. Plus or minus keys resize.">${inner}
    ${['nw', 'ne', 'sw', 'se'].map((d) => `<i class="rh ${d}" data-dir="${d}"></i>`).join('')}${['t', 'r', 'b', 'l'].map((d) => `<i class="re ${d}" data-dir="${d}"></i>`).join('')}
    <button type="button" class="sz" data-reset="${esc(it.id)}" title="Back to 100%">${pct(sc(it))}${sc(it) !== 1 ? IC.reset : ''}</button></div>`;

function unitHTML(/** @type {any} */ it, /** @type {any} */ area, /** @type {boolean} */ head) {
  const L = D.settings.layout;
  if (L === 'cards') return `<div class="c2" style="--sc:${colourOf(area)}">${rzWrap(it, itemHTML(it, true))}</div>`;
  const heading = head ? `<div class="psec" style="--sc:${colourOf(area)}">${esc(area.name)}</div>` : '';
  const inner = L === 'summary' ? summaryHTML(it) : itemHTML(it);
  return `<div class="u" data-parts="${solutions.get(it.questionId)?.parts?.length > 1 ? 1 : 0}">${heading}${rzWrap(it, inner)}${L === 'full' ? '<div class="lines"><span>Notes</span></div>' : ''}</div>`;
}

const pageHTML = (/** @type {string} */ layout) => {
  const a5 = D.settings.paper === 'A5';
  return `<div class="pg ${layout} ${a5 ? 'a5' : ''}"><div class="ph"><span>${esc(a5 ? D.subject.name.replace(/ Units 3&4$/, '') : `${D.me} · ${D.subject.name.replace(/ Units 3&4$/, '')} bound reference`)}</span><span></span></div><div class="bd"></div><span class="no"></span></div>`;
};

let renderSeq = 0;
/** Lays out every page: renders each question once off-page (images loaded, maths typeset), then fills pages by measuring. */
async function renderPages() {
  const seq = ++renderSeq;
  const host = $('pages');
  host.style.setProperty('--g', String(D.settings.size));
  $('page-size').textContent = `@page { size: ${D.settings.paper}; margin: 0; }`;
  const gs = groups();
  if (!gs.length) {
    host.innerHTML = '<div class="empty" style="background:var(--sheet)">Your pages appear here once you add questions.</div>';
    $('count').textContent = '';
    return;
  }
  const s = D.settings;
  const flow = s.flow && s.layout !== 'full';
  const zoom = document.createElement('div');
  zoom.className = 'rf-zoom';
  // Staging page: same width as the real ones, so measured sizes match.
  const stage = document.createElement('div');
  stage.style.cssText = 'position:absolute;left:-99999px;top:0;visibility:hidden';
  stage.innerHTML = pageHTML(s.layout);
  const sbd = /** @type {HTMLElement} */ (stage.querySelector('.bd'));
  sbd.style.height = 'auto';
  /** @type {{ el: HTMLElement, area: any, it: any }[]} */ const units = [];
  for (const [a, its] of gs)
    its.forEach((/** @type {any} */ it, /** @type {number} */ k) => {
      sbd.insertAdjacentHTML('beforeend', unitHTML(it, a, flow && k === 0 && s.layout !== 'cards'));
      units.push({ el: /** @type {HTMLElement} */ (sbd.lastElementChild), area: a, it });
    });
  zoom.append(stage);
  host.replaceChildren(zoom);
  host.insertAdjacentHTML('beforeend', '<div class="rf-busy">Laying out your pages…</div>');
  fitZoom();
  await Promise.all(Array.from(sbd.querySelectorAll('img')).map((img) => /** @type {HTMLImageElement} */ (img).decode().catch(() => null)));
  await typeset(sbd);
  if (seq !== renderSeq) return;

  /** @type {any[][]} */ const secs = [];
  /** @type {Record<string, number>} */ const first = {};
  const newPage = (/** @type {any} */ a) => {
    zoom.insertAdjacentHTML('beforeend', pageHTML(s.layout));
    secs.push([a]);
    return /** @type {HTMLElement} */ (/** @type {HTMLElement} */ (zoom.lastElementChild).querySelector('.bd'));
  };
  const over = (/** @type {HTMLElement} */ bd) => (s.layout === 'two' ? bd.scrollWidth > bd.clientWidth + 2 : bd.scrollHeight > bd.clientHeight + 2);
  const cardsPer = s.paper === 'A5' ? 2 : 4;
  /** @type {HTMLElement | null} */ let bd = null;
  let n = 0;
  let lastArea = null;
  for (const u of units) {
    const a = u.area;
    if (a !== lastArea && (!flow || !bd)) {
      bd = newPage(a);
      n = 0;
    }
    lastArea = a;
    let cur = /** @type {HTMLElement} */ (bd);
    if (n && (s.layout === 'full' || (s.layout === 'cards' && n >= cardsPer))) {
      cur = bd = newPage(a);
      n = 0;
    }
    cur.append(u.el);
    n++;
    // Multi-part questions may run on into the next column rather than leave a gap.
    if (n > 1 && s.layout === 'two' && u.el.dataset.parts === '1' && over(cur)) {
      u.el.classList.add('long');
      if (over(cur)) u.el.classList.remove('long');
    }
    if (n > 1 && s.layout !== 'cards' && over(cur)) {
      cur = bd = newPage(a);
      cur.append(u.el);
      n = 1;
    }
    if (n === 1 && s.layout !== 'cards' && over(cur)) {
      u.el.classList.add('long');
      if (over(cur)) u.el.querySelector('.rz')?.classList.add('cut');
    }
    const page = secs[secs.length - 1];
    if (!page.includes(a)) page.push(a);
    if (first[a.id] == null) first[a.id] = zoom.children.length - 1; // pages so far (the stage is child 0)
  }
  stage.remove();
  // A card never crops: its contents shrink to fit, and if 60% won't do, it says so.
  zoom.querySelectorAll('.pg.cards .c2').forEach((c) => {
    const c2 = /** @type {HTMLElement} */ (c);
    const r = /** @type {HTMLElement | null} */ (c2.querySelector('.rz'));
    if (!r) return;
    let v = Number(r.style.getPropertyValue('--s')) || 1;
    while (c2.scrollHeight > c2.clientHeight + 1 && v > 0.6) {
      v = Math.round((v - 0.05) * 100) / 100;
      r.style.setProperty('--s', String(v));
    }
    if (c2.scrollHeight > c2.clientHeight + 1) c2.classList.add('cut');
  });
  // Headers and edge tabs name every section on the page.
  Array.from(zoom.children).forEach((p, k) => {
    const ss = secs[k];
    /** @type {HTMLElement} */ (p.querySelector('.ph span:last-child')).textContent = ss.map((a) => a.name).join(' · ');
    if (s.tabs) ss.forEach((a) => p.insertAdjacentHTML('beforeend', `<span class="tab" style="top:${18 + areas().indexOf(a) * 22}mm;background:${colourOf(a)}"></span>`));
  });
  if (s.contents) {
    zoom.insertAdjacentHTML('afterbegin', pageHTML('toc'));
    const t = /** @type {HTMLElement} */ (zoom.firstElementChild);
    /** @type {HTMLElement} */ (t.querySelector('.ph span:last-child')).textContent = 'Contents';
    /** @type {HTMLElement} */ (t.querySelector('.bd')).innerHTML = `<div class="toc"><h1>${esc(D.subject.name.replace(/ Units 3&4$/, ''))} bound reference</h1><div class="who">${esc(D.me)}</div>
      ${gs.map(([a, its]) => `<div class="tr"><i style="background:${colourOf(a)}"></i>${esc(a.name)} <small style="color:#7b8794">(${its.length})</small><span>${first[a.id] + 1}</span></div>`).join('')}
      <div class="chk2">Before exam day: book format, ${esc(s.paper)} is within VCAA's A4-or-smaller rule, pages firmly attached, no fold-outs. ${esc(D.rule)}</div></div>`;
  }
  zoom.querySelectorAll('.pg .no').forEach((el, k) => (el.textContent = String(k + 1)));
  host.querySelector('.rf-busy')?.remove();
  const pages = zoom.children.length;
  $('count').textContent = `${visible().length} question${visible().length === 1 ? '' : 's'} · ${pages} page${pages === 1 ? '' : 's'} · drag a question's corner to resize it`;
}

/** Fits two pages across the preview (one on narrow screens). */
function fitZoom() {
  const host = $('pages');
  const z = /** @type {HTMLElement | null} */ (host.querySelector('.rf-zoom'));
  if (!z) return;
  const mm = 3.7795;
  const pw = (D.settings.paper === 'A5' ? 148 : 210) * mm;
  const avail = host.clientWidth - 36;
  const across = avail > pw * 0.75 ? 2 : 1;
  z.style.setProperty('--z', String(Math.min(1, Math.max(0.2, (avail - 32 * (across - 1)) / (pw * across)))));
}
const zoomRO = new ResizeObserver(() => fitZoom());
zoomRO.observe($('pages'));

// Remove a block, reset a size
$('pages').addEventListener('click', async (/** @type {MouseEvent} */ e) => {
  const b = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('button'));
  if (!b) return;
  if (b.dataset.hide) {
    const [id, k] = b.dataset.hide.split(':');
    const it = D.items.find((/** @type {any} */ x) => x.id === id);
    if (!it) return;
    it.show[k] = false;
    renderAll();
    if (!(await patchItem(it, { show: { [k]: false } }))) return;
    toast(`Removed the ${LABEL[k]} from “${it.title}”.`, true, [
      'Undo',
      async () => {
        it.show[k] = true;
        renderAll();
        await patchItem(it, { show: { [k]: true } });
      },
    ]);
  } else if (b.dataset.reset) setScale(b.dataset.reset, 1);
});

async function setScale(/** @type {string} */ id, /** @type {number} */ v) {
  const it = D.items.find((/** @type {any} */ x) => x.id === id);
  if (!it) return;
  it.scale = Math.round(Math.min(1.6, Math.max(0.6, v)) * 100) / 100;
  renderAll();
  await patchItem(it, { scale: it.scale });
}

// Resizing a question from its corners and edges
/** @type {any} */ let drag = null;
$('pages').addEventListener('pointerdown', (/** @type {PointerEvent} */ e) => {
  const h = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('.rh, .re'));
  if (!h) return;
  e.preventDefault();
  const box = /** @type {HTMLElement} */ (h.closest('.rz'));
  const r = box.getBoundingClientRect();
  const it = D.items.find((/** @type {any} */ x) => x.id === box.dataset.rid);
  drag = { box, it, dir: h.dataset.dir, x: e.clientX, y: e.clientY, w: r.width, h: r.height, s0: sc(it), s: sc(it) };
  box.classList.add('drag');
  $('pages').classList.add('resizing');
  h.setPointerCapture(e.pointerId);
});
$('pages').addEventListener('pointermove', (/** @type {PointerEvent} */ e) => {
  if (!drag) return;
  const d = drag;
  const dx = e.clientX - d.x;
  const dy = e.clientY - d.y;
  const sx = d.dir.includes('w') || d.dir === 'l' ? -1 : 1;
  const sy = d.dir.includes('n') || d.dir === 't' ? -1 : 1;
  const rw = (d.w + sx * dx) / d.w;
  const rh = (d.h + sy * dy) / d.h;
  const k = d.dir === 'l' || d.dir === 'r' ? rw : d.dir === 't' || d.dir === 'b' ? rh : Math.abs(rw - 1) > Math.abs(rh - 1) ? rw : rh;
  d.s = Math.min(1.6, Math.max(0.6, Math.round(d.s0 * k * 20) / 20));
  d.box.style.setProperty('--s', String(d.s));
  /** @type {HTMLElement} */ (d.box.querySelector('.sz')).textContent = pct(d.s);
});
function endDrag(/** @type {boolean} */ cancel) {
  if (!drag) return;
  const d = drag;
  drag = null;
  $('pages').classList.remove('resizing');
  if (!cancel && d.s !== d.s0) setScale(d.it.id, d.s);
  else {
    d.box.classList.remove('drag');
    d.box.style.setProperty('--s', String(d.s0));
  }
}
$('pages').addEventListener('pointerup', () => endDrag(false));
$('pages').addEventListener('pointercancel', () => endDrag(true));
$('pages').addEventListener('dblclick', (/** @type {MouseEvent} */ e) => {
  const h = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('.rh, .re'));
  const box = /** @type {HTMLElement | null} */ (h?.closest('.rz'));
  if (box?.dataset.rid) setScale(box.dataset.rid, 1);
});
addEventListener(
  'keydown',
  (e) => {
    if (drag && e.key === 'Escape') {
      e.stopImmediatePropagation();
      endDrag(true);
    }
  },
  true,
);
$('pages').addEventListener('keydown', (/** @type {KeyboardEvent} */ e) => {
  const box = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest?.('.rz'));
  if (!box || !['+', '=', '-', '_', '0'].includes(e.key)) return;
  e.preventDefault();
  const it = D.items.find((/** @type {any} */ x) => x.id === box.dataset.rid);
  setScale(box.dataset.rid ?? '', e.key === '0' ? 1 : sc(it) + (['+', '='].includes(e.key) ? 0.05 : -0.05));
});

$('print').addEventListener('click', () => window.print());

// ---- Start ----------------------------------------------------------------------------------------------

function renderAll() {
  renderHead();
  renderList();
  renderPages();
}

async function reload() {
  const { status, data } = await api(`/api/v1/reference?subject=${encodeURIComponent(D?.subject?.code ?? params.get('subject') ?? '')}`);
  if (status !== 200) {
    const msg = /** @type {Record<string, string>} */ ({ students_only: 'Bound references are for student accounts.', not_allowed_for_subject: "This subject's exams don't allow a bound reference." })[data.error] ?? 'Your bound reference could not load.';
    $('items').innerHTML = `<div class="empty rf-empty">${esc(msg)}</div>`;
    $('pages').innerHTML = '';
    $('controls').innerHTML = '';
    return;
  }
  D = { ...data, me: D?.me ?? '' };
  if (!D.subject) {
    $('items').innerHTML = '<div class="empty rf-empty">Join a General Mathematics or Mathematical Methods class to start a bound reference.</div>';
    $('pages').innerHTML = '';
    return;
  }
  // Solutions for questions the student has answered (the API already checked homework holds).
  await Promise.all(
    D.items
      .filter((/** @type {any} */ it) => it.solution === 'ready' && !solutions.has(it.questionId))
      .map(async (/** @type {any} */ it) => {
        const r = await api(`/api/v1/questions/${encodeURIComponent(it.questionId)}/solution`);
        if (r.status === 200) solutions.set(it.questionId, r.data);
      }),
  );
  renderControls();
  renderAll();
}

(async () => {
  const me = await initHeader();
  if (!me) return location.replace(`/?next=${encodeURIComponent(location.pathname + location.search)}`);
  D = { me: [me.profile?.firstName, me.profile?.lastName].filter(Boolean).join(' ') || me.name };
  await reload();
  const editId = params.get('item');
  const it = editId && D?.items?.find((/** @type {any} */ x) => x.id === editId);
  if (it && params.get('edit') !== '0') openEdit(it);
})();
