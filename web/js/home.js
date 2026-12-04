import { initHeader } from './header.js';
import { signInWithGoogle, lookupClass, joinWithGoogle, normaliseCode } from './api/client.js';

// The home page is also the sign-in page: /signin forwards here with its query string.
const $ = (/** @type {string} */ id) => /** @type {any} */ (document.getElementById(id));
const params = new URLSearchParams(location.search);
const message = /** @type {HTMLElement} */ ($('message'));

/** Where to go after signing in: ?next= (same-site paths only), else the dashboard. */
function nextUrl() {
  const next = params.get('next') ?? '';
  return next.startsWith('/') && !next.startsWith('//') ? next : '/student/';
}

/** @type {boolean} */
let signingIn = false;
async function startSignIn(/** @type {string} */ callbackURL) {
  if (signingIn) return;
  signingIn = true;
  message.textContent = '';
  try {
    await signInWithGoogle({ callbackURL, errorCallbackURL: '/' });
  } catch {
    message.textContent = 'Could not start sign-in. Please try again.';
    signingIn = false;
  }
}

// Errors come back from Better Auth as ?error=...
const error = params.get('error')?.toLowerCase() ?? '';
if (error) {
  message.textContent = error.includes('suspended')
      ? 'This account has been suspended. Please talk to your teacher.'
      : 'Sign-in did not complete. Please try again.';
}

const meReady = initHeader().then((me) => {
  if (me) {
    // Arriving signed in with a code or a page to return to: carry on there.
    const code = params.get('code');
    if (code) { location.replace(`/student/?code=${encodeURIComponent(normaliseCode(code))}`); return me; }
    if (params.get('next')) { location.replace(nextUrl()); return me; }
    const cta = /** @type {HTMLAnchorElement} */ ($('main-cta'));
    cta.querySelector('.g')?.remove();
    const label = $('main-cta-label');
    if (label) label.textContent = 'Go to my dashboard';
    $('privacy-note')?.remove();
    return me;
  }
  // Signed out: every link into the site starts Google sign-in and lands on that page.
  document.querySelectorAll('a[data-href]').forEach((a) => {
    a.addEventListener('click', (e) => {
      e.preventDefault();
      const href = /** @type {string} */ (a.getAttribute('data-href'));
      startSignIn(a.id === 'main-cta' ? nextUrl() : href);
    });
  });
  document.querySelectorAll('#account-nav a').forEach((a) => {
    a.addEventListener('click', (e) => { e.preventDefault(); startSignIn(nextUrl()); });
  });
  return me;
});

/* ---------- Class code ---------- */
const form = /** @type {HTMLFormElement} */ ($('join-form'));
const input = /** @type {HTMLInputElement} */ ($('join-code'));
const joinMessage = /** @type {HTMLElement} */ ($('join-message'));
const found = /** @type {HTMLElement} */ ($('class-found'));
const joinGoogle = /** @type {HTMLButtonElement} */ ($('join-google'));
/** @type {string | null} the code that was checked and found */
let checkedCode = null;

async function check() {
  const code = normaliseCode(input.value);
  found.hidden = true;
  checkedCode = null;
  joinMessage.textContent = '';
  if (code.length !== 6) {
    joinMessage.textContent = 'Class codes are 6 letters and numbers.';
    input.focus();
    return;
  }
  // Signed in: the dashboard joins the class directly.
  const me = await meReady;
  if (me) { location.href = `/student/?code=${encodeURIComponent(code)}`; return; }
  joinMessage.textContent = 'Checking…';
  const cls = await lookupClass(code).catch(() => null);
  if (!cls) {
    joinMessage.textContent = "That code doesn't match a class. Check it with your teacher.";
    return;
  }
  joinMessage.textContent = '';
  checkedCode = code;
  $('class-name').textContent = cls.name;
  $('class-detail').textContent = ` (${cls.subjectName}, ${cls.academicYear}${cls.schoolName ? `, ${cls.schoolName}` : ''})`;
  found.hidden = false;
  joinGoogle.focus();
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  check();
});
input.addEventListener('input', () => {
  if (checkedCode && normaliseCode(input.value) !== checkedCode) found.hidden = true;
});

joinGoogle.addEventListener('click', async () => {
  if (!checkedCode) return;
  joinGoogle.disabled = true;
  try {
    const result = await joinWithGoogle(checkedCode);
    if (result === 'invalid_code') {
      joinMessage.textContent = "That code doesn't match a class any more. Check it with your teacher.";
      found.hidden = true;
      joinGoogle.disabled = false;
    } else if (result === 'unavailable') {
      joinMessage.textContent = 'Sign-in is not available here right now. Please try again later.';
      joinGoogle.disabled = false;
    }
  } catch {
    joinMessage.textContent = 'Could not start sign-in. Please try again.';
    joinGoogle.disabled = false;
  }
});

// Arriving from a shared class link: /?code=K7Q3MZ (or the old /signin?code=K7Q3MZ)
const preset = params.get('code');
if (preset) {
  input.value = normaliseCode(preset);
  meReady.then((me) => { if (!me) check(); });
}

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
