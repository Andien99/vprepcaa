// /welcome/daily/: the daily-question set-up, in the Wattle onboarding's style. New students
// come here from /welcome/buddy/ (?first=1); everyone else from the dashboard's "Set up" /
// "Change" link. Saves with PUT /api/v1/me/study-plan; worker/src/lib/plan.js checks it and
// dashboard.js picks sets with it. /welcome/daily/?demo=student previews it with made-up
// subjects and keeps the plan in this browser only (never on vprepcaa.com).
import { getMe, getStudyPlan, saveStudyPlan } from './api/client.js';
import { subjectStyle, areaLabel } from './subjects.js';
import { DEMO_STUDENT } from './demo-student.js';

/** @typedef {import('./api/client.js').StudyPlan} StudyPlan @typedef {import('./api/client.js').PlanSubject} PlanSubject */

const $ = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));
const esc = (/** @type {unknown} */ s) => String(s ?? '').replace(/[&<>"']/g, (c) => /** @type {any} */ ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const params = new URLSearchParams(location.search);
const FIRST = params.get('first') === '1';
const DEMO_KEY = 'vprepcaa.demoPlan';

/** Where to go afterwards: a same-site ?next=, else the dashboard. */
function nextPage() {
  const n = params.get('next') ?? '';
  return n.startsWith('/') && !n.startsWith('//') && !n.startsWith('/welcome') ? n : '/student/';
}

// ---- Choices -------------------------------------------------------------------------------
const PER_DAY = [
  [3, 'Quick warm-up', 'A few minutes on the bus'],
  [5, 'Steady', 'A solid habit'],
  [6, 'Recommended', 'What most students pick'],
  [8, 'Keen', 'Exams are getting close'],
  [10, 'Exam mode', 'Serious revision'],
  [15, 'All in', 'Big study days'],
];
const PER_WEEK = [
  [10, 'Light week', 'About two a school day'],
  [15, 'Steady', 'A couple of short sessions'],
  [20, 'Recommended', 'An hour or so across the week'],
  [30, 'Keen', 'A proper weekly block'],
  [40, 'Exam mode', 'Serious revision'],
];
const DAY_L = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0]; // Monday first
const LEVEL_LINE = {
  easier: ['Ease me in: easier questions first, and no stretch questions for now.', 'breathe'],
  mixed: ['A good mix: mostly comfy questions, with one stretch to grow on.', 'checklist'],
  harder: ['Challenge me: harder questions first, and more stretch ones. Let’s go!', 'you-got-this'],
};
const LEVEL_NAME = { easier: 'Easier questions first', mixed: 'A good mix of difficulty', harder: 'Harder questions first' };
/** About three minutes a question (a VCAA mark is about a minute and a half). */
const minutes = (/** @type {number} */ n) => (n * 3 >= 60 ? `about ${Math.round((n * 3) / 30) / 2} h` : `about ${n * 3} min`);

// ---- State -----------------------------------------------------------------------------------
/** @type {StudyPlan} */
let plan = { cadence: 'daily', perDay: 6, perWeek: 20, days: [0, 1, 2, 3, 4, 5, 6], mistakes: true, review: true, level: 'mixed', subjects: {} };
/** @type {PlanSubject[]} */
let subjects = [];
let saved = false;
let tab = '';
let firstName = '';

// ---- Screens ---------------------------------------------------------------------------------
const phone = $('phone');
const screens = () => /** @type {HTMLElement[]} */ (Array.from(phone.querySelectorAll('.screen')));
/** The screens in order; "days" only on a daily plan. */
const flow = () => ['hello', 'often', 'many', ...(plan.cadence === 'daily' ? ['days'] : []), 'repeat', 'focus', 'sum', 'done'];
let cur = 'hello';
/** @type {Record<string, () => void>} */
const enter = {
  many: renderMany,
  days: renderDays,
  repeat: renderRepeat,
  focus: () => {
    if (!subjects.some((s) => s.code === tab)) tab = subjects[0]?.code ?? '';
    renderFocus();
  },
  sum: renderSummary,
  done: confetti,
};
function go(/** @type {string} */ id, back = false) {
  for (const s of screens()) {
    const on = s.dataset.s === id;
    s.classList.toggle('on', on);
    s.classList.toggle('off', !on && !back && flow().indexOf(s.dataset.s ?? '') < flow().indexOf(id));
    s.classList.toggle('back-in', !on && back);
  }
  cur = id;
  enter[id]?.();
  const i = flow().indexOf(id);
  $('prog').style.width = `${(100 * i) / (flow().length - 1)}%`;
  $('back').hidden = i <= 0 || id === 'done';
  /** @type {HTMLElement | null} */ (phone.querySelector(`[data-s="${id}"]`))?.scrollTo(0, 0);
}
const next = () => go(flow()[flow().indexOf(cur) + 1]);
phone.addEventListener('click', (e) => {
  if (/** @type {HTMLElement} */ (e.target).closest('[data-next]')) next();
});
$('back').onclick = () => go(flow()[Math.max(0, flow().indexOf(cur) - 1)], true);

const hop = (/** @type {HTMLElement} */ el) => {
  el.classList.remove('hop');
  void el.offsetWidth;
  el.classList.add('hop');
};
const say = (/** @type {string} */ id, /** @type {string} */ text, /** @type {string} */ wal = '', /** @type {string} */ mood = '') => {
  const b = $(id);
  b.textContent = text;
  b.classList.remove('pop');
  void b.offsetWidth;
  b.classList.add('pop');
  if (wal) {
    const w = /** @type {HTMLImageElement} */ ($(wal));
    if (mood) w.src = `/wattle/${mood}.webp`;
    hop(w);
  }
};

// how often
const oftenOpts = $('oftenOpts');
function renderOften() {
  oftenOpts.querySelectorAll('.choice').forEach((b) => b.classList.toggle('on', /** @type {HTMLElement} */ (b).dataset.cadence === plan.cadence));
  /** @type {HTMLButtonElement} */ ($('oftenNext')).disabled = false;
}
oftenOpts.addEventListener('click', (e) => {
  const b = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('.choice'));
  if (!b) return;
  plan.cadence = b.dataset.cadence === 'weekly' ? 'weekly' : 'daily';
  renderOften();
  say('oftenBubble', plan.cadence === 'daily' ? 'Every day it is! I’ll have a fresh set waiting each morning.' : 'Once a week! Your set lands on Monday. Do it in one go or a bit at a time.', 'oftenWal', 'happy');
});

// how many
function renderMany() {
  const weekly = plan.cadence === 'weekly';
  $('manyT').textContent = weekly ? 'How many questions a week?' : 'How many questions a day?';
  $('manyS').textContent = weekly ? 'For each subject. A new set arrives every Monday.' : 'For each subject. Most questions take 2–4 minutes.';
  const list = weekly ? PER_WEEK : PER_DAY;
  const value = weekly ? plan.perWeek : plan.perDay;
  $('manyOpts').innerHTML = list
    .map(
      ([n, name, hint]) => `<button class="opt ${n === value ? 'on' : ''}" data-n="${n}" aria-pressed="${n === value}">
        ${name === 'Recommended' ? '<span class="rec">Recommended</span>' : ''}<span class="n">${n}</span>
        <span class="lab">${esc(name === 'Recommended' ? 'Just right' : name)}<small>${esc(hint)}</small></span><span class="time">${minutes(+n)}</span></button>`,
    )
    .join('');
}
$('manyOpts').addEventListener('click', (e) => {
  const b = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('.opt'));
  if (!b) return;
  if (plan.cadence === 'weekly') plan.perWeek = +(b.dataset.n ?? 20);
  else plan.perDay = +(b.dataset.n ?? 6);
  renderMany();
});

// which days
function renderDays() {
  $('days').innerHTML = DAY_ORDER.map((d) => `<button class="day ${plan.days.includes(d) ? 'on' : ''}" data-d="${d}" aria-pressed="${plan.days.includes(d)}" aria-label="${DAY_L[d]}">${DAY_L[d][0]}</button>`).join('');
  const key = plan.days.join();
  const presets = { every: '0,1,2,3,4,5,6', school: '1,2,3,4,5', alt: '1,3,5' };
  $('presets').querySelectorAll('.pill').forEach((p) => p.classList.toggle('on', presets[/** @type {'every'} */ (/** @type {HTMLElement} */ (p).dataset.preset)] === key));
  /** @type {HTMLButtonElement} */ ($('daysNext')).disabled = !plan.days.length;
  $('daysErr').textContent = plan.days.length ? '' : 'Pick at least one day.';
}
$('days').addEventListener('click', (e) => {
  const b = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('.day'));
  if (!b) return;
  const d = +(b.dataset.d ?? 0);
  plan.days = plan.days.includes(d) ? plan.days.filter((x) => x !== d) : [...plan.days, d].sort();
  renderDays();
});
$('presets').addEventListener('click', (e) => {
  const p = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('.pill'));
  if (!p) return;
  plan.days = { every: [0, 1, 2, 3, 4, 5, 6], school: [1, 2, 3, 4, 5], alt: [1, 3, 5] }[/** @type {'every'} */ (p.dataset.preset)] ?? plan.days;
  renderDays();
});

// recurring questions + difficulty
function renderRepeat() {
  $('togMistakes').setAttribute('aria-checked', String(plan.mistakes));
  $('togReview').setAttribute('aria-checked', String(plan.review));
  $('levelSeg').querySelectorAll('button').forEach((b) => {
    const on = b.dataset.level === plan.level;
    b.classList.toggle('on', on);
    b.setAttribute('aria-checked', String(on));
  });
}
$('togMistakes').onclick = () => {
  plan.mistakes = !plan.mistakes;
  renderRepeat();
  say('repeatBubble', plan.mistakes ? 'Mistakes come back tomorrow. They’re the quickest marks to win back!' : 'Okay, no repeats of wrong answers. You can still find them under “Fix my mistakes”.', 'repeatWal', plan.mistakes ? 'happy' : 'thinking');
};
$('togReview').onclick = () => {
  plan.review = !plan.review;
  renderRepeat();
  say('repeatBubble', plan.review ? 'Spaced review on. A quick look after a few days locks it in.' : 'No reviews of ones you got right, so more new questions instead.', 'repeatWal', plan.review ? 'happy' : 'thinking');
};
$('levelSeg').addEventListener('click', (e) => {
  const b = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('button'));
  if (!b) return;
  plan.level = /** @type {'mixed'} */ (b.dataset.level);
  renderRepeat();
  const [line, mood] = LEVEL_LINE[plan.level];
  say('repeatBubble', line, 'repeatWal', mood);
});

// focus: Units and areas of study
const TICK = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7"/></svg>';
const sp = (/** @type {string} */ code) => (plan.subjects[code] ??= { on: true, areas: [] });
const short = (/** @type {PlanSubject} */ s) => subjectStyle(s.code, s.name).short || s.name.replace(/ Units 3&4$/, '');
function renderFocus() {
  const box = $('focus');
  if (!subjects.length) {
    $('focusTabs').innerHTML = '';
    box.innerHTML = '<p class="empty-areas">Once you join a class, you can pick Units and areas of study here. For now you’ll get questions from everything your class opens.</p>';
    return;
  }
  $('focusTabs').innerHTML = subjects
    .map((s) => `<button class="tab ${s.code === tab ? 'on' : ''} ${sp(s.code).on ? '' : 'off'}" role="tab" aria-selected="${s.code === tab}" data-code="${esc(s.code)}" style="--tc:${subjectStyle(s.code, s.name).colour}"><i></i>${esc(short(s))}</button>`)
    .join('');
  const s = /** @type {PlanSubject} */ (subjects.find((x) => x.code === tab));
  const p = sp(s.code);
  box.style.setProperty('--tc', subjectStyle(s.code, s.name).colour);
  box.dataset.off = p.on ? '' : '1';
  /** @type {Map<string, string>} */ const groups = new Map();
  for (const a of s.areas) {
    const l = areaLabel(s.code, a);
    groups.set(
      l.unit,
      (groups.get(l.unit) ?? '') +
        `<button class="aos ${p.areas.includes(a.code) ? 'on' : ''}" data-area="${esc(a.code)}" aria-pressed="${p.areas.includes(a.code)}"><span class="bx">${TICK}</span><span>${l.aos ? `<span class="k">${esc(l.aos)}</span>` : ''}<b>${esc(l.title)}</b>${a.questions ? `<small>${a.questions} questions</small>` : ''}</span></button>`,
    );
  }
  box.innerHTML = `<button class="tog" role="switch" id="subjOn" aria-checked="${p.on}"><span><b>Questions for ${esc(short(s))}</b><small>${p.on ? (plan.cadence === 'weekly' ? 'In your weekly set' : 'In your daily set') : 'Switched off: no set for this subject'}</small></span><span class="sw"></span></button>
    <div class="areas">
      <div class="unit-h">Focus</div>
      <button class="aos all ${p.areas.length ? '' : 'on'}" data-area="" aria-pressed="${!p.areas.length}"><span class="bx">${TICK}</span><span><b>Everything my class has opened</b></span></button>
      ${s.areas.length ? [...groups].map(([unit, html]) => `<div class="unit-h">${esc(unit)}</div>${html}`).join('') : '<p class="empty-areas">This subject’s areas of study aren’t set up yet, so you’ll get questions from everything your class opens.</p>'}
    </div>`;
}
$('focusTabs').addEventListener('click', (e) => {
  const b = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('.tab'));
  if (!b) return;
  tab = b.dataset.code ?? tab;
  renderFocus();
});
$('focus').addEventListener('click', (e) => {
  const t = /** @type {HTMLElement} */ (e.target);
  const p = sp(tab);
  if (t.closest('#subjOn')) {
    p.on = !p.on;
    return renderFocus();
  }
  const a = /** @type {HTMLElement | null} */ (t.closest('.aos'));
  if (!a) return;
  const code = a.dataset.area ?? '';
  if (!code) p.areas = [];
  else p.areas = p.areas.includes(code) ? p.areas.filter((x) => x !== code) : [...p.areas, code];
  // Every area ticked is the same as everything.
  const s = subjects.find((x) => x.code === tab);
  if (s && p.areas.length === s.areas.length) p.areas = [];
  renderFocus();
});

// summary
const ic = (/** @type {string} */ bg, /** @type {string} */ path) =>
  `<span class="ic" style="background:${bg}"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${path}</svg></span>`;
function daysText() {
  const d = plan.days.join();
  if (d === '0,1,2,3,4,5,6') return 'every day';
  if (d === '1,2,3,4,5') return 'on school days';
  return `on ${DAY_ORDER.filter((x) => plan.days.includes(x)).map((x) => DAY_L[x]).join(', ')}`;
}
function renderSummary() {
  $('sumH').textContent = firstName ? `${firstName}'s question plan` : 'Your question plan';
  const weekly = plan.cadence === 'weekly';
  const n = weekly ? plan.perWeek : plan.perDay;
  const focus = subjects.map((s) => {
    const p = sp(s.code);
    if (!p.on) return `${esc(short(s))}: off`;
    if (!p.areas.length) return `${esc(short(s))}: everything opened`;
    return `${esc(short(s))}: ${p.areas.map((c) => { const a = s.areas.find((x) => x.code === c); const l = a ? areaLabel(s.code, a) : null; return esc(l ? (l.aos ? `${l.unit} ${l.aos}` : l.title) : c); }).join(', ')}`;
  });
  const back = [plan.mistakes && 'mistakes', plan.review && 'spaced review'].filter(Boolean);
  const items = [
    [ic('#e3efff', '<rect x="3" y="4.5" width="18" height="16" rx="3" stroke="#1570ff"/><path d="M3 9.5h18" stroke="#1570ff"/>'), weekly ? `<b>${n} questions a week</b>, new every Monday` : `<b>${n} questions a day</b> ${daysText()}`, 'many'],
    [ic('#fff1d6', '<circle cx="12" cy="12" r="8" stroke="#d9921c"/><path d="M12 8v4l3 2" stroke="#d9921c"/>'), `For each subject, ${minutes(n)}`, 'many'],
    [ic('#fde4ec', '<path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v4h-4" stroke="#d14b84"/>'), back.length ? `Brings back ${back.join(' and ')}` : 'Only new questions, no repeats', 'repeat'],
    [ic('#ece9fd', '<path d="M4 18 9 11l4 4 7-9" stroke="#6c63f0"/>'), LEVEL_NAME[plan.level], 'repeat'],
    ...focus.map((f) => [ic('#e0f5f3', '<circle cx="12" cy="12" r="8" stroke="#22a699"/><circle cx="12" cy="12" r="3.5" stroke="#22a699"/>'), f, 'focus']),
  ];
  $('sumList').innerHTML = items.map((it, i) => `<li style="animation-delay:${0.1 + i * 0.07}s">${it[0]}<span>${it[1]}</span><button data-edit="${it[2]}">Change</button></li>`).join('');
  $('save').textContent = saved ? 'Save changes' : 'Save my plan';
}
$('sumList').addEventListener('click', (e) => {
  const b = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('[data-edit]'));
  if (b) go(b.dataset.edit ?? 'many', true);
});

// save
$('save').onclick = async () => {
  const btn = /** @type {HTMLButtonElement} */ ($('save'));
  btn.disabled = true;
  $('saveErr').textContent = '';
  if (DEMO_STUDENT) {
    try {
      localStorage.setItem(DEMO_KEY, JSON.stringify(plan));
    } catch {
      /* private mode */
    }
  } else {
    const { status } = await saveStudyPlan(plan).catch(() => ({ status: 0 }));
    if (status !== 200) {
      btn.disabled = false;
      $('saveErr').textContent = 'Couldn’t save that. Check your connection and try again.';
      return;
    }
  }
  btn.disabled = false;
  const first = subjects.find((s) => sp(s.code).on);
  const weekly = plan.cadence === 'weekly';
  const today = new Date().getDay();
  const restToday = !weekly && !plan.days.includes(today);
  $('doneS').textContent = restToday ? 'Today is a day off, so your first set arrives on your next study day.' : `Your ${weekly ? 'first weekly' : 'first'} set is ready${first ? ` in ${short(first)}` : ''}.`;
  const go1 = /** @type {HTMLAnchorElement} */ ($('doneGo'));
  const dash = /** @type {HTMLAnchorElement} */ ($('doneDash'));
  const home = DEMO_STUDENT ? '/student/?demo=student' : nextPage();
  dash.href = home;
  if (first && !restToday && FIRST) {
    go1.hidden = false;
    go1.href = DEMO_STUDENT ? '/practice/?demo=student' : `/practice/?mode=daily&subject=${encodeURIComponent(first.code)}`;
    dash.textContent = 'Go to my dashboard';
  } else {
    go1.hidden = true;
    dash.className = 'btn';
    dash.textContent = 'Back to my dashboard';
  }
  go('done');
};

function confetti() {
  const box = /** @type {HTMLElement} */ (phone.querySelector('[data-s="done"]'));
  box.querySelectorAll('.conf').forEach((c) => c.remove());
  const cols = ['#1570ff', '#ffc24b', '#ee5d5d', '#7fcf8e', '#b9b2f0', '#ef6ea6'];
  for (let i = 0; i < 46; i++) {
    const c = document.createElement('i');
    c.className = 'conf';
    c.style.left = `${Math.random() * 100}%`;
    c.style.background = cols[i % cols.length];
    c.style.animationDuration = `${2.2 + Math.random() * 2}s`;
    c.style.animationDelay = `${Math.random() * 0.8}s`;
    box.appendChild(c);
  }
}

// ---- Demo data ----------------------------------------------------------------------------------
const DEMO_SUBJECTS = /** @type {PlanSubject[]} */ ([
  { code: 'GEN34', name: 'General Mathematics Units 3&4', areas: [
    { code: 'DATA', name: 'Data analysis', questions: 118 }, { code: 'RECUR', name: 'Recursion and financial modelling', questions: 96 },
    { code: 'MATRIX', name: 'Matrices', questions: 74 }, { code: 'NETWORK', name: 'Networks and decision mathematics', questions: 81 }] },
  { code: 'MM34', name: 'Mathematical Methods Units 3&4', areas: [
    { code: 'AOS1', name: 'AoS1 Functions relations and graphs', questions: 102 }, { code: 'AOS2', name: 'AoS2 Algebra number and structure', questions: 64 },
    { code: 'AOS3', name: 'AoS3 Calculus', questions: 131 }, { code: 'AOS4', name: 'AoS4 Data analysis probability and statistics', questions: 88 }] },
]);

// ---- Start -----------------------------------------------------------------------------------------
async function start() {
  if (DEMO_STUDENT) {
    subjects = DEMO_SUBJECTS;
    firstName = 'Lena';
    try {
      const kept = JSON.parse(localStorage.getItem(DEMO_KEY) ?? 'null');
      if (kept) Object.assign(plan, kept), (saved = true);
    } catch {
      /* ignore */
    }
    const note = document.createElement('div');
    note.className = 'demo-note';
    note.textContent = 'Preview: made-up subjects, saved in this browser only';
    document.body.append(note);
  } else {
    const me = await getMe().catch(() => null);
    if (!me) return void location.replace('/');
    if (me.role !== 'student') return void location.replace('/student/');
    firstName = me.profile?.firstName ?? '';
    const data = await getStudyPlan().catch(() => null);
    if (!data) return void location.replace('/student/');
    plan = data.plan;
    subjects = data.subjects;
    saved = data.saved;
  }
  if (saved && !FIRST) {
    $('helloT').textContent = 'Change your daily questions';
    $('helloS').textContent = 'Your current plan is filled in. Change whatever you like.';
    /** @type {HTMLButtonElement} */ (phone.querySelector('[data-s="hello"] [data-next]')).textContent = 'Let’s go';
  } else if (FIRST && firstName) {
    $('helloT').textContent = `Last thing, ${firstName}: your daily questions`;
  }
  $('helloFine').textContent = saved ? '' : 'Not sure? The recommended choices are already picked.';
  renderOften();
  go('hello');
}
start();
