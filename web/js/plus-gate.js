// What a page shows in place of something that needs vprepcaa Plus. The server decides who has
// it (worker/src/lib/billing.js) and refuses the rest; this only saves a wasted click.
const DEMO = new URLSearchParams(location.search).get('demo') === 'student';
export const plusUrl = () => `/plus/${DEMO ? '?demo=student' : ''}`;

/** Is the paywall on, and is this student without Plus? @param {any} me */
export const needsPlus = (me) => !!me?.plus?.on && !me.plus.has;

/** @param {string} text plain words, already safe to show */
export const plusCard = (text) => `<div class="plus-lock"><p>${text}</p><a class="btn btn-small" href="${plusUrl()}">See Plus</a></div>`;

/** For the preview panel on the demo pages. */
export const PLUS_DEMO_LINKS = [
  { label: 'Paywall: without Plus', href: '/student/?demo=student&plan=free' },
  { label: 'Paywall: the Plus page', href: '/plus/?demo=student&plan=free' },
  { label: 'Paywall: with Plus', href: '/plus/?demo=student&plan=plus' },
  { label: 'Paywall off', href: '/student/?demo=student&plan=off' },
];
