// /homework/: teachers set homework. Pick questions from the bank for one of your
// classes, give it a title and due date, and assign it (or save a draft). Below: the
// class's homework, to edit, close, re-open or delete.
//   /homework/?class=<id>             set homework for that class
//   /homework/?class=<id>&edit=<id>   edit existing homework
//   ?demo=teacher                     made-up classes and questions (previews only)
import { getMe } from './api/client.js';
import { renderAccountNav } from './header.js';
import { callName } from './teacher.js';
import { demoAllowed, demoMe, demoBank, demoOverview } from './demo-teacher.js';

const $ = (/** @type {string} */ id) => /** @type {any} */ (document.getElementById(id));
const esc = (/** @type {unknown} */ s) => String(s ?? '').replace(/[&<>"']/g, (c) => /** @type {Record<string, string>} */ ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const params = new URLSearchParams(location.search);
const DEMO = params.get('demo') === 'teacher' && demoAllowed();
const TZ = 'Australia/Melbourne';
const MAX = 40;
const DIFF = /** @type {Record<string, [string, string]>} */ ({ easy: ['Accessible', 'good'], medium: ['Moderate', 'part'], hard: ['Hard', 'bad'] });
const ERR = /** @type {Record<string, string>} */ ({
  invalid_title: 'Give the homework a title (up to 80 characters).',
  invalid_due: 'Pick a due date in the next year.',
  questions_required: 'Add at least one question.',
  too_many_questions: `Homework can have up to ${MAX} questions.`,
  invalid_questions: "Some of those questions can't be set for this class. Refresh and try again.",
  already_started: 'A student has started this homework, so its questions can no longer change.',
  has_hand_ins: 'Students have handed this in, so it can only be closed, not deleted.',
  class_archived: 'This class is archived.',
});
const dueFmt = new Intl.DateTimeFormat('en-AU', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/** @type {any} */ let me = null;
/** @type {any[]} */ let classes = [];
/** @type {any} */ let cls = null;
/** @type {{ chapters: any[], questions: any[] }} */ let bank = { chapters: [], questions: [] };
/** @type {Map<string, any>} */ let byId = new Map();
/** @type {any[]} */ let list = [];
/** @type {string[]} */ let picked = [];
/** @type {any} */ let editing = null; // homework being edited, or null for new
const F = { q: '', chapter: '', topic: '', format: '', diff: '', hideUsed: false };
/** @type {Set<string>} */ let usedBefore = new Set();
/** @type {any[]} */ const demoStore = [];

function toast(/** @type {string} */ text, ok = true) {
  const b = $('banner');
  b.textContent = text;
  b.classList.toggle('banner-error', !ok);
  b.hidden = false;
  clearTimeout(/** @type {any} */ (toast).t);
  /** @type {any} */ (toast).t = setTimeout(() => (b.hidden = true), ok ? 6000 : 9000);
}

async function api(/** @type {string} */ path, /** @type {string} */ method = 'GET', /** @type {any} */ body = undefined) {
  const res = await fetch(path, { method, credentials: 'same-origin', headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

/** "2026-12-12T09:00" for a datetime-local input, in the browser's time. */
function toLocalInput(/** @type {number} */ ms) {
  const d = new Date(ms);
  const p = (/** @type {number} */ n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
/** Next week, same weekday, 9 am. */
function defaultDue() {
  const d = new Date(Date.now() + 7 * 86_400_000);
  d.setHours(9, 0, 0, 0);
  return d.getTime();
}

// ---- Loading ------------------------------------------------------------------------

async function loadClass(/** @type {string} */ id) {
  cls = classes.find((c) => c.id === id) ?? classes[0];
  if (!cls) return;
  const url = new URL(location.href);
  url.searchParams.set('class', cls.id);
  history.replaceState(null, '', url);
  picked = [];
  editing = null;
  if (DEMO) {
    bank = demoBank(cls.subjectCode);
    seedDemo(cls.id);
    list = demoStore.filter((h) => h.classId === cls.id);
  } else {
    const [m, q, h] = await Promise.all([
      api(`/api/v1/bank/meta?subject=${encodeURIComponent(cls.subjectCode)}`),
      api(`/api/v1/bank/questions?subject=${encodeURIComponent(cls.subjectCode)}`),
      api(`/api/v1/classes/${encodeURIComponent(cls.id)}/homework`),
    ]);
    if (m.status !== 200 || q.status !== 200) {
      $('hwb').innerHTML = '<div class="banner banner-error">The question bank could not load. Refresh to try again.</div>';
      return;
    }
    bank = { chapters: m.data.chapters, questions: q.data.questions.filter((/** @type {any} */ x) => x.active) };
    list = h.data.homework ?? [];
  }
  byId = new Map(bank.questions.map((x) => [x.id, x]));
  usedBefore = new Set();
  if (!DEMO) {
    // Questions already set for this class, so they can be hidden.
    const details = await Promise.all(list.slice(0, 20).map((h) => api(`/api/v1/homework/${encodeURIComponent(h.id)}`)));
    for (const d of details) for (const q of d.data?.homework?.questions ?? []) usedBefore.add(q.id);
  } else for (const h of list) for (const id of h.questionIds) usedBefore.add(id);
  render();
  const editId = params.get('edit');
  if (editId) {
    params.delete('edit');
    await startEdit(editId);
  }
}

/** The demo dashboard's homework, with made-up questions, so the preview has a list to edit. */
function seedDemo(/** @type {string} */ classId) {
  if (demoStore.some((h) => h.classId === classId)) return;
  demoOverview(classId).homework.forEach((/** @type {any} */ h, /** @type {number} */ j) => {
    const qs = bank.questions.filter((_, i) => i % 7 === j).slice(0, h.questions);
    demoStore.push({ ...h, classId, questionIds: qs.map((q) => q.id), questions: qs.length, marks: qs.reduce((n, q) => n + q.marks, 0), solutionsVisibility: 'after_submit', allowLate: true, instructions: '', locked: h.handedIn > 0 });
  });
}

async function startEdit(/** @type {string} */ id) {
  let h = null;
  if (DEMO) h = demoStore.find((x) => x.id === id);
  else {
    const { status, data } = await api(`/api/v1/homework/${encodeURIComponent(id)}`);
    if (status === 200) h = { ...data.homework, questionIds: data.homework.questions.map((/** @type {any} */ q) => q.id) };
  }
  if (!h) return toast('That homework could not be found.', false);
  editing = h;
  picked = [...h.questionIds];
  render();
  document.querySelector('.hwb-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// ---- Rendering ----------------------------------------------------------------------

function filtered() {
  const q = F.q.trim().toLowerCase();
  return bank.questions
    .filter((x) => (!F.chapter || x.chapterId === F.chapter) && (!F.topic || x.topicId === F.topic))
    .filter((x) => !F.format || (F.format === 'mc' ? x.format === 'multiple_choice' : x.format !== 'multiple_choice'))
    .filter((x) => !F.diff || x.difficulty === F.diff)
    .filter((x) => !F.hideUsed || !usedBefore.has(x.id) || picked.includes(x.id))
    .filter((x) => !q || `${x.name} ${x.topic ?? ''}`.toLowerCase().includes(q))
    .sort((a, b) => (b.year ?? 0) - (a.year ?? 0) || String(a.name).localeCompare(String(b.name), 'en', { numeric: true }));
}

function render() {
  const first = callName(me);
  const total = picked.reduce((n, id) => n + (byId.get(id)?.marks ?? 0), 0);
  const locked = !!editing?.locked;
  const due = editing ? editing.dueAt : defaultDue();
  $('hwb').innerHTML = `
    <section class="td-hero hwb-hero">
      <div class="copy">
        <span class="hi">${first ? `Hi ${esc(first)}` : 'Homework'}${DEMO ? ' <span class="eyebrow">Preview: nothing is saved</span>' : ''}</span>
        <h1>${editing ? 'Edit <em>homework</em>' : 'Set <em>homework</em>'}</h1>
        <p class="detail">Pick past exam questions, choose a due date, and your class sees it on their dashboard straight away.</p>
      </div>
      <div class="td-code">
        <label class="lbl" for="hwb-class">Class</label>
        <select id="hwb-class" class="hwb-classsel">${classes.map((c) => `<option value="${esc(c.id)}" ${c.id === cls?.id ? 'selected' : ''}>${esc(c.name)} · ${esc(c.subjectName.replace(/ Units 3&4$/, ''))}</option>`).join('')}</select>
        <div class="row"><a class="btn btn-small btn-glass" href="/student/${DEMO ? '?demo=teacher' : ''}">Back to dashboard</a></div>
      </div>
    </section>

    <section class="card hwb-pick" aria-labelledby="pick-h">
      <div class="card-h"><h2 id="pick-h">Pick questions</h2><span class="muted small" id="pick-n"></span></div>
      ${locked ? '<p class="banner">A student has started this homework, so its questions are fixed. You can still change the details.</p>' : ''}
      <div class="hwb-filters">
        <input type="search" id="f-q" placeholder="Search question or topic" value="${esc(F.q)}" aria-label="Search">
        <select id="f-chapter" aria-label="Area of study"><option value="">All areas of study</option>${bank.chapters.map((c) => `<option value="${esc(c.id)}" ${c.id === F.chapter ? 'selected' : ''}>${esc(c.title)}</option>`).join('')}</select>
        <select id="f-topic" aria-label="Topic"><option value="">All topics</option>${bank.chapters.filter((c) => !F.chapter || c.id === F.chapter).flatMap((c) => c.topics).map((t) => `<option value="${esc(t.id)}" ${t.id === F.topic ? 'selected' : ''}>${esc(t.code ? `${t.code} ` : '')}${esc(t.title)}</option>`).join('')}</select>
        <select id="f-format" aria-label="Format"><option value="">MC and written</option><option value="mc" ${F.format === 'mc' ? 'selected' : ''}>Multiple choice</option><option value="written" ${F.format === 'written' ? 'selected' : ''}>Written</option></select>
        <select id="f-diff" aria-label="Difficulty"><option value="">Any difficulty</option>${Object.entries(DIFF).map(([k, [l]]) => `<option value="${k}" ${F.diff === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <label class="hwb-check"><input type="checkbox" id="f-used" ${F.hideUsed ? 'checked' : ''}> Hide ones set before</label>
      </div>
      <div class="hwb-list" id="hwb-list"></div>
    </section>

    <form class="card hwb-form" id="hwb-form" novalidate>
      <div class="card-h"><h2>${editing ? 'Homework' : 'New homework'}</h2>${editing ? `<span class="tg ${editing.status === 'published' ? 'good' : editing.status === 'closed' ? 'line' : 'warn'}">${editing.status === 'published' ? 'Assigned' : editing.status === 'closed' ? 'Closed' : 'Draft'}</span>` : ''}</div>
      <label for="h-title">Title</label>
      <input id="h-title" maxlength="80" placeholder="e.g. Regression check-in" value="${esc(editing?.title ?? '')}" required>
      <div class="pair">
        <div><label for="h-due">Due</label><input id="h-due" type="datetime-local" value="${due ? toLocalInput(due) : ''}"></div>
        <div><label for="h-sol">Solutions</label><select id="h-sol">
          ${[['after_submit', 'After hand-in'], ['after_due', 'After due date'], ['never', 'Hidden']].map(([v, l]) => `<option value="${v}" ${(editing?.solutionsVisibility ?? 'after_submit') === v ? 'selected' : ''}>${l}</option>`).join('')}
        </select></div>
      </div>
      <label class="hwb-check"><input type="checkbox" id="h-late" ${editing?.allowLate === false ? '' : 'checked'}> Accept late hand-ins</label>
      <label for="h-ins">Instructions <span class="opt">optional</span></label>
      <textarea id="h-ins" rows="2" maxlength="2000" placeholder="e.g. Show your working. Calculators allowed.">${esc(editing?.instructions ?? '')}</textarea>

      <div class="hwb-sel-h"><b>${picked.length} question${picked.length === 1 ? '' : 's'}</b><span class="muted">${total} mark${total === 1 ? '' : 's'}${total ? ` · about ${Math.max(5, Math.round((total * 1.5) / 5) * 5)} min` : ''}</span></div>
      <ol class="hwb-sel" id="hwb-sel">${
        picked.length
          ? picked
              .map((id, i) => {
                const q = byId.get(id);
                return `<li><span class="n">${i + 1}</span><span class="t"><b>${esc(q?.name ?? 'Question')}</b><span>${esc(q?.topic ?? '')}${q ? ` · ${q.marks} mark${q.marks === 1 ? '' : 's'}` : ''}</span></span>
                  ${locked ? '' : `<span class="acts"><button type="button" data-up="${i}" aria-label="Move up" ${i === 0 ? 'disabled' : ''}>↑</button><button type="button" data-down="${i}" aria-label="Move down" ${i === picked.length - 1 ? 'disabled' : ''}>↓</button><button type="button" data-rm="${esc(id)}" aria-label="Remove">×</button></span>`}</li>`;
              })
              .join('')
          : '<li class="empty">Add questions from the list. They appear here in the order students will do them.</li>'
      }</ol>
      <p id="h-msg" class="form-message" role="alert"></p>
      <div class="hwb-actions">
        ${
          editing
            ? `<button type="submit" class="btn" id="h-save">${editing.status === 'draft' ? `Assign to ${esc(cls.name)}` : 'Save changes'}</button>
               ${editing.status === 'draft' ? '<button type="button" class="btn btn-secondary" id="h-draft">Save draft</button>' : ''}
               <button type="button" class="btn btn-secondary" id="h-cancel">Cancel</button>`
            : `<button type="submit" class="btn" id="h-save">Assign to ${esc(cls?.name ?? 'class')}</button>
               <button type="button" class="btn btn-secondary" id="h-draft">Save draft</button>`
        }
      </div>
    </form>

    <section class="card hwb-existing" aria-labelledby="ex-h">
      <div class="card-h"><h2 id="ex-h">${esc(cls?.name ?? '')} homework</h2><span class="muted small">${list.length ? `${list.length} set` : ''}</span></div>
      <div id="hwb-existing"></div>
    </section>`;
  renderList();
  renderExisting();
  wire();
}

function renderList() {
  const rows = filtered();
  const locked = !!editing?.locked;
  $('pick-n').textContent = `${rows.length} of ${bank.questions.length}`;
  $('hwb-list').innerHTML = rows.length
    ? rows
        .slice(0, 300)
        .map((q) => {
          const on = picked.includes(q.id);
          const [dl, dc] = DIFF[q.difficulty] ?? ['', 'line'];
          return `<div class="hq ${on ? 'on' : ''}">
            <button type="button" class="add" data-add="${esc(q.id)}" ${locked || (!on && picked.length >= MAX) ? 'disabled' : ''} aria-pressed="${on}" aria-label="${on ? 'Remove' : 'Add'} ${esc(q.name)}">${on ? '✓' : '+'}</button>
            <div class="t"><span class="ref">${esc(q.name)}</span>${usedBefore.has(q.id) ? '<span class="tg line">Set before</span>' : ''}<span class="tp">${esc(q.topic ?? 'No topic')}</span></div>
            <div class="m"><span>${q.format === 'multiple_choice' ? 'MC' : 'Written'}</span><span class="num">${q.marks} mark${q.marks === 1 ? '' : 's'}</span>${dl ? `<span class="tg ${dc}">${dl}</span>` : ''}${q.statePct != null ? `<span class="num faint" title="State: share with full marks">${q.statePct}%</span>` : ''}</div>
            ${q.hasImage ? `<button type="button" class="pv" data-pv="${esc(q.id)}">View</button>` : '<span></span>'}
          </div>`;
        })
        .join('') + (rows.length > 300 ? `<p class="muted small">Showing the first 300. Narrow the filters to see more.</p>` : '')
    : '<div class="empty">No questions match. Try clearing a filter.</div>';
}

function renderExisting() {
  const now = Date.now();
  $('hwb-existing').innerHTML = list.length
    ? `<div class="hw">${list
        .map((h) => {
          const st = h.status === 'draft' ? ['Draft', 'warn'] : h.status === 'closed' ? ['Closed', 'line'] : h.dueAt && h.dueAt < now ? ['Past due', 'line'] : ['Assigned', 'good'];
          return `<div class="hwrow ${editing?.id === h.id ? 'editing' : ''}"><div><div class="t">${esc(h.title)}</div>
            <div class="m"><span class="tg ${st[1]}">${st[0]}</span><span>${h.dueAt ? `Due ${esc(dueFmt.format(new Date(h.dueAt)))}` : 'No due date'}</span><span>${h.questions} question${h.questions === 1 ? '' : 's'} · ${h.marks} mark${h.marks === 1 ? "" : "s"}</span>${h.status !== 'draft' ? `<span>${h.handedIn}/${h.students} handed in</span>` : ''}</div></div>
            <div class="row-gap">
              ${h.handedIn ? `<a class="btn btn-small" href="/marking/?homework=${encodeURIComponent(h.id)}${DEMO ? '&demo=teacher' : ''}">Mark</a>` : ''}
              <button type="button" class="btn btn-small btn-secondary" data-edit="${esc(h.id)}">Edit</button>
              ${h.status === 'published' ? `<button type="button" class="btn btn-small btn-secondary" data-close="${esc(h.id)}">Close</button>` : h.status === 'closed' ? `<button type="button" class="btn btn-small btn-secondary" data-open="${esc(h.id)}">Re-open</button>` : ''}
              ${h.handedIn ? '' : `<button type="button" class="btn btn-small btn-secondary danger" data-del="${esc(h.id)}">Delete</button>`}
            </div></div>`;
        })
        .join('')}</div>`
    : '<div class="empty">No homework set for this class yet.</div>';
}

// ---- Actions ------------------------------------------------------------------------

function readForm(/** @type {boolean} */ draft) {
  const dueVal = $('h-due').value;
  return {
    title: $('h-title').value.trim(),
    dueAt: dueVal ? new Date(dueVal).getTime() : null,
    instructions: $('h-ins').value.trim(),
    solutionsVisibility: $('h-sol').value,
    allowLate: $('h-late').checked,
    ...(editing?.locked ? {} : { questionIds: picked }),
    ...(draft && !editing ? { draft: true } : {}),
  };
}

async function save(/** @type {boolean} */ draft) {
  const msg = $('h-msg');
  const body = readForm(draft);
  if (!body.title) return void (msg.textContent = ERR.invalid_title);
  if (!picked.length) return void (msg.textContent = ERR.questions_required);
  if (!draft && !body.dueAt) return void (msg.textContent = 'Pick a due date.');
  msg.textContent = '';
  const publish = editing?.status === 'draft' && !draft;
  $('h-save').disabled = true;
  if (DEMO) {
    const total = picked.reduce((n, id) => n + (byId.get(id)?.marks ?? 0), 0);
    const row = { id: editing?.id ?? `demo-new-${Date.now()}`, classId: cls.id, ...body, questionIds: [...picked], status: editing ? (publish ? 'published' : editing.status) : draft ? 'draft' : 'published', questions: picked.length, marks: total, handedIn: 0, students: cls.studentCount ?? 0, locked: false };
    const i = demoStore.findIndex((x) => x.id === row.id);
    if (i >= 0) demoStore[i] = row;
    else demoStore.unshift(row);
    const assigned = !draft && (!editing || publish);
    if (!assigned) toast(draft ? 'Draft saved (preview only).' : 'Saved (preview only, nothing is saved).');
    await loadClass(cls.id);
    if (assigned) showAssigned(row);
    return;
  }
  const res = editing
    ? await api(`/api/v1/homework/${encodeURIComponent(editing.id)}`, 'PATCH', { ...body, ...(publish ? { status: 'published' } : {}) })
    : await api(`/api/v1/classes/${encodeURIComponent(cls.id)}/homework`, 'POST', body);
  $('h-save').disabled = false;
  if (res.status !== 200) {
    msg.textContent = ERR[res.data.error] ?? 'Could not save the homework. Try again.';
    return;
  }
  const assigned = !draft && (!editing || publish);
  const total = picked.reduce((n, id) => n + (byId.get(id)?.marks ?? 0), 0);
  const row = { ...body, id: res.data?.homework?.id ?? editing?.id ?? '', questions: picked.length, marks: total };
  if (!assigned) toast(draft ? 'Draft saved.' : 'Homework saved.');
  F.q = '';
  await loadClass(cls.id);
  if (assigned) showAssigned(row);
}

/** After "Assign to class": a confirmation screen with the choice to stay or go back to the dashboard. */
function showAssigned(/** @type {any} */ h) {
  const n = cls.studentCount ?? list.find((x) => x.id === h.id)?.students ?? null;
  $('assigned-body').innerHTML = `
    <div class="hwb-done-mark" aria-hidden="true"><svg viewBox="0 0 52 52"><circle cx="26" cy="26" r="24"/><path d="M15 27l7 7 15-16"/></svg></div>
    <p class="hwb-done-eyebrow">${DEMO ? 'Preview: nothing was saved' : 'Homework assigned'}</p>
    <h2 id="assigned-h">Assigned to <em>${esc(cls.name)}</em></h2>
    <p class="muted">${n != null ? `${n} student${n === 1 ? '' : 's'} can see it on their dashboard now.` : 'Your students can see it on their dashboard now.'}</p>
    <dl class="hwb-done-sum">
      <div><dt>Homework</dt><dd>${esc(h.title)}</dd></div>
      <div><dt>Due</dt><dd>${h.dueAt ? esc(dueFmt.format(new Date(h.dueAt))) : 'No due date'}</dd></div>
      <div><dt>Questions</dt><dd>${h.questions} question${h.questions === 1 ? '' : 's'} · ${h.marks} mark${h.marks === 1 ? '' : 's'}</dd></div>
      <div><dt>Solutions</dt><dd>${({ after_submit: 'After hand-in', after_due: 'After the due date', never: 'Hidden' })[/** @type {'after_submit'|'after_due'|'never'} */ (h.solutionsVisibility)] ?? 'After hand-in'}</dd></div>
    </dl>
    <div class="hwb-done-acts">
      <a class="btn" href="/student/${DEMO ? '?demo=teacher' : ''}" id="assigned-dash">Return to dashboard</a>
      <button type="button" class="btn btn-secondary" id="assigned-stay">Stay and set more homework</button>
    </div>`;
  const dlg = /** @type {HTMLDialogElement} */ ($('assigned'));
  dlg.showModal();
  $('assigned-stay').focus();
  $('assigned-stay').addEventListener('click', () => { dlg.close(); window.scrollTo({ top: 0, behavior: 'smooth' }); });
}

async function setStatus(/** @type {string} */ id, /** @type {string} */ status) {
  if (DEMO) {
    const h = demoStore.find((x) => x.id === id);
    if (h) h.status = status;
    return loadClass(cls.id);
  }
  const { status: s, data } = await api(`/api/v1/homework/${encodeURIComponent(id)}`, 'PATCH', { status });
  if (s !== 200) return toast(ERR[data.error] ?? 'Could not change that homework.', false);
  toast(status === 'closed' ? 'Closed. Students can no longer hand it in.' : 'Re-opened.');
  await loadClass(cls.id);
}

async function remove(/** @type {string} */ id) {
  const h = list.find((x) => x.id === id);
  // A two-step confirm on the button itself (no browser dialogs).
  const b = /** @type {HTMLButtonElement | null} */ (document.querySelector(`[data-del="${CSS.escape(id)}"]`));
  if (b && b.dataset.sure !== '1') {
    b.dataset.sure = '1';
    b.textContent = `Delete "${h?.title ?? 'homework'}"?`;
    setTimeout(() => { if (b.isConnected) { b.dataset.sure = ''; b.textContent = 'Delete'; } }, 4000);
    return;
  }
  if (DEMO) {
    demoStore.splice(demoStore.findIndex((x) => x.id === id), 1);
    return loadClass(cls.id);
  }
  const { status, data } = await api(`/api/v1/homework/${encodeURIComponent(id)}`, 'DELETE');
  if (status !== 200) return toast(ERR[data.error] ?? 'Could not delete that homework.', false);
  toast('Deleted.');
  await loadClass(cls.id);
}

function preview(/** @type {string} */ id) {
  const q = byId.get(id);
  if (!q) return;
  $('preview-h').textContent = q.name;
  $('preview-body').innerHTML = `<p class="muted small">${esc(q.topic ?? '')} · ${q.marks} mark${q.marks === 1 ? '' : 's'}</p><img class="hwb-qimg" src="/api/v1/questions/${encodeURIComponent(id)}/image" alt="Question ${esc(q.name)}">`;
  /** @type {HTMLDialogElement} */ ($('preview')).showModal();
}

function wire() {
  $('hwb-class').addEventListener('change', (/** @type {any} */ e) => loadClass(e.target.value));
  const refilter = () => renderList();
  $('f-q').addEventListener('input', (/** @type {any} */ e) => { F.q = e.target.value; refilter(); });
  $('f-chapter').addEventListener('change', (/** @type {any} */ e) => { F.chapter = e.target.value; F.topic = ''; render(); });
  $('f-topic').addEventListener('change', (/** @type {any} */ e) => { F.topic = e.target.value; refilter(); });
  $('f-format').addEventListener('change', (/** @type {any} */ e) => { F.format = e.target.value; refilter(); });
  $('f-diff').addEventListener('change', (/** @type {any} */ e) => { F.diff = e.target.value; refilter(); });
  $('f-used').addEventListener('change', (/** @type {any} */ e) => { F.hideUsed = e.target.checked; refilter(); });
  $('hwb-list').addEventListener('click', (/** @type {any} */ e) => {
    const add = e.target.closest('[data-add]');
    const pv = e.target.closest('[data-pv]');
    if (pv) return preview(pv.dataset.pv);
    if (!add) return;
    const id = add.dataset.add;
    const keep = { title: $('h-title').value, due: $('h-due').value, ins: $('h-ins').value, sol: $('h-sol').value, late: $('h-late').checked };
    picked = picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id];
    const scroll = $('hwb-list').scrollTop;
    render();
    $('h-title').value = keep.title; $('h-due').value = keep.due; $('h-ins').value = keep.ins; $('h-sol').value = keep.sol; $('h-late').checked = keep.late;
    $('hwb-list').scrollTop = scroll;
  });
  $('hwb-sel').addEventListener('click', (/** @type {any} */ e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const keep = { title: $('h-title').value, due: $('h-due').value, ins: $('h-ins').value, sol: $('h-sol').value, late: $('h-late').checked };
    if (b.dataset.rm) picked = picked.filter((x) => x !== b.dataset.rm);
    const move = (/** @type {number} */ i, /** @type {number} */ d) => { const p = [...picked]; [p[i], p[i + d]] = [p[i + d], p[i]]; picked = p; };
    if (b.dataset.up) move(Number(b.dataset.up), -1);
    if (b.dataset.down) move(Number(b.dataset.down), 1);
    render();
    $('h-title').value = keep.title; $('h-due').value = keep.due; $('h-ins').value = keep.ins; $('h-sol').value = keep.sol; $('h-late').checked = keep.late;
  });
  $('hwb-form').addEventListener('submit', (/** @type {Event} */ e) => { e.preventDefault(); save(false); });
  document.getElementById('h-draft')?.addEventListener('click', () => save(true));
  document.getElementById('h-cancel')?.addEventListener('click', () => { editing = null; picked = []; render(); });
  $('hwb-existing').addEventListener('click', (/** @type {any} */ e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.edit) startEdit(b.dataset.edit);
    if (b.dataset.close) setStatus(b.dataset.close, 'closed');
    if (b.dataset.open) setStatus(b.dataset.open, 'published');
    if (b.dataset.del) remove(b.dataset.del);
  });
}

async function main() {
  me = DEMO ? demoMe : await getMe().catch(() => null);
  if (!me) return location.replace('/');
  if (!me.onboarded && !DEMO) return location.replace('/welcome/?next=/homework/');
  renderAccountNav(me);
  if (me.role !== 'teacher' && me.role !== 'admin') return location.replace('/student/');
  classes = me.classes.filter((/** @type {any} */ c) => c.myRole === 'teacher');
  if (!classes.length) {
    $('hwb').innerHTML = '<section class="card"><h2>No classes yet</h2><p class="muted">Create a class on your dashboard first, then come back to set homework.</p><a class="btn" href="/student/">Go to the dashboard</a></section>';
    return;
  }
  $('preview-close').addEventListener('click', () => /** @type {HTMLDialogElement} */ ($('preview')).close());
  await loadClass(params.get('class') ?? '');
}

main();
