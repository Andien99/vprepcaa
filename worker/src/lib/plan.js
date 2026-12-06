// A student's daily-question set-up ("study plan"): how many questions, every day or once a
// week, which days, whether mistakes and spaced review come back, how hard, and which
// Units / areas of study to focus on. Set on /welcome/daily/, stored in study_plans
// (migration 0013), used by dashboard.js and practice.js when they choose a set.
import { addDays, DAILY_SIZE } from './daily.js';

export const PER_DAY = [3, 5, 6, 8, 10, 15];
export const PER_WEEK = [10, 15, 20, 30, 40];
export const LEVELS = ['easier', 'mixed', 'harder'];

/**
 * @typedef {{ on: boolean, areas: string[] }} SubjectPlan
 * @typedef {{ cadence: 'daily' | 'weekly', perDay: number, perWeek: number, days: number[], mistakes: boolean, review: boolean,
 *             level: 'easier' | 'mixed' | 'harder', subjects: Record<string, SubjectPlan> }} Plan
 */

/** What a student gets before they have set anything up: the set the site always gave. */
export const DEFAULT_PLAN = /** @type {Plan} */ (
  Object.freeze({ cadence: 'daily', perDay: DAILY_SIZE, perWeek: 20, days: [0, 1, 2, 3, 4, 5, 6], mistakes: true, review: true, level: 'mixed', subjects: {} })
);

export class PlanError extends Error {
  constructor(/** @type {number} */ status, /** @type {string} */ code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

/**
 * Checks and fills in a plan, whatever was sent. Unknown keys are dropped, numbers snap to
 * the offered choices, and at least one study day is kept.
 * @param {any} raw
 * @returns {Plan}
 */
export function normalisePlan(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const near = (/** @type {number[]} */ list, /** @type {any} */ v, /** @type {number} */ dflt) =>
    Number.isFinite(+v) && v !== null && v !== '' ? list.reduce((a, b) => (Math.abs(b - +v) < Math.abs(a - +v) ? b : a)) : dflt;
  const days = Array.isArray(r.days) ? [...new Set(r.days.map(Number).filter((/** @type {number} */ d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort() : [...DEFAULT_PLAN.days];
  /** @type {Record<string, SubjectPlan>} */
  const subjects = {};
  if (r.subjects && typeof r.subjects === 'object')
    for (const [code, s] of Object.entries(r.subjects).slice(0, 12)) {
      if (!/^[A-Z0-9_]{2,16}$/.test(code) || !s || typeof s !== 'object') continue;
      const areas = Array.isArray(/** @type {any} */ (s).areas) ? /** @type {any[]} */ (/** @type {any} */ (s).areas).filter((a) => typeof a === 'string' && /^[A-Z0-9_]{1,16}$/.test(a)).slice(0, 20) : [];
      subjects[code] = { on: /** @type {any} */ (s).on !== false, areas: [...new Set(areas)] };
    }
  return {
    cadence: r.cadence === 'weekly' ? 'weekly' : 'daily',
    perDay: near(PER_DAY, r.perDay, DEFAULT_PLAN.perDay),
    perWeek: near(PER_WEEK, r.perWeek, DEFAULT_PLAN.perWeek),
    days: days.length ? days : [...DEFAULT_PLAN.days],
    mistakes: r.mistakes !== false,
    review: r.review !== false,
    level: LEVELS.includes(r.level) ? r.level : 'mixed',
    subjects,
  };
}

/**
 * The student's plan, and whether they have saved one. A database without migration 0013
 * yet answers with the defaults, so the dashboard keeps working until it is applied.
 * @param {D1Database} DB
 * @param {string} userId
 * @returns {Promise<{ plan: Plan, saved: boolean, updatedAt: number | null }>}
 */
export async function getPlan(DB, userId) {
  try {
    const row = /** @type {any} */ (await DB.prepare(`SELECT settings_json AS s, updated_at AS updatedAt FROM study_plans WHERE user_id = ?1`).bind(userId).first());
    if (row) return { plan: normalisePlan(JSON.parse(row.s)), saved: true, updatedAt: row.updatedAt };
  } catch {
    /* no study_plans table yet, or a bad row: use the defaults */
  }
  return { plan: normalisePlan(DEFAULT_PLAN), saved: false, updatedAt: null };
}

/** Monday of the week a date falls in ('YYYY-MM-DD'). Weekly sets are stored under it. */
export function weekStart(/** @type {string} */ date) {
  const [y, m, d] = date.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 Sunday
  return addDays(date, -((dow + 6) % 7));
}

/** Day of the week of a 'YYYY-MM-DD' date, 0 = Sunday. */
export const weekday = (/** @type {string} */ date) => new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10))).getUTCDay();

/** True when a daily-plan student has the day off. Weekly plans have no rest days. */
export const isRestDay = (/** @type {Plan} */ plan, /** @type {string} */ date) => plan.cadence === 'daily' && !plan.days.includes(weekday(date));

/** The date a subject's current set is stored under: today, or Monday for a weekly plan. */
export const setDateFor = (/** @type {Plan} */ plan, /** @type {string} */ today) => (plan.cadence === 'weekly' ? weekStart(today) : today);

/** How many questions a set holds under this plan. */
export const setSize = (/** @type {Plan} */ plan) => (plan.cadence === 'weekly' ? plan.perWeek : plan.perDay);

/** Whether a subject gets a set at all, and its focus areas (study_areas codes; empty = everything). */
export function subjectPlan(/** @type {Plan} */ plan, /** @type {string} */ code) {
  const s = plan.subjects[code];
  return { on: s ? s.on : true, areas: s?.areas ?? [] };
}

/**
 * Narrows a subject's questions to the focus areas. Falls back to every question when the
 * focus would leave nothing to practise, so a set is never empty because of the set-up.
 * @template {{ areas?: string[] }} Q
 * @param {Q[]} questions
 * @param {string[]} areas
 * @returns {Q[]}
 */
export function focusQuestions(questions, areas) {
  if (!areas.length) return questions;
  const want = new Set(areas);
  const hit = questions.filter((q) => (q.areas ?? []).some((a) => want.has(a)));
  return hit.length ? hit : questions;
}

/**
 * Saves a plan. If the set the student is on now has nothing answered yet, it is dropped so
 * the new set-up takes effect straight away; a started set is kept until the next one.
 * @param {D1Database} DB
 * @param {string} userId
 * @param {any} raw
 * @param {{ today: string }} at
 */
export async function savePlan(DB, userId, raw, { today }) {
  const plan = normalisePlan(raw);
  const json = JSON.stringify(plan);
  if (json.length > 4000) throw new PlanError(400, 'too_large');
  await DB.prepare(
    `INSERT INTO study_plans (user_id, settings_json) VALUES (?1, ?2)
     ON CONFLICT (user_id) DO UPDATE SET settings_json = excluded.settings_json, updated_at = unixepoch() * 1000`,
  )
    .bind(userId, json)
    .run();
  // Today's and this week's sets that haven't been started.
  const dates = [...new Set([today, weekStart(today)])];
  const { results } = await DB.prepare(`SELECT id, set_date AS setDate, items_json AS items FROM daily_sets WHERE user_id = ?1 AND set_date IN (${dates.map((_, i) => `?${i + 2}`).join(',')})`)
    .bind(userId, ...dates)
    .all();
  const drop = [];
  for (const r of /** @type {any[]} */ (results)) {
    const ids = /** @type {{ q: string }[]} */ (JSON.parse(r.items)).map((i) => i.q);
    if (!ids.length) {
      drop.push(r.id);
      continue;
    }
    const since = Date.UTC(+r.setDate.slice(0, 4), +r.setDate.slice(5, 7) - 1, +r.setDate.slice(8, 10)) - 11 * 3_600_000; // the day's start in Melbourne, give or take an hour
    const n = /** @type {any} */ (
      await DB.prepare(`SELECT count(*) AS n FROM question_attempts WHERE user_id = ?1 AND submitted_at >= ?2 AND question_id IN (${ids.map((_, i) => `?${i + 3}`).join(',')})`)
        .bind(userId, since, ...ids)
        .first()
    );
    if (!n?.n) drop.push(r.id);
  }
  if (drop.length) await DB.batch(drop.map((id) => DB.prepare(`DELETE FROM daily_sets WHERE id = ?1`).bind(id)));
  return { plan, saved: true };
}

/**
 * What the set-up page needs: the plan, and the student's subjects with their Units and
 * areas of study (from study_areas) and how many questions each has.
 * @param {D1Database} DB
 * @param {string} userId
 */
export async function planPage(DB, userId) {
  const [{ plan, saved }, subjectsRes, areasRes] = await Promise.all([
    getPlan(DB, userId),
    DB.prepare(
      `SELECT DISTINCT s.id, s.code, s.name, s.position FROM subjects s
        WHERE s.id IN (SELECT c.subject_id FROM class_members cm JOIN classes c ON c.id = cm.class_id AND c.is_archived = 0 WHERE cm.user_id = ?1 AND cm.role = 'student')
           OR s.id IN (SELECT subject_id FROM user_subjects WHERE user_id = ?1)
        ORDER BY s.position`,
    )
      .bind(userId)
      .all(),
    DB.prepare(
      `SELECT a.subject_id AS subjectId, a.code, a.name, a.position,
              (SELECT count(*) FROM question_area_tags x JOIN questions q ON q.id = x.question_id AND q.is_active = 1 AND q.in_study_design = 1 WHERE x.study_area_id = a.id) AS questions
         FROM study_areas a ORDER BY a.subject_id, a.position`,
    ).all(),
  ]);
  const areas = /** @type {any[]} */ (areasRes.results);
  return {
    plan,
    saved,
    subjects: /** @type {any[]} */ (subjectsRes.results).map((s) => ({
      code: s.code,
      name: s.name,
      areas: areas.filter((a) => a.subjectId === s.id).map((a) => ({ code: a.code, name: a.name, questions: a.questions })),
    })),
  };
}
