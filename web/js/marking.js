// /marking/?homework=<id>: teachers mark one homework. Each student's working sits beside the
// solution; marks by part, a comment on any question and feedback on the whole thing. Work
// through it student by student or question by question. Marks are kept as drafts on this
// device until they're returned, then the student sees them straight away.
import { initHeader, renderAccountNav } from './header.js';
import { demoAllowed, demoMe } from './demo-teacher.js';
import { demoMarkingApi } from './demo-marking.js';
import { renderMarkdown, typeset } from './md.js';
import { showWork } from './working.js';
import { $, esc, fmtWhen, plural, toast, fetchApi } from './util.js';

const params = new URLSearchParams(location.search);
const DEMO = params.get('demo') === 'teacher' && demoAllowed();
const api = DEMO ? demoMarkingApi : fetchApi;
const id = params.get('homework') ?? '';
const DASH = DEMO ? '/student/?demo=teacher' : '/student/';

/** @typedef {{ parts: (number | null)[], comment: string }} Draft */
/** @type {any} */ let D = null;
let by = 'student';
let studentId = '';
let questionId = '';
/** Drafts not returned yet: student id -> { q: { question id: Draft }, feedback }. */
/** @type {Record<string, { q: Record<string, Draft>, feedback?: string }>} */ let drafts = {};
/** @type {Map<string, any>} */ const solutions = new Map();
/** @type {Map<string, any>} */ const works = new Map();
const KEY = `vprepcaa.marking.${id}`;
const keep = () => {
  try {
    if (Object.keys(drafts).length) localStorage.setItem(KEY, JSON.stringify(drafts));
    else localStorage.removeItem(KEY);
  } catch {
    /* private mode: kept for this visit */
  }
};

const written = () => D.questions.filter((/** @type {any} */ q) => q.format !== 'multiple_choice');
const handedIn = () => D.students.filter((/** @type {any} */ s) => s.status === 'submitted' || s.status === 'marked');
const partsOf = (/** @type {any} */ q) => (solutions.get(q.id)?.parts?.length ? solutions.get(q.id).parts : [{ label: '', marks: q.marks, solution: '', notes: '' }]);
/** The marks showing for a question: this device's draft, else what's saved. */
function current(/** @type {any} */ s, /** @type {any} */ q) {
  const d = drafts[s.id]?.q[q.id];
  if (d) return d.parts.every((m) => m != null) ? d.parts.reduce((/** @type {number} */ n, m) => n + (m ?? 0), 0) : null;
  return s.answers[q.id]?.marks ?? (q.format === 'multiple_choice' ? 0 : null);
}
const left = (/** @type {any} */ s) => written().filter((/** @type {any} */ q) => current(s, q) == null).length;
const total = (/** @type {any} */ s) => D.questions.reduce((/** @type {number} */ n, /** @type {any} */ q) => n + (current(s, q) ?? 0), 0);
const dirty = (/** @type {any} */ s) => !!drafts[s.id];
/** Every question has a mark, and there's something to send. */
const ready = (/** @type {any} */ s) => !left(s) && (dirty(s) || s.status === 'submitted');

function draftFor(/** @type {any} */ s, /** @type {any} */ q) {
  const d = (drafts[s.id] ??= { q: {} });
  if (!d.q[q.id]) {
    const had = s.answers[q.id];
    const ps = partsOf(q);
    const parts = had?.parts?.length === ps.length ? [...had.parts] : ps.length === 1 && had?.marks != null ? [had.marks] : ps.map(() => null);
    d.q[q.id] = { parts, comment: had?.markedBy === 'teacher' ? (had.comment ?? '') : '' };
  }
  return d.q[q.id];
}

async function solutionOf(/** @type {any} */ q) {
  if (!solutions.has(q.id) && q.hasSolution) {
    const { status, data } = await api(`/api/v1/questions/${encodeURIComponent(q.id)}/solution`);
    solutions.set(q.id, status === 200 ? data : {});
  }
  return solutions.get(q.id);
}
async function workOf(/** @type {any} */ s, /** @type {any} */ q) {
  const k = `${s.id}/${q.id}`;
  if (!s.worked.includes(q.id)) return { strokes: [], typed: '', photos: [] };
  if (!works.has(k)) {
    const { status, data } = await api(`/api/v1/working/homework/${encodeURIComponent(id)}/${encodeURIComponent(q.id)}?student=${encodeURIComponent(s.id)}`);
    if (status !== 200) return null;
    works.set(k, data);
  }
  return works.get(k);
}

// ---- The page ---------------------------------------------------------------------------------

function render() {
  const h = D.homework;
  const hi = handedIn();
  const marked = hi.filter((/** @type {any} */ s) => s.status === 'marked' && !dirty(s)).length;
  const go = hi.filter(ready).length;
  $('marking').innerHTML = `
    <div class="pg-head"><div><a class="mk-back" href="${DASH}">← Dashboard</a><h1>${esc(h.title)}</h1><p class="muted">${esc(h.className)} · ${plural(hi.length, 'hand-in')} · ${marked} marked and returned</p></div>
      <div class="mk-acts"><div class="seg" role="tablist" aria-label="Mark by"><button type="button" role="tab" data-by="student" aria-selected="${by === 'student'}">By student</button><button type="button" role="tab" data-by="question" aria-selected="${by === 'question'}">By question</button></div>
      <button type="button" class="btn btn-secondary btn-small" id="mk-csv">Download marks</button>${go > 1 || by === 'question' ? `<button type="button" class="btn btn-small" id="mk-all" ${go ? '' : 'disabled'}>Return ${go ? plural(go, 'student') : 'marks'}</button>` : ''}</div></div>
    <div class="mk-grid"><nav class="card mk-list" aria-label="${by === 'student' ? 'Students' : 'Questions'}">${by === 'student' ? studentList() : questionList()}</nav><section class="mk-main" id="mk-main"></section></div>`;
  $('marking').querySelectorAll('[data-by]').forEach((/** @type {any} */ b) => b.addEventListener('click', () => ((by = b.dataset.by), render())));
  $('marking').querySelectorAll('[data-pick]').forEach((/** @type {any} */ b) =>
    b.addEventListener('click', () => {
      if (by === 'student') studentId = b.dataset.pick;
      else questionId = b.dataset.pick;
      render();
      $('mk-main').scrollIntoView({ block: 'start' });
    }),
  );
  $('mk-csv').addEventListener('click', csv);
  $('mk-all')?.addEventListener('click', returnAll);
  if (by === 'student') drawStudent();
  else drawQuestion();
}

function studentList() {
  const row = (/** @type {any} */ s) => {
    const open = s.status === 'submitted' || s.status === 'marked';
    const n = open ? left(s) : 0;
    const tag = !open
      ? s.status === 'in_progress' ? 'Started' : 'Not started'
      : dirty(s) ? (n ? `${n} to go` : 'Ready') : s.status === 'marked' ? `${s.score} / ${s.maxScore}` : 'To mark';
    const cls = !open ? '' : dirty(s) ? 'part' : s.status === 'marked' ? 'good' : 'warn';
    return `<button type="button" data-pick="${esc(s.id)}" ${open ? '' : 'disabled'} aria-current="${s.id === studentId}"><span>${esc(s.name)}${s.late ? '<small>Late</small>' : ''}</span><span class="tg ${cls}">${tag}</span></button>`;
  };
  const rank = (/** @type {any} */ s) => (s.status === 'submitted' ? 0 : s.status === 'marked' ? 1 : 2);
  return [...D.students].sort((a, b) => rank(a) - rank(b)).map(row).join('');
}
function questionList() {
  return written()
    .map((/** @type {any} */ q) => {
      const n = handedIn().filter((/** @type {any} */ s) => current(s, q) == null).length;
      return `<button type="button" data-pick="${esc(q.id)}" aria-current="${q.id === questionId}"><span>Q${D.questions.indexOf(q) + 1}<small>${esc(q.ref)} · ${plural(q.marks, 'mark')}</small></span><span class="tg ${n ? 'warn' : 'good'}">${n ? `${n} to mark` : 'Done'}</span></button>`;
    })
    .join('') || '<p class="muted small">Everything here is multiple choice, so it marked itself.</p>';
}

/** One written answer to mark: working, then the marks for each part and a comment. */
function markBox(/** @type {any} */ s, /** @type {any} */ q, /** @type {string} */ title, withSolution = true) {
  const ps = partsOf(q);
  const d = drafts[s.id]?.q[q.id];
  const had = s.answers[q.id];
  const parts = d?.parts ?? (had?.parts?.length === ps.length ? had.parts : ps.length === 1 ? [had?.marks ?? null] : ps.map(() => null));
  const now = current(s, q);
  const self = had?.markedBy === 'self' && !d ? `<p class="mk-self">They gave themselves <b>${had.marks} / ${q.marks}</b>. It stands unless you change it.</p>` : '';
  return `<article class="card mk-q" data-s="${esc(s.id)}" data-q="${esc(q.id)}">
    <header><h3>${title}</h3><b class="mk-got">${now ?? '–'} / ${q.marks}</b></header>
    <div class="mk-work"><div class="skel" style="min-height:80px"></div></div>${self}
    ${ps
      .map(
        (/** @type {any} */ p, /** @type {number} */ i) => `<div class="mk-part">${withSolution && p.solution ? `<div class="md">${p.label ? `<b>${esc(p.label)}</b> ` : ''}${renderMarkdown(p.solution)}</div>` : ''}
        <div class="smark" role="group" aria-label="Marks${p.label ? ` for part ${esc(p.label)}` : ''}"><span>${p.label ? `Part ${esc(p.label)}` : 'Marks'}</span>${Array.from({ length: p.marks + 1 }, (_, m) => `<button type="button" data-i="${i}" data-m="${m}" class="${parts[i] === m ? 'on' : ''}" aria-pressed="${parts[i] === m}">${m}</button>`).join('')}</div></div>`,
      )
      .join('')}
    <textarea data-comment rows="1" maxlength="1000" placeholder="Comment for ${esc(s.name.split(' ')[0])} (optional)" aria-label="Comment for ${esc(s.name)}">${esc(d?.comment ?? (had?.markedBy === 'teacher' ? had.comment : '') ?? '')}</textarea></article>`;
}

function wireBoxes(/** @type {() => void} */ after) {
  $('mk-main').querySelectorAll('.mk-q').forEach((/** @type {any} */ box) => {
    const s = D.students.find((/** @type {any} */ x) => x.id === box.dataset.s);
    const q = D.questions.find((/** @type {any} */ x) => x.id === box.dataset.q);
    workOf(s, q).then((w) => {
      const host = box.querySelector('.mk-work');
      if (!host.isConnected) return;
      if (!w) return void (host.innerHTML = '<p class="muted small">Their working did not load. Refresh to try again.</p>');
      showWork(host, w, (p) => (/^(data|blob):/.test(p) ? p : `/api/v1/working/homework/${encodeURIComponent(id)}/${encodeURIComponent(q.id)}/photos/${encodeURIComponent(p)}?student=${encodeURIComponent(s.id)}`));
    });
    box.querySelectorAll('[data-m]').forEach((/** @type {any} */ b) =>
      b.addEventListener('click', () => {
        const d = draftFor(s, q);
        d.parts[Number(b.dataset.i)] = Number(b.dataset.m);
        keep();
        box.querySelectorAll(`[data-i="${b.dataset.i}"]`).forEach((/** @type {any} */ x) => {
          x.classList.toggle('on', x === b);
          x.setAttribute('aria-pressed', String(x === b));
        });
        box.querySelector('.mk-got').textContent = `${current(s, q) ?? '–'} / ${q.marks}`;
        after();
      }),
    );
    box.querySelector('[data-comment]').addEventListener('input', (/** @type {any} */ e) => {
      draftFor(s, q).comment = e.target.value;
      keep();
      after();
    });
  });
}
/** The list and header counts, without redrawing what's being marked. */
function refreshSide() {
  const nav = /** @type {HTMLElement} */ (document.querySelector('.mk-list'));
  const tmp = document.createElement('div');
  tmp.innerHTML = by === 'student' ? studentList() : questionList();
  Array.from(nav.children).forEach((b, i) => {
    const a = b.querySelector('.tg');
    const z = tmp.children[i]?.querySelector('.tg');
    if (a && z) a.replaceWith(z);
  });
  const all = $('mk-all');
  const n = handedIn().filter(ready).length;
  if (all) {
    all.disabled = !n;
    all.textContent = `Return ${n ? plural(n, 'student') : 'marks'}`;
  }
}

async function drawStudent() {
  const s = D.students.find((/** @type {any} */ x) => x.id === studentId);
  const main = $('mk-main');
  if (!s) return void (main.innerHTML = '<div class="card empty">Nobody has handed this in yet. Their work shows here as it comes in.</div>');
  await Promise.all(written().map(solutionOf));
  if (studentId !== s.id || by !== 'student') return;
  const mc = D.questions.filter((/** @type {any} */ q) => q.format === 'multiple_choice');
  const mcs = mc
    .map((/** @type {any} */ q) => {
      const a = s.answers[q.id];
      const ok = a && a.marks >= q.marks;
      return `<li class="${ok ? 'ok' : 'no'}" title="${esc(q.ref)}"><span>Q${D.questions.indexOf(q) + 1}</span><b>${esc(a?.selected ?? '–')}</b>${ok ? '' : `<small>answer ${esc(q.correctOption ?? '?')}</small>`}</li>`;
    })
    .join('');
  main.innerHTML = `<div class="mk-who"><h2>${esc(s.name)}</h2><span class="muted small">${s.submittedAt ? `Handed in ${esc(fmtWhen(s.submittedAt))}` : ''}${s.late ? ' · late' : ''}</span></div>
    ${mc.length ? `<div class="card mk-mc"><h3>Multiple choice <span class="muted">marked automatically</span></h3><ul>${mcs}</ul></div>` : ''}
    ${written().map((/** @type {any} */ q) => markBox(s, q, `Question ${D.questions.indexOf(q) + 1} <small>${esc(q.ref)}</small>${q.image ? `<button type="button" class="linklike" data-img="${esc(q.image)}">Show the question</button>` : ''}`)).join('')}
    <div class="card mk-end"><label for="mk-fb">Feedback on the whole homework</label><textarea id="mk-fb" rows="3" maxlength="4000" placeholder="What went well, and what to work on next">${esc(drafts[s.id]?.feedback ?? s.feedback)}</textarea>
      <div class="mk-foot"><b id="mk-total"></b><span class="grow"></span><button type="button" class="btn btn-secondary" id="mk-reopen">Give back to redo</button><button type="button" class="btn" id="mk-save"></button></div></div>`;
  const foot = () => {
    const n = left(s);
    $('mk-total').textContent = `${total(s)} / ${D.homework.maxScore}`;
    $('mk-save').textContent = n ? `${plural(n, 'question')} to mark` : s.status === 'marked' ? 'Update marks' : 'Return to student';
    $('mk-save').disabled = !ready(s);
    refreshSide();
  };
  wireBoxes(foot);
  wireImages();
  foot();
  $('mk-fb').addEventListener('input', (/** @type {any} */ e) => {
    (drafts[s.id] ??= { q: {} }).feedback = e.target.value;
    keep();
    foot();
  });
  $('mk-save').addEventListener('click', async () => {
    $('mk-save').disabled = true;
    if (!(await send(s))) return foot();
    const next = handedIn().find((/** @type {any} */ x) => x.status === 'submitted');
    toast(`Returned to ${s.name}.${next ? ` Next up: ${next.name}.` : ' That is everyone marked.'}`);
    if (next) studentId = next.id;
    render();
    scrollTo({ top: 0 });
  });
  $('mk-reopen').addEventListener('click', () => giveBack(s));
  typeset(main);
}

async function drawQuestion() {
  const q = D.questions.find((/** @type {any} */ x) => x.id === questionId);
  const main = $('mk-main');
  if (!q || !handedIn().length) return void (main.innerHTML = `<div class="card empty">${q ? 'Nobody has handed this in yet.' : 'There are no written questions to mark.'}</div>`);
  await solutionOf(q);
  if (questionId !== q.id || by !== 'question') return;
  const ps = partsOf(q);
  main.innerHTML = `<div class="mk-who"><h2>Question ${D.questions.indexOf(q) + 1}</h2><span class="muted small">${esc(q.ref)}${q.topic ? ` · ${esc(q.topic)}` : ''}${q.image ? ` <button type="button" class="linklike" data-img="${esc(q.image)}">Show the question</button>` : ''}</span></div>
    ${ps.some((/** @type {any} */ p) => p.solution) ? `<details class="card mk-sol" open><summary>Solution</summary>${ps.map((/** @type {any} */ p) => `<div class="mk-part"><div class="md">${p.label ? `<b>${esc(p.label)}</b> ` : ''}${renderMarkdown(p.solution)}</div>${p.notes ? `<div class="md mk-notes">${renderMarkdown(p.notes)}</div>` : ''}</div>`).join('')}</details>` : ''}
    ${handedIn().map((/** @type {any} */ s) => markBox(s, q, esc(s.name), false)).join('')}`;
  wireBoxes(refreshSide);
  wireImages();
  typeset(main);
}
function wireImages() {
  $('mk-main').querySelectorAll('[data-img]').forEach((/** @type {any} */ b) =>
    b.addEventListener('click', () => {
      const at = b.closest('.mk-q, .mk-who');
      const open = at.nextElementSibling?.classList.contains('mk-img') ? at.nextElementSibling : null;
      b.textContent = open ? 'Show the question' : 'Hide the question';
      if (open) return open.remove();
      at.insertAdjacentHTML('afterend', `<div class="mk-img"><img src="${esc(b.dataset.img)}" alt="The question"></div>`);
    }),
  );
}

// ---- Returning ----------------------------------------------------------------------------------

async function send(/** @type {any} */ s) {
  const d = drafts[s.id];
  const marks = Object.fromEntries(
    Object.entries(d?.q ?? {})
      .filter(([, v]) => v.parts.every((m) => m != null))
      .map(([q, v]) => [q, { marks: v.parts.reduce((/** @type {number} */ n, m) => n + (m ?? 0), 0), parts: v.parts, comment: v.comment }]),
  );
  const { status, data } = await api(`/api/v1/homework/${encodeURIComponent(id)}/marking/${encodeURIComponent(s.id)}`, { method: 'PUT', body: JSON.stringify({ marks, feedback: d?.feedback ?? s.feedback }) });
  if (status !== 200) {
    toast(data.error === 'not_handed_in' ? `${s.name} no longer has this handed in. Refresh the page.` : `${s.name}'s marks did not save. They are kept on this device, so try again.`, false);
    return false;
  }
  delete drafts[s.id];
  keep();
  D = data;
  return true;
}
async function returnAll() {
  const list = handedIn().filter(ready);
  $('mk-all').disabled = true;
  let n = 0;
  for (const s of list) {
    $('mk-all').textContent = `Returning ${n + 1} of ${list.length}…`;
    if (!(await send(s))) break;
    n++;
  }
  if (n === list.length) toast(`Returned to ${plural(n, 'student')}.`);
  render();
}
/** Asked first: the student's hand-in is undone. */
function giveBack(/** @type {any} */ s) {
  const dlg = document.createElement('dialog');
  dlg.className = 'sheet-dialog';
  dlg.innerHTML = `<form class="dlg-in"><h2>Give this back to ${esc(s.name)}?</h2><p>They can change their answers and hand it in again. Your feedback goes with it, and any marks on it are cleared.</p><label for="gb">What should they redo?</label><textarea id="gb" rows="3" class="wk-typed">${esc($('mk-fb').value)}</textarea><div class="actions-row"><button type="button" class="btn btn-secondary" data-no>Keep it</button><button class="btn">Give it back</button></div></form>`;
  document.body.append(dlg);
  dlg.addEventListener('close', () => dlg.remove());
  /** @type {any} */ (dlg.querySelector('[data-no]')).onclick = () => dlg.close();
  /** @type {any} */ (dlg.querySelector('form')).onsubmit = async (/** @type {SubmitEvent} */ e) => {
    e.preventDefault();
    const { status, data } = await api(`/api/v1/homework/${encodeURIComponent(id)}/marking/${encodeURIComponent(s.id)}/reopen`, { method: 'POST', body: JSON.stringify({ feedback: /** @type {any} */ (dlg.querySelector('textarea')).value }) });
    if (status !== 200) return toast('That did not work. Check your connection and try again.', false);
    dlg.close();
    delete drafts[s.id];
    for (const k of [...works.keys()]) if (k.startsWith(`${s.id}/`)) works.delete(k);
    keep();
    D = data;
    studentId = handedIn()[0]?.id ?? '';
    render();
    toast(`${s.name} can work on it again.`);
  };
  dlg.showModal();
}

/** Marks as a spreadsheet file: a row a student, a column a question. Returned marks only. */
function csv() {
  const cell = (/** @type {any} */ v) => {
    let t = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`; // a name can't become a formula
    return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  const head = ['Student', 'Status', 'Handed in', ...D.questions.map((/** @type {any} */ q, /** @type {number} */ i) => `Q${i + 1} (${q.marks})`), `Total (${D.homework.maxScore})`, 'Percent', 'Feedback'];
  const status = /** @type {Record<string, string>} */ ({ marked: 'Marked', submitted: 'Handed in', in_progress: 'Started', not_started: 'Not started' });
  const rows = D.students.map((/** @type {any} */ s) => [s.name, `${status[s.status] ?? s.status}${s.late ? ' (late)' : ''}`, s.submittedAt ? fmtWhen(s.submittedAt) : '', ...D.questions.map((/** @type {any} */ q) => s.answers[q.id]?.marks ?? ''), s.status === 'marked' ? s.score : '', s.status === 'marked' && s.maxScore ? Math.round((100 * s.score) / s.maxScore) : '', s.feedback]);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([`\ufeff${[head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n')}`], { type: 'text/csv' }));
  a.download = `${D.homework.className} ${D.homework.title}`.replace(/[^\w -]+/g, '').trim() + ' marks.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

async function start() {
  if (DEMO) renderAccountNav(/** @type {any} */ (demoMe));
  else if (!(await initHeader())) return location.replace(`/?next=${encodeURIComponent(location.pathname + location.search)}`);
  const { status, data } = await api(`/api/v1/homework/${encodeURIComponent(id)}/marking`);
  if (status !== 200) {
    $('marking').innerHTML = `<div class="card"><h1>${status === 403 ? 'Only this class’s teacher can mark this' : status === 404 ? 'That homework isn’t here any more' : 'The hand-ins did not load'}</h1><p><a href="${DASH}">Back to your dashboard</a></p></div>`;
    return;
  }
  D = data;
  try {
    drafts = JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {};
  } catch {
    drafts = {};
  }
  // Drafts for anyone whose hand-in has gone back to them no longer apply.
  for (const k of Object.keys(drafts)) if (!handedIn().some((/** @type {any} */ s) => s.id === k)) delete drafts[k];
  // How a question splits into parts comes from its solution, and the totals need it.
  const want = params.get('student');
  studentId = handedIn().find((/** @type {any} */ s) => s.id === want)?.id ?? handedIn().find((/** @type {any} */ s) => s.status === 'submitted')?.id ?? handedIn()[0]?.id ?? '';
  questionId = written()[0]?.id ?? '';
  render();
}
start();
