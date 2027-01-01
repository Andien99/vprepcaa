// Top-right account control on every page: "Sign in" when signed out,
// "My dashboard" when signed in. Pages include <nav id="account-nav"> in the header.
import { getMe, welcomeUrl, signOut } from './api/client.js';
import { syncPrefs } from './prefs.js';

const nav = document.getElementById('account-nav');

/** @param {import('./api/client.js').Me | null} me */
export function renderAccountNav(me) {
  if (!nav) return;
  if (!me) {
    // Sign-in lives on the home page.
    nav.innerHTML = '<a class="btn btn-header" href="/">Sign in</a>';
    return;
  }
  const demo = me.id.startsWith('demo-') ? `?demo=${me.role === 'student' ? 'student' : 'teacher'}` : '';
  if (!demo) syncPrefs(me);
  const words = (me.name || me.email || '?').trim().split(/\s+/);
  // "Ms Rivera" stays whole; "Lena Nguyen" becomes "Lena".
  const first = /^(mr|mrs|ms|miss|mx|dr|prof)\.?$/i.test(words[0]) && words[1] ? `${words[0]} ${words[1]}` : words[0];
  const onDashboard = location.pathname.startsWith('/student');
  nav.replaceChildren();
  const name = document.createElement('span');
  name.className = 'nav-name';
  name.textContent = `Hi, ${first}`;
  const avatar = document.createElement('button');
  avatar.type = 'button';
  avatar.className = 'avatar';
  avatar.id = 'account-btn';
  avatar.setAttribute('aria-label', 'Your account: settings, profile, sign out');
  avatar.setAttribute('popovertarget', 'account-menu');
  if (me.image) {
    const img = document.createElement('img');
    img.src = me.image;
    img.alt = '';
    img.referrerPolicy = 'no-referrer';
    img.addEventListener('error', () => img.replaceWith(first.charAt(0).toUpperCase()));
    avatar.append(img);
  } else avatar.textContent = first.charAt(0).toUpperCase();
  nav.append(name, avatar);
  accountMenu(avatar, me, demo);
  if (me.role === 'student' && !location.pathname.startsWith('/exams')) {
    const x = document.createElement('a');
    x.className = 'btn btn-header btn-secondary';
    x.href = `/exams/${demo}`;
    x.textContent = 'Exams';
    nav.prepend(x);
  }
  if (me.role === 'student' && !location.pathname.startsWith('/reference')) {
    const r = document.createElement('a');
    r.className = 'btn btn-header btn-secondary';
    r.href = '/reference/';
    r.textContent = 'Bound reference';
    nav.prepend(r);
  }
  if (!location.pathname.startsWith('/bank')) {
    const b = document.createElement('a');
    b.className = 'btn btn-header btn-secondary';
    b.href = '/bank/';
    b.textContent = 'Question bank';
    nav.prepend(b);
  }
  if (!onDashboard) {
    const a = document.createElement('a');
    a.className = 'btn btn-header';
    a.href = `/student/${demo}`;
    a.textContent = 'My dashboard';
    nav.append(a);
  }
}

/** What opens from the avatar. A popover, so it sits above everything on the page. */
function accountMenu(/** @type {HTMLButtonElement} */ button, /** @type {any} */ me, /** @type {string} */ demo) {
  document.getElementById('account-menu')?.remove();
  const m = document.createElement('div');
  m.id = 'account-menu';
  m.className = 'account-menu';
  m.setAttribute('popover', 'auto');
  const who = document.createElement('p');
  const b = document.createElement('b');
  b.textContent = me.name || me.email;
  const small = document.createElement('small');
  small.textContent = me.email;
  who.append(b, small);
  m.append(who);
  const link = (/** @type {string} */ text, /** @type {string} */ href) => {
    const a = document.createElement('a');
    a.href = href;
    a.textContent = text;
    m.append(a);
  };
  link('Settings', `/settings/${demo}`);
  if (me.plus?.on && me.role === 'student') link('vprepcaa Plus', `/plus/${demo}`);
  if (!demo) link('Edit profile', `/welcome/?next=${encodeURIComponent(location.pathname + location.search)}`);
  link('Privacy', '/privacy');
  const out = document.createElement('button');
  out.type = 'button';
  out.textContent = demo ? 'Close preview' : 'Sign out';
  out.addEventListener('click', async () => {
    if (!demo) await signOut().catch(() => {});
    location.replace('/');
  });
  m.append(out);
  m.addEventListener('beforetoggle', () => {
    const r = button.getBoundingClientRect();
    m.style.top = `${r.bottom + 8}px`;
    m.style.right = `${Math.max(8, innerWidth - r.right)}px`;
  });
  document.body.append(m);
}

/** Fills the header and returns the signed-in user (or null). */
export async function initHeader() {
  try {
    const me = await getMe();
    // A new account fills in its profile before using any page (the home page and
    // the profile page itself excepted).
    if (me && !me.onboarded && !['/', '/welcome/', '/signin', '/signin.html', '/privacy', '/privacy.html'].includes(location.pathname)) {
      location.replace(welcomeUrl());
      // Never settles, so the page doesn't carry on (or send us to /signin) meanwhile.
      return new Promise(() => {});
    }
    renderAccountNav(me);
    return me;
  } catch {
    renderAccountNav(null);
    return null;
  }
}
