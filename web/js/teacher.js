// Teacher dashboard (/student/ for teachers): one class at a glance.
// Renders GET /api/v1/classes/:id/overview (or the demo data on previews) into #teacher-area.

import { mountClassNotices } from './notices.js';
import { mountTests, testRows } from './teacher-tests.js';
import { renderStudentStats, wireStudentStats } from './teacher-student.js';

const TZ = 'Australia/Melbourne';
const esc = (/** @type {unknown} */ s) => String(s ?? '').replace(/[&<>"']/g, (c) => /** @type {Record<string, string>} */ ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
/** What to call someone: first name, or the whole name when it starts with a title (Ms Rivera). */
export function callName(/** @type {any} */ me) {
  const name = String(me?.firstName || me?.name || me?.email || '').trim();
  const words = name.split(/\s+/);
  return /^(mr|mrs|ms|miss|mx|dr|prof)\.?$/i.test(words[0] ?? '') ? words.slice(0, 2).join(' ') : words[0] ?? '';
}
const initials = (/** @type {string} */ name) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
const dayFmt = new Intl.DateTimeFormat('en-AU', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' });
const dueFmt = new Intl.DateTimeFormat('en-AU', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const dateOf = (/** @type {string} */ ymd) => new Date(`${ymd}T12:00:00+10:00`);

/** "2 h ago", "Yesterday", "5 days ago" */
function ago(/** @type {number | null} */ ms, now = Date.now()) {
  if (!ms) return 'Never';
  const m = Math.round((now - ms) / 60000);
  if (m < 2) return 'Just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? 'Yesterday' : `${d} days ago`;
}

const FLAG = /** @type {Record<string, { label: string, cls: string, rank: number }>} */ ({
  quiet: { label: 'Gone quiet', cls: 'bad', rank: 0 },
  overdue: { label: 'Homework overdue', cls: 'warn', rank: 1 },
  struggling: { label: 'Needs help', cls: 'warn', rank: 2 },
  suspended: { label: 'Suspended', cls: 'line', rank: 5 },
  flying: { label: 'On a roll', cls: 'good', rank: 4 },
});
const attention = (/** @type {any} */ s) => (s.flag ? FLAG[s.flag].rank : 3);

const SORTS = /** @type {Record<string, { label: string, fn: (a: any, b: any) => number }>} */ ({
  attention: { label: 'Needs attention first', fn: (a, b) => attention(a) - attention(b) || (a.marksPct ?? 101) - (b.marksPct ?? 101) },
  name: { label: 'Name', fn: (a, b) => a.name.localeCompare(b.name) },
  active: { label: 'Most active', fn: (a, b) => b.week - a.week || (b.lastActiveAt ?? 0) - (a.lastActiveAt ?? 0) },
  marks: { label: 'Lowest marks', fn: (a, b) => (a.marksPct ?? 101) - (b.marksPct ?? 101) },
});
const FILTERS = /** @type {Record<string, { label: string, fn: (s: any) => boolean }>} */ ({
  all: { label: 'Everyone', fn: () => true },
  attention: { label: 'Needs a check-in', fn: (s) => ['quiet', 'overdue', 'struggling'].includes(s.flag) },
  flying: { label: 'On a roll', fn: (s) => s.flag === 'flying' },
});

/**
 * @param {{
 *   root: HTMLElement,
 *   me: any,
 *   classes: any[],
 *   load: (classId: string) => Promise<any>,
 *   loadStudent?: (classId: string, studentId: string) => Promise<any>,
 *   onRoster: (cls: any) => void,
 *   onManage: () => void,
 *   loadTests: (classId: string, studentId?: string) => Promise<any[]>,
 *   loadTest: (classId: string, id: string) => Promise<any>,
 *   demo?: boolean,
 * }} opts
 */
export function mountTeacherDashboard(opts) {
  const { root, me, classes, load } = opts;
  const state = { classId: '', sort: 'attention', filter: 'all', q: '', data: /** @type {any} */ (null) };
  try { state.classId = localStorage.getItem('vp_teacher_class') ?? ''; } catch { /* private mode */ }
  if (!classes.some((c) => c.id === state.classId)) state.classId = classes[0]?.id ?? '';

  const first = callName(me);
  const hour = Number(new Intl.DateTimeFormat('en-AU', { timeZone: TZ, hour: 'numeric', hourCycle: 'h23' }).format(new Date()));
  const hello = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

  root.innerHTML = `
    <div class="td">
      <section class="td-hero" id="td-hero"></section>
      <div class="td-tiles" id="td-tiles"></div>
      <section class="card td-students" aria-labelledby="td-st-h">
        <div class="card-h"><h2 id="td-st-h">Students</h2><span class="muted small" id="td-st-n"></span></div>
        <div class="td-tools">
          <div class="td-filters" role="tablist" aria-label="Show">${Object.entries(FILTERS).map(([k, f]) => `<button type="button" role="tab" data-f="${k}" aria-selected="${k === 'all'}">${f.label}<span class="n"></span></button>`).join('')}</div>
          <span class="grow"></span>
          <input type="search" id="td-q" placeholder="Find a student" aria-label="Find a student">
          <label class="inline">Sort <select id="td-sort">${Object.entries(SORTS).map(([k, s]) => `<option value="${k}">${s.label}</option>`).join('')}</select></label>
        </div>
        <div class="td-tablewrap"><table class="td-table">
          <thead><tr><th>Student</th><th>Last 14 days</th><th class="r">This week</th><th class="r">Marks</th><th>Questions tried</th><th class="r">Homework</th><th>Weakest topic</th></tr></thead>
          <tbody id="td-rows"><tr><td colspan="7"><div class="skel" style="min-height:220px"></div></td></tr></tbody>
        </table></div>
      </section>
      <div class="td-side">
        <section class="card" aria-labelledby="td-act-h">
          <div class="card-h"><h2 id="td-act-h">Class activity</h2><span class="muted small">Answers a day, last 14 days</span></div>
          <div id="td-activity" class="td-chart"></div>
        </section>
        <section class="card" aria-labelledby="td-tp-h">
          <div class="card-h"><h2 id="td-tp-h">Topics to reteach</h2><span class="muted small">Class marks, last 5 weeks</span></div>
          <div id="td-topics"></div>
        </section>
        <section class="card" aria-labelledby="td-hw-h">
          <div class="card-h"><h2 id="td-hw-h">Homework</h2><span class="muted small"><span id="td-hw-n"></span> <a id="td-hw-set" href="#">Set homework</a></span></div>
          <div id="td-hw"></div>
        </section>
        <section class="card" aria-labelledby="td-pt-h">
          <div class="card-h"><h2 id="td-pt-h">Extra practice</h2><span class="muted small">Students' own choice</span></div>
          <div id="td-tests" class="td-recent"></div>
        </section>
        <section class="card" aria-labelledby="td-nt-h">
          <div class="card-h"><h2 id="td-nt-h">Dates and notices</h2></div>
          <div id="td-notices"></div>
        </section>
        <section class="card" aria-labelledby="td-rc-h">
          <div class="card-h"><h2 id="td-rc-h">Latest answers</h2></div>
          <div id="td-recent" class="td-recent"></div>
        </section>
      </div>
    </div>
    <dialog class="sheet-dialog td-sd" id="td-sd" aria-labelledby="sd-h"><div class="sd" id="td-sd-body"></div></dialog>
    <dialog class="sheet-dialog tt-dialog" id="td-tt" aria-labelledby="tt-h"><div class="dlg-in"></div></dialog>`;
  /** @type {{ one: (id: string, back: (() => void) | null) => void } | null} */ let testView = null;

  const $ = (/** @type {string} */ id) => /** @type {HTMLElement} */ (root.querySelector(`#${id}`));

  function renderHero() {
    const cls = classes.find((c) => c.id === state.classId);
    const d = state.data;
    const s = d?.summary;
    $('td-hero').innerHTML = `
      <div class="copy">
        <span class="hi">${hello}${first ? `, ${esc(first)}` : ''}${opts.demo ? ' <span class="eyebrow">Preview with made-up students</span>' : ''}</span>
        ${classes.length > 1 ? `<div class="td-classes" role="tablist" aria-label="Class">${classes.map((c) => `<button type="button" role="tab" data-c="${esc(c.id)}" aria-selected="${c.id === state.classId}">${esc(c.name)}</button>`).join('')}</div>` : ''}
        <h1>${cls ? `${esc(cls.name)} <em>at a glance</em>` : 'Your classes'}</h1>
        <p class="detail">${cls ? `${esc(cls.subjectName)} · ${cls.academicYear}` : ''}${s ? ` · ${s.students} student${s.students === 1 ? '' : 's'}` : ''}${s?.needAttention ? ` · <b>${s.needAttention} need${s.needAttention === 1 ? 's' : ''} a check-in</b>` : ''}</p>
      </div>
      <div class="td-code">
        ${cls?.joinCode ? `<span class="lbl">Class code</span><code>${esc(cls.joinCode)}</code>` : ''}
        <div class="row">
          ${cls ? `<a class="btn btn-small" href="${hwUrl()}">Set homework</a>` : ''}
          ${cls?.joinCode ? `<button type="button" class="btn btn-small btn-glass" id="td-copy">Copy join link</button>` : ''}
          <button type="button" class="btn btn-small btn-glass" id="td-roster">Students and emails</button>
          <button type="button" class="btn btn-small btn-glass" id="td-manage">Manage classes</button>
        </div>
      </div>`;
    root.querySelectorAll('.td-classes button').forEach((b) =>
      b.addEventListener('click', () => select(/** @type {HTMLElement} */ (b).dataset.c ?? '')),
    );
    root.querySelector('#td-copy')?.addEventListener('click', async (e) => {
      const btn = /** @type {HTMLButtonElement} */ (e.currentTarget);
      const link = `${location.origin}/?code=${cls.joinCode}`;
      try { await navigator.clipboard.writeText(link); btn.textContent = 'Copied'; } catch { btn.textContent = link; }
      setTimeout(() => (btn.textContent = 'Copy join link'), 2000);
    });
    root.querySelector('#td-roster')?.addEventListener('click', () => cls && opts.onRoster(cls));
    root.querySelector('#td-manage')?.addEventListener('click', () => opts.onManage());
  }

  function renderTiles() {
    const s = state.data?.summary;
    const tile = (/** @type {string} */ v, /** @type {string} */ small, /** @type {string} */ label, cls = '') => `<div class="tile ${cls}"><b>${v}<small>${small}</small></b><span>${label}</span></div>`;
    const next = (state.data?.homework ?? []).find((/** @type {any} */ h) => h.toMark);
    $('td-tiles').innerHTML = s
      ? tile(String(s.activeThisWeek), ` / ${s.students}`, 'Practised this week') +
        tile(String(s.answersThisWeek), '', 'Answers this week') +
        tile(s.marksPct == null ? '–' : String(s.marksPct), s.marksPct == null ? '' : '%', 'Class marks, last 2 weeks') +
        (next ? `<a class="tile hot" href="${markUrl(next.id)}"><b>${s.toMark}</b><span>Homework to mark</span></a>` : tile(String(s.toMark), '', 'Homework to mark'))
      : '<div class="skel" style="min-height:84px;grid-column:1/-1"></div>';
  }

  function strip(/** @type {number[]} */ days, /** @type {string[]} */ dates) {
    return `<span class="strip" aria-hidden="true">${days.map((n, i) => `<i class="l${n === 0 ? 0 : n < 3 ? 1 : n < 6 ? 2 : 3}" title="${esc(dayFmt.format(dateOf(dates[i])))}: ${n} answer${n === 1 ? '' : 's'}"></i>`).join('')}</span>`;
  }

  function renderStudents() {
    const d = state.data;
    if (!d) return;
    const dates = d.activity.map((/** @type {any} */ a) => a.date);
    const q = state.q.trim().toLowerCase();
    const rows = d.students.filter(FILTERS[state.filter].fn).filter((/** @type {any} */ s) => !q || s.name.toLowerCase().includes(q) || s.email.toLowerCase().includes(q)).sort(SORTS[state.sort].fn);
    root.querySelectorAll('.td-filters button').forEach((b) => {
      const k = /** @type {HTMLElement} */ (b).dataset.f ?? 'all';
      b.setAttribute('aria-selected', String(k === state.filter));
      /** @type {HTMLElement} */ (b.querySelector('.n')).textContent = String(d.students.filter(FILTERS[k].fn).length);
    });
    $('td-st-n').textContent = `${d.students.length} in the class`;
    if (!d.students.length) {
      $('td-rows').innerHTML = `<tr><td colspan="7"><div class="empty">No students yet. Share the class code <b>${esc(d.class.joinCode ?? '')}</b>, or add their emails under <b>Students and emails</b>.</div></td></tr>`;
      return;
    }
    $('td-rows').innerHTML = rows.length
      ? rows
          .map((/** @type {any} */ s) => {
            const f = s.flag ? FLAG[s.flag] : null;
            const mk = s.marksPct == null ? '<span class="faint">–</span>' : `<span class="score ${s.marksPct >= 75 ? 'good' : s.marksPct >= 50 ? 'part' : 'bad'}">${s.marksPct}%</span>`;
            const hw = s.homework.total ? `<span class="${s.homework.overdue ? 'hw-late' : ''}">${s.homework.done}/${s.homework.total}</span>` : '<span class="faint">–</span>';
            return `<tr class="${s.status === 'suspended' ? 'off' : ''}${opts.loadStudent ? ' open' : ''}" data-sid="${esc(s.id)}">
              <td><div class="who"><span class="av">${s.image ? `<img src="${esc(s.image)}" alt="" referrerpolicy="no-referrer">` : esc(initials(s.name))}</span>
                <span class="nm"><span class="l1">${opts.loadStudent ? `<button type="button" class="sn" data-sid="${esc(s.id)}" aria-label="Open ${esc(s.name)}'s stats">${esc(s.name)}</button>` : `<b>${esc(s.name)}</b>`}${f ? `<span class="tg ${f.cls}">${f.label}</span>` : ''}</span><span>${s.yearLevel ? `Year ${s.yearLevel} · ` : ''}${s.lastActiveAt ? `Active ${esc(ago(s.lastActiveAt).toLowerCase())}` : 'Not started yet'}${s.streak >= 2 ? ` · 🔥 ${s.streak} days` : ''}</span></span></div></td>
              <td>${strip(s.activity, dates)}</td>
              <td class="r num">${s.week}</td>
              <td class="r">${mk}</td>
              <td><span class="cov">${'<span class="bar"><i style="width:' + s.coveragePct + '%"></i></span>'}<span class="num">${s.coveragePct}%</span></span>${s.fixCount ? `<span class="fix">${s.fixCount} to fix</span>` : ''}</td>
              <td class="r num">${hw}</td>
              <td class="wk">${s.weakTopic ? `<span class="wt" title="${esc(s.weakTopic.title)}">${esc(s.weakTopic.title)}</span><span class="faint num">${s.weakTopic.pct}%</span>` : '<span class="faint">–</span>'}</td>
            </tr>`;
          })
          .join('')
      : '<tr><td colspan="7"><div class="empty">Nobody matches. Try another filter.</div></td></tr>';
  }

  function renderActivity() {
    const act = state.data?.activity ?? [];
    if (!act.length) return;
    const max = Math.max(4, ...act.map((/** @type {any} */ a) => a.answers));
    const W = 280, H = 96, gap = 4, bw = (W - gap * (act.length - 1)) / act.length;
    const bars = act
      .map((/** @type {any} */ a, /** @type {number} */ i) => {
        const h = a.answers ? Math.max(4, (a.answers / max) * (H - 4)) : 0;
        const x = i * (bw + gap);
        const label = `${dayFmt.format(dateOf(a.date))}: ${a.answers} answer${a.answers === 1 ? '' : 's'} from ${a.students} student${a.students === 1 ? '' : 's'}`;
        return `<g class="b${i === act.length - 1 ? ' today' : ''}"><title>${esc(label)}</title><rect class="hit" x="${x - gap / 2}" y="0" width="${bw + gap}" height="${H}"/>${h ? `<path d="M${x} ${H} V${H - h + 4} q0 -4 4 -4 h${bw - 8} q4 0 4 4 V${H} Z"/>` : `<rect class="zero" x="${x}" y="${H - 2}" width="${bw}" height="2" rx="1"/>`}</g>`;
      })
      .join('');
    const total = act.reduce((/** @type {number} */ n, /** @type {any} */ a) => n + a.answers, 0);
    const peak = act.reduce((/** @type {any} */ b, /** @type {any} */ a) => (a.answers > b.answers ? a : b), act[0]);
    $('td-activity').innerHTML = `
      <p class="td-stat"><b>${total}</b> answers in 2 weeks${peak.answers ? ` · busiest ${esc(dayFmt.format(dateOf(peak.date)))}` : ''}</p>
      <svg viewBox="0 0 ${W} ${H + 16}" role="img" aria-label="Answers per day for the last 14 days">
        <line x1="0" x2="${W}" y1="${H}" y2="${H}" class="base"/>${bars}
        <text x="0" y="${H + 13}">${esc(dayFmt.format(dateOf(act[0].date)))}</text><text x="${W}" y="${H + 13}" text-anchor="end">Today</text>
      </svg>`;
  }

  function renderTopics() {
    const t = (state.data?.topics ?? []).filter((/** @type {any} */ x) => x.answers >= 2).slice(0, 5);
    $('td-topics').innerHTML = t.length
      ? `<ul class="td-topics">${t
          .map((/** @type {any} */ x) => `<li><div class="t"><span>${esc(x.title)}</span><b class="num">${x.pct}%</b></div>
            <span class="bar ${x.pct < 50 ? 'low' : x.pct < 75 ? 'mid' : ''}"><i style="width:${x.pct}%"></i></span>
            <div class="m">${x.students} student${x.students === 1 ? '' : 's'} · ${x.answers} answers${x.chapter ? ` · ${esc(x.chapter)}` : ''}</div></li>`)
          .join('')}</ul>`
      : '<div class="empty">Topics show up here once students have answered a few questions.</div>';
  }

  /** The homework page for this class, optionally opening one homework to edit. */
  const markUrl = (/** @type {string} */ id) => `/marking/?homework=${encodeURIComponent(id)}${opts.demo ? '&demo=teacher' : ''}`;
  function hwUrl(/** @type {string} */ edit = '') {
    const q = new URLSearchParams({ class: state.classId ?? '' });
    if (edit) q.set('edit', edit);
    if (opts.demo) q.set('demo', 'teacher');
    return `/homework/?${q}`;
  }

  function renderHomework() {
    const hw = state.data?.homework ?? [];
    $('td-hw-n').textContent = hw.length ? `${hw.length} set ·` : '';
    /** @type {HTMLAnchorElement} */ ($('td-hw-set')).href = hwUrl();
    const now = Date.now();
    $('td-hw').innerHTML = hw.length
      ? `<div class="hw">${hw
          .slice(0, 4)
          .map((/** @type {any} */ h) => {
            const share = h.students ? Math.round((100 * h.handedIn) / h.students) : 0;
            const past = h.dueAt != null && h.dueAt < now;
            return `<div class="hwrow"><div><a class="t" href="${hwUrl(h.id)}">${esc(h.title)}</a>
              <div class="m"><span>${h.dueAt ? `${past ? 'Was due' : 'Due'} ${esc(dueFmt.format(new Date(h.dueAt)))}` : 'No due date'}</span><span>${h.questions} question${h.questions === 1 ? '' : 's'}</span>${h.avgPct != null ? `<span>Average ${h.avgPct}%</span>` : ''}</div></div>
              <div class="hwn"><b class="num">${h.handedIn}</b><small>/${h.students}</small><span>handed in</span></div>
              ${h.handedIn ? `<a class="tg ${h.toMark ? 'warn' : 'line'}" href="${markUrl(h.id)}">${h.toMark ? `${h.toMark} to mark` : 'Marks'}</a>` : h.late ? `<span class="tg line">${h.late} late</span>` : ''}
              <span class="bar"><i style="width:${share}%"></i></span></div>`;
          })
          .join('')}</div>`
      : '<div class="empty">No homework set for this class yet.</div>';
  }

  function renderRecent() {
    const r = state.data?.recent ?? [];
    $('td-recent').innerHTML = r.length
      ? r
          .slice(0, 8)
          .map((/** @type {any} */ a) => {
            const p = Math.round((100 * a.got) / a.of);
            return `<div class="res"><div><div class="t">${esc(a.student)}</div><div class="m">${esc(a.ref)}${a.topic ? ` · ${esc(a.topic)}` : ''} · ${esc(ago(a.at))}${a.solutionViewed ? ' · looked at solution' : ''}</div></div>
              <span class="score ${p >= 75 ? 'good' : p >= 50 ? 'part' : 'bad'}">${a.got}/${a.of}</span></div>`;
          })
          .join('')
      : '<div class="empty">Nothing answered yet.</div>';
  }

  function renderAll() {
    renderHero();
    renderTiles();
    renderStudents();
    renderActivity();
    renderTopics();
    renderHomework();
    renderRecent();
  }

  async function select(/** @type {string} */ id) {
    state.classId = id;
    try { localStorage.setItem('vp_teacher_class', id); } catch { /* private mode */ }
    state.data = null;
    renderHero();
    renderTiles();
    try {
      state.data = await load(id);
    } catch {
      $('td-rows').innerHTML = '<tr><td colspan="7"><div class="banner banner-error">This class could not load. Refresh to try again.</div></td></tr>';
      return;
    }
    renderAll();
    const cls = classes.find((c) => c.id === id);
    mountTests({ card: $('td-tests'), dialog: /** @type {HTMLDialogElement} */ ($('td-tt')), load: () => opts.loadTests(id), open: (t) => opts.loadTest(id, t) }).then((v) => state.classId === id && (testView = v));
    if (cls) mountClassNotices($('td-notices'), cls, !!opts.demo);
  }

  root.querySelectorAll('.td-filters button').forEach((b) =>
    b.addEventListener('click', () => {
      state.filter = /** @type {HTMLElement} */ (b).dataset.f ?? 'all';
      renderStudents();
    }),
  );
  $('td-sort').addEventListener('change', (e) => {
    state.sort = /** @type {HTMLSelectElement} */ (e.target).value;
    renderStudents();
  });
  $('td-q').addEventListener('input', (e) => {
    state.q = /** @type {HTMLInputElement} */ (e.target).value;
    renderStudents();
  });

  // Clicking a student opens their stats.
  let openSeq = 0;
  async function openStudent(/** @type {string} */ id) {
    if (!opts.loadStudent) return;
    const dlg = /** @type {HTMLDialogElement} */ ($('td-sd'));
    const body = $('td-sd-body');
    const row = state.data?.students.find((/** @type {any} */ x) => x.id === id);
    const seq = ++openSeq;
    body.innerHTML = `<header class="sd-head"><span class="av">${esc(initials(row?.name ?? ''))}</span><div class="who"><span class="eyebrow">Loading</span><h2 id="sd-h">${esc(row?.name ?? 'Student')}</h2></div><button type="button" class="sd-x" id="sd-close" aria-label="Close">×</button></header><div class="skel" style="min-height:420px;margin-top:14px"></div>`;
    body.querySelector('#sd-close')?.addEventListener('click', () => dlg.close());
    if (!dlg.open) dlg.showModal();
    try {
      const d = await opts.loadStudent(state.classId, id);
      if (seq !== openSeq) return;
      body.innerHTML = renderStudentStats(d, { flag: row?.flag ? FLAG[row.flag] : null });
      wireStudentStats(body);
      opts.loadTests(state.classId, id).then((ts) => {
        const el = body.querySelector('#sd-tests');
        if (seq !== openSeq || !el) return;
        el.innerHTML = ts.length ? testRows(ts, false) : '<div class="empty">None yet.</div>';
        el.querySelectorAll('[data-test]').forEach((b) => b.addEventListener('click', () => testView?.one(/** @type {string} */ (/** @type {HTMLElement} */ (b).dataset.test), null)));
      }).catch(() => {});
    } catch {
      if (seq !== openSeq) return;
      body.insertAdjacentHTML('beforeend', '<div class="banner banner-error">Their stats could not load. Try again.</div>');
      body.querySelector('.skel')?.remove();
    }
    body.querySelector('#sd-close')?.addEventListener('click', () => dlg.close());
  }
  $('td-rows').addEventListener('click', (e) => {
    const t = /** @type {HTMLElement} */ (e.target);
    if (t.closest('a, input, select')) return;
    const tr = /** @type {HTMLElement | null} */ (t.closest('[data-sid]'));
    if (tr?.dataset.sid) openStudent(tr.dataset.sid);
  });
  $('td-sd').addEventListener('click', (e) => {
    // Click on the backdrop closes.
    if (e.target === e.currentTarget) /** @type {HTMLDialogElement} */ ($('td-sd')).close();
  });

  if (state.classId) select(state.classId);
  else {
    renderHero();
    $('td-tiles').innerHTML = '';
    $('td-rows').innerHTML = '<tr><td colspan="7"><div class="empty">Create your first class under <b>Manage classes</b> to see your students here.</div></td></tr>';
  }
  return { reload: () => state.classId && select(state.classId) };
}
