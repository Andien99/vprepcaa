// /settings/: how the site looks and behaves for this person. Saves as things change
// (prefs.js), and follows them to any device.
import { initHeader, renderAccountNav } from './header.js';
import { DEMO_STUDENT, demoStudentMe } from './demo-student.js';
import { demoAllowed, demoMe } from './demo-teacher.js';
import { getPrefs, setPrefs, watchSaving, resetPrefs, EXTRA_TIME } from './prefs.js';
import { subjectStyle, defaultColour, setTheme, THEME_SWATCHES } from './subjects.js';
import { isQuiet, setQuiet, mountDemoPanel } from './wattle.js';
import { PLUS_DEMO_LINKS } from './plus-gate.js';
import { $, esc, plural, dayKey, fmtDay, daysTo, inDays, toast, fetchApi } from './util.js';

const DEMO_TEACHER = new URLSearchParams(location.search).get('demo') === 'teacher' && demoAllowed();
/** @type {any} */ let me = null;
/** @type {{ code: string, name: string }[]} */ let subjects = [];
const student = () => me.role === 'student';

const PANELS = [
  ['upcoming', 'Coming up', 'SACs, exams and notices from your teacher'],
  ['homework', 'Homework', 'What is set and when it is due'],
  ['streak', 'Daily streak', 'Your days in a row'],
  ['recent', 'Recent results', 'How your last few sets went'],
];

const sw = (/** @type {string} */ key, /** @type {boolean} */ on, /** @type {string} */ title, /** @type {string} */ text) =>
  `<label class="set-row switch"><span><b>${title}</b><small>${text}</small></span><input type="checkbox" data-k="${key}" ${on ? 'checked' : ''}><i></i></label>`;
const seg = (/** @type {string} */ name, /** @type {string} */ now, /** @type {string[][]} */ opts, /** @type {string} */ title, /** @type {string} */ text) =>
  `<fieldset class="set-row"><legend class="sr-only">${title}</legend><span aria-hidden="true"><b>${title}</b><small>${text}</small></span><div class="seg">${opts.map(([v, l]) => `<label><input type="radio" name="${name}" value="${v}" ${v === now ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div></fieldset>`;

function render() {
  const p = getPrefs();
  const look = `<section class="card" aria-labelledby="s-look"><h2 id="s-look">Look</h2>
    ${seg('look', p.look, [['light', 'Light'], ['dark', 'Dark'], ['auto', 'Match device']], 'Light or dark', 'Question images stay on white paper either way.')}
    ${seg('text', p.text, [['small', 'Small'], ['normal', 'Normal'], ['large', 'Large'], ['larger', 'Larger']], 'Text size', 'For everything except the question images, which have their own zoom.')}
    ${sw('calm', p.calm, 'Less movement', 'Turns off animations, whatever your device says.')}
    ${student() ? sw('tips', !isQuiet(), 'Tips from Wattle', 'Wattle speaks up when you look stuck or hit a milestone. Never during an exam.') : ''}
  </section>`;
  if (!student()) {
    $('settings').innerHTML = `<div class="set-grid one">${look}${me.role === 'admin' ? '<section class="card" id="s-plus" aria-labelledby="s-plus-h" hidden></section>' : ''}${account()}</div>`;
    if (me.role === 'admin' && !DEMO_TEACHER) plusClasses();
    return wire();
  }
  $('settings').innerHTML = `<div class="set-grid">
    <div>${look}
      <section class="card" aria-labelledby="s-col"><h2 id="s-col">Subject colours</h2><div id="s-colours"></div></section>
      <section class="card" aria-labelledby="s-dash"><h2 id="s-dash">Your dashboard</h2><p class="muted small">Today's questions and your progress always show. Choose the rest.</p>${PANELS.map(([k, t, d]) => sw(`show.${k}`, !p.hidden.includes(k), t, d)).join('')}</section>
    </div><div>
      <section class="card" aria-labelledby="s-dates"><h2 id="s-dates">Your dates</h2><p class="muted small">Add SACs, trial exams or anything you're working towards. They count down on your dashboard, and only you see them.</p><div id="s-date-list"></div>
        <form id="s-date-form" class="date-form"><label class="sr-only" for="dt-t">What</label><input id="dt-t" name="title" maxlength="60" placeholder="e.g. Matrices SAC" required><label class="sr-only" for="dt-d">When</label><input id="dt-d" name="date" type="date" min="${dayKey(Date.now())}" required>
        ${subjects.length > 1 ? `<label class="sr-only" for="dt-s">Subject</label><select id="dt-s" name="subject"><option value="">Any subject</option>${subjects.map((s) => `<option value="${esc(s.code)}">${esc(subjectStyle(s.code, s.name).short)}</option>`).join('')}</select>` : ''}<button class="btn btn-small">Add</button></form></section>
      <section class="card" aria-labelledby="s-prac"><h2 id="s-prac">Practice</h2>
        ${sw('practice.timer', p.practice.timer, 'Show the timer', 'Time spent on each question. Turn it off if it makes you rush.')}
        ${sw('practice.stats', p.practice.stats, 'Show how the state went before I answer', 'The share of students who got full marks. You always see it afterwards.')}
        ${sw('practice.next', p.practice.next, 'Move on by itself', 'Goes to the next question a moment after a right answer.')}
        <a class="set-row link" href="/welcome/daily/${DEMO_STUDENT ? '?demo=student' : ''}"><span><b>Daily questions</b><small>How many, which days, and which areas of study</small></span><span aria-hidden="true">→</span></a>
      </section>
      <section class="card" aria-labelledby="s-ex"><h2 id="s-ex">Practice exams</h2>
        <label class="set-row"><span><b>Extra time</b><small>If you get special exam arrangements, set it once here.</small></span><select data-k="exam.extra">${EXTRA_TIME.map((x) => `<option value="${x}" ${x === p.exam.extra ? 'selected' : ''}>${x ? `${x}%` : 'None'}</option>`).join('')}</select></label>
        ${sw('exam.reading', p.exam.reading, 'Start with reading time', '15 minutes to read before you can write.')}
        ${sw('exam.warnings', p.exam.warnings, 'Tell me when time is short', 'At 10, 5 and 1 minutes to go.')}
      </section>${account()}
    </div></div>`;
  colours();
  dates();
  wire();
}
const account = () => `<section class="card" aria-labelledby="s-acc"><h2 id="s-acc">Account</h2>
  ${me.id.startsWith('demo-') ? '' : `<a class="set-row link" href="/welcome/?next=/settings/"><span><b>${esc(me.name)}</b><small>${esc(me.email)} · edit your name, school and subjects</small></span><span aria-hidden="true">→</span></a>`}
  ${me.plus?.on && student() ? `<a class="set-row link" href="/plus/${DEMO_STUDENT ? '?demo=student' : ''}"><span><b>vprepcaa Plus</b><small>${me.plus.via === 'class' ? 'Included with your class' : me.plus.has ? 'You have Plus. Change your card, see invoices or cancel' : 'Non-stop practice and build-your-own exams'}</small></span><span aria-hidden="true">→</span></a>` : ''}
  <div class="set-row"><span><b>Start again</b><small>Puts every setting back to how it came. Your colours, dates and work stay.</small></span><button type="button" class="btn btn-secondary btn-small" id="s-reset">Reset</button></div></section>`;

function colours() {
  $('s-colours').innerHTML = subjects
    .map((s) => {
      const st = subjectStyle(s.code, s.name);
      const def = defaultColour(s.code);
      const all = [...new Set([def, ...THEME_SWATCHES])];
      return `<div class="trow" style="--sc:${st.colour}"><div class="tname"><span class="sw"></span><b>${esc(st.short)}</b>${st.custom ? `<button type="button" class="linklike" data-def="${esc(s.code)}">Reset</button>` : '<span class="muted small">Default</span>'}</div>
        <div class="swatches">${all.map((c) => `<button type="button" class="swatch ${c === st.colour ? 'on' : ''}" data-sub="${esc(s.code)}" data-c="${c}" style="--c:${c}" aria-label="${c === def ? 'Default colour' : `Colour ${c}`}" aria-pressed="${c === st.colour}"></button>`).join('')}
        <label class="custom" title="Any colour"><input type="color" value="${st.colour}" data-any="${esc(s.code)}" aria-label="Any colour for ${esc(st.short)}"><span>Custom</span></label></div></div>`;
    })
    .join('');
}

function dates() {
  const list = [...getPrefs().dates].sort((a, b) => a.date.localeCompare(b.date));
  $('s-date-list').innerHTML = list.length
    ? `<ul class="up-list">${list.map((d) => `<li style="--sc:${d.subject ? subjectStyle(d.subject).colour : 'var(--accent-fill)'}"><span class="up-d"><b>${fmtDay(d.date, { day: 'numeric' })}</b>${fmtDay(d.date, { month: 'short' })}</span><span class="up-t"><b>${esc(d.title)}</b><small>${d.subject ? `${esc(subjectStyle(d.subject).short)} · ` : ''}${inDays(daysTo(d.date))}</small></span><button type="button" class="up-x" data-rm="${esc(d.id)}" aria-label="Remove ${esc(d.title)}">×</button></li>`).join('')}</ul>`
    : '';
}

/** Admins: which classes cover Plus for their students. Only there while the paywall is on. */
async function plusClasses() {
  const { status, data } = await fetchApi('/api/v1/billing/classes');
  if (status !== 200 || !data.on) return;
  const el = $('s-plus');
  const draw = (/** @type {any[]} */ list) => {
    el.innerHTML = `<h2 id="s-plus-h">vprepcaa Plus</h2><p class="muted small">Students in a class that's switched on get Plus free. In the others they subscribe themselves, unless another of their classes is on.</p>${
      list.length ? list.map((c) => `<label class="set-row switch"><span><b>${esc(c.name)}</b><small>${c.academicYear} · ${plural(c.students, 'student')}</small></span><input type="checkbox" data-plus-class="${esc(c.id)}" ${c.included ? 'checked' : ''}><i></i></label>`).join('') : '<p class="muted">No classes yet.</p>'
    }`;
    el.hidden = false;
  };
  draw(data.classes);
  el.addEventListener('change', async (/** @type {any} */ e) => {
    const box = e.target;
    box.disabled = true;
    const r = await fetchApi(`/api/v1/billing/classes/${encodeURIComponent(box.dataset.plusClass)}`, { method: 'PUT', body: JSON.stringify({ included: box.checked }) });
    if (r.status === 200) return draw(r.data.classes);
    box.disabled = false;
    box.checked = !box.checked;
    toast('That did not save. Check your connection and try again.', false);
  });
}

let wired = false;
function wire() {
  $('s-reset').onclick = () => {
    const { dates: keep } = getPrefs();
    resetPrefs();
    setPrefs({ dates: keep });
    render();
    toast('Settings are back to how they came.');
  };
  const form = $('s-date-form');
  if (form)
    form.onsubmit = (/** @type {SubmitEvent} */ e) => {
      e.preventDefault();
      const f = new FormData(form);
      const title = String(f.get('title')).trim();
      const list = getPrefs().dates;
      if (!title) return;
      if (list.length >= 20) return toast('You can keep up to 20 dates. Remove one first.', false);
      setPrefs({ dates: [...list, { id: crypto.randomUUID(), title, date: String(f.get('date')), subject: String(f.get('subject') ?? '') || null }] });
      form.reset();
      dates();
    };
  if (wired) return;
  wired = true;
  const root = $('settings');
  root.addEventListener('change', (/** @type {any} */ e) => {
    const t = e.target;
    const p = getPrefs();
    if (t.name === 'look' || t.name === 'text') setPrefs({ [t.name]: t.value });
    else if (t.dataset.any) return colours();
    const k = t.dataset.k;
    if (!k) return;
    if (k === 'calm') setPrefs({ calm: t.checked });
    else if (k === 'tips') setQuiet(!t.checked);
    else if (k.startsWith('show.')) setPrefs({ hidden: t.checked ? p.hidden.filter((x) => x !== k.slice(5)) : [...p.hidden, k.slice(5)] });
    else {
      const [group, name] = /** @type {['practice' | 'exam', string]} */ (k.split('.'));
      setPrefs(/** @type {any} */ ({ [group]: { ...p[group], [name]: t.type === 'checkbox' ? t.checked : Number(t.value) } }));
    }
  });
  root.addEventListener('input', (/** @type {any} */ e) => e.target.dataset.any && setTheme(e.target.dataset.any, e.target.value));
  root.addEventListener('click', (/** @type {any} */ e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.c) setTheme(b.dataset.sub, b.dataset.c === defaultColour(b.dataset.sub) ? null : b.dataset.c);
    else if (b.dataset.def) setTheme(b.dataset.def, null);
    else if (b.dataset.rm) {
      setPrefs({ dates: getPrefs().dates.filter((d) => d.id !== b.dataset.rm) });
      return dates();
    } else return;
    colours();
  });
}

async function start() {
  watchSaving((s) => {
    $('set-state').textContent = { saving: 'Saving…', saved: 'Saved', offline: 'Kept on this device. It will save when you are back online.' }[s];
  });
  if (DEMO_STUDENT || DEMO_TEACHER) {
    me = DEMO_STUDENT ? demoStudentMe : demoMe;
    renderAccountNav(me);
    subjects = [{ code: 'GEN34', name: 'General Mathematics Units 3&4' }, { code: 'MM34', name: 'Mathematical Methods Units 3&4' }];
    if (DEMO_STUDENT) mountDemoPanel({ title: 'Preview: settings', note: 'No sign-in. What you change stays in this browser.', links: [{ label: 'Dashboard', href: '/student/?demo=student' }, { label: 'Practice set', href: '/practice/?demo=student' }, { label: 'Exams', href: '/exams/?demo=student' }, ...PLUS_DEMO_LINKS] });
  } else {
    me = await initHeader();
    if (!me) return location.replace('/?next=/settings/');
    if (student()) {
      const { status, data } = await fetchApi('/api/v1/dashboard');
      if (status === 200) subjects = data.subjects.map((/** @type {any} */ s) => ({ code: s.code, name: s.name }));
    }
  }
  render();
}
start();
