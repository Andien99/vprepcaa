// /practice/: answering questions, in the focus-room layout from the question screen
// redesign (28 Nov demo).
//   ?mode=nonstop&subject=GEN34&topics=<ids>   questions keep coming; topics can change partway
//   ?mode=daily|fix|mixed&subject=GEN34   ?mode=topic&chapter=<id>   ?assignment=<id>   ?exam=<sitting id>
// Multiple choice: big A-E cards, checked straight away with a feedback sheet where Wattle
// reacts (homework: saved, checked when handed in). Written: work in the working space,
// then "Check my working" shows each part's solution to mark 0..n against.
// Practice exams (/exams/) use the homework flow (nothing is marked until it's handed in) with
// a clock, reading time and flags. Working for homework and exams is saved (working.js).
import { initHeader } from './header.js';
import { renderMarkdown, typeset } from './md.js';
import { InkPad, inkSnapshot } from './ink.js';
import { renderAccountNav } from './header.js';
import { DEMO_STUDENT, demoStudentMe, demoApi, demoHomeworkReset, demoHomeworkFill } from './demo-student.js';
import { WorkStore, mountWorkTools, showWork, hasWork } from './working.js';
import { getPrefs } from './prefs.js';
import { plusCard } from './plus-gate.js';
import { openPicker, pickQuery, savePick, topicLabel, NONE } from './nonstop.js';
import { subjectStyle, shade } from './subjects.js';
import { nudge, closeNudge, emptyState, reactionHTML, reactionFor, mountDemoPanel, wattleImg } from './wattle.js';

const $ = (/** @type {string} */ id) => /** @type {any} */ (document.getElementById(id));
const esc = (/** @type {unknown} */ s) => String(s ?? '').replace(/[&<>"']/g, (c) => /** @type {Record<string, string>} */ ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const TZ = 'Australia/Melbourne';
const KIND = /** @type {Record<string, string>} */ ({ fix: 'Fix', retrieval: 'Retrieval', strengthen: 'Strengthen', stretch: 'Stretch', new: 'New', similar: 'Similar' });
const params = new URLSearchParams(location.search);
const DASH = DEMO_STUDENT ? '/student/?demo=student' : '/student/';
const EXAMS = () => `/exams/?${new URLSearchParams({ ...(S?.subject?.code ? { subject: S.subject.code } : {}), ...(DEMO_STUDENT ? { demo: 'student' } : {}) })}`;

/** @type {any} */ let S = null; // the session from the API
let idx = 0;
/**
 * Per-question state for this visit.
 * @type {Map<string, { selected?: string, result?: any, solution?: any, solError?: string, solViewed?: boolean, marking?: boolean, partMarks?: number[], ink?: any, elapsed: number, shownAt?: number, saving?: boolean }>}
 */
const st = new Map();
/** @type {InkPad | null} */ let pad = null;
let finished = false;
/** Non-stop practice, while it's on (see the section further down). */
/** @type {{ run: string, pick: import('./nonstop.js').Pick, skip: Set<string>, n: number, got: number, of: number, gone: number, dry: boolean, label: string, fetching: Promise<number> | null } | null} */ let NS = null;
/** The last question of the set. Non-stop practice hasn't got one. */
const isLast = () => !NS && idx === S.items.length - 1;
/** Bound reference: is it allowed for this subject, and which questions are in it (question id -> item id). */
const REFS = { allowed: false, rule: '', exams: /** @type {string[]} */ ([]), ids: /** @type {Map<string, string>} */ (new Map()) };
/** What was last uploaded as each question's working (so unchanged working isn't sent again). */
const refSig = new Map();
const BOOK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5z"/><path d="M5 19.5A1.5 1.5 0 0 0 6.5 21H19v-3M9 7h6"/></svg>';
const NOTE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/></svg>';
const FLAG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 21V4M5 4h11l-1.8 4L16 12H5"/></svg>';
const TICK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';

const state = (/** @type {string} */ id) => {
  if (!st.has(id)) st.set(id, { elapsed: 0 });
  return /** @type {any} */ (st.get(id));
};
const isHw = () => !!S?.assignment;
/** A practice exam: the homework flow with a clock. */
const isEx = () => !!S?.exam;
const exOpen = () => isEx() && !S.assignment.submitted;
/** "homework" or "exam", for sentences. */
const what = () => (isEx() ? 'exam' : 'homework');
const PREFS = getPrefs();
/** Saved working for this homework or exam. */
/** @type {WorkStore | null} */ let works = null;
const hwOpen = () => isHw() && !S.assignment.submitted;

function toast(/** @type {string} */ text, ok = true, /** @type {{ href: string, label: string } | null} */ link = null) {
  const b = $('banner');
  b.textContent = text;
  if (link) {
    const a = document.createElement('a');
    a.href = link.href;
    a.textContent = link.label;
    a.className = 'toast-link';
    b.append(' ', a);
  }
  b.classList.toggle('banner-error', !ok);
  b.hidden = false;
  clearTimeout(/** @type {any} */ (toast).t);
  /** @type {any} */ (toast).t = setTimeout(() => (b.hidden = true), 5000);
}

async function api(/** @type {string} */ path, /** @type {RequestInit} */ init = {}) {
  if (DEMO_STUDENT) return demoApi(path, init);
  const res = await fetch(path, { credentials: 'same-origin', ...init, headers: { ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(init.headers ?? {}) } });
  if (res.status === 401) {
    location.replace(`/?next=${encodeURIComponent(location.pathname + location.search)}`);
    throw new Error('signed_out');
  }
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

// ---- Status of each question -------------------------------------------------------

/** 'full' | 'part' | 'zero' | 'saved' | '' for the chip and summary. */
function statusOf(/** @type {any} */ item) {
  const s = state(item.id);
  const r = s.result && !s.result.hidden ? { m: s.result.marksAwarded, of: s.result.marksAvailable } : null;
  const fromServer = isHw() ? (item.answer?.marks != null ? { m: item.answer.marks, of: item.answer.of } : null) : item.done && item.last ? { m: item.last.marks, of: item.last.of } : null;
  const res = r ?? fromServer;
  if (res) return res.m >= res.of ? 'full' : res.m > 0 ? 'part' : 'zero';
  if (s.result?.hidden || (isHw() && item.answer)) return 'saved';
  return '';
}

// ---- Rendering -------------------------------------------------------------------------

function fmtDue(/** @type {number} */ ms) {
  return new Intl.DateTimeFormat('en-AU', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(ms));
}

function solutionHTML(/** @type {any} */ sol) {
  if (!sol?.sec?.length) return '<p class="muted">No worked solution for this question yet.</p>';
  if (sol.sec.length === 1) return `<div class="md" id="soltext">${renderMarkdown(sol.sec[0].md)}</div>`;
  const tabs = sol.sec.map((/** @type {any} */ s, /** @type {number} */ i) => `<button type="button" data-tab="${i}" aria-pressed="${i === 0}">${esc(s.t)}</button>`).join('');
  return `<div class="soltabs">${tabs}</div><div class="md" id="soltext">${renderMarkdown(sol.sec[0].md)}</div>`;
}

function wireSolutionTabs(/** @type {HTMLElement} */ root, /** @type {any} */ sol) {
  root.querySelectorAll('[data-tab]').forEach((/** @type {any} */ b) =>
    b.addEventListener('click', () => {
      root.querySelectorAll('[data-tab]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      const box = /** @type {HTMLElement} */ (root.querySelector('#soltext'));
      box.innerHTML = renderMarkdown(sol.sec[Number(b.dataset.tab)].md);
      typeset(box);
    }),
  );
}

async function loadSolution(/** @type {any} */ it) {
  const s = state(it.id);
  if (s.solution || s.solError) return;
  const { status, data } = await api(`/api/v1/questions/${encodeURIComponent(it.id)}/solution`);
  if (status === 200) s.solution = data;
  else s.solError = data.error === 'solutions_hidden' ? 'hidden' : 'missing';
}

/** Parts to mark: the solution's own parts, or the whole question as one. */
function partsFor(/** @type {any} */ it, /** @type {any} */ sol) {
  if (sol?.parts?.length) return sol.parts;
  const main = sol?.sec?.find((/** @type {any} */ x) => /accepted|worked|answer/i.test(x.t)) ?? sol?.sec?.[0];
  return [{ label: 'Whole question', marks: it.marks, solution: main?.md ?? '', notes: '' }];
}

// ---- Rendering: the focus room from the question screen redesign (28 Nov demo) ------------
// Focus bar (leave, set, progress, timer, finish) / question card | answer bench / action bar,
// with a feedback sheet that slides up over the action bar after each check, Wattle in it.

const LETTERS = /** @type {Record<string, string>} */ ({ GEN34: 'gen', MM34: 'mm', CHEM34: 'chem', SM34: 'sm' });
const ICON = {
  x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M9 2h6"/></svg>',
  arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
};
const short = (/** @type {string} */ n) => n.replace(/ Units 3&4$/, '').replace(/^General Mathematics$/, 'General Maths').replace(/^Mathematical Methods$/, 'Methods');
/** Minutes at exam pace: about 1.5 minutes a mark. */
const pace = (/** @type {number} */ marks) => {
  const m = marks * 1.5;
  return m < 2 ? `about ${m === 1.5 ? '1½' : m} min` : `about ${Math.round(m)} min`;
};
const answered = (/** @type {any} */ it) => (isHw() ? !!it.answer || !!state(it.id).result : !!state(it.id).result || (it.done && !!it.last));

function renderSetbar() {
  const a = S.assignment;
  $('pr').dataset.sub = LETTERS[S.subject?.code] ?? 'gen';
  const own = subjectStyle(S.subject?.code ?? '');
  if (own.custom) {
    // The student's own colour for this subject.
    $('pr').style.setProperty('--c', own.colour);
    $('pr').style.setProperty('--cd', shade(own.colour, -0.28));
    if (document.documentElement.dataset.theme !== 'dark') $('pr').style.setProperty('--cs', own.soft);
  }
  const n = S.items.length;
  const segs = S.items
    .map((/** @type {any} */ it, /** @type {number} */ i) => `<button type="button" class="${i === idx && !finished ? 'now' : ''} ${answered(it) ? 'done' : ''}${hwPicked.has(i) && !a?.submitted ? ' flag' : ''}${a?.submitted ? ` r-${hwStatus(it).k}` : ''}" data-i="${i}" aria-label="Question ${i + 1}${answered(it) ? ', answered' : ''}"${i === idx && !finished ? ' aria-current="step"' : ''}></button>`)
    .join('');
  const count = hwView ? /** @type {Record<string, string>} */ ({ review: 'Review', confirm: 'Hand in', results: 'Handed in' })[hwView] : finished ? 'All done' : `${idx + 1} of ${n}`;
  const sub = isEx()
    ? `Practice exam${a.submitted ? ' · <b class="ok">Handed in</b>' : ''}`
    : a
    ? `${esc(a.className)} · ${a.dueAt ? `${a.overdue && !a.submitted ? 'was due' : 'due'} ${esc(fmtDue(a.dueAt))}` : 'no due date'}${a.submitted ? ' · <b class="ok">Handed in</b>' : ''}`
    : esc(S.title);
  const end = a
    ? a.submitted
      ? hwView === 'results' ? '' : '<button type="button" class="ib" id="hw-results">Results</button>'
      : a.canSubmit && !hwView ? '<button type="button" class="ib go" id="handin">Review &amp; hand in</button>' : ''
    : finished ? '' : '<button type="button" class="ib" id="finish">Finish</button>';
  $('setbar').innerHTML = `
    <button type="button" class="ib x" id="leave" aria-label="Leave this set">${ICON.x}</button>
    <div class="set"><i class="sd"></i><b>${esc(a ? S.title : short(S.subject?.name ?? S.title))}</b><span>${a ? sub : esc(S.mode === 'fix' ? 'Fix mistakes' : S.mode === 'daily' ? "Today's questions" : S.title)}</span></div>
    ${NS ? `<div class="prog ns"><button type="button" class="ib" id="ns-topics" title="Change topics"><span>${esc(NS.label)}</span>${CHEV}</button><span class="n">${NS.n ? `${NS.n} done, ${Math.round((100 * NS.got) / NS.of)}%` : 'Just started'}</span></div>` : `<div class="prog"><div class="segs" role="navigation" aria-label="Questions">${segs}</div><span class="n">${count}</span></div>`}
    ${exOpen() ? `<span class="ib timer xclock" id="xclock" role="timer">${ICON.clock}<span id="xtime"></span></span>` : PREFS.practice.timer && !a?.submitted ? `<span class="ib timer" title="Time on this question">${ICON.clock}<span id="timer">0:00</span></span>` : ''}
    ${end}`;
  $('setbar').querySelectorAll('[data-i]').forEach((/** @type {HTMLElement} */ b) => b.addEventListener('click', () => go(Number(b.dataset.i))));
  $('leave').addEventListener('click', leave);
  $('finish')?.addEventListener('click', showSummary);
  $('ns-topics')?.addEventListener('click', changeTopics);
  $('handin')?.addEventListener('click', hwReview);
  $('hw-results')?.addEventListener('click', hwResults);
  if (exOpen()) tickExam();
}

function renderQuestion() {
  const it = S.items[idx];
  const zoom = Number(sessionStorage.getItem('pp-zoom') ?? '1');
  const mc = it.format === 'multiple_choice';
  const inRef = REFS.ids.has(it.id);
  const seenResult = !!statusOf(it) && statusOf(it) !== 'saved';
  const facts = [it.exam ? `Exam ${esc(String(it.exam).replace(/^E/, ''))}` : '', it.statePct != null && (PREFS.practice.stats || seenResult) ? `${it.statePct}% of students got full marks` : '', it.difficulty && !exOpen() ? `${esc(it.difficulty)}` : ''].filter(Boolean).join(' · ');
  $('qcard').className = 'card qcard fade';
  $('qcard').innerHTML = `
    <div class="qhead">
      <span class="qnum">${idx + 1 + (NS?.gone ?? 0)}</span>
      ${it.topic && !exOpen() ? `<span class="pill c">${esc(it.topic)}</span>` : ''}
      <span class="pill">${mc ? 'Multiple choice' : 'Written'}</span>
      <span class="pill">${it.marks} mark${it.marks === 1 ? '' : 's'}</span>
      ${it.kind ? `<span class="tg ${esc(it.kind)}">${KIND[it.kind] ?? esc(it.kind)}</span>` : ''}
    </div>
    <div class="qsub"><span class="src"><b>${esc(it.ref)}</b>${facts ? ` · ${facts}` : ''}</span>
      <span class="zoom" aria-label="Zoom"><button type="button" data-z="-1" aria-label="Zoom out">−</button><output id="zoomv">${Math.round(zoom * 100)}%</output><button type="button" data-z="1" aria-label="Zoom in">+</button></span>
      ${REFS.allowed && !exOpen() ? `<button type="button" class="refbtn ${inRef ? 'on' : ''}" id="addref" ${inRef ? 'title="Change how it appears in your bound reference"' : ''}>${inRef ? `${TICK}In bound reference` : `${BOOK}Add to bound reference`}</button>` : ''}
    </div>
    <div class="qimg" id="qimg" style="--zoom:${zoom}">${it.image ? `<img src="${esc(it.image)}" alt="Question ${esc(it.ref)}">` : '<div class="noimg">No image for this question yet.</div>'}</div>
    <div class="qfoot"><span>Exam pace: <b>${pace(it.marks)}</b></span><span class="qtools">${exOpen() ? '' : `<button type="button" id="q-note" aria-expanded="false">${NOTE}My note</button>`}<button type="button" id="q-report">${FLAG}Report a problem</button></span></div>
    <div class="qnote" id="qnote" hidden></div>`;
  wireQuestionTools(it);
  $('addref')?.addEventListener('click', () => addToReference(it));
  $('qcard').querySelectorAll('[data-z]').forEach((/** @type {HTMLElement} */ b) =>
    b.addEventListener('click', () => {
      const z = Math.min(3, Math.max(0.5, Number(sessionStorage.getItem('pp-zoom') ?? '1') + Number(b.dataset.z) * 0.25));
      sessionStorage.setItem('pp-zoom', String(z));
      $('qimg').style.setProperty('--zoom', String(z));
      $('zoomv').textContent = `${Math.round(z * 100)}%`;
    }),
  );
}

/** A–E answer cards: chosen, then right or wrong once checked. */
function optClass(/** @type {string} */ o, /** @type {any} */ s) {
  const r = s.result;
  const correct = r?.correctOption ?? s.solution?.correctOption;
  if (r && !r.hidden && correct) {
    if (o === correct) return 'ok';
    if (o === s.selected) return 'no';
    return 'dim';
  }
  return o === s.selected ? 'sel' : '';
}

/** The state's answer split for an MC question, only once it's been checked. */
function splitFor(/** @type {any} */ s) {
  const r = s.result;
  if (!r || r.hidden) return null;
  const sp = r.optionSplit ?? s.solution?.optionSplit;
  if (!sp?.pcts) return null;
  const correct = r.correctOption ?? s.solution?.correctOption;
  return { ...sp, correct };
}

function solutionHTMLFor(/** @type {any} */ it, /** @type {any} */ s) {
  if (s.solError === 'hidden') return '<p class="muted">Solutions for this question open later (your teacher has homework with it).</p>';
  return solutionHTML(s.solution);
}

function renderAnswer() {
  const it = S.items[idx];
  const s = state(it.id);
  const mc = it.format === 'multiple_choice';
  const a = S.assignment;
  const answeredBefore = isHw() ? it.answer : null;
  if (mc && !s.selected && answeredBefore?.selectedOption) s.selected = answeredBefore.selectedOption;
  if (isHw() && a.submitted && !s.result && answeredBefore?.marks != null) s.result = { marksAwarded: answeredBefore.marks, marksAvailable: answeredBefore.of, isCorrect: answeredBefore.marks >= answeredBefore.of };
  // Handed-in homework with solutions open: show each solution without a click.
  if (isHw() && a.submitted && a.solutionsVisible && !s.solution && !s.solError && it.hasSolution) {
    s.solViewed = true;
    loadSolution(it).then(() => S.items[idx] === it && !hwView && renderAnswer());
  }
  const parts = [];
  if (exReading()) {
    $('abody').innerHTML = `<div class="panel reading fade">${wattleImg('breathe')}<h3>Reading time</h3><p>Look through the questions and plan where to start, like on the day. You can write when reading time ends.</p><p class="rt" id="rt-left"></p></div>`;
    $('abody').dataset.q = '';
    pad = null;
    renderActions();
    tickExam();
    return;
  }
  // Saved working from an earlier visit comes in first, so nothing gets written over.
  if (works && !works.works.has(it.id)) {
    if (!it.worked) works.get(it.id);
    else {
      $('abody').innerHTML = '<div class="panel"><div class="skel" style="min-height:220px"></div></div>';
      $('abody').dataset.q = '';
      pad = null;
      works.load(it.id).then((okay) => {
        if (S.items[idx] !== it || hwView) return;
        if (okay) return renderAnswer();
        $('abody').innerHTML = '<div class="panel"><p>Your saved working did not load. Check your connection.</p><button type="button" class="btn" id="wk-again">Try again</button></div>';
        $('wk-again').addEventListener('click', renderAnswer);
      });
      renderActions();
      return;
    }
  }
  if (works) s.ink = works.get(it.id).strokes;
  if (a?.feedback && a.submitted && idx === 0) parts.push(`<div class="notice"><div class="t">Teacher feedback</div><div class="md">${renderMarkdown(a.feedback)}</div></div>`);
  if (a?.instructions && !a.submitted && idx === 0) parts.push(`<div class="notice"><div class="t">Instructions</div><div class="md">${renderMarkdown(a.instructions)}</div></div>`);
  const showSolution = (s.solution || s.solError) && (s.result ? !s.result.hidden : s.solViewed) && !(s.marking && !s.result) && !(mc && isHw() && !a.submitted);

  if (mc) {
    const locked = (!!s.result && !s.result.hidden) || (isHw() && a.submitted);
    const split = splitFor(s);
    const opts = it.options
      .map((/** @type {string} */ o) => {
        const c = optClass(o, s);
        const tag = c === 'ok' ? '<span class="tag">Answer</span>' : c === 'no' ? '<span class="tag">Your pick</span>' : '';
        const p = split?.pcts?.[o];
        const dist = p != null ? `<span class="dist" style="--w:${Math.max(0, Math.min(100, Number(p)))}%"></span>` : '';
        const pc = p != null ? `<span class="pc">${Math.round(Number(p))}%</span>` : '';
        return `<button type="button" class="opt ${c}${split ? ' has-split' : ''}" data-o="${o}" aria-pressed="${s.selected === o}" ${locked ? 'disabled' : ''}${p != null ? ` aria-label="${o}${tag ? `, ${c === 'ok' ? 'answer' : 'your pick'}` : ''}, ${Math.round(Number(p))}% of students chose this"` : ''}>${dist}<span class="L">${o}</span><span class="tx">${c === 'sel' ? 'Selected' : ''}</span>${tag}${pc}</button>`;
      })
      .join('');
    const splitNote = split ? `<p class="small split-note">${split.full ? 'Bars show how students across the state answered in the exam (examiners\' report).' : `${Math.round(Number(split.pcts[split.correct]))}% of students across the state chose the right answer (examiners\' report).`}</p>` : '';
    const missed = isHw() && a.submitted && !s.result ? '<p class="small" style="color:var(--no-d)">You didn\'t answer this one.</p>' : '';
    const saved = s.result?.hidden || (isHw() && !a.submitted && answeredBefore) ? `<p class="small">Saved. ${isEx() ? 'You can change it until you hand in.' : "You'll see if it's right after you hand it in."}</p>` : '';
    parts.push(`<div class="ph"><b>Choose one answer</b><span class="m">Press <kbd>A</kbd>–<kbd>${it.options[it.options.length - 1]}</kbd> then <kbd>Enter</kbd></span></div>
      <div class="opts" role="group" aria-label="Options">${opts}</div>${splitNote}${missed}${saved}`);
    if (showSolution) parts.push(`<div class="sol" id="solbox"><h3>Worked solution</h3>${solutionHTMLFor(it, s)}</div>`);
    if (!(isHw() && a.submitted) || hasWork(works?.works.get(it.id))) parts.push(`<details class="extra" id="workbox"><summary><b>Scratch working</b> <span>optional, not marked</span></summary><div id="inkhost"></div></details>`);
  } else if (isHw() && !a.solutionsVisible) {
    const why = isEx() ? 'Show every step. You mark it after you hand in.' : a.solutionsVisibility === 'after_submit' ? "You'll mark this against the solution after you hand the homework in." : a.solutionsVisibility === 'after_due' ? 'Solutions open after the due date. Your teacher may mark this one.' : 'Your teacher will mark this one.';
    const marked = a.submitted && answeredBefore?.marks != null;
    parts.push(`${marked ? markedBox(it) : ''}<div class="ph"><b>Your working</b><span class="m">${marked ? '' : why}</span></div><div class="board" id="inkhost"></div>`);
  } else if (s.marking && s.solution && !s.result) {
    const ps = partsFor(it, s.solution);
    if (!s.partMarks || s.partMarks.length !== ps.length) s.partMarks = ps.map(() => /** @type {any} */ (null));
    const cards = ps
      .map((/** @type {any} */ p, /** @type {number} */ i) => {
        const chips = Array.from({ length: p.marks + 1 }, (_, m) => `<button type="button" data-p="${i}" data-m="${m}" class="${s.partMarks?.[i] === m ? 'on' : ''}" aria-pressed="${s.partMarks?.[i] === m}">${m}</button>`).join('');
        const full = s.partMarks?.[i] === p.marks;
        return `<div class="spart">
          <h3><span class="pl">${esc(String(p.label).replace(/^Whole question$/, '✓'))}</span>${/^Whole question$/.test(p.label) ? 'Whole question' : `Part ${esc(p.label)}`}<span class="m">${p.marks} mark${p.marks === 1 ? '' : 's'}</span></h3>
          ${p.solution ? `<div class="md">${renderMarkdown(p.solution)}</div>` : '<p class="muted small" style="margin:0">Check this part against the full solution below.</p>'}
          ${p.notes ? `<details class="enotes"><summary>Examiner notes</summary><div class="md">${renderMarkdown(p.notes)}</div></details>` : ''}
          ${p.avg != null ? `<div class="avg">State average ${p.avg} / ${p.marks}<span class="bar"><i style="width:${Math.round((100 * p.avg) / p.marks)}%"></i></span>${p.zeroPct != null ? `${p.zeroPct}% scored 0` : ''}</div>` : ''}
          <div class="smark"><span>Your mark</span>${chips}${full ? '<span class="okm">Full marks</span>' : ''}</div>
        </div>`;
      })
      .join('');
    parts.push(`<div class="ph"><b>Solution</b><span class="m">Mark each part against the marking guide</span></div>${cards}
      <div class="extra"><div class="eh">Your working <span>side by side with the solution</span></div><div class="board" id="inkhost"></div></div>`);
  } else if (s.result) {
    if (isHw()) parts.push(markedBox(it));
    parts.push(`<div class="ph"><b>Your working</b><span class="m">${s.result.hidden ? 'Saved' : `${s.result.marksAwarded} / ${s.result.marksAvailable} marks`}</span></div><div class="board" id="inkhost"></div>`);
    if (showSolution) parts.push(`<div class="sol" id="solbox"><h3>Worked solution</h3>${solutionHTMLFor(it, s)}</div>`);
  } else {
    parts.push(`<div class="ph"><b>Your working</b><span class="m">Show every step, like on the exam</span></div><div class="board" id="inkhost"></div>`);
    if (showSolution) parts.push(`<div class="sol" id="solbox"><h3>Worked solution</h3>${solutionHTMLFor(it, s)}</div>`);
  }

  const body = $('abody');
  const keepScroll = body.dataset.q === it.id ? body.scrollTop : 0;
  body.innerHTML = `<div class="panel fade">${parts.join('')}</div>`;
  body.dataset.q = it.id;
  body.scrollTop = keepScroll; // mark clicks re-render: stay where the student is
  $('pr').classList.toggle('sa', !mc);
  const wb = /** @type {HTMLDetailsElement | null} */ (document.getElementById('workbox'));
  if (wb) {
    wb.open = s.workOpen ?? (!!s.ink?.length || hasWork(works?.works.get(it.id)) || matchMedia('(min-width: 1100px) and (min-height: 640px)').matches);
    wb.addEventListener('toggle', () => (s.workOpen = wb.open));
  }
  wireAnswer(it, s);
  renderActions();
  typeset(body);
}

/** The bar along the bottom: what to do next. */
function renderActions() {
  const it = S.items[idx];
  const s = state(it.id);
  const mc = it.format === 'multiple_choice';
  const a = S.assignment;
  const last = isLast();
  const nextLabel = a ? hwNext().label : last ? 'Finish set' : 'Next question';
  const left = [];
  const right = [];
  if (exOpen()) {
    left.push(`<button type="button" class="cb flagbtn ${it.flagged ? 'on' : ''}" id="flag" aria-pressed="${!!it.flagged}">${FLAG}${it.flagged ? 'Flagged' : 'Flag for later'}</button>`);
    if (idx > 0) right.push('<button type="button" class="btn link" id="prev">Back</button>');
    right.push(`<button type="button" class="btn go" id="go-next">${nextLabel}${ICON.arrow}</button>`);
    $('abar').innerHTML = `${left.join('')}<span class="sp"></span>${right.join('')}`;
    wireActions(it, s);
    $('flag').addEventListener('click', () => flagQuestion(idx, !it.flagged));
    $('prev')?.addEventListener('click', () => go(idx - 1));
    return;
  }
  if (!s.result && !s.marking && !(isHw() && !a.solutionsVisible) && it.hasSolution && !s.solViewed && !(mc && isHw()))
    left.push(`<button type="button" class="cb" id="peek" title="Answers given after looking count less towards mastery">${ICON.eye}Show solution</button>`);
  if (mc) {
    if (isHw()) {
      if (!a.submitted) right.push(`<button type="button" class="btn link" id="skip">${answeredBefore(it) ? 'Next' : 'Skip'}</button><button type="button" class="btn go" id="check" ${s.selected ? '' : 'disabled'}>${answeredBefore(it) ? 'Update answer' : 'Save answer'}</button>`);
      else right.push(`${hwStepLink()}<button type="button" class="btn go" id="go-next">${nextLabel}${ICON.arrow}</button>`);
    } else if (s.result) {
      left.push('<button type="button" class="cb" id="retry">Try again</button>');
      right.push(`<button type="button" class="btn go" id="go-next">${nextLabel}${ICON.arrow}</button>`);
    } else right.push(`${last ? '' : '<button type="button" class="btn link" id="skip">Skip</button>'}<button type="button" class="btn go" id="check" ${s.selected ? '' : 'disabled'}>Check</button>`);
  } else if (isHw() && !a.solutionsVisible) {
    right.push(`${a.submitted ? hwStepLink() : ''}<button type="button" class="btn go" id="go-next">${nextLabel}${ICON.arrow}</button>`);
  } else if (s.marking && !s.result) {
    const ps = partsFor(it, s.solution);
    const marked = (s.partMarks ?? []).filter((/** @type {any} */ m) => m != null).length;
    const total = (s.partMarks ?? []).reduce((/** @type {number} */ n, /** @type {any} */ m) => n + (m ?? 0), 0);
    left.push(`<span class="info">${marked < ps.length ? `Mark each part to continue · <b>${marked} of ${ps.length}</b> marked` : `<b>${total} / ${it.marks}</b> marks`}</span>`, '<button type="button" class="btn link" id="cancelmark">Not yet</button>');
    right.push(`<button type="button" class="btn go" id="savemarks" ${marked < ps.length || s.saving ? 'disabled' : ''}>Continue${ICON.arrow}</button>`);
  } else if (s.result) {
    if (!isHw() || isEx()) left.push('<button type="button" class="cb" id="retry">Mark again</button>');
    right.push(`${isHw() ? hwStepLink() : ''}<button type="button" class="btn go" id="go-next">${nextLabel}${ICON.arrow}</button>`);
  } else {
    right.push(`${isHw() && a.submitted ? hwStepLink() : last && !isHw() ? '' : '<button type="button" class="btn link" id="skip">Skip</button>'}<button type="button" class="btn go" id="markit">Check my working</button>`);
  }
  $('abar').innerHTML = `${left.join('')}<span class="sp"></span>${right.join('')}`;
  wireActions(it, s);
}
const answeredBefore = (/** @type {any} */ it) => (isHw() ? it.answer : null);

/** Feedback sheet: slides up over the action bar after a check, with Wattle reacting. */
function showFeedback(/** @type {any} */ it, /** @type {any} */ r) {
  const sheet = $('fsheet');
  const last = isLast();
  let cls = 'good';
  let mood = 'happy';
  let title = 'Nice one!';
  let text = '';
  if (r.hidden) {
    cls = 'info';
    mood = 'checklist';
    title = 'Answer saved';
    text = "You'll see if it's right after you hand the homework in.";
  } else if (r.isCorrect) {
    title = ['Nice one!', 'Spot on!', 'Ripper!', 'Got it!'][Math.floor(Math.random() * 4)];
    text = it.format === 'multiple_choice' ? `${esc(r.correctOption ?? '')} is right.` : `Full marks: ${r.marksAwarded} / ${r.marksAvailable}.`;
  } else if (r.marksAwarded > 0) {
    cls = 'part';
    mood = 'you-got-this';
    title = 'Part marks';
    text = `${r.marksAwarded} of ${r.marksAvailable} marks. Have a look at what the missing marks were for.`;
  } else {
    cls = 'bad';
    mood = missesInARow >= 2 ? 'hug' : 'confused';
    title = 'Not this time';
    text = it.format === 'multiple_choice' ? `The answer is ${esc(r.correctOption ?? '')}.` : 'No marks on this one yet.';
  }
  if (!r.hidden && r.nextDue) text += ` It comes back ${r.isCorrect ? 'for review' : 'to fix'} from ${esc(new Intl.DateTimeFormat('en-AU', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(`${r.nextDue}T00:00:00Z`)))}.`;
  const why = !r.hidden && !r.isCorrect && it.format === 'multiple_choice' && document.getElementById('solbox') ? '<button type="button" class="btn ghost" id="fb-why">Why?</button>' : '';
  sheet.className = `fsheet ${cls}`;
  sheet.innerHTML = `${wattleImg(/** @type {any} */ (mood))}<div class="msg" role="status"><h3>${title}</h3><p>${text}</p></div>${why}<button type="button" class="btn go" id="fb-next">${isHw() ? hwNext().label.replace(/^Next question$/, 'Continue') : last ? 'Finish set' : 'Continue'}${ICON.arrow}</button>`;
  sheet.hidden = false;
  document.body.classList.add('fb-open');
  requestAnimationFrame(() => sheet.classList.add('show'));
  $('fb-next').focus({ preventScroll: true });
  // Settings: go straight on after a right answer.
  if (PREFS.practice.next && (r.isCorrect || r.hidden)) {
    const at = idx;
    setTimeout(() => idx === at && !sheet.hidden && $('fb-next')?.click(), 1400);
  }
  $('fb-next').addEventListener('click', () => {
    hideFeedback();
    if (isHw()) hwNext().run();
    else if (last) showSummary();
    else go(idx + 1);
  });
  $('fb-why')?.addEventListener('click', () => {
    hideFeedback();
    document.getElementById('solbox')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
}
function hideFeedback() {
  const sheet = $('fsheet');
  sheet.classList.remove('show');
  sheet.hidden = true;
  document.body.classList.remove('fb-open');
}

function wireAnswer(/** @type {any} */ it, /** @type {any} */ s) {
  const body = $('abody');
  body.querySelectorAll('.opt').forEach((/** @type {HTMLElement} */ b) =>
    b.addEventListener('click', () => {
      if (exOpen()) return pickInExam(it, s, /** @type {string} */ (b.dataset.o));
      s.selected = b.dataset.o;
      renderAnswer();
    }),
  );
  body.querySelectorAll('[data-p]').forEach((/** @type {HTMLElement} */ b) =>
    b.addEventListener('click', () => {
      s.partMarks[Number(b.dataset.p)] = Number(b.dataset.m);
      renderAnswer();
    }),
  );
  const solbox = $('solbox');
  if (solbox && s.solution) wireSolutionTabs(solbox, s.solution);
  // Working space keeps its ink per question for this visit.
  const host = $('inkhost');
  if (host) {
    if (works && S.assignment.submitted) {
      // Handed in: the working as it was, not to be changed.
      pad = null;
      host.classList.remove('board');
      showWork(host, works.get(it.id), (id) => /** @type {WorkStore} */ (works).photoUrl(it.id, id));
      return;
    }
    if (pad && pad.host !== host) state(S.items[idx].id).ink = pad.value;
    const mine = new InkPad(host, {
      height: it.format === 'multiple_choice' ? 260 : 380,
      onChange: () => {
        s.ink = mine.value;
        if (!works) return;
        works.get(it.id).strokes = mine.value;
        works.changed(it.id);
      },
    });
    pad = mine;
    pad.value = s.ink ?? [];
    if (works) {
      const tools = document.createElement('div');
      host.after(tools);
      mountWorkTools(tools, works, it.id, { toast });
    }
  } else pad = null;
}

function wireActions(/** @type {any} */ it, /** @type {any} */ s) {
  $('check')?.addEventListener('click', () => submitMC(it, s));
  $('skip')?.addEventListener('click', () => (isHw() ? hwNext().run() : go(idx + 1)));
  $('hw-step')?.addEventListener('click', () => go(idx + 1));
  $('retry')?.addEventListener('click', () => {
    Object.assign(s, { result: undefined, selected: undefined, marking: false, partMarks: undefined, solViewed: false });
    hideFeedback();
    renderAnswer();
  });
  $('go-next')?.addEventListener('click', () => (isHw() ? hwNext().run() : isLast() ? showSummary() : go(idx + 1)));
  $('peek')?.addEventListener('click', async () => {
    s.solViewed = true;
    await loadSolution(it);
    renderAnswer();
    document.getElementById('solbox')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  $('markit')?.addEventListener('click', async () => {
    if (pad) s.ink = pad.value;
    await loadSolution(it);
    if (s.solError === 'hidden') return toast('The solution for this question is hidden while homework holds it.', false);
    s.marking = true;
    s.solViewed = true;
    $('abody').dataset.q = '';
    renderAnswer();
  });
  $('cancelmark')?.addEventListener('click', () => {
    if (pad) s.ink = pad.value;
    s.marking = false;
    renderAnswer();
  });
  $('savemarks')?.addEventListener('click', () => submitWritten(it, s));
}

// ---- Answering ----------------------------------------------------------------------------

function elapsedSeconds(/** @type {any} */ s) {
  return Math.round((s.elapsed + (s.shownAt ? performance.now() - s.shownAt : 0)) / 1000);
}

async function postAttempt(/** @type {any} */ it, /** @type {any} */ s, /** @type {any} */ extra) {
  s.saving = true;
  /** @type {any} */ const body = { questionId: it.id, mode: it.kind === 'similar' && S.mode !== 'assignment' ? 'mixed' : S.mode, assignmentId: S.assignment?.id ?? null, solutionViewed: !!s.solViewed, durationSeconds: elapsedSeconds(s), ...extra };
  if (NS) Object.assign(body, { mode: 'mixed', runId: NS.run });
  if (isEx()) Object.assign(body, { examId: S.assignment.id, assignmentId: null, mode: 'mixed' });
  const { status, data } = await api('/api/v1/attempts', { method: 'POST', body: JSON.stringify(body) });
  s.saving = false;
  if (status !== 200) {
    const msg = /** @type {Record<string, string>} */ ({ already_submitted: 'This homework has been handed in.', homework_closed: 'This homework is closed.', solutions_hidden: 'Solutions for this question are hidden for now.', teacher_marked: 'Your teacher has marked this one.' })[data.error] ?? 'Could not save your answer. Check your connection and try again.';
    toast(msg, false);
    return null;
  }
  s.result = data;
  if (NS) {
    NS.n++;
    NS.got += data.marksAwarded;
    NS.of += data.marksAvailable;
  }
  if (isHw()) it.answer = { selectedOption: extra.selectedOption ?? null, ...(S.assignment.submitted && !data.hidden ? { marks: data.marksAwarded, of: data.marksAvailable, markedBy: 'self' } : {}) };
  it.done = true;
  wattleAfterResult(data);
  return data;
}

async function submitMC(/** @type {any} */ it, /** @type {any} */ s) {
  if (!s.selected || s.saving) return;
  if (pad) s.ink = pad.value;
  const r = await postAttempt(it, s, { selectedOption: s.selected });
  if (r && !r.hidden) await loadSolution(it);
  renderSetbar();
  renderAnswer();
  if (r) showFeedback(it, r);
}

async function submitWritten(/** @type {any} */ it, /** @type {any} */ s) {
  if (s.saving) return;
  if (pad) s.ink = pad.value;
  const r = await postAttempt(it, s, { partMarks: (s.partMarks ?? []).map((/** @type {any} */ m) => m ?? 0) });
  if (r) s.marking = false;
  syncWorking(it);
  renderSetbar();
  renderAnswer();
  if (r) showFeedback(it, r);
}

// ---- Navigation, timer, summary -----------------------------------------------------------

function go(/** @type {number} */ i) {
  if (NS && i >= S.items.length) return void moreNonstop();
  if (!S.items.length) return;
  hideFeedback();
  const from = S.items[idx];
  const cur = from ? state(from.id) : {};
  if (cur.shownAt) {
    cur.elapsed += performance.now() - cur.shownAt;
    cur.shownAt = undefined;
  }
  if (pad) cur.ink = pad.value;
  if (from) syncWorking(from);
  works?.flush();
  finished = false;
  hwView = '';
  $('pr').classList.remove('finished', 'hw-screen', 'ns-out');
  idx = Math.max(0, Math.min(S.items.length - 1, i));
  state(S.items[idx].id).shownAt = performance.now();
  history.replaceState(null, '', `${location.pathname}?${(() => { const u = new URLSearchParams(params); if (NS) u.delete('q'); else u.set('q', String(idx + 1)); return u; })()}`);
  renderSetbar();
  renderQuestion();
  renderAnswer();
  // Fetch the next few before they're needed.
  if (NS && S.items.length - idx <= 3) fetchNonstop();
}

/** × in the focus bar: answers are saved, so leaving is safe; Wattle checks first. */
function leave() {
  works?.flush();
  if (exOpen()) {
    $('leave-h').textContent = 'Leave the exam?';
    /** @type {HTMLElement} */ ($('leave-dlg').querySelector('p')).textContent = S.exam.endsAt ? 'Your answers are saved, but the clock keeps running. If time runs out while you are away, it hands itself in.' : 'Your answers are saved. Come back to it from Exams whenever you like.';
    $('leave-dlg').showModal();
    return;
  }
  if (NS) /** @type {HTMLElement} */ ($('leave-dlg').querySelector('p')).textContent = 'Your answers so far are saved. You can pick up these topics again from your dashboard.';
  const any = S?.items?.some((/** @type {any} */ it) => state(it.id).result);
  if (!any || finished) {
    location.href = isEx() ? EXAMS() : DASH;
    return;
  }
  $('leave-dlg').showModal();
}
$('leave-stay').addEventListener('click', () => $('leave-dlg').close());
$('leave-go').addEventListener('click', async () => {
  await works?.flush();
  location.href = isEx() ? EXAMS() : DASH;
});

setInterval(() => {
  if (exOpen()) return tickExam();
  const el = document.getElementById('timer');
  if (!el && !PREFS.practice.timer && S?.items.length && !finished) return wattleStuckCheck(elapsedSeconds(state(S.items[idx].id)));
  if (!el || !S?.items.length || finished) return;
  const sec = elapsedSeconds(state(S.items[idx].id));
  el.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  wattleStuckCheck(sec);
}, 1000);

// ---- Wattle, the study buddy (wattle.js) ---------------------------------------------------
// Two gentle nudges while answering, each at most once a day per set, and a reaction
// when a set is finished. Nothing while the student is busy writing or clicking.

/** Stuck: this long on one unanswered question, and this long without touching anything. */
const STUCK_SECONDS = DEMO_STUDENT ? 25 : 240;
const IDLE_SECONDS = DEMO_STUDENT ? 8 : 60;
let lastActivity = performance.now();
for (const ev of ['pointerdown', 'keydown', 'wheel']) addEventListener(ev, () => (lastActivity = performance.now()), { passive: true });
let missesInARow = 0;

function wattleStuck(force = false) {
  const it = S.items[idx];
  const canPeek = !isHw() && it.hasSolution;
  const tough = it.statePct != null && it.statePct < 50 ? `Only ${it.statePct}% of students got full marks on this one, so you're in good company. ` : '';
  const last = isLast();
  return nudge({
    id: `stuck:${S.title}`,
    scope: 'day',
    force,
    mood: 'thinking',
    title: 'Stuck on this one?',
    text: `${tough}${canPeek ? 'Jot down what you know, peek at the solution, or skip it and come back.' : 'Jot down what you know, or skip it and come back. You can change answers until you hand it in.'}`,
    actions: [
      ...(canPeek ? [{ label: 'Show solution', onClick: () => document.getElementById('peek')?.click() }] : []),
      ...(!last ? [{ label: 'Skip for now', secondary: true, onClick: () => go(idx + 1) }] : []),
    ],
  });
}

function wattleStuckCheck(/** @type {number} */ sec) {
  if (isEx()) return; // nobody interrupts an exam
  const it = S.items[idx];
  const s = state(it.id);
  if (s.result || s.marking || (isHw() && it.answer) || (!isHw() && it.done && s.result)) return;
  if (sec < STUCK_SECONDS || (performance.now() - lastActivity) / 1000 < IDLE_SECONDS) return;
  wattleStuck();
}

function wattleRough(force = false) {
  return nudge({
    id: `rough:${S.title}`,
    scope: 'day',
    force,
    mood: 'breathe',
    title: 'Three tough ones in a row.',
    text: "Take a breath. That's what practice is for: each one comes back in a few days, so you'll get another go.",
  });
}

/** After each checked answer: three with no marks in a row gets a kind word. */
function wattleAfterResult(/** @type {any} */ r) {
  if (!r || r.hidden) return;
  missesInARow = r.marksAwarded === 0 ? missesInARow + 1 : 0;
  if (missesInARow === 3) wattleRough();
}

function showSummary() {
  if (NS) {
    // Only what they got to, not the ones waiting.
    if (!S.items.some((/** @type {any} */ it) => state(it.id).result)) return void (location.href = DASH);
    S.items = S.items.filter((/** @type {any} */ it) => state(it.id).result);
    idx = S.items.length - 1;
    NS.dry = false;
  }
  finished = true;
  hideFeedback();
  closeNudge();
  $('pr').classList.remove('ns-out');
  $('pr').classList.add('finished');
  const done = S.items.filter((/** @type {any} */ it) => statusOf(it) && statusOf(it) !== 'saved');
  // Non-stop practice counts every answer, even to a question that came round twice.
  const got = NS?.n ? NS.got : done.reduce((/** @type {number} */ n, /** @type {any} */ it) => n + (state(it.id).result?.marksAwarded ?? it.last?.marks ?? 0), 0);
  const of = NS?.n ? NS.of : done.reduce((/** @type {number} */ n, /** @type {any} */ it) => n + it.marks, 0);
  const pct = of ? Math.round((100 * got) / of) : 0;
  const react = reactionFor(pct, done.length);
  const secs = S.items.reduce((/** @type {number} */ n, /** @type {any} */ it) => n + elapsedSeconds(state(it.id)), 0);
  const back = S.items.filter((/** @type {any} */ it) => ['part', 'zero'].includes(statusOf(it))).length;
  const C = 2 * Math.PI * 52;
  const today = new Intl.DateTimeFormat('en-AU', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
  const heading = pct >= 80 ? `${esc(short(S.subject?.name ?? 'Set'))} done for today` : pct >= 50 ? 'Set finished' : 'You got through it';
  $('qcard').className = 'card hero-done fade';
  $('qcard').innerHTML = `<small>${esc(today)}</small><h2>${heading}</h2>
    <div class="score"><div class="ring"><svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="52" fill="none" stroke="rgba(255,255,255,.25)" stroke-width="12"/><circle cx="60" cy="60" r="52" fill="none" stroke="#fff" stroke-width="12" stroke-linecap="round" stroke-dasharray="${(C * pct) / 100} ${C}"/></svg><div class="c" aria-label="${got} of ${of} marks"><b>${of ? got : '–'}<small>/${of}</small></b><span>marks</span></div></div>
      <p>${react.line}</p></div>
    <div class="dtiles"><div><b>${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}</b><span>time</span></div><div><b>${NS ? Math.max(NS.n, done.length) : `${done.length}/${S.items.length}`}</b><span>answered</span></div><div><b>${back}</b><span>back to fix</span></div></div>
    <div class="hero-wattle">${reactionHTML(react.mood, '')}</div>`;
  renderReview();
  $('abar').innerHTML = `<a class="btn ghost" href="${DASH}">Back to dashboard</a><span class="sp"></span>${S.mode !== 'fix' && S.subject && back ? `<a class="btn go" href="/practice/?mode=fix&amp;subject=${encodeURIComponent(S.subject.code)}${DEMO_STUDENT ? '&amp;demo=student' : ''}">Fix mistakes${ICON.arrow}</a>` : `<a class="btn go" href="${DASH}">Done${ICON.arrow}</a>`}`;
  if (NS) {
    $('abar').insertAdjacentHTML('beforeend', '<button type="button" class="btn go" id="ns-on">Keep going</button>');
    $('ns-on').addEventListener('click', () => go(S.items.length));
  }
  renderSetbar();
}

// ---- Set summary: "Your answers" -------------------------------------------------------------
// Each row opens a drop-down with the question again and its solution, then Try again,
// Try a similar question (same question type / topic / study area) and the bound reference.

/** Which summary rows are open (question ids), kept while the summary re-renders. */
const openRows = new Set();
const CHEV = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
const SIMILAR = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 3h5v5M21 3l-7 7M8 21H3v-5M3 21l7-7"/></svg>';

function reviewRow(/** @type {any} */ it, /** @type {number} */ i) {
  const s = state(it.id);
  const status = statusOf(it);
  const res = s.result && !s.result.hidden ? `${s.result.marksAwarded} / ${s.result.marksAvailable}` : it.done && it.last ? `${it.last.marks} / ${it.last.of}` : '–';
  const cls = status === 'full' ? 'ok' : status === 'part' ? 'pa' : status === 'zero' ? 'no' : 'sk';
  const word = status === 'full' ? 'Full marks' : status === 'part' ? 'Part marks' : status === 'zero' ? 'Not yet' : 'Skipped';
  const open = openRows.has(it.id);
  const inRef = REFS.ids.has(it.id);
  const ref = REFS.allowed
    ? `<button type="button" class="refbtn icon ${inRef ? 'on' : ''}" data-ref="${i}" title="${inRef ? 'In your bound reference (open it)' : 'Add to bound reference'}" aria-label="${inRef ? `Question ${i + 1} is in your bound reference` : `Add question ${i + 1} to bound reference`}">${inRef ? TICK : BOOK}</button>`
    : '';
  const sim = it.kind === 'similar' ? ' <span class="tg similar">Similar</span>' : '';
  return `<div class="qr ${open ? 'open' : ''}" data-row="${i}">
    <span class="qn ${cls}">${i + 1}</span>
    <span><span class="t">${esc(it.topic ?? it.ref)}${sim}</span><span class="m">${esc(it.ref)} · ${it.format === 'multiple_choice' ? 'Multiple choice' : 'Written'} · ${word}</span></span>
    <span class="sc">${res}</span>
    <span class="qa">${ref}<button type="button" class="btn ghost sm more" data-open="${i}" aria-expanded="${open}" aria-controls="qd-${i}">${status ? 'Review' : 'Answer'}${CHEV}</button></span>
    ${open ? `<div class="qd" id="qd-${i}">${reviewDetail(it, i)}</div>` : ''}
  </div>`;
}

/** The drop-down: the question, what the student chose, the solution, and what to do next. */
function reviewDetail(/** @type {any} */ it, /** @type {number} */ i) {
  const s = state(it.id);
  const status = statusOf(it);
  const mc = it.format === 'multiple_choice';
  const img = it.image ? `<div class="qd-img"><img src="${esc(it.image)}" alt="Question ${esc(it.ref)}" loading="lazy"></div>` : '<p class="muted small">No image for this question yet.</p>';
  const correct = s.result?.correctOption ?? s.solution?.correctOption;
  const pick = mc && s.selected && s.result ? `<p class="qd-pick">You chose <b>${esc(s.selected)}</b>${correct ? `${s.selected === correct ? ', the right answer.' : `. The answer is <b>${esc(correct)}</b>.`}` : '.'}</p>` : '';
  let sol = '';
  if (!it.hasSolution) sol = '<p class="muted small">No worked solution for this question yet.</p>';
  else if (!status && !s.solViewed) sol = `<button type="button" class="cb" data-peek="${i}">${ICON.eye}Show solution</button><span class="small muted"> Answers given after looking count less towards mastery.</span>`;
  else if (s.solution || s.solError) sol = `<div class="sol qd-sol"><h3>Worked solution</h3>${solutionHTMLFor(it, s)}</div>`;
  else sol = '<p class="muted small">Loading the solution…</p>';
  return `${img}${pick}${sol}
    <div class="qd-acts">
      <button type="button" class="btn go sm" data-retry="${i}">${status ? 'Try again' : 'Answer it'}</button>
      <button type="button" class="btn ghost sm" data-similar="${i}">${SIMILAR}Try a similar question</button>
    </div>`;
}

function renderReview() {
  const body = $('abody');
  const keep = body.querySelector('.rev') ? body.scrollTop : 0;
  body.innerHTML = `<div class="panel rev fade"><h3>Your answers</h3><p class="small" style="margin:0 0 6px">Anything short of full marks comes back in a later set. Open a question to see it again with its solution.</p>${S.items.map(reviewRow).join('')}</div>`;
  body.scrollTop = keep;
  body.dataset.q = '';
  const num = (/** @type {HTMLElement} */ b, /** @type {string} */ k) => Number(b.dataset[k]);
  body.querySelectorAll('[data-open]').forEach((/** @type {HTMLElement} */ b) => b.addEventListener('click', () => toggleRow(num(b, 'open'))));
  body.querySelectorAll('[data-ref]').forEach((/** @type {HTMLButtonElement} */ b) => b.addEventListener('click', () => addToReference(S.items[num(b, 'ref')], b)));
  body.querySelectorAll('[data-retry]').forEach((/** @type {HTMLElement} */ b) => b.addEventListener('click', () => tryAgain(num(b, 'retry'))));
  body.querySelectorAll('[data-similar]').forEach((/** @type {HTMLButtonElement} */ b) => b.addEventListener('click', () => trySimilar(num(b, 'similar'), b)));
  body.querySelectorAll('[data-peek]').forEach((/** @type {HTMLElement} */ b) =>
    b.addEventListener('click', async () => {
      const it = S.items[num(b, 'peek')];
      state(it.id).solViewed = true;
      await loadSolution(it);
      renderReview();
    }),
  );
  body.querySelectorAll('.qd-sol').forEach((/** @type {HTMLElement} */ box) => {
    const it = S.items[Number(/** @type {HTMLElement} */ (box.closest('[data-row]')).dataset.row)];
    const sol = state(it.id).solution;
    if (sol) wireSolutionTabs(box, sol);
  });
  typeset(body);
}

async function toggleRow(/** @type {number} */ i) {
  const it = S.items[i];
  if (openRows.has(it.id)) openRows.delete(it.id);
  else {
    openRows.add(it.id);
    const s = state(it.id);
    if (it.hasSolution && (statusOf(it) || s.solViewed) && !s.solution && !s.solError) loadSolution(it).then(() => finished && renderReview());
  }
  renderReview();
  if (openRows.has(it.id)) document.querySelector(`[data-row="${i}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

/** Back to the question with a clean slate, as the Try again button there does. */
function tryAgain(/** @type {number} */ i) {
  const s = state(S.items[i].id);
  if (statusOf(S.items[i])) Object.assign(s, { result: undefined, selected: undefined, marking: false, partMarks: undefined, solViewed: false });
  go(i);
}

/** Adds a question like this one (by question type, topic, study area) to the set and opens it. */
async function trySimilar(/** @type {number} */ i, /** @type {HTMLButtonElement} */ btn) {
  const it = S.items[i];
  btn.disabled = true;
  const exclude = S.items.map((/** @type {any} */ x) => x.id).join(',');
  const { status, data } = await api(`/api/v1/questions/${encodeURIComponent(it.id)}/similar?exclude=${encodeURIComponent(exclude)}`);
  btn.disabled = false;
  if (status !== 200) return toast('Could not find a similar question. Check your connection and try again.', false);
  if (!data.item) return toast("There isn't another question like this one open for you yet.", false);
  S.items.push(data.item);
  go(S.items.length - 1);
}

// ---- Practice exams: the clock, reading time, answers and flags -------------------------------

/** This device's clock minus the server's, so the time left is the server's. */
let clockSkew = 0;
/** Answers and flags on their way to the server. @type {Set<Promise<any>>} */
const exSaves = new Set();
const exNow = () => Date.now() - clockSkew;
const exReading = () => exOpen() && !!S.exam.readingEndsAt && exNow() < S.exam.readingEndsAt;
/** Milliseconds of writing time left (untimed exams: 0). */
const exLeft = () => (S.exam.endsAt ? Math.max(0, S.exam.endsAt - exNow()) : 0);
const clock = (/** @type {number} */ ms) => {
  const t = Math.ceil(ms / 1000);
  const h = Math.floor(t / 3600);
  return `${h ? `${h}:` : ''}${String(Math.floor((t % 3600) / 60)).padStart(h ? 2 : 1, '0')}:${String(t % 60).padStart(2, '0')}`;
};
const leftText = (/** @type {number} */ ms) => (ms < 90_000 ? `${Math.ceil(ms / 1000)} seconds` : `${Math.round(ms / 60_000)} minutes`);
let wasReading = false;
let handingIn = false;
const warned = new Set();

function tickExam() {
  if (!exOpen()) return;
  const el = document.getElementById('xtime');
  const reading = exReading();
  if (reading) {
    wasReading = true;
    const left = clock(S.exam.readingEndsAt - exNow());
    if (el) el.textContent = `Reading ${left}`;
    const rt = document.getElementById('rt-left');
    if (rt) rt.textContent = `${left} until you can write`;
    return;
  }
  if (wasReading) {
    wasReading = false;
    toast('Reading time is over. You can start writing.');
    if (!hwView) renderAnswer();
  }
  if (!S.exam.endsAt) {
    if (el) el.textContent = `${clock(exNow() - S.exam.startedAt)} so far`;
    return;
  }
  const left = exLeft();
  if (el) el.textContent = clock(left);
  document.getElementById('xclock')?.classList.toggle('low', left < 300_000);
  if (PREFS.exam.warnings)
    for (const m of [10, 5, 1])
      if (left <= m * 60_000 && left > m * 60_000 - 20_000 && !warned.has(m) && S.exam.endsAt - S.exam.startedAt > m * 60_000 * 1.5) {
        warned.add(m);
        toast(`${m} minute${m === 1 ? '' : 's'} left.`);
      }
  if (left <= 0 && !handingIn) timeUp();
}

/** Time's up: whatever is there goes in. */
async function timeUp() {
  handingIn = true;
  await works?.flush();
  await Promise.all(exSaves);
  const { status } = await api(`/api/v1/exams/${encodeURIComponent(S.assignment.id)}/submit`, { method: 'POST' }).catch(() => ({ status: 0 }));
  if (status !== 200) {
    toast("Time's up, but it could not be handed in. Trying again…", false);
    setTimeout(() => (handingIn = false), 5000);
    return;
  }
  st.clear();
  if ($('leave-dlg').open) $('leave-dlg').close();
  await load(null, true);
  handingIn = false;
  toast("Time's up. Your exam has been handed in.");
}

async function saveInExam(/** @type {any} */ body) {
  const p = api(`/api/v1/exams/${encodeURIComponent(S.assignment.id)}/answer`, { method: 'PUT', body: JSON.stringify(body) }).catch(() => ({ status: 0, data: {} }));
  exSaves.add(p);
  const { status, data } = await p;
  exSaves.delete(p);
  if (status === 200) return true;
  if (data.error === 'time_up' || data.error === 'already_submitted') await load(null, true);
  else toast('That did not save. Check your connection and try again.', false);
  return false;
}

/** Choosing an option saves it; choosing it again rubs it out. */
async function pickInExam(/** @type {any} */ it, /** @type {any} */ s, /** @type {string} */ o) {
  const before = it.answer?.selectedOption ?? null;
  const next = before === o ? null : o;
  const show = (/** @type {string | null} */ v) => {
    s.selected = v ?? undefined;
    it.answer = v ? { selectedOption: v } : null;
    renderSetbar();
    if (S.items[idx] === it && !hwView) renderAnswer();
  };
  show(next);
  if (!(await saveInExam({ questionId: it.id, selectedOption: next })) && exOpen()) show(before);
}

async function flagQuestion(/** @type {number} */ i, /** @type {boolean} */ on, draw = true) {
  const it = S.items[i];
  it.flagged = on;
  if (on) hwPicked.add(i);
  else hwPicked.delete(i);
  if (draw) {
    renderSetbar();
    renderActions();
  }
  await saveInExam({ questionId: it.id, flagged: on });
}

/** What a teacher (or the student) gave a written question. */
function markedBox(/** @type {any} */ it) {
  const m = it.answer;
  if (m?.markedBy !== 'teacher') return '';
  return `<div class="tmark"><b>${m.marks} / ${m.of}</b><div><span>Marked by your teacher</span>${m.comment ? `<p>${esc(m.comment)}</p>` : ''}</div></div>`;
}

// ---- A note to yourself, and reporting a problem ------------------------------------------------

/** @type {Map<string, string>} */ const notes = new Map();
function wireQuestionTools(/** @type {any} */ it) {
  $('q-report').addEventListener('click', () => reportProblem(it));
  const b = $('q-note');
  if (!b) return;
  const box = $('qnote');
  let timer = 0;
  const open = async (/** @type {boolean} */ focus) => {
    box.hidden = false;
    b.setAttribute('aria-expanded', 'true');
    box.innerHTML = `<label for="qnote-t">My note <span id="qnote-s">Only you can see this. It's here every time this question comes up.</span></label><textarea id="qnote-t" maxlength="2000" placeholder="What tripped you up? What would you do next time?"></textarea>`;
    const t = $('qnote-t');
    t.value = notes.get(it.id) ?? '';
    if (focus) t.focus();
    t.addEventListener('input', () => {
      notes.set(it.id, t.value);
      clearTimeout(timer);
      timer = /** @type {any} */ (setTimeout(async () => {
        const { status } = await api(`/api/v1/questions/${encodeURIComponent(it.id)}/note`, { method: 'PUT', body: JSON.stringify({ note: t.value }) }).catch(() => ({ status: 0 }));
        const el = document.getElementById('qnote-s');
        if (el) el.textContent = status === 200 ? 'Saved' : 'Not saved. Check your connection.';
      }, 700));
    });
  };
  b.addEventListener('click', () => {
    if (box.hidden) return open(true);
    box.hidden = true;
    b.setAttribute('aria-expanded', 'false');
  });
  // A note written before shows by itself once the question has been answered.
  (async () => {
    if (!notes.has(it.id)) {
      const { status, data } = await api(`/api/v1/questions/${encodeURIComponent(it.id)}/note`).catch(() => ({ status: 0, data: null }));
      if (status !== 200) return;
      notes.set(it.id, data.note);
    }
    if (notes.get(it.id) && b.isConnected) {
      b.classList.add('on');
      if (box.hidden && statusOf(it)) open(false);
    }
  })();
}

function reportProblem(/** @type {any} */ it) {
  const d = $('report-dlg');
  $('rep-ref').textContent = it.ref;
  const f = /** @type {HTMLFormElement} */ ($('report-form'));
  f.reset();
  f.onsubmit = async (e) => {
    e.preventDefault();
    const kind = new FormData(f).get('kind');
    if (!kind) return ($('rep-err').textContent = 'Choose what is wrong first.');
    $('rep-err').textContent = '';
    $('rep-send').disabled = true;
    const { status, data } = await api(`/api/v1/questions/${encodeURIComponent(it.id)}/report`, { method: 'POST', body: JSON.stringify({ kind, body: new FormData(f).get('body') }) }).catch(() => ({ status: 0, data: {} }));
    $('rep-send').disabled = false;
    if (status !== 200) return ($('rep-err').textContent = data.error === 'too_many' ? "That's a lot of reports for one day. Try again tomorrow." : 'It did not send. Check your connection and try again.');
    d.close();
    toast("Thanks. We'll take a look at this question.");
  };
  $('rep-err').textContent = '';
  d.showModal();
}
$('rep-cancel').addEventListener('click', () => $('report-dlg').close());

// ---- Homework: review, hand in, results -------------------------------------------------------
// After the last question (or "Review & hand in" in the focus bar) the student lands on a review
// screen: tick the questions they want another look at, or open any one. Hand in goes to a
// confirmation screen, then to results: right and wrong for each question, each one a click
// from its worked solution.

/** '' while answering, else which homework screen is showing. */
let hwView = '';
/** Questions ticked on the review screen (by position). */
const hwPicked = new Set();
/** Questions being stepped through from a screen (ticked ones, or ones to learn from). */
let hwQueue = /** @type {number[]} */ ([]);
const CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
const CROSS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M7 7l10 10M17 7 7 17"/></svg>';
const WARN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4 2.8 19.5h18.4z"/><path d="M12 10v4M12 17h.01"/></svg>';

/** Where "next" goes from a homework question. */
function hwNext() {
  const a = S.assignment;
  const pos = hwQueue.indexOf(idx);
  if (pos >= 0) {
    const n = hwQueue[pos + 1];
    if (n != null) return { label: a.submitted ? 'Next one to learn from' : 'Next ticked question', run: () => go(n) };
    return a.submitted ? { label: 'Back to results', run: hwResults } : { label: 'Back to review', run: hwReview };
  }
  if (a.submitted) return { label: 'Back to results', run: hwResults };
  if (idx < S.items.length - 1) return { label: 'Next question', run: () => go(idx + 1) };
  return { label: 'Review answers', run: hwReview };
}
/** After hand-in the main button goes back to results, so keep a quiet way on to the next question. */
function hwStepLink() {
  return S.assignment.submitted && idx < S.items.length - 1 && !hwQueue.includes(idx) ? '<button type="button" class="btn link" id="hw-step">Next question</button>' : '';
}

/** Swaps the focus room for one of the homework screens. */
function hwScreen(/** @type {string} */ view) {
  const cur = S.items[idx] && state(S.items[idx].id);
  if (cur?.shownAt) {
    cur.elapsed += performance.now() - cur.shownAt;
    cur.shownAt = undefined;
  }
  if (pad && cur) cur.ink = pad.value;
  if (S.items[idx]) syncWorking(S.items[idx]);
  works?.flush();
  pad = null;
  hwView = view;
  hwQueue = [];
  finished = true;
  hideFeedback();
  closeNudge();
  $('pr').classList.add('finished', 'hw-screen');
  $('pr').classList.remove('sa');
  $('abody').dataset.q = '';
  history.replaceState(null, '', `${location.pathname}?${(() => { const u = new URLSearchParams(params); u.delete('q'); return u; })()}`);
  renderSetbar();
}

const fmt = (/** @type {number} */ n, /** @type {string} */ one, /** @type {string} */ many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const qList = (/** @type {number[]} */ is) => {
  const n = is.map((i) => `${i + 1}`);
  return n.length === 1 ? `Question ${n[0]}` : `Questions ${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}`;
};
const writtenNote = () =>
  ({ after_submit: "You'll mark them against the worked solutions straight after you hand in.", after_due: 'Solutions open after the due date. Your teacher may mark them.', never: 'Your teacher will mark them.' })[/** @type {string} */ (S.assignment.solutionsVisibility)] ?? 'Your teacher will mark them.';

/** Before hand-in: what each question has so far. */
function hwDraft(/** @type {any} */ it) {
  const s = state(it.id);
  if (it.format === 'multiple_choice') {
    const pick = s.result || it.answer ? (it.answer?.selectedOption ?? s.selected) : null;
    return pick ? { ok: true, text: `Answer saved: <b>${esc(pick)}</b>` } : { ok: false, text: 'No answer yet' };
  }
  return hasWork(works?.works.get(it.id)) || it.worked || s.ink?.length ? { ok: true, text: 'Working saved' } : { ok: null, text: isEx() ? 'No working yet' : 'Written: marked after hand-in' };
}

function hwReview() {
  const a = S.assignment;
  if (a.submitted) return hwResults();
  hwScreen('review');
  const items = S.items;
  const drafts = items.map(hwDraft);
  const mcs = items.filter((/** @type {any} */ it) => it.format === 'multiple_choice');
  const mcDone = items.filter((/** @type {any} */ it, /** @type {number} */ i) => it.format === 'multiple_choice' && drafts[i].ok).length;
  const written = items.length - mcs.length;
  const missing = items.map((/** @type {any} */ it, /** @type {number} */ i) => (it.format === 'multiple_choice' && !drafts[i].ok ? i : -1)).filter((/** @type {number} */ i) => i >= 0);
  const due = isEx() ? (S.exam.endsAt ? 'The clock is still running' : 'No time limit') : a.dueAt ? `${a.overdue ? 'Was due' : 'Due'} ${esc(fmtDue(a.dueAt))}` : 'No due date';
  $('qcard').className = 'card hw-hero fade';
  $('qcard').innerHTML = `<small>${esc(a.className)} · ${due}</small><h2>${missing.length ? 'Nearly there' : 'Ready to hand in?'}</h2>
    <p>${missing.length ? `${qList(missing)} ${missing.length === 1 ? 'has' : 'have'} no answer yet. ${isEx() ? 'Flagged questions are ticked below.' : 'Tick anything you want another look at, then hand it in.'}` : isEx() ? 'Use any time left to check your work. Flagged questions are ticked below.' : 'Tick any question you want another look at, or hand it in when you\'re happy.'}</p>
    <div class="hw-stats"><div><b>${mcDone}/${mcs.length}</b><span>multiple choice answered</span></div>${written ? `<div><b>${written}</b><span>written, marked after hand-in</span></div>` : ''}<div><b>${items.reduce((/** @type {number} */ n, /** @type {any} */ it) => n + it.marks, 0)}</b><span>marks in total</span></div></div>
    <img class="hw-wattle" src="/wattle/checklist.webp" alt="" width="240" height="240">`;
  const rows = items.map((/** @type {any} */ it, /** @type {number} */ i) => {
    const d = drafts[i];
    const cls = d.ok === true ? 'ok' : d.ok === false ? 'no' : 'sk';
    return `<div class="qr hw-row${hwPicked.has(i) ? ' picked' : ''}">
      <label class="hw-tick" title="Tick to review"><input type="checkbox" data-pick="${i}" ${hwPicked.has(i) ? 'checked' : ''} aria-label="Review question ${i + 1}"><span>${CHECK}</span></label>
      <span class="qn ${cls === 'ok' ? 'sk' : cls}">${i + 1}</span>
      <span><span class="t">${esc(it.topic ?? it.ref)}</span><span class="m">${esc(it.ref)} · ${it.format === 'multiple_choice' ? 'Multiple choice' : 'Written'} · ${fmt(it.marks, 'mark')}</span></span>
      <span class="hw-pill ${cls}">${d.ok === false ? WARN : ''}${d.text}</span>
      <button type="button" class="btn ghost sm" data-open="${i}">Open</button></div>`;
  });
  const closed = !a.canSubmit ? `<div class="notice"><div class="t">This homework is closed</div><p class="small" style="margin:0">It was due ${esc(fmtDue(a.dueAt))} and your teacher isn't taking late hand-ins. Your saved answers still count.</p></div>` : '';
  $('abody').innerHTML = `<div class="panel rev hw-list fade">${closed}<h3>Pick questions to review</h3><p class="small" style="margin:0 0 6px">Tick the ones you want another look at and step through them, or open any question now. You can change answers until you hand it in.</p>${rows.join('')}</div>`;
  const syncPicked = () => {
    const n = hwPicked.size;
    const b = /** @type {HTMLButtonElement} */ ($('hw-picked'));
    b.disabled = !n;
    b.innerHTML = n ? `Review ${fmt(n, 'ticked question')}` : 'Tick questions to review';
    renderSetbar();
  };
  $('abody').querySelectorAll('[data-pick]').forEach((/** @type {HTMLInputElement} */ c) =>
    c.addEventListener('change', () => {
      const i = Number(c.dataset.pick);
      if (isEx()) flagQuestion(i, c.checked, false);
      if (c.checked) hwPicked.add(i);
      else hwPicked.delete(i);
      c.closest('.hw-row')?.classList.toggle('picked', c.checked);
      syncPicked();
    }),
  );
  $('abody').querySelectorAll('[data-open]').forEach((/** @type {HTMLElement} */ b) => b.addEventListener('click', () => go(Number(b.dataset.open))));
  $('abar').innerHTML = `<button type="button" class="btn ghost" id="hw-picked"></button><span class="sp"></span>${a.canSubmit ? `<button type="button" class="btn go" id="hw-handin">Hand in${ICON.arrow}</button>` : `<a class="btn go" href="${DASH}">Back to dashboard</a>`}`;
  works?.flush();
  syncPicked();
  $('hw-picked').addEventListener('click', () => {
    const q = [...hwPicked].sort((x, y) => x - y);
    if (!q.length) return;
    go(q[0]);
    hwQueue = q;
    renderActions();
  });
  $('hw-handin')?.addEventListener('click', hwConfirm);
}

function hwConfirm() {
  const a = S.assignment;
  hwScreen('confirm');
  const items = S.items;
  const drafts = items.map(hwDraft);
  const mcIdx = items.map((/** @type {any} */ it, /** @type {number} */ i) => (it.format === 'multiple_choice' ? i : -1)).filter((/** @type {number} */ i) => i >= 0);
  const missing = mcIdx.filter((/** @type {number} */ i) => !drafts[i].ok);
  const written = items.length - mcIdx.length;
  $('qcard').className = 'card hw-hero confirm fade';
  $('qcard').innerHTML = `<small>${esc(S.title)}</small><h2>Hand in your ${what()}?</h2>
    <p>${isEx() ? "Once it's in, your answers are locked. Then you mark your written answers and see how you went." : "Once it's in, your answers are locked and your teacher can see them. Then you'll see which ones you got right."}</p>
    <img class="hw-wattle" src="/wattle/checklist.webp" alt="" width="240" height="240">`;
  const line = (/** @type {string} */ cls, /** @type {string} */ icon, /** @type {string} */ html) => `<li class="${cls}"><i>${icon}</i><div>${html}</div></li>`;
  const lines = [];
  if (mcIdx.length) {
    lines.push(
      missing.length
        ? line('warn', WARN, `<b>${qList(missing)} ${missing.length === 1 ? 'has' : 'have'} no answer.</b> ${missing.length === 1 ? "It'll" : "They'll"} get no marks. ${missing.map((/** @type {number} */ i) => `<button type="button" class="btn link sm" data-open="${i}">Answer ${i + 1}</button>`).join('')}`)
        : line('ok', CHECK, `<b>All ${fmt(mcIdx.length, 'multiple-choice question')} answered.</b>`),
    );
  }
  if (written) lines.push(line('info', ICON.eye, `<b>${fmt(written, 'written question')}.</b> ${writtenNote()}`));
  if (isEx() && S.exam.endsAt) lines.push(line('ok', ICON.clock, `<b>${leftText(exLeft())} left.</b> Worth one more check?`));
  if (a.dueAt) lines.push(a.overdue ? line('warn', ICON.clock, `<b>This is late.</b> It was due ${esc(fmtDue(a.dueAt))}, so your teacher will see it as a late hand-in.`) : line('ok', ICON.clock, `<b>On time.</b> Due ${esc(fmtDue(a.dueAt))}.`));
  if (hwPicked.size) lines.push(line('info', ICON.eye, `You ${isEx() ? 'flagged' : 'ticked'} ${qList([...hwPicked].sort((x, y) => x - y))} to review. <button type="button" class="btn link sm" id="hw-back2">Review ${hwPicked.size === 1 ? 'it' : 'them'} first</button>`));
  $('abody').innerHTML = `<div class="panel hw-check fade"><h3>Before you hand it in</h3><ul>${lines.join('')}</ul><p class="small muted" style="margin:12px 0 0">You can't change answers after this.</p></div>`;
  $('abody').querySelectorAll('[data-open]').forEach((/** @type {HTMLElement} */ b) => b.addEventListener('click', () => go(Number(b.dataset.open))));
  $('hw-back2')?.addEventListener('click', hwReview);
  $('abar').innerHTML = `<button type="button" class="btn ghost" id="hw-back">Back to review</button><span class="sp"></span><button type="button" class="btn go" id="hw-submit">Hand it in${ICON.arrow}</button>`;
  $('hw-back').addEventListener('click', hwReview);
  $('hw-submit').addEventListener('click', hwSubmit);
}

async function hwSubmit() {
  const b = /** @type {HTMLButtonElement} */ ($('hw-submit'));
  b.disabled = true;
  b.textContent = 'Handing in…';
  if (works && !(await works.flush())) {
    b.disabled = false;
    b.innerHTML = `Hand it in${ICON.arrow}`;
    return toast("Some working hasn't saved yet. Check your connection and try again.", false);
  }
  await Promise.all(exSaves);
  const { status, data } = await api(`/api/v1/${isEx() ? 'exams' : 'assignments'}/${encodeURIComponent(S.assignment.id)}/submit`, { method: 'POST' });
  if (status !== 200) {
    b.disabled = false;
    b.innerHTML = `Hand it in${ICON.arrow}`;
    return toast(data.error === 'homework_closed' ? 'This homework is closed, so it can no longer be handed in.' : 'Could not hand it in. Check your connection and try again.', false);
  }
  const keep = new Map([...st].map(([id, s]) => [id, s.ink]));
  st.clear();
  for (const [id, ink] of keep) if (ink?.length) state(id).ink = ink;
  hwPicked.clear();
  const exam = isEx();
  await load(null, true);
  toast(exam ? 'Handed in. Mark your written answers to see your score.' : 'Handed in. Your teacher can see it now.');
}

/** After hand-in: each question's result, or what still has to happen to it. */
function hwStatus(/** @type {any} */ it) {
  const s = state(it.id);
  const r = s.result && !s.result.hidden ? { m: s.result.marksAwarded, of: s.result.marksAvailable } : it.answer?.marks != null ? { m: it.answer.marks, of: it.answer.of } : null;
  if (r) return { k: r.m >= r.of ? 'full' : r.m > 0 ? 'part' : 'zero', ...r };
  if (it.format === 'multiple_choice') return { k: 'missed', m: 0, of: it.marks };
  return { k: S.assignment.solutionsVisible && it.hasSolution && s.solError !== 'hidden' ? 'tomark' : 'teacher', m: null, of: it.marks };
}

let hwFilter = 'all';
function hwResults() {
  const a = S.assignment;
  hwScreen('results');
  const items = S.items;
  const res = items.map(hwStatus);
  const isMarked = (/** @type {any} */ r) => r.m != null;
  const got = res.filter(isMarked).reduce((/** @type {number} */ n, /** @type {any} */ r) => n + r.m, 0);
  const of = res.filter(isMarked).reduce((/** @type {number} */ n, /** @type {any} */ r) => n + r.of, 0);
  const pct = of ? Math.round((100 * got) / of) : 0;
  const right = res.filter((/** @type {any} */ r) => r.k === 'full').length;
  const learn = res.map((/** @type {any} */ r, /** @type {number} */ i) => (['zero', 'part', 'missed'].includes(r.k) ? i : -1)).filter((/** @type {number} */ i) => i >= 0);
  const toMark = res.map((/** @type {any} */ r, /** @type {number} */ i) => (r.k === 'tomark' ? i : -1)).filter((/** @type {number} */ i) => i >= 0);
  const teacher = res.filter((/** @type {any} */ r) => r.k === 'teacher').length;
  const C = 2 * Math.PI * 52;
  const heading = !of ? 'Handed in' : pct >= 80 ? 'Great work' : pct >= 50 ? 'Handed in' : "Handed in. Let's learn from it";
  const sub = [`${right} right`, learn.length ? `${learn.length} to learn from` : '', toMark.length ? `${toMark.length} for you to mark` : '', teacher ? `${teacher} with your teacher` : ''].filter(Boolean).join(', ');
  const when = a.submittedAt ? fmtDue(a.submittedAt) : '';
  const st8 = isEx() ? S.exam.state : null;
  const vs = st8 && !toMark.length && of ? ` The state averaged <b>${st8.pct}%</b> on these questions${pct > st8.pct ? `, so you're ${pct - st8.pct} above.` : '.'}` : '';
  const used = isEx() ? Math.max(1, Math.round((a.submittedAt - (S.exam.readingEndsAt ?? S.exam.startedAt)) / 60000)) : 0;
  $('qcard').className = `card hw-hero results ${of && pct >= 80 ? 'great' : ''} fade`;
  $('qcard').innerHTML = `<small>${esc(S.title)} · ${esc(a.className)}${when ? ` · handed in ${esc(when)}` : ''}</small><h2>${heading}</h2>
    <div class="hw-score"><div class="hw-ring"><svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="52" fill="none" stroke="rgba(255,255,255,.25)" stroke-width="12"/><circle cx="60" cy="60" r="52" fill="none" stroke="#fff" stroke-width="12" stroke-linecap="round" stroke-dasharray="${(C * pct) / 100} ${C}"/></svg><div class="c"><b>${of ? got : '–'}</b><span>of ${of || '–'}</span></div></div>
      <p>${of ? `<b>${pct}%</b> of the marks so far. ` : ''}${sub}.${vs}</p></div>
    <div class="hw-stats"><div><b>${right}</b><span>right</span></div><div><b>${learn.length}</b><span>to learn from</span></div>${isEx() && !toMark.length ? `<div><b>${used < 600 ? used : '–'}</b><span>minutes used</span></div>` : `<div><b>${toMark.length + teacher}</b><span>still to mark</span></div>`}</div>
    <img class="hw-wattle" src="/wattle/${pct >= 80 ? 'cheer' : learn.length ? 'you-got-this' : 'happy'}.webp" alt="" width="240" height="240" onerror="this.src='/wattle/happy.webp'">`;
  const rowFor = (/** @type {any} */ it, /** @type {number} */ i) => {
    const r = res[i];
    const s = state(it.id);
    const icon = r.k === 'full' ? CHECK : r.k === 'zero' || r.k === 'missed' ? CROSS : `${i + 1}`;
    const cls = { full: 'ok', part: 'pa', zero: 'no', missed: 'no', tomark: 'sk', teacher: 'sk' }[/** @type {'full'} */ (r.k)];
    let what = '';
    if (it.format === 'multiple_choice') {
      const pick = it.answer?.selectedOption;
      const ans = s.solution?.correctOption;
      what = r.k === 'missed' ? 'No answer' : r.k === 'full' ? `You chose <b>${esc(pick ?? '')}</b>` : `You chose <b>${esc(pick ?? '')}</b>${ans ? ` · answer <b>${esc(ans)}</b>` : ''}`;
    } else if (it.answer?.markedBy === 'teacher') what = it.answer.comment ? `Your teacher: “${esc(it.answer.comment)}”` : 'Marked by your teacher';
    else what = r.k === 'tomark' ? 'Mark it against the solution' : r.k === 'teacher' ? writtenNote().replace(/ them\./, ' it.') : r.k === 'full' ? 'Full marks' : 'Part marks';
    const btn = r.k === 'tomark' ? 'Mark it' : r.k === 'full' ? 'See solution' : r.k === 'teacher' ? 'View' : 'Learn more';
    const score = r.m != null ? `${r.m} / ${r.of}` : '–';
    return `<div class="qr hw-res" data-k="${r.k}"><span class="qn ${cls}" aria-label="Question ${i + 1}">${icon}</span>
      <span><span class="t">Q${i + 1}. ${esc(it.topic ?? it.ref)}</span><span class="m">${esc(it.ref)} · ${what}</span></span>
      <span class="sc">${score}</span><button type="button" class="btn ${r.k === 'full' || r.k === 'teacher' ? 'ghost' : 'go'} sm" data-open="${i}">${btn}${r.k === 'full' || r.k === 'teacher' ? '' : ICON.arrow}</button></div>`;
  };
  const filters = [
    ['all', `All ${items.length}`],
    ['learn', `To learn from ${learn.length}`],
    ['right', `Right ${right}`],
    ...(toMark.length ? [['mark', `To mark ${toMark.length}`]] : []),
  ];
  if (!filters.some(([k]) => k === hwFilter)) hwFilter = 'all';
  const fb = a.feedback ? `<div class="notice"><div class="t">Teacher feedback</div><div class="md">${renderMarkdown(a.feedback)}</div></div>` : '';
  const draw = () => {
    const keepK = /** @type {Record<string, string[] | null>} */ ({ all: null, learn: ['zero', 'part', 'missed'], right: ['full'], mark: ['tomark'] })[hwFilter];
    const rows = items.map(rowFor).filter((/** @type {string} */ _, /** @type {number} */ i) => !keepK || keepK.includes(res[i].k));
    $('abody').innerHTML = `<div class="panel rev hw-list fade">${fb}<h3>Your results</h3>
      <div class="hw-filter" role="tablist" aria-label="Show">${filters.map(([k, l]) => `<button type="button" role="tab" data-f="${k}" aria-selected="${hwFilter === k}">${esc(l)}</button>`).join('')}</div>
      ${rows.join('') || `<p class="small muted" style="padding:12px 0">${hwFilter === 'learn' ? 'Nothing to learn from here. Every answer was right.' : 'None here.'}</p>`}
      <p class="small muted" style="margin:10px 0 0">Open any question to see your answer next to the worked solution.${learn.length ? ' Anything you missed comes back in your daily questions too.' : ''}</p></div>`;
    $('abody').querySelectorAll('[data-f]').forEach((/** @type {HTMLElement} */ b) => b.addEventListener('click', () => { hwFilter = /** @type {string} */ (b.dataset.f); draw(); }));
    $('abody').querySelectorAll('[data-open]').forEach((/** @type {HTMLElement} */ b) => b.addEventListener('click', () => go(Number(b.dataset.open))));
  };
  draw();
  const back = isEx() ? { href: EXAMS(), label: 'Back to exams' } : { href: DASH, label: 'Back to dashboard' };
  const first = toMark.length ? { q: toMark, label: 'Mark written answers' } : learn.length ? { q: learn, label: 'Learn from mistakes' } : null;
  $('abar').innerHTML = `<a class="btn ghost" href="${back.href}">${back.label}</a><span class="sp"></span>${first ? `<button type="button" class="btn go" id="hw-walk">${first.label}${ICON.arrow}</button>` : `<a class="btn go" href="${back.href}">Done${ICON.arrow}</a>`}`;
  $('hw-walk')?.addEventListener('click', () => {
    if (!first) return;
    go(first.q[0]);
    hwQueue = first.q;
    renderActions();
  });
  // The right answers for multiple choice come with the solutions; fill them in once loaded.
  if (a.solutionsVisible) {
    const need = items.filter((/** @type {any} */ it) => it.format === 'multiple_choice' && it.hasSolution && !state(it.id).solution && !state(it.id).solError);
    if (need.length) Promise.all(need.map(loadSolution)).then(() => hwView === 'results' && draw());
  }
}

document.addEventListener('keydown', (e) => {
  if (!S || finished || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || document.querySelector('dialog[open]') || e.metaKey || e.ctrlKey || e.altKey) return;
  const it = S.items[idx];
  const k = e.key.toUpperCase();
  if (it?.format === 'multiple_choice' && it.options.includes(k)) {
    const b = /** @type {HTMLButtonElement | null} */ (document.querySelector(`.opt[data-o="${k}"]`));
    if (b && !b.disabled) b.click();
  } else if (e.key === 'ArrowRight') go(idx + 1);
  else if (e.key === 'ArrowLeft') go(idx - 1);
  else if (k === 'F' && exOpen()) flagQuestion(idx, !it.flagged);
  else if (e.key === 'Enter' && !$('fsheet').hidden && !(e.target instanceof HTMLButtonElement)) $('fb-next')?.click();
  else if (e.key === 'Enter' && document.getElementById('check') && !(/** @type {HTMLButtonElement} */ ($('check')).disabled)) $('check').click();
  else if (e.key === 'Escape' && !$('fsheet').hidden) hideFeedback();
});

// ---- Bound reference ---------------------------------------------------------------------------
// One tap files the question in the student's bound reference (under its study design area,
// titled with its name). Their working space goes with it and stays up to date.

async function loadRefs() {
  if (!S?.subject?.code) return;
  const { status, data } = await api(`/api/v1/reference/ids?subject=${encodeURIComponent(S.subject.code)}`);
  if (status !== 200 || !data.allowed) return;
  Object.assign(REFS, { allowed: true, rule: data.rule, exams: data.exams, ids: new Map(data.items.map((/** @type {any} */ x) => [x.questionId, x.id])) });
}

const refUrl = (/** @type {string | undefined} */ itemId) => `/reference/?subject=${encodeURIComponent(S.subject.code)}${itemId ? `&item=${encodeURIComponent(itemId)}` : ''}`;

async function addToReference(/** @type {any} */ it, /** @type {HTMLButtonElement | null} */ btn = $('addref')) {
  const have = REFS.ids.get(it.id);
  if (have) {
    location.href = refUrl(have);
    return;
  }
  if (btn) btn.disabled = true;
  const { status, data } = await api('/api/v1/reference/items', { method: 'POST', body: JSON.stringify({ questionId: it.id }) });
  if (status !== 200) {
    if (btn) btn.disabled = false;
    return toast(data.error === 'not_allowed_for_subject' ? "This subject's exams don't allow a bound reference." : 'Could not add it. Check your connection and try again.', false);
  }
  REFS.ids.set(it.id, data.item.id);
  if (finished) renderReview();
  else if (S.items[idx] === it) {
    if (pad) state(it.id).ink = pad.value;
    renderQuestion();
  }
  await syncWorking(it);
  const examNote = data.item.examAllowed ? '' : ` ${REFS.rule.replace(/\.$/, '')}, so this one is for revision.`;
  toast(`Added to your bound reference.${examNote}`, true, { href: refUrl(data.item.id), label: 'Edit' });
}

/** Uploads the question's working to the bound reference if it changed. */
async function syncWorking(/** @type {any} */ it) {
  const itemId = it && REFS.ids.get(it.id);
  if (!itemId) return;
  const strokes = (S.items[idx] === it && pad ? pad.value : state(it.id).ink) ?? [];
  const sig = `${strokes.length}:${strokes.reduce((/** @type {number} */ n, /** @type {any} */ s) => n + s.p.length, 0)}`;
  if (!strokes.length || refSig.get(it.id) === sig) return;
  refSig.set(it.id, sig);
  const snap = await inkSnapshot(strokes);
  if (!snap) return;
  const res = await fetch(`/api/v1/reference/items/${encodeURIComponent(itemId)}/working`, { method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': 'image/png' }, body: snap.blob }).catch(() => null);
  if (!res?.ok) refSig.delete(it.id);
}

// ---- Start ------------------------------------------------------------------------------------

// ---- Non-stop practice --------------------------------------------------------------------------
// Questions arrive a few at a time and the next few are fetched before they're needed. Changing
// topics swaps the ones still waiting; answers already given stay in the same go (NS.run).

/** Asks for the next few. @param {import('./nonstop.js').Pick} pick */
function askNonstop(pick) {
  const q = pickQuery(/** @type {string} */ (params.get('subject')), pick);
  const skip = [.../** @type {any} */ (NS).skip].slice(-200);
  if (skip.length) q.set('skip', skip.join(','));
  return api(`/api/v1/practice/session?${q}`).catch(() => ({ status: 0, data: /** @type {any} */ ({}) }));
}

function addNonstop(/** @type {any[]} */ items) {
  const ns = /** @type {NonNullable<typeof NS>} */ (NS);
  for (const it of items) {
    // Coming round again: it moves to the end with a clean slate.
    const was = S.items.findIndex((/** @type {any} */ x) => x.id === it.id);
    if (was >= 0) {
      S.items.splice(was, 1);
      ns.gone++;
      if (was <= idx) idx--;
      st.delete(it.id);
    }
    ns.skip.add(it.id);
    S.items.push(it);
  }
}

/** Tops up what's waiting. Gives back how many came, or -1 when it didn't load. */
function fetchNonstop() {
  const ns = NS;
  if (!ns || ns.dry) return Promise.resolve(0);
  if (ns.fetching) return ns.fetching;
  const pick = ns.pick;
  const p = askNonstop(pick).then(({ status, data }) => {
    if (ns.fetching === p) ns.fetching = null;
    if (ns.pick !== pick) return 0; // the topics changed on the way
    if (status !== 200) return -1;
    if (!data.items.length) ns.dry = true;
    addNonstop(data.items);
    return data.items.length;
  });
  ns.fetching = p;
  return p;
}

/** The next question when none is waiting. */
async function moreNonstop() {
  const ns = /** @type {NonNullable<typeof NS>} */ (NS);
  const came = await fetchNonstop();
  if (came > 0) return go(S.items.length - came);
  if (came < 0) return toast('The next question did not load. Check your connection and try again.', false);
  if (!ns.dry) return;
  // Everything in these topics has come up.
  hideFeedback();
  finished = false;
  pad = null;
  $('pr').classList.remove('finished');
  $('pr').classList.add('ns-out');
  renderSetbar();
  $('qcard').className = 'card qcard fade';
  $('qcard').innerHTML = emptyState('cheer', "<b>That's every question in these topics.</b>Pick some more topics, or go round again.", true);
  $('abody').innerHTML = '';
  $('abar').innerHTML = '<button type="button" class="btn ghost" id="ns-end">Finish</button><span class="sp"></span><button type="button" class="btn ghost" id="ns-round">Go round again</button><button type="button" class="btn go" id="ns-more">Change topics</button>';
  $('ns-end').addEventListener('click', showSummary);
  $('ns-more').addEventListener('click', changeTopics);
  $('ns-round').addEventListener('click', () => {
    ns.skip.clear();
    ns.dry = false;
    go(S.items.length);
  });
}

/** The dashboard's list of topics, fetched the first time it's needed. */
/** @type {any} */ let nsSubject = null;
async function nonstopSubject() {
  if (!nsSubject) {
    const { status, data } = await api('/api/v1/dashboard').catch(() => ({ status: 0, data: null }));
    if (status === 200) nsSubject = data.subjects.find((/** @type {any} */ x) => x.code === S.subject.code) ?? null;
  }
  return nsSubject;
}

async function changeTopics() {
  const ns = /** @type {NonNullable<typeof NS>} */ (NS);
  const s = await nonstopSubject();
  if (!s) return toast('Your topics did not load. Check your connection and try again.', false);
  openPicker(s, ns.pick, {
    title: 'Change topics',
    go: 'Switch',
    onGo: async (pick) => {
      // The ones waiting go. So does the one on screen, unless they've started or done it.
      const cur = S.items[idx];
      const c = cur && state(cur.id);
      const untouched = !!c && !finished && !c.result && !c.marking && !c.selected && !c.solViewed && !(pad ? pad.value : c.ink)?.length && $('abody').dataset.q === cur.id;
      const keep = untouched ? idx : idx + 1;
      const drop = S.items.slice(keep).map((/** @type {any} */ x) => x.id);
      for (const id of drop) ns.skip.delete(id);
      const { status, data } = await askNonstop(pick);
      if (status !== 200 || !data.total) {
        for (const id of drop) ns.skip.add(id);
        return status === 200 ? NONE : 'It did not change. Check your connection and try again.';
      }
      savePick(S.subject.code, pick);
      Object.assign(ns, { pick, dry: !data.items.length, label: topicLabel(s, pick.topics), fetching: null });
      const q = pickQuery(S.subject.code, pick);
      for (const k of ['topics', 'format', 'level']) q.get(k) ? params.set(k, /** @type {string} */ (q.get(k))) : params.delete(k);
      const waiting = !!$('ns-round') || finished; // the end screens have nothing to finish first
      S.items.length = keep;
      for (const id of drop) st.delete(id);
      if (untouched) pad = null;
      addNonstop(data.items);
      if (untouched || waiting) go(S.items.length - data.items.length);
      else {
        renderSetbar();
        history.replaceState(null, '', `${location.pathname}?${params}`);
        if ($('fsheet').hidden) toast('Your next question comes from the new topics.');
      }
      return null;
    },
  });
}

async function startNonstop() {
  const list = (/** @type {string} */ k) => (params.get(k) ?? '').split(',').filter(Boolean);
  const run = /^[0-9a-f-]{36}$/.test(params.get('run') ?? '') ? /** @type {string} */ (params.get('run')) : crypto.randomUUID();
  params.set('run', run); // a refresh carries on with the same go
  NS = { run, pick: { topics: list('topics'), format: params.get('format') ?? 'any', level: params.get('level') ?? 'any' }, skip: new Set(), n: 0, got: 0, of: 0, gone: 0, dry: false, label: 'Topics', fetching: null };
  document.title = 'Non-stop practice | vprepcaa';
  const s = await nonstopSubject();
  if (s) NS.label = topicLabel(s, NS.pick.topics);
  const first = S.items;
  S.items = [];
  addNonstop(first);
}

async function load(/** @type {number | null} */ at = null, toResults = false) {
  const q = new URLSearchParams();
  for (const k of ['mode', 'subject', 'chapter', 'assignment', 'topics', 'format', 'level']) if (params.get(k)) q.set(k, /** @type {string} */ (params.get(k)));
  const examId = params.get('exam');
  const { status, data } = await api(examId ? `/api/v1/exams/${encodeURIComponent(examId)}` : `/api/v1/practice/session?${q}`);
  if (status !== 200) {
    const msg = /** @type {Record<string, string>} */ ({ students_only: 'Practice sets are for student accounts.', chapter_locked: "Your teacher hasn't opened this area of study yet.", not_found: "That set doesn't exist or isn't open yet.", plus_required: 'Non-stop practice' })[data.error] ?? 'This set could not load.';
    $('setbar').innerHTML = `<a class="btn btn-secondary btn-small" href="${DASH}">← Dashboard</a><div class="ti"><h1>${esc(msg)}</h1></div>`;
    $('qcard').innerHTML = data.error === 'plus_required' ? plusCard('Non-stop practice is part of vprepcaa Plus.') : '';
    $('abody').innerHTML = '';
    return;
  }
  S = data;
  works = isHw() ? new WorkStore(isEx() ? 'exam' : 'homework', S.assignment.id, api) : null;
  if (isEx()) {
    clockSkew = Date.now() - S.exam.now;
    hwPicked.clear();
    S.items.forEach((/** @type {any} */ it, /** @type {number} */ i) => it.flagged && hwPicked.add(i));
    document.title = `${S.title} | vprepcaa`;
  }
  await Promise.all([loadRefs(), S.mode === 'nonstop' ? startNonstop() : null]);
  if (!S.items.length) {
    $('setbar').innerHTML = `<a class="btn btn-secondary btn-small" href="${DASH}">← Dashboard</a><div class="ti"><h1>${esc(S.title)}</h1><div class="sub">Nothing to do here right now.</div></div>`;
    $('qcard').innerHTML = S.mode === 'fix' ? emptyState('cheer', '<b>No questions to fix.</b>You won back every mark. Nice work.', true) : emptyState('confused', 'No questions in this set yet.', true);
    $('abody').innerHTML = '';
    return;
  }
  if (isHw() && S.assignment.submitted && (toResults || (at == null && !params.get('q')))) {
    idx = 0;
    hwResults();
    return;
  }
  const fromUrl = NS ? 0 : Number(params.get('q')) - 1;
  const firstOpen = S.items.findIndex((/** @type {any} */ it) => !(isHw() ? it.answer : it.done));
  go(at ?? (fromUrl >= 0 ? fromUrl : firstOpen >= 0 ? firstOpen : 0));
}

document.body.classList.add('app');
if (DEMO_STUDENT) {
  renderAccountNav(/** @type {any} */ (demoStudentMe));
  mountDemoPanel({
    title: 'Preview: Wattle',
    note: `Made-up questions, no sign-in. Wattle offers help after ${STUCK_SECONDS}s on one question with ${IDLE_SECONDS}s of no clicks (4 min and 1 min for real), or after 3 misses in a row.`,
    links: [
      { label: 'Dashboard', href: '/student/?demo=student' },
      { label: 'Practice set', href: '/practice/?demo=student' },
      { label: 'Homework set', href: '/practice/?demo=student&set=homework' },
    ],
    actions: [
      ...(params.get('set') === 'homework'
        ? [
            { label: 'Homework: answer the multiple choice', run: async () => { demoHomeworkFill(); st.clear(); await load(0); } },
            { label: 'Homework: go to the review screen', run: () => S && hwReview() },
            { label: 'Homework: start again', run: async () => { demoHomeworkReset(); st.clear(); hwPicked.clear(); await load(0); } },
          ]
        : []),
      { label: 'Show "stuck" now', run: () => S && wattleStuck(true) },
      { label: 'Show "3 misses in a row" now', run: () => S && wattleRough(true) },
      ...(params.get('set') === 'homework'
        ? []
        : [
            { label: 'Finish the set: great score', run: () => demoFinish(1) },
            { label: 'Finish the set: middling score', run: () => demoFinish(0.6) },
            { label: 'Finish the set: tough score', run: () => demoFinish(0.2) },
          ]),
    ],
  });
} else initHeader();
load();

/** Previews: fill in made-up results and show the end of the set. */
function demoFinish(/** @type {number} */ share) {
  if (!S || isHw()) return;
  let budget = Math.round(share * S.items.reduce((/** @type {number} */ n, /** @type {any} */ it) => n + it.marks, 0));
  for (const it of S.items) {
    const m = Math.min(it.marks, budget);
    budget -= m;
    state(it.id).result = { marksAwarded: m, marksAvailable: it.marks, isCorrect: m >= it.marks };
  }
  showSummary();
}
