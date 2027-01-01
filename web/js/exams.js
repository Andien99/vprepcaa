// /exams/: practice exams. Past papers with how each one went, an exam built to a length, and
// past results. The exam itself runs on /practice/?exam=<id>.
import { initHeader, renderAccountNav } from './header.js';
import { DEMO_STUDENT, demoStudentMe, demoApi } from './demo-student.js';
import { getPrefs, setPrefs, EXTRA_TIME } from './prefs.js';
import { subjectStyle, areaLabel } from './subjects.js';
import { emptyState, mountDemoPanel } from './wattle.js';
import { needsPlus, plusCard, PLUS_DEMO_LINKS } from './plus-gate.js';
import { $, esc, plural, fmtDay, dayKey, toast, fetchApi } from './util.js';

const api = DEMO_STUDENT ? demoApi : fetchApi;
const params = new URLSearchParams(location.search);
const runUrl = (/** @type {string} */ id) => `/practice/?exam=${encodeURIComponent(id)}${DEMO_STUDENT ? '&demo=student' : ''}`;
/** @type {{ code: string, name: string }[]} */ let subjects = [];
let code = '';
/** @type {any} */ let D = null;
/** Building your own exam needs Plus, and this student hasn't got it. */ let locked = false;
const custom = { minutes: 30, format: 'any', areas: /** @type {string[]} */ ([]), fresh: true };

const mins = (/** @type {number} */ m) => (m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`);
const examName = (/** @type {any} */ p) => (p.exam ? `Exam ${String(p.exam).replace(/^E/, '')}` : p.name);

function renderSubjects() {
  const el = $('ex-subjects');
  el.hidden = subjects.length < 2;
  el.innerHTML = subjects.map((s) => `<button type="button" role="tab" data-s="${esc(s.code)}" aria-selected="${s.code === code}" style="--c:${subjectStyle(s.code, s.name).colour}">${esc(subjectStyle(s.code, s.name).short)}</button>`).join('');
  el.querySelectorAll('[data-s]').forEach((/** @type {any} */ b) => b.addEventListener('click', () => load(b.dataset.s)));
}

function render() {
  const open = D.sittings.find((/** @type {any} */ s) => !s.submittedAt && !s.timeUp);
  $('ex-open').innerHTML = open
    ? `<section class="card ex-now"><div><span class="eyebrow">In progress</span><h2>${esc(open.title)}</h2><p>${open.timed ? 'The clock is running. If it reaches zero, your exam is handed in with whatever you have done.' : 'No time limit, so pick it up whenever you like.'}</p></div>
        <div class="actions"><button type="button" class="btn btn-secondary" id="ex-bin">Throw it away</button><a class="btn" href="${runUrl(open.id)}">Keep going</a></div></section>`
    : '';
  $('ex-bin')?.addEventListener('click', () => bin(open));

  const goes = (/** @type {string} */ id) => D.sittings.filter((/** @type {any} */ s) => s.paperId === id && s.submittedAt);
  const sat = D.papers.filter((/** @type {any} */ p) => goes(p.id).length).length;
  $('ex-progress').textContent = D.papers.length ? `${sat} of ${D.papers.length} sat` : '';
  /** @type {Map<string, any[]>} */ const years = new Map();
  for (const p of D.papers) {
    const y = String(p.year ?? 'Other');
    years.set(y, [...(years.get(y) ?? []), p]);
  }
  $('ex-papers').innerHTML = D.papers.length
    ? [...years]
        .map(
          ([y, ps]) => `<div class="ex-year"><h3>${esc(y)}</h3><div>${ps
            .map((/** @type {any} */ p) => {
              const g = goes(p.id);
              const best = Math.max(-1, ...g.map((/** @type {any} */ x) => x.pct ?? -1));
              const wait = g.find((/** @type {any} */ x) => x.toMark);
              const part = p.open < p.total ? `${p.open} of ${p.total} questions open to you` : plural(p.total, 'question');
              const how = wait ? `<a class="tg warn" href="${runUrl(wait.id)}">${wait.toMark} to mark</a>` : best >= 0 ? `<span class="tg ${best >= 80 ? 'good' : best >= 50 ? 'part' : 'bad'}">Best ${best}%</span>` : p.tried ? `<span class="tg">${p.tried} seen before</span>` : '';
              return `<div class="ex-paper"><div><b>${esc(examName(p))}</b><span>${part} · ${plural(p.marks, 'mark')} · ${mins(p.minutes)}</span></div>${how}<button type="button" class="btn ${g.length ? 'btn-secondary' : ''} btn-small" data-paper="${esc(p.id)}">${g.length ? 'Sit again' : 'Start'}</button></div>`;
            })
            .join('')}</div></div>`,
        )
        .join('')
    : emptyState('thinking', '<b>No papers open yet.</b>They appear here as your teacher opens each area of study.', true);
  $('ex-papers').querySelectorAll('[data-paper]').forEach((/** @type {any} */ b) => b.addEventListener('click', () => startDialog(D.papers.find((/** @type {any} */ p) => p.id === b.dataset.paper))));

  renderCustom();

  const past = D.sittings.filter((/** @type {any} */ s) => s.submittedAt);
  const row = (/** @type {any} */ s) => `<li><a href="${runUrl(s.id)}"><span><b>${esc(s.title)}</b><small>${fmtDay(dayKey(s.startedAt), { day: 'numeric', month: 'short' })}${s.toMark ? ` · ${plural(s.toMark, 'written answer')} to mark` : ` · ${s.score} / ${s.maxScore}`}</small></span>
      <span class="ex-bar" aria-hidden="true"><i style="width:${s.pct ?? 0}%"></i></span><b class="pc">${s.pct != null ? `${s.pct}%` : '–'}</b></a></li>`;
  $('ex-past').innerHTML = past.length
    ? `<ul class="ex-past">${past.slice(0, 6).map(row).join('')}</ul>${past.length > 6 ? `<details class="ex-more"><summary>${past.length - 6} earlier</summary><ul class="ex-past">${past.slice(6).map(row).join('')}</ul></details>` : ''}`
    : '<p class="muted">Finish an exam and your score shows here, next to the state average.</p>';
}

function renderCustom() {
  const f = $('ex-custom');
  if (locked) {
    f.innerHTML = plusCard('Choose how long, which areas of study and what kind of questions, and get a fresh exam each time. Part of vprepcaa Plus. Past papers stay free.');
    return;
  }
  const chip = (/** @type {string} */ name, /** @type {any} */ v, /** @type {string} */ label, /** @type {boolean} */ on, type = 'radio') => `<label class="chip"><input type="${type}" name="${name}" value="${esc(v)}" ${on ? 'checked' : ''}><span>${esc(label)}</span></label>`;
  f.innerHTML = `
    <fieldset><legend>How long</legend><div class="chips">${D.custom.minutes.map((/** @type {number} */ m) => chip('minutes', m, mins(m), m === custom.minutes)).join('')}</div></fieldset>
    <fieldset><legend>Questions</legend><div class="chips">${[['any', 'Both kinds'], ['mc', 'Multiple choice'], ['written', 'Written']].map(([v, l]) => chip('format', v, l, v === custom.format)).join('')}</div></fieldset>
    ${D.areas.length > 1 ? `<fieldset><legend>Areas of study <span class="muted">leave blank for all of them</span></legend><div class="chips">${D.areas.map((/** @type {any} */ a) => { const l = areaLabel(D.subject.code, a); return chip('areas', a.id, `${l.title}`, custom.areas.includes(a.id), 'checkbox'); }).join('')}</div></fieldset>` : ''}
    <label class="switch"><input type="checkbox" name="fresh" ${custom.fresh ? 'checked' : ''}><i></i><span>Questions I haven't seen first</span></label>
    <button class="btn btn-block">Build it</button>`;
  f.onchange = () => {
    const d = new FormData(f);
    custom.minutes = Number(d.get('minutes'));
    custom.format = String(d.get('format'));
    custom.areas = d.getAll('areas').map(String);
    custom.fresh = d.has('fresh');
  };
  f.onsubmit = (/** @type {SubmitEvent} */ e) => {
    e.preventDefault();
    startDialog(null);
  };
}

/** How to sit it: the clock, reading time and extra time, as they were last time. */
function startDialog(/** @type {any} */ paper) {
  const open = D.sittings.find((/** @type {any} */ s) => !s.submittedAt && !s.timeUp);
  if (open) return toast(`Finish or throw away “${open.title}” first.`, false);
  const p = getPrefs().exam;
  const base = paper ? paper.minutes : custom.minutes;
  const f = $('start-form');
  f.innerHTML = `<h2 id="start-h">${esc(paper ? paper.name : `${mins(custom.minutes)} practice exam`)}</h2>
    <p class="muted">${paper ? `${plural(paper.open, 'question')}, ${plural(paper.marks, 'mark')}.${paper.open < paper.total ? ' The rest are in areas your class has not opened, so the time is shorter to match.' : ''}` : 'Picked fresh each time.'}</p>
    <div class="pick2"><label><input type="radio" name="timed" value="1" checked><span><b>Like the real thing</b><small id="st-time"></small></span></label><label><input type="radio" name="timed" value=""><span><b>No clock</b><small>Take your time, stop and come back</small></span></label></div>
    <div id="st-opts"><label class="switch"><input type="checkbox" name="reading" ${p.reading ? 'checked' : ''}><i></i><span>15 minutes reading time first</span></label>
    <label for="st-extra">Extra time</label><select id="st-extra" name="extra">${EXTRA_TIME.map((x) => `<option value="${x}" ${x === p.extra ? 'selected' : ''}>${x ? `${x}% extra` : 'None'}</option>`).join('')}</select></div>
    <p class="muted small">Nothing is marked until you hand it in. Have your ${/^CHEM/.test(D.subject.code) ? 'data book' : 'notes, formula sheet and calculator'} ready.</p>
    <p class="form-message" id="st-err" role="alert"></p>
    <div class="actions-row"><button type="button" class="btn btn-secondary" id="st-no">Not now</button><button class="btn" id="st-go">Start</button></div>`;
  const sync = () => {
    const d = new FormData(f);
    $('st-time').textContent = `${mins(Math.round(base * (1 + Number(d.get('extra')) / 100)))}, handed in when time is up`;
    $('st-opts').hidden = !d.get('timed');
  };
  f.onchange = sync;
  sync();
  $('st-no').onclick = () => $('start-dlg').close();
  f.onsubmit = async (/** @type {SubmitEvent} */ e) => {
    e.preventDefault();
    const d = new FormData(f);
    const timed = !!d.get('timed');
    const extra = Number(d.get('extra'));
    const reading = d.has('reading');
    if (timed) setPrefs({ exam: { ...getPrefs().exam, extra, reading } });
    $('st-go').disabled = true;
    const { status, data } = await api('/api/v1/exams', { method: 'POST', body: JSON.stringify({ subject: code, ...(paper ? { paperId: paper.id } : { custom }), timed, reading, extra }) });
    if (status === 200) return void (location.href = runUrl(data.id));
    $('st-go').disabled = false;
    $('st-err').textContent = data.error === 'plus_required' ? 'Building your own exam is part of vprepcaa Plus.' : data.error === 'no_questions' ? 'No questions fit those choices. Try a longer exam or more areas of study.' : 'It did not start. Check your connection and try again.';
  };
  $('start-dlg').showModal();
}

/** Throwing away an exam can't be undone, so it's asked first. */
function bin(/** @type {any} */ s) {
  const f = $('start-form');
  f.innerHTML = `<h2 id="start-h">Throw this exam away?</h2><p class="muted">Your answers and working in “${esc(s.title)}” will be deleted. This can't be undone.</p><div class="actions-row"><button type="button" class="btn btn-secondary" id="st-no">Keep it</button><button class="btn" id="st-go">Throw it away</button></div>`;
  f.onchange = null;
  $('st-no').onclick = () => $('start-dlg').close();
  f.onsubmit = async (/** @type {SubmitEvent} */ e) => {
    e.preventDefault();
    const { status } = await api(`/api/v1/exams/${encodeURIComponent(s.id)}`, { method: 'DELETE' });
    $('start-dlg').close();
    if (status !== 200) return toast('That did not work. Check your connection and try again.', false);
    toast('Thrown away.');
    load(code);
  };
  $('start-dlg').showModal();
}

async function load(/** @type {string} */ c) {
  if (c !== code) custom.areas = [];
  code = c;
  try {
    localStorage.setItem('vprepcaa.dashSubject', c);
  } catch {
    /* private mode */
  }
  document.documentElement.style.setProperty('--sc', subjectStyle(c).colour);
  renderSubjects();
  const { status, data } = await api(`/api/v1/exams?subject=${encodeURIComponent(c)}`);
  if (status !== 200) {
    $('ex-papers').innerHTML = '<p>Your exams did not load.</p><button type="button" class="btn btn-small" id="ex-again">Try again</button>';
    $('ex-again').onclick = () => load(c);
    return;
  }
  D = data;
  render();
}

async function start() {
  if (DEMO_STUDENT) {
    renderAccountNav(/** @type {any} */ (demoStudentMe));
    mountDemoPanel({ title: 'Preview: exams', note: 'Made-up papers and results, no sign-in. Exams you start stay in this tab.', links: [{ label: 'Dashboard', href: '/student/?demo=student' }, { label: 'Exams', href: '/exams/?demo=student' }, { label: 'Settings', href: '/settings/?demo=student' }, ...PLUS_DEMO_LINKS] });
    locked = needsPlus(demoStudentMe);
    subjects = [{ code: 'GEN34', name: 'General Mathematics Units 3&4' }];
    return load('GEN34');
  }
  const me = await initHeader();
  if (!me) return location.replace(`/?next=${encodeURIComponent(location.pathname + location.search)}`);
  if (me.role !== 'student') {
    $('ex-papers').innerHTML = '<p>Practice exams are for student accounts.</p>';
    document.querySelector('.ex-side')?.remove();
    return;
  }
  locked = needsPlus(me);
  const { status, data } = await api('/api/v1/dashboard');
  subjects = status === 200 ? data.subjects.map((/** @type {any} */ s) => ({ code: s.code, name: s.name })) : [];
  if (!subjects.length) {
    $('ex-papers').innerHTML = emptyState('wave', '<b>Join a class first.</b>Papers open once you are in one.', true);
    document.querySelector('.ex-side')?.remove();
    return;
  }
  const want = params.get('subject') ?? localStorage.getItem('vprepcaa.dashSubject');
  load(subjects.find((s) => s.code === want)?.code ?? subjects[0].code);
}
start();
