// "Coming up": SAC and exam dates, notices from teachers and the student's own dates
// (student dashboard), and the teacher's side of it (add, edit and remove for one class).
import { subjectStyle } from './subjects.js';
import { esc, daysTo, fmtDay, inDays, dayKey, toast, fetchApi } from './util.js';

const BELL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 10a6 6 0 0 1 12 0c0 5 2 6 2 6H4s2-1 2-6"/><path d="M10 20a2 2 0 0 0 4 0"/></svg>';
const dateBox = (/** @type {string | null} */ d) => (d ? `<span class="up-d"><b>${fmtDay(d, { day: 'numeric' })}</b>${fmtDay(d, { month: 'short' })}</span>` : `<span class="up-d">${BELL}</span>`);
const KIND = /** @type {Record<string, string>} */ ({ sac: 'SAC', exam: 'Exam' });

/** The student's list. @param {HTMLElement} host @param {any[]} items */
export function renderUpcoming(host, items) {
  const row = (/** @type {any} */ x) => {
    const n = x.date ? daysTo(x.date) : null;
    const from = [KIND[x.kind], x.className ?? (x.kind === 'own' ? 'Your date' : '')].filter(Boolean).join(' · ');
    return `<li style="--sc:${x.subjectCode ? subjectStyle(x.subjectCode).colour : 'var(--accent-fill)'}">${dateBox(x.date)}<span class="up-t"><b>${esc(x.title)}</b><small>${esc(from)}</small>${x.body ? `<p>${esc(x.body)}</p>` : ''}</span><span class="up-n ${n != null && n <= 7 ? 'soon' : ''}">${n == null ? '' : inDays(n)}</span></li>`;
  };
  host.innerHTML = `<ul class="up-list">${items.slice(0, 3).map(row).join('')}</ul>${items.length > 3 ? `<details class="ex-more"><summary>${items.length - 3} more</summary><ul class="up-list">${items.slice(3).map(row).join('')}</ul></details>` : ''}`;
}

/** Previews: a class's notices, kept for this visit. */
const demo = [
  { id: 'n1', kind: 'sac', title: 'Matrices SAC', body: 'Two lessons. Bring your bound reference and CAS.', date: dayKey(Date.now() + 12 * 86_400_000), createdAt: 2 },
  { id: 'n2', kind: 'notice', title: 'Lunchtime help moves to room 14', body: null, date: null, createdAt: 1 },
];
async function demoApi(/** @type {string} */ path, /** @type {RequestInit} */ init = {}) {
  const b = init.body ? JSON.parse(String(init.body)) : {};
  const at = demo.findIndex((x) => path.endsWith(`/notices/${x.id}`));
  if (init.body && b.kind !== 'notice' && !b.date) return { status: 400, data: /** @type {any} */ ({ error: 'date_required' }) };
  if (init.method === 'DELETE') demo.splice(at, 1);
  else if (init.method === 'PATCH') Object.assign(demo[at], { ...b, date: b.date || null });
  else if (init.method === 'POST') demo.push({ ...b, id: `n${Date.now()}`, date: b.date || null, createdAt: Date.now() });
  return { status: 200, data: /** @type {any} */ ({ notices: structuredClone(demo).sort((a, z) => (a.date ?? '9').localeCompare(z.date ?? '9')) }) };
}

/**
 * Teacher: the class's notices with a form to add or change one.
 * @param {HTMLElement} host
 * @param {{ id: string, name: string }} cls
 * @param {boolean} preview
 */
export async function mountClassNotices(host, cls, preview) {
  const api = preview ? demoApi : fetchApi;
  const base = `/api/v1/classes/${encodeURIComponent(cls.id)}/notices`;
  /** @type {any[]} */ let list = [];
  /** @type {any} */ let editing = null;
  let form = false;
  const draw = () => {
    host.innerHTML = `${
      list.length
        ? `<ul class="up-list">${list
            .map((x) => {
              const n = x.date ? daysTo(x.date) : null;
              return `<li>${dateBox(x.date)}<span class="up-t"><b>${esc(x.title)}</b><small>${KIND[x.kind] ?? 'Notice'}${n != null ? ` · ${inDays(n)}${n < 0 ? ', students no longer see it' : ''}` : ' · shows for two weeks'}</small>${x.body ? `<p>${esc(x.body)}</p>` : ''}</span><span><button type="button" class="linklike" data-ed="${esc(x.id)}" aria-label="Edit ${esc(x.title)}">Edit</button></span></li>`;
            })
            .join('')}</ul>`
        : '<p class="muted small">Add a SAC date or a notice and everyone in the class sees it on their dashboard.</p>'
    }${
      form
        ? `<form class="nt-form"><div class="two"><label>Kind<select name="kind">${[['sac', 'SAC'], ['exam', 'Exam'], ['notice', 'Notice']].map(([v, l]) => `<option value="${v}" ${v === (editing?.kind ?? 'sac') ? 'selected' : ''}>${l}</option>`).join('')}</select></label><label>Date<input type="date" name="date" value="${editing?.date ?? ''}"></label></div>
        <label>Title<input name="title" maxlength="80" required value="${esc(editing?.title ?? '')}" placeholder="e.g. Matrices SAC"></label><label>Details (optional)<textarea name="body" rows="2" maxlength="1000">${esc(editing?.body ?? '')}</textarea></label>
        <p class="form-message" role="alert"></p><div class="mk-foot">${editing ? '<button type="button" class="btn btn-secondary btn-small" data-rm>Delete</button>' : ''}<span class="grow"></span><button type="button" class="btn btn-secondary btn-small" data-no>Cancel</button><button class="btn btn-small">${editing ? 'Save' : 'Post to class'}</button></div></form>`
        : '<button type="button" class="btn btn-secondary btn-small" data-add style="margin-top:10px">Add a date or notice</button>'
    }`;
    host.querySelector('[data-add]')?.addEventListener('click', () => {
      editing = null;
      form = true;
      draw();
      /** @type {any} */ (host.querySelector('select')).focus();
    });
    host.querySelectorAll('[data-ed]').forEach((/** @type {any} */ b) =>
      b.addEventListener('click', () => {
        editing = list.find((x) => x.id === b.dataset.ed);
        form = true;
        draw();
      }),
    );
    const f = /** @type {HTMLFormElement | null} */ (host.querySelector('form'));
    if (!f) return;
    const err = /** @type {HTMLElement} */ (f.querySelector('.form-message'));
    const close = () => {
      form = false;
      editing = null;
      draw();
    };
    f.querySelector('[data-no]')?.addEventListener('click', close);
    f.querySelector('[data-rm]')?.addEventListener('click', async () => {
      const { status, data } = await api(`/api/v1/notices/${encodeURIComponent(editing.id)}`, { method: 'DELETE' });
      if (status !== 200) return void (err.textContent = 'It was not deleted. Try again.');
      list = data.notices;
      close();
      toast('Deleted.');
    });
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const body = JSON.stringify(Object.fromEntries(/** @type {any} */ (new FormData(f))));
      const { status, data } = await api(editing ? `/api/v1/notices/${encodeURIComponent(editing.id)}` : base, { method: editing ? 'PATCH' : 'POST', body });
      if (status !== 200) return void (err.textContent = data.error === 'date_required' ? 'Give a SAC or exam a date.' : data.error === 'invalid_title' ? 'Give it a title.' : 'It did not save. Check your connection and try again.');
      list = data.notices;
      const was = editing;
      close();
      toast(was ? 'Saved.' : `Posted to ${cls.name}.`);
    });
  };
  const { status, data } = await api(base);
  if (!host.isConnected) return;
  if (status !== 200) return void (host.innerHTML = '<p class="muted small">These did not load. Refresh to try again.</p>');
  list = data.notices;
  draw();
}
