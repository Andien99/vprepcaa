// Teacher dashboard: one student's stats, opened by clicking a student in the table.
// Renders GET /api/v1/classes/:id/students/:studentId (or demo data) into a dialog:
// headline numbers, right/partly/wrong, topics against the class, a 10-week practice
// calendar, chapters covered, the questions they got wrong, and their homework.

const TZ = 'Australia/Melbourne';
const esc = (/** @type {unknown} */ s) => String(s ?? '').replace(/[&<>"']/g, (c) => /** @type {Record<string, string>} */ ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const initials = (/** @type {string} */ name) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
const dayFmt = new Intl.DateTimeFormat('en-AU', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' });
const shortFmt = new Intl.DateTimeFormat('en-AU', { timeZone: TZ, day: 'numeric', month: 'short' });
const dueFmt = new Intl.DateTimeFormat('en-AU', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' });
const dateOf = (/** @type {string} */ ymd) => new Date(`${ymd}T12:00:00+10:00`);
const plural = (/** @type {number} */ n, /** @type {string} */ w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const band = (/** @type {number | null} */ p) => (p == null ? 'none' : p >= 75 ? 'good' : p >= 50 ? 'part' : 'bad');

function ago(/** @type {number | null} */ ms, now = Date.now()) {
  if (!ms) return 'never';
  const m = Math.round((now - ms) / 60000);
  if (m < 2) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? 'yesterday' : `${d} days ago`;
}

/** A progress ring: value 0–100. */
function ring(/** @type {number | null} */ value, /** @type {string} */ cls) {
  const r = 22, c = 2 * Math.PI * r, v = Math.max(0, Math.min(100, value ?? 0));
  return `<svg class="sd-ring ${cls}" viewBox="0 0 52 52" aria-hidden="true"><circle class="trk" cx="26" cy="26" r="${r}"/>${v ? `<circle class="val" cx="26" cy="26" r="${r}" stroke-dasharray="${(c * v) / 100} ${c}" transform="rotate(-90 26 26)"/>` : ''}</svg>`;
}

/** Donut of right / partly / wrong, with 2px gaps between segments. */
function donut(/** @type {{ right: number, partly: number, wrong: number }} */ res) {
  const total = res.right + res.partly + res.wrong;
  const r = 52, c = 2 * Math.PI * r, gap = total > 1 ? 3 : 0;
  let off = 0;
  const segs = /** @type {const} */ ([['right', 'Got right'], ['partly', 'Partly right'], ['wrong', 'Got wrong']])
    .filter(([k]) => res[k] > 0)
    .map(([k, label]) => {
      const len = (c * res[k]) / total;
      const s = `<circle class="seg ${k}" cx="64" cy="64" r="${r}" stroke-dasharray="${Math.max(0.5, len - gap)} ${c}" stroke-dashoffset="${-off}" transform="rotate(-90 64 64)"><title>${label}: ${res[k]} of ${total} questions (${Math.round((100 * res[k]) / total)}%)</title></circle>`;
      off += len;
      return s;
    })
    .join('');
  return `<svg class="sd-donut" viewBox="0 0 128 128" role="img" aria-label="${res.right} right, ${res.partly} partly right, ${res.wrong} wrong">
    <circle class="trk" cx="64" cy="64" r="${r}"/>${segs}
    <text x="64" y="62" class="big">${total ? Math.round((100 * res.right) / total) : 0}%</text><text x="64" y="80" class="sm">right</text></svg>`;
}

/** @param {any} d stats @param {{ flag?: { label: string, cls: string } | null }} [extra] */
export function renderStudentStats(d, extra = {}) {
  const s = d.summary;
  const st = d.student;
  const res = s.results;
  const wrongQs = d.questions.filter((/** @type {any} */ q) => q.result === 'wrong');
  const partlyQs = d.questions.filter((/** @type {any} */ q) => q.result === 'partly');
  const struggling = d.topics.filter((/** @type {any} */ t) => t.pct != null && t.pct < 50 && t.answers >= 2);
  const strongest = [...d.topics].filter((/** @type {any} */ t) => t.answers >= 2).sort((/** @type {any} */ a, /** @type {any} */ b) => (b.pct ?? 0) - (a.pct ?? 0))[0];

  // One-line read of the student, for the header.
  const notes = [];
  if (struggling.length) notes.push(`finding <b>${esc(struggling[0].title)}</b> hard (${struggling[0].pct}%)`);
  if (strongest && strongest.pct >= 70) notes.push(`strong on <b>${esc(strongest.title)}</b>`);
  if (s.solutionViews >= 3 && s.answers && s.solutionViews / s.answers > 0.25) notes.push('often checks the solution');
  const read = notes.length ? `${esc(st.name.split(' ')[0])} is ${notes.join(', ')}.` : '';

  const maxDay = Math.max(1, ...d.calendar.map((/** @type {any} */ c) => c.answers));
  const lvl = (/** @type {number} */ n) => (n === 0 ? 0 : n <= maxDay * 0.25 ? 1 : n <= maxDay * 0.5 ? 2 : n <= maxDay * 0.75 ? 3 : 4);
  const weeks = Array.from({ length: Math.ceil(d.calendar.length / 7) }, (_, w) => d.calendar.slice(w * 7, w * 7 + 7));
  const sources = Object.entries(s.bySource ?? {}).sort((a, b) => b[1] - a[1]);
  const srcMax = Math.max(1, ...sources.map(([, n]) => n));

  const qRow = (/** @type {any} */ q) => `<li class="sd-q ${q.result}">
      <span class="pill ${q.result}" title="Latest attempt">${q.got}/${q.of}</span>
      <span class="t"><b>${esc(q.ref)}</b><span>${esc(q.topic ?? 'No topic')}</span></span>
      <span class="m">${q.attempts > 1 ? `<span>${q.attempts} tries${q.best > q.got ? ` · best ${q.best}/${q.of}` : ''}</span>` : '<span>1 try</span>'}<span>${esc(shortFmt.format(new Date(q.lastAt)))}</span>
        ${q.solutionViewed ? '<span class="tg line" title="Looked at the solution">Solution seen</span>' : ''}${q.onFixList ? '<span class="tg bad">On fix list</span>' : ''}${q.statePct != null ? `<span class="faint" title="State: share with full marks">State ${q.statePct}%</span>` : ''}</span>
    </li>`;

  const HW = /** @type {Record<string, [string, string]>} */ ({ marked: ['Marked', 'good'], to_mark: ['To mark', 'warn'], started: ['Started', 'line'], not_started: ['Not started', 'line'], missing: ['Not handed in', 'bad'] });

  return `
    <header class="sd-head">
      <span class="av">${st.image ? `<img src="${esc(st.image)}" alt="" referrerpolicy="no-referrer">` : esc(initials(st.name))}</span>
      <div class="who">
        <span class="eyebrow">${esc(d.class.name)}${st.yearLevel ? ` · Year ${st.yearLevel}` : ''}</span>
        <h2 id="sd-h">${esc(st.name)} ${extra.flag ? `<span class="tg ${extra.flag.cls}">${extra.flag.label}</span>` : ''}</h2>
        <p>${esc(st.email)} · ${s.lastActiveAt ? `Last practised ${esc(ago(s.lastActiveAt))}` : 'Has not practised yet'}</p>
      </div>
      <button type="button" class="sd-x" id="sd-close" aria-label="Close">×</button>
    </header>
    ${read ? `<p class="sd-read">${read}</p>` : ''}

    <div class="sd-kpis">
      <div class="sd-kpi">${ring(s.coveragePct, 'blue')}<div><b>${s.tried}</b><span>questions tried</span><small>${s.coveragePct}% of the bank · ${plural(s.answers, 'answer')}</small></div></div>
      <div class="sd-kpi">${ring(s.marksPct, band(s.marksPct))}<div><b>${s.marksPct == null ? '–' : `${s.marksPct}%`}</b><span>marks overall</span><small>every answer so far</small></div></div>
      <div class="sd-kpi"><span class="ic bad" aria-hidden="true">✕</span><div><b>${res.wrong + res.partly}</b><span>not right yet</span><small>${res.wrong} wrong · ${res.partly} partly · ${s.fixCount} on fix list</small></div></div>
      <div class="sd-kpi"><span class="ic flame" aria-hidden="true">🔥</span><div><b>${s.streak}</b><span>day streak</span><small>best ${s.bestStreak} · ${plural(s.daysActive, 'day')} practised</small></div></div>
    </div>

    <div class="sd-grid">
    <div class="sd-col">
      <section class="sd-card sd-results" aria-labelledby="sd-r-h">
        <h3 id="sd-r-h">Questions attempted</h3>
        <p class="sub">Latest attempt at each question</p>
        ${s.tried ? `<div class="sd-res">${donut(res)}
          <ul class="sd-legend">
            <li><i class="right"></i><span>Got right</span><b>${res.right}</b></li>
            <li><i class="partly"></i><span>Partly right</span><b>${res.partly}</b></li>
            <li><i class="wrong"></i><span>Got wrong</span><b>${res.wrong}</b></li>
          </ul></div>` : '<div class="empty">No questions tried yet.</div>'}
        ${sources.length ? `<h4>Where the answers came from</h4><ul class="sd-src">${sources.map(([k, n]) => `<li><span>${esc(k)}</span><span class="bar"><i style="width:${(100 * n) / srcMax}%"></i></span><b class="num">${n}</b></li>`).join('')}</ul>` : ''}
        ${s.medianSeconds ? `<p class="sub">Typical time on a question: <b>${Math.max(1, Math.round(s.medianSeconds / 60))} min</b> · Solutions looked at ${s.solutionViews} time${s.solutionViews === 1 ? '' : 's'}</p>` : ''}
      </section>
      <section class="sd-card sd-cal" aria-labelledby="sd-c-h">
        <h3 id="sd-c-h">Practice, last 10 weeks</h3>
        <p class="sub">Answers each day</p>
        <div class="sd-heat" role="img" aria-label="Answers each day for the last 10 weeks">
          <div class="dl"><span>Mon</span><span></span><span>Wed</span><span></span><span>Fri</span><span></span><span>Sun</span></div>
          ${weeks.map((w, wi) => `<div class="wk">${w.map((/** @type {any} */ c) => `<i class="l${lvl(c.answers)}${c.date === d.today ? ' today' : ''}" title="${esc(dayFmt.format(dateOf(c.date)))}: ${plural(c.answers, 'answer')}"></i>`).join('')}<span class="wl">${wi % 2 === 0 ? esc(shortFmt.format(dateOf(w[0].date))) : ''}</span></div>`).join('')}
        </div>
        <div class="sd-heatkey"><span>Less</span><i class="l0"></i><i class="l1"></i><i class="l2"></i><i class="l3"></i><i class="l4"></i><span>More</span></div>
        <h4>Marks each week</h4>
        <div class="sd-weeks">${d.weeks
          .map((/** @type {any} */ w) => `<div class="w" title="Week of ${esc(shortFmt.format(dateOf(w.start)))}: ${w.pct == null ? 'no answers' : `${w.pct}% over ${plural(w.answers, 'answer')}`}"><span class="col"><i class="${band(w.pct)}" style="height:${w.pct ?? 0}%"></i></span><b class="num">${w.pct == null ? '–' : w.pct}</b></div>`)
          .join('')}</div>
      </section>
      <section class="sd-card sd-ch" aria-labelledby="sd-ch-h">
        <h3 id="sd-ch-h">Areas of study covered</h3>
        <p class="sub">Share of each area's questions they have tried</p>
        <ul>${d.chapters
          .map((/** @type {any} */ c) => {
            const p = c.total ? Math.min(100, Math.round((100 * c.tried) / c.total)) : 0;
            return `<li><div class="t"><span>${esc(c.title)}</span><b class="num">${c.tried}<small>/${c.total}</small></b></div><span class="bar"><i style="width:${p}%"></i></span></li>`;
          })
          .join('')}</ul>
      </section>
      <section class="sd-card" aria-labelledby="sd-pt-h">
        <h3 id="sd-pt-h">Extra practice</h3>
        <p class="sub">Non-stop practice and exams they chose to do</p>
        <div id="sd-tests" class="td-recent tt-list"></div>
      </section>
      <section class="sd-card sd-hw" aria-labelledby="sd-hw-h">
        <h3 id="sd-hw-h">Homework</h3>
        ${d.homework.length ? `<ul>${d.homework
          .map((/** @type {any} */ h) => {
            const [l, c] = HW[h.state] ?? ['', 'line'];
            return `<li><div><b>${esc(h.title)}</b><span>${h.dueAt ? `Due ${esc(dueFmt.format(new Date(h.dueAt)))}` : 'No due date'} · ${plural(h.questions, 'question')}</span></div>
              <span class="r">${h.pct != null ? `<span class="pill ${band(h.pct) === 'good' ? 'right' : band(h.pct) === 'part' ? 'partly' : 'wrong'}">${h.pct}%</span>` : ''}${h.late ? '<span class="tg line">Late</span>' : ''}<span class="tg ${c}">${l}</span></span></li>`;
          })
          .join('')}</ul>` : '<div class="empty">No homework set for this class yet.</div>'}
      </section>
    </div>
    <div class="sd-col">
      <section class="sd-card sd-topics" aria-labelledby="sd-t-h">
        <h3 id="sd-t-h">Topics</h3>
        <p class="sub">Their marks by topic, weakest first. <span class="key"><i></i> class average</span></p>
        ${d.topics.length ? `<ul>${d.topics
          .map((/** @type {any} */ t) => {
            const weak = t.pct != null && t.pct < 50 && t.answers >= 2;
            const diff = t.pct != null && t.classPct != null ? t.pct - t.classPct : null;
            return `<li class="${weak ? 'weak' : ''}" title="${esc(t.title)}: ${t.pct ?? '–'}% over ${plural(t.answers, 'answer')}${t.classPct != null ? `, class ${t.classPct}%` : ''}">
              <div class="t"><span class="nm">${esc(t.title)}</span>${weak ? '<span class="tg bad">Struggling</span>' : ''}<b class="num">${t.pct ?? '–'}%</b></div>
              <div class="track"><i class="v ${band(t.pct)}" style="width:${t.pct ?? 0}%"></i>${t.classPct != null ? `<span class="cl" style="left:${t.classPct}%"></span>` : ''}</div>
              <div class="m">${plural(t.questions, 'question')} · ${plural(t.answers, 'answer')}${t.notRight ? ` · <span class="bad">${t.notRight} not right yet</span>` : ''}${diff != null ? ` · ${diff >= 0 ? `${diff} above` : `${-diff} below`} the class` : ''}</div>
            </li>`;
          })
          .join('')}</ul>` : '<div class="empty">Topics show up once they have answered a few questions.</div>'}
      </section>
      <section class="sd-card sd-qs" aria-labelledby="sd-q-h">
        <div class="hrow"><h3 id="sd-q-h">Questions</h3>
          <div class="td-filters" role="tablist" aria-label="Show questions">
            <button type="button" role="tab" data-q="wrong" aria-selected="true">Got wrong<span class="n">${wrongQs.length}</span></button>
            <button type="button" role="tab" data-q="partly" aria-selected="false">Partly right<span class="n">${partlyQs.length}</span></button>
            <button type="button" role="tab" data-q="all" aria-selected="false">All attempted<span class="n">${d.questions.length}</span></button>
          </div></div>
        ${['wrong', 'partly', 'all']
          .map((k) => {
            const qs = k === 'all' ? d.questions : k === 'wrong' ? wrongQs : partlyQs;
            return `<ul class="sd-qlist" data-list="${k}" ${k === 'wrong' ? '' : 'hidden'}>${qs.length ? qs.slice(0, 150).map(qRow).join('') : `<li class="empty">${k === 'wrong' ? 'Nothing wrong at the moment.' : k === 'partly' ? 'No part marks at the moment.' : 'No questions tried yet.'}</li>`}</ul>`;
          })
          .join('')}
      </section>
    </div>
    </div>`;
}

/** Wires the question tabs inside a rendered panel. */
export function wireStudentStats(/** @type {HTMLElement} */ root) {
  root.querySelectorAll('.sd-qs [data-q]').forEach((b) =>
    b.addEventListener('click', () => {
      const k = /** @type {HTMLElement} */ (b).dataset.q;
      root.querySelectorAll('.sd-qs [data-q]').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
      root.querySelectorAll('.sd-qlist').forEach((l) => (/** @type {HTMLElement} */ (l).hidden = /** @type {HTMLElement} */ (l).dataset.list !== k));
    }),
  );
}
