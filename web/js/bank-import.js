// /bank/import/: admins put a batch of worked solutions into the bank in one go.
// The file is { "<question name>": "<Markdown>" }. Each question's "Worked solution"
// section is replaced (or added first); other sections stay. Saving goes through the
// bank editor's own endpoint, so the parts for self-marking are re-split as usual.
// Before anything is saved, the current sections of every question it will change are
// downloaded as a backup file, which "Restore from backup" puts back.
import { initHeader } from './header.js';
import { renderMarkdown, typeset } from './md.js';

const $ = (/** @type {string} */ id) => /** @type {any} */ (document.getElementById(id));
const TITLE = 'Worked solution';
const WORKERS = 4;

/** @type {Map<string, any>} */ let byName = new Map();
/** @type {Record<string, string>} */ let incoming = {};
/** @type {string[]} */ let matched = [];

async function api(/** @type {string} */ path, /** @type {RequestInit} */ init = {}) {
  const res = await fetch(path, { credentials: 'same-origin', ...init, headers: init.body ? { 'Content-Type': 'application/json' } : {} });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}
const status = (/** @type {string} */ t) => ($('status').textContent = t);
function log(/** @type {string} */ t) {
  $('logcard').hidden = false;
  $('log').textContent += `${t}\n`;
  $('log').scrollTop = $('log').scrollHeight;
}
const busy = (/** @type {boolean} */ b) => ['apply', 'file', 'subject', 'restore'].forEach((id) => ($(id).disabled = b));

/** Runs fn over items, a few at a time, with a progress bar. Retries each item twice. */
async function pool(/** @type {any[]} */ items, /** @type {(x: any) => Promise<void>} */ fn) {
  const bar = $('prog');
  bar.hidden = false;
  bar.max = items.length;
  bar.value = 0;
  const queue = [...items];
  const work = async () => {
    while (queue.length) {
      const x = queue.shift();
      for (let attempt = 1; ; attempt++) {
        try {
          await fn(x);
          break;
        } catch (e) {
          if (attempt >= 3) {
            log(`✗ ${typeof x === 'string' ? x : x.name}: ${/** @type {Error} */ (e).message}`);
            break;
          }
        }
      }
      bar.value++;
    }
  };
  await Promise.all(Array.from({ length: WORKERS }, work));
}

async function loadQuestions() {
  const subject = $('subject').value;
  const r = await api(`/api/v1/bank/questions?subject=${encodeURIComponent(subject)}`);
  if (r.status !== 200) throw new Error('Could not load the bank.');
  byName = new Map(r.data.questions.map((/** @type {any} */ q) => [String(q.name).trim(), q]));
}

async function onFile() {
  const f = $('file').files?.[0];
  if (!f) return;
  busy(true);
  try {
    incoming = JSON.parse(await f.text());
    if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) throw new Error('The file should be { "question name": "Markdown" }.');
    await loadQuestions();
    const names = Object.keys(incoming);
    matched = names.filter((n) => byName.has(n.trim()) && String(incoming[n]).trim());
    const unknown = names.filter((n) => !byName.has(n.trim()));
    status(`${names.length} solutions in the file. ${matched.length} match questions in the bank${unknown.length ? `, ${unknown.length} don't: ${unknown.slice(0, 8).join(', ')}${unknown.length > 8 ? '…' : ''}` : ''}.`);
    $('pick').innerHTML = matched.map((n) => `<option>${n.replace(/</g, '&lt;')}</option>`).join('');
    $('previewcard').hidden = !matched.length;
    await showPreview();
  } catch (e) {
    status(/** @type {Error} */ (e).message);
    matched = [];
  } finally {
    busy(false);
    $('apply').disabled = !matched.length;
  }
}

async function showPreview() {
  const n = $('pick').value;
  if (!n) return;
  $('preview').innerHTML = renderMarkdown(incoming[n]);
  await typeset($('preview'));
}

function download(/** @type {any} */ obj, /** @type {string} */ name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(obj)], { type: 'application/json' }));
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
}

async function onApply() {
  if (!matched.length) return;
  if (!confirm(`Replace the worked solution of ${matched.length} questions on the live site? A backup downloads first.`)) return;
  busy(true);
  $('log').textContent = '';
  /** @type {Record<string, { name: string, sec: any[] }>} */ const backup = {};
  status('Step 1 of 2: backing up the current solutions…');
  await pool(matched, async (n) => {
    const q = byName.get(n.trim());
    const r = await api(`/api/v1/questions/${encodeURIComponent(q.id)}/solution`);
    if (r.status === 200) backup[q.id] = { name: n, sec: r.data.sec ?? [] };
    else if (r.status === 404) backup[q.id] = { name: n, sec: [] };
    else throw new Error(`read failed (${r.status} ${r.data.error ?? ''})`);
  });
  const missing = matched.filter((n) => !backup[byName.get(n.trim()).id]);
  if (missing.length) {
    status(`Stopped: ${missing.length} solutions couldn't be read, so nothing was changed.`);
    busy(false);
    return;
  }
  download({ subject: $('subject').value, savedAt: new Date().toISOString(), backup }, `solutions-backup-${$('subject').value}-${Date.now()}.json`);
  status('Step 2 of 2: saving the new solutions…');
  let ok = 0;
  let split = 0;
  await pool(matched, async (n) => {
    const q = byName.get(n.trim());
    const sec = backup[q.id].sec.map((/** @type {any} */ s) => ({ t: s.t, md: s.md }));
    const ws = { t: TITLE, md: incoming[n] };
    const i = sec.findIndex((/** @type {any} */ s) => String(s.t).trim().toLowerCase() === TITLE.toLowerCase());
    if (i >= 0) sec[i] = ws;
    else sec.unshift(ws);
    const r = await api(`/api/v1/bank/questions/${encodeURIComponent(q.id)}/solution`, { method: 'PUT', body: JSON.stringify({ sec }) });
    if (r.status !== 200) throw new Error(`save failed (${r.status} ${r.data.error ?? ''})`);
    ok++;
    if (r.data.parts) split++;
  });
  status(`Done: ${ok} of ${matched.length} saved (${split} written questions split into parts for self-marking). Keep the backup file.`);
  log(`Saved ${ok} of ${matched.length}.`);
  busy(false);
}

async function onRestore() {
  const f = $('restore').files?.[0];
  $('restore').value = '';
  if (!f) return;
  /** @type {any} */ let file;
  try {
    file = JSON.parse(await f.text());
  } catch {
    status('That is not a backup file.');
    return;
  }
  const entries = Object.entries(file?.backup ?? {});
  if (!entries.length) {
    status('That is not a backup file.');
    return;
  }
  if (!confirm(`Put back the backed-up solutions of ${entries.length} questions?`)) return;
  busy(true);
  let ok = 0;
  await pool(entries.map(([id, v]) => ({ id, ...v })), async (x) => {
    const r = await api(`/api/v1/bank/questions/${encodeURIComponent(x.id)}/solution`, { method: 'PUT', body: JSON.stringify({ sec: x.sec }) });
    if (r.status !== 200) throw new Error(`restore failed (${r.status} ${r.data.error ?? ''})`);
    ok++;
  });
  status(`Restored ${ok} of ${entries.length}.`);
  busy(false);
}

const me = await initHeader();
if (!me) location.replace('/');
else if (me.role !== 'admin') status('Only admins can import solutions.');
else {
  $('file').addEventListener('change', onFile);
  $('subject').addEventListener('change', () => { $('file').value = ''; matched = []; $('apply').disabled = true; status(''); });
  $('pick').addEventListener('change', showPreview);
  $('apply').addEventListener('click', onApply);
  $('restore').addEventListener('change', onRestore);
}
