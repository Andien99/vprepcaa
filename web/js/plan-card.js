// The dashboard's hooks into the daily-question set-up (/welcome/daily/): a "Set up" prompt
// until the student has saved a plan, a one-line summary with "Change" after, and the rest-day
// message. Kept apart from student.js so the dashboard layout can change around it.
import { DEMO_STUDENT } from './demo-student.js';

const DAY_L = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const href = () => (DEMO_STUDENT ? '/welcome/daily/?demo=student' : '/welcome/daily/');

/** One line under today's questions: set up, or what the plan is with a Change link. @param {any} d */
export function planLine(d) {
  const p = d?.plan;
  if (!p) return '';
  if (!p.saved)
    return `<a class="plan-setup" href="${href()}"><b>Set up your daily questions</b><span>Pick how many, which days, and the Units and AOS to focus on.</span></a>`;
  const days = p.days.join() === '0,1,2,3,4,5,6' ? 'every day' : p.days.join() === '1,2,3,4,5' ? 'school days' : [1, 2, 3, 4, 5, 6, 0].filter((x) => p.days.includes(x)).map((x) => DAY_L[x]).join(', ');
  const what = p.cadence === 'weekly' ? `${p.perWeek} a week, new each Monday` : `${p.perDay} a day, ${days}`;
  return `<p class="plan-line muted small">Your plan: ${what} · <a href="${href()}">Change</a></p>`;
}

/** Empty state for a rest day, or null when today isn't one. @param {any} d */
export function restDayText(d) {
  return d?.plan?.restToday ? '<b>Day off today.</b>Your next set arrives on your next study day. Rest days don’t break your streak.' : null;
}

// Styles live here (not dashboard.css) so this hook stays self-contained.
const css = document.createElement('style');
css.textContent = `
.plan-setup{display:flex;flex-direction:column;gap:2px;margin:12px 0 4px;padding:12px 14px;border-radius:14px;border:2px dashed color-mix(in srgb,var(--accent,#1570ff) 45%,var(--sheet,#fff));
  background:color-mix(in srgb,var(--accent,#1570ff) 6%,var(--sheet,#fff));color:inherit;text-decoration:none;transition:background .15s}
.plan-setup:hover{background:color-mix(in srgb,var(--accent,#1570ff) 11%,var(--sheet,#fff))}
.plan-setup b{color:var(--accent,#1570ff)}
.plan-setup span{font-size:.9em;color:var(--ink-2,#6b7584)}
.plan-line{margin:8px 0 2px}
.plan-line a{font-weight:600}`;
document.head.append(css);
