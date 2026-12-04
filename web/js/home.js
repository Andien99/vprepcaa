import { initHeader } from './header.js';
import { normaliseCode } from './api/client.js';

const meReady = initHeader().then((me) => {
  if (me) {
    // Signed in: links go straight to the pages, and the main button opens the dashboard.
    document.querySelectorAll('a[data-href]').forEach((a) => {
      a.setAttribute('href', /** @type {string} */ (a.getAttribute('data-href')));
    });
    const cta = /** @type {HTMLAnchorElement} */ (document.getElementById('main-cta'));
    cta.href = '/student/';
    cta.querySelector('.g')?.remove();
    const label = document.getElementById('main-cta-label');
    if (label) label.textContent = 'Go to my dashboard';
  }
  return me;
});

/* ---------- Class code ---------- */
const form = /** @type {HTMLFormElement} */ (document.getElementById('join-form'));
const input = /** @type {HTMLInputElement} */ (document.getElementById('join-code'));
const message = /** @type {HTMLElement} */ (document.getElementById('join-message'));

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const code = normaliseCode(input.value);
  if (code.length !== 6) {
    message.textContent = 'Class codes are 6 letters and numbers.';
    input.focus();
    return;
  }
  // Signed out: the sign-in page checks the code, shows the class, then continues with Google.
  // Signed in: the dashboard joins the class directly.
  meReady.then((me) => {
    location.href = me ? `/student/?code=${encodeURIComponent(code)}` : `/signin?code=${encodeURIComponent(code)}`;
  });
});

const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- Typewriter in the ask box ---------- */
/** @type {[string, boolean?][][]} */
const queries = [
  [['Show me 2023 Exam 1 questions on '], ['recursion', true]],
  [['Give me practice questions on '], ['matrices', true]],
  [['Which '], ['Methods', true], [' questions did the state find hardest?']],
  [['How am I tracking on '], ['networks', true], ['?']],
  [['Bring back the questions I got '], ['wrong', true]],
];
const typed = /** @type {HTMLElement} */ (document.getElementById('typed'));
const esc = (/** @type {string} */ s) => s.replace(/[&<>"]/g, (c) => /** @type {Record<string, string>} */ ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const len = (/** @type {[string, boolean?][]} */ q) => q.reduce((n, [t]) => n + t.length, 0);

/** @param {[string, boolean?][]} q @param {number} n */
function render(q, n) {
  let out = '';
  let left = n;
  for (const [t, hl] of q) {
    if (left <= 0) break;
    const part = esc(t.slice(0, left));
    out += hl ? `<span class="hl">${part}</span>` : part;
    left -= t.length;
  }
  typed.innerHTML = `${out}<span class="caret"></span>`;
}

const wait = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));
async function loop() {
  let qi = 0;
  await wait(reduce ? 0 : 2300); // start once the box has landed
  for (;;) {
    const q = queries[qi % queries.length];
    const L = len(q);
    if (reduce) {
      render(q, L);
      await wait(3200);
      qi++;
      continue;
    }
    for (let n = 0; n <= L; n++) { render(q, n); await wait(38 + Math.random() * 45); }
    await wait(1900);
    for (let n = L; n >= 0; n--) { render(q, n); await wait(14); }
    await wait(350);
    qi++;
  }
}
render(queries[0], 0);
loop();

/* ---------- Parallax on the floating cards ---------- */
if (!reduce && matchMedia('(pointer: fine)').matches) {
  const flies = /** @type {HTMLElement[]} */ (Array.from(document.querySelectorAll('.fly')));
  let raf = 0;
  addEventListener('pointermove', (e) => {
    const mx = e.clientX / innerWidth - 0.5;
    const my = e.clientY / innerHeight - 0.5;
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => flies.forEach((f) => {
      const d = Number(f.dataset.depth);
      f.style.transform = `translate(${-mx * d}px, ${-my * d}px)`;
    }));
  });
}
