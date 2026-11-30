// Bound reference: the questions a student keeps for the exam room, and how they print.
//   add        one tap from the practice screen; files itself under the question's study
//              design area with the question's name as its title
//   list       the student's reference for a subject, grouped by area, with print settings
//   update     title, area, note, what prints (question, solution, working, note), size, order
//   working    a cropped PNG of their working space, kept in the private bucket
//
// Only students keep a bound reference, only in subjects whose exams allow one, and only
// with questions they can see. The solution prints once they've answered the question
// (and while no homework holds the solution back).
import { questionAccess, homeworkSolutionsVisible } from './practice.js';

/** Subjects whose exams allow a bound reference, and which exams. */
export const BOUND_REFERENCE_RULES = /** @type {Record<string, { exams: string[], text: string }>} */ ({
  GEN34: { exams: ['E1', 'E2'], text: 'General Mathematics allows a bound reference in both exams.' },
  MM34: { exams: ['E2'], text: 'Mathematical Methods allows a bound reference in Exam 2 only.' },
  SM34: { exams: ['E2'], text: 'Specialist Mathematics allows a bound reference in Exam 2 only.' },
});

const LAYOUTS = ['full', 'two', 'cards', 'summary'];
const PAPERS = ['A4', 'A5'];
const SHOW = /** @type {const} */ (['question', 'solution', 'working', 'note']);
const MAX_WORKING_BYTES = 1_500_000;

export class ReferenceError extends Error {
  constructor(/** @type {number} */ status, /** @type {string} */ code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}
const fail = (/** @type {number} */ status, /** @type {string} */ code) => {
  throw new ReferenceError(status, code);
};

/** @typedef {{ id: string, role: string }} User */

const studentOnly = (/** @type {User} */ user) => {
  if (user.role !== 'student') fail(403, 'students_only');
};

async function subjectByCode(/** @type {D1Database} */ DB, /** @type {string} */ code) {
  const s = /** @type {any} */ (await DB.prepare(`SELECT id, code, name FROM subjects WHERE code = ?1`).bind(code).first());
  if (!s) fail(404, 'not_found');
  if (!BOUND_REFERENCE_RULES[s.code]) fail(400, 'not_allowed_for_subject');
  return /** @type {{ id: string, code: string, name: string }} */ (s);
}

/** The question's own study design area (the first in the bank's order), or null. */
const AUTO_AREA = `(SELECT t.study_area_id FROM question_area_tags t JOIN study_areas sa ON sa.id = t.study_area_id
                    WHERE t.question_id = i.question_id ORDER BY sa.position, sa.name LIMIT 1)`;

/** The student's subjects that allow a bound reference (?1 = user id), in subject order. */
const SUBJECTS_SQL = `s.code, s.name, (SELECT count(*) FROM bound_reference_items i WHERE i.user_id = ?1 AND i.subject_id = s.id) AS count
     FROM subjects s WHERE s.is_active = 1 AND s.code IN (${Object.keys(BOUND_REFERENCE_RULES).map((c) => `'${c}'`).join(', ')})
      AND s.id IN (SELECT c.subject_id FROM class_members cm JOIN classes c ON c.id = cm.class_id AND c.is_archived = 0 WHERE cm.user_id = ?1 AND cm.role = 'student'
                   UNION SELECT subject_id FROM bound_reference_items WHERE user_id = ?1)
    ORDER BY s.position`;

const ITEM_COLS = `i.id, i.question_id AS questionId, i.title AS customTitle, i.study_area_id AS customAreaId, ${AUTO_AREA} AS autoAreaId,
  i.note, i.show_question AS showQuestion, i.show_solution AS showSolution, i.show_working AS showWorking, i.show_note AS showNote,
  i.scale, i.position, i.working_key AS workingKey, i.working_w AS workingW, i.working_h AS workingH, i.created_at AS createdAt,
  q.source_ref AS ref, q.marks, q.format, q.exam, q.correct_option AS correctOption, q.image_key AS imageKey, q.solution_key AS solutionKey,
  (SELECT 1 FROM student_progress p WHERE p.user_id = i.user_id AND p.question_id = i.question_id) AS answered`;

/** One item as the page sees it. */
function itemView(/** @type {any} */ r, /** @type {Set<string>} */ hiddenSolutions, /** @type {string[]} */ exams) {
  const answered = !!r.answered;
  const solution = !r.solutionKey && r.format !== 'multiple_choice' ? 'none' : hiddenSolutions.has(r.questionId) ? 'hidden' : answered ? 'ready' : 'locked';
  return {
    id: r.id,
    questionId: r.questionId,
    ref: r.ref,
    title: r.customTitle ?? r.ref,
    customTitle: r.customTitle,
    areaId: r.customAreaId ?? r.autoAreaId ?? null,
    areaIsAuto: !r.customAreaId,
    marks: r.marks,
    format: r.format,
    exam: r.exam,
    examAllowed: !r.exam || exams.includes(r.exam),
    note: r.note ?? '',
    show: { question: !!r.showQuestion, solution: !!r.showSolution, working: !!r.showWorking, note: !!r.showNote },
    scale: r.scale,
    position: r.position,
    image: r.imageKey ? `/api/v1/questions/${encodeURIComponent(r.questionId)}/image` : null,
    working: r.workingKey ? { url: `/api/v1/reference/items/${encodeURIComponent(r.id)}/working`, w: r.workingW, h: r.workingH } : null,
    solution, // ready | locked (answer it first) | hidden (homework holds it) | none
    answer: solution === 'ready' && r.format === 'multiple_choice' ? r.correctOption : null,
    added: r.createdAt,
  };
}

/** Questions whose solutions are held back by this student's homework right now. */
async function hiddenSolutionIds(/** @type {D1Database} */ DB, /** @type {string} */ userId, /** @type {number} */ now) {
  const rows = /** @type {any[]} */ (
    (
      await DB.prepare(
        `SELECT aq.question_id AS questionId, a.solutions_visibility AS solutionsVisibility, a.due_at AS dueAt, s.status AS submissionStatus
           FROM bound_reference_items i
           JOIN assignment_questions aq ON aq.question_id = i.question_id
           JOIN assignments a ON a.id = aq.assignment_id AND a.status IN ('published', 'closed') AND (a.opens_at IS NULL OR a.opens_at <= ?2)
           JOIN classes c ON c.id = a.class_id AND c.is_archived = 0
           JOIN class_members cm ON cm.class_id = a.class_id AND cm.user_id = ?1 AND cm.role = 'student'
           LEFT JOIN assignment_submissions s ON s.assignment_id = a.id AND s.student_id = ?1
          WHERE i.user_id = ?1`,
      )
        .bind(userId, now)
        .all()
    ).results
  );
  return new Set(rows.filter((r) => !homeworkSolutionsVisible(r, now)).map((r) => r.questionId));
}

const settingsView = (/** @type {any} */ s) => ({
  layout: s?.layout ?? 'two',
  paper: s?.paper ?? 'A4',
  flow: s ? !!s.flow : true,
  contents: s ? !!s.contents : true,
  tabs: s ? !!s.tabs : true,
  size: s?.size ?? 1,
  show: { question: s ? !!s.show_question : true, solution: s ? !!s.show_solution : true, working: s ? !!s.show_working : true, note: s ? !!s.show_note : true },
});

/**
 * The student's bound reference for a subject.
 * @param {D1Database} DB
 * @param {User} user
 * @param {string} subjectCode
 */
export async function listReference(DB, user, subjectCode, now = Date.now()) {
  studentOnly(user);
  if (!subjectCode) {
    // No subject asked for: the first of theirs that allows a bound reference.
    const first = /** @type {any} */ (await DB.prepare(`SELECT ${SUBJECTS_SQL} LIMIT 1`).bind(user.id).first());
    if (!first) return { subject: null, rule: '', exams: [], subjects: [], areas: [], settings: settingsView(null), items: [] };
    subjectCode = first.code;
  }
  const subject = await subjectByCode(DB, subjectCode);
  const rule = BOUND_REFERENCE_RULES[subject.code];
  const [itemsRes, areasRes, setRes, subjRes] = await DB.batch([
    DB.prepare(`SELECT ${ITEM_COLS} FROM bound_reference_items i JOIN questions q ON q.id = i.question_id WHERE i.user_id = ?1 AND i.subject_id = ?2 ORDER BY i.position, i.created_at`).bind(user.id, subject.id),
    DB.prepare(`SELECT id, code, name, colour, position FROM study_areas WHERE subject_id = ?1 ORDER BY position, name`).bind(subject.id),
    DB.prepare(`SELECT * FROM bound_reference_settings WHERE user_id = ?1 AND subject_id = ?2`).bind(user.id, subject.id),
    DB.prepare(`SELECT ${SUBJECTS_SQL}`).bind(user.id),
  ]);
  const hidden = await hiddenSolutionIds(DB, user.id, now);
  return {
    subject: { code: subject.code, name: subject.name },
    rule: rule.text,
    exams: rule.exams,
    subjects: subjRes.results,
    areas: areasRes.results,
    settings: settingsView(setRes.results[0]),
    items: /** @type {any[]} */ (itemsRes.results).map((r) => itemView(r, hidden, rule.exams)),
  };
}

/** Ids of the questions in the student's reference for a subject (for the practice screen). */
export async function referenceIds(/** @type {D1Database} */ DB, /** @type {User} */ user, /** @type {string} */ subjectCode) {
  if (user.role !== 'student') return { allowed: false, items: [] };
  const s = /** @type {any} */ (await DB.prepare(`SELECT id, code FROM subjects WHERE code = ?1`).bind(subjectCode).first());
  if (!s || !BOUND_REFERENCE_RULES[s.code]) return { allowed: false, items: [] };
  const rows = await DB.prepare(`SELECT id, question_id AS questionId FROM bound_reference_items WHERE user_id = ?1 AND subject_id = ?2`).bind(user.id, s.id).all();
  return { allowed: true, rule: BOUND_REFERENCE_RULES[s.code].text, exams: BOUND_REFERENCE_RULES[s.code].exams, items: rows.results };
}

async function loadItem(/** @type {D1Database} */ DB, /** @type {User} */ user, /** @type {string} */ id) {
  const r = /** @type {any} */ (await DB.prepare(`SELECT i.*, s.code AS subjectCode FROM bound_reference_items i JOIN subjects s ON s.id = i.subject_id WHERE i.id = ?1 AND i.user_id = ?2`).bind(id, user.id).first());
  if (!r) fail(404, 'not_found');
  return r;
}

async function oneItem(/** @type {D1Database} */ DB, /** @type {User} */ user, /** @type {string} */ id, /** @type {string} */ subjectCode, now = Date.now()) {
  const r = await DB.prepare(`SELECT ${ITEM_COLS} FROM bound_reference_items i JOIN questions q ON q.id = i.question_id WHERE i.id = ?1 AND i.user_id = ?2`).bind(id, user.id).first();
  const hidden = await hiddenSolutionIds(DB, user.id, now);
  return itemView(r, hidden, BOUND_REFERENCE_RULES[subjectCode]?.exams ?? []);
}

/**
 * One tap from the practice screen. Adding a question that's already there returns it.
 * @param {D1Database} DB
 * @param {User} user
 * @param {{ questionId?: string }} body
 */
export async function addItem(DB, user, body, now = Date.now()) {
  studentOnly(user);
  const acc = await questionAccess(DB, user, String(body.questionId ?? ''), now);
  if (!acc?.canSee) fail(404, 'not_found');
  const q = /** @type {NonNullable<typeof acc>} */ (acc).q;
  const subject = /** @type {any} */ (await DB.prepare(`SELECT id, code FROM subjects WHERE id = ?1`).bind(q.subjectId).first());
  if (!BOUND_REFERENCE_RULES[subject.code]) fail(400, 'not_allowed_for_subject');
  const existing = /** @type {any} */ (await DB.prepare(`SELECT id FROM bound_reference_items WHERE user_id = ?1 AND question_id = ?2`).bind(user.id, q.id).first());
  if (existing) return { item: await oneItem(DB, user, existing.id, subject.code, now), created: false };
  const id = crypto.randomUUID();
  await DB.prepare(
    `INSERT INTO bound_reference_items (id, user_id, question_id, subject_id, position, created_at, updated_at)
     VALUES (?1, ?2, ?3, ?4, (SELECT coalesce(max(position), 0) + 1 FROM bound_reference_items WHERE user_id = ?2 AND subject_id = ?4), ?5, ?5)
     ON CONFLICT (user_id, question_id) DO NOTHING`,
  )
    .bind(id, user.id, q.id, subject.id, now)
    .run();
  const row = /** @type {any} */ (await DB.prepare(`SELECT id FROM bound_reference_items WHERE user_id = ?1 AND question_id = ?2`).bind(user.id, q.id).first());
  return { item: await oneItem(DB, user, row.id, subject.code, now), created: row.id === id };
}

/**
 * Changes how one question sits in the reference.
 * @param {D1Database} DB
 * @param {User} user
 * @param {string} id
 * @param {{ title?: string | null, areaId?: string | null, note?: string | null, show?: Record<string, boolean>, scale?: number, move?: 'up' | 'down' }} body
 */
export async function updateItem(DB, user, id, body, now = Date.now()) {
  studentOnly(user);
  const it = await loadItem(DB, user, id);
  /** @type {string[]} */ const sets = [];
  /** @type {any[]} */ const vals = [];
  const set = (/** @type {string} */ col, /** @type {any} */ v) => {
    vals.push(v);
    sets.push(`${col} = ?${vals.length + 2}`);
  };
  if ('title' in body) {
    const t = body.title == null ? '' : String(body.title).trim();
    if (t.length > 80) fail(400, 'title_too_long');
    set('title', t ? t : null);
  }
  if ('areaId' in body) {
    if (body.areaId == null || body.areaId === '') set('study_area_id', null);
    else {
      const a = await DB.prepare(`SELECT 1 FROM study_areas WHERE id = ?1 AND subject_id = ?2`).bind(String(body.areaId), it.subject_id).first();
      if (!a) fail(400, 'bad_area');
      set('study_area_id', String(body.areaId));
    }
  }
  if ('note' in body) {
    const n = body.note == null ? '' : String(body.note).trim();
    if (n.length > 500) fail(400, 'note_too_long');
    set('note', n ? n : null);
  }
  if (body.show && typeof body.show === 'object') for (const k of SHOW) if (k in body.show) set(`show_${k}`, body.show[k] ? 1 : 0);
  if ('scale' in body) {
    const s = Number(body.scale);
    if (!Number.isFinite(s) || s < 0.6 || s > 1.6) fail(400, 'bad_scale');
    set('scale', Math.round(s * 100) / 100);
  }
  /** @type {D1PreparedStatement[]} */ const stmts = [];
  if (sets.length) stmts.push(DB.prepare(`UPDATE bound_reference_items SET ${sets.join(', ')} WHERE id = ?1 AND user_id = ?2`).bind(id, user.id, ...vals));
  if (body.move === 'up' || body.move === 'down') {
    // Swap places with the neighbour in the same study design area, as the student sees them.
    const list = await listReference(DB, user, it.subjectCode, now);
    const mine = list.items.find((x) => x.id === id);
    const same = list.items.filter((x) => x.areaId === mine?.areaId);
    const k = same.findIndex((x) => x.id === id);
    const other = same[body.move === 'up' ? k - 1 : k + 1];
    if (other) {
      // Renumber the whole list first so positions are distinct, then swap the two.
      const order = list.items.map((x) => x.id);
      const a = order.indexOf(id);
      const b = order.indexOf(other.id);
      [order[a], order[b]] = [order[b], order[a]];
      order.forEach((x, n) => stmts.push(DB.prepare(`UPDATE bound_reference_items SET position = ?3 WHERE id = ?1 AND user_id = ?2`).bind(x, user.id, n + 1)));
    }
  } else if (body.move != null) fail(400, 'bad_move');
  if (stmts.length) await DB.batch(stmts);
  return { item: await oneItem(DB, user, id, it.subjectCode, now) };
}

/** Removes a question (and its saved working) from the reference. */
export async function removeItem(/** @type {{ DB: D1Database, CONTENT: R2Bucket }} */ env, /** @type {User} */ user, /** @type {string} */ id) {
  studentOnly(user);
  const it = await loadItem(env.DB, user, id);
  await env.DB.prepare(`DELETE FROM bound_reference_items WHERE id = ?1 AND user_id = ?2`).bind(id, user.id).run();
  if (it.working_key) await env.CONTENT.delete(it.working_key);
  return { removed: true };
}

/** Width and height from a PNG's header, or null if it isn't a PNG. */
export function pngSize(/** @type {Uint8Array} */ b) {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  if (b.length < 24 || sig.some((v, i) => b[i] !== v)) return null;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return { w: dv.getUint32(16), h: dv.getUint32(20) };
}

/**
 * Saves a snapshot of the student's working (a PNG) for one question.
 * @param {{ DB: D1Database, CONTENT: R2Bucket }} env
 * @param {User} user
 * @param {string} id
 * @param {ArrayBuffer} buf
 * @param {string} contentType
 */
export async function saveWorking(env, user, id, buf, contentType) {
  studentOnly(user);
  await loadItem(env.DB, user, id);
  if (!/^image\/png\b/i.test(contentType)) fail(415, 'png_only');
  if (buf.byteLength > MAX_WORKING_BYTES) fail(413, 'too_large');
  const size = pngSize(new Uint8Array(buf));
  if (!size || !size.w || !size.h || size.w > 4000 || size.h > 6000) fail(400, 'bad_png');
  const s = /** @type {{ w: number, h: number }} */ (size);
  const key = `reference/${user.id}/${id}.png`;
  await env.CONTENT.put(key, buf, { httpMetadata: { contentType: 'image/png' } });
  await env.DB.prepare(`UPDATE bound_reference_items SET working_key = ?3, working_w = ?4, working_h = ?5 WHERE id = ?1 AND user_id = ?2`).bind(id, user.id, key, s.w, s.h).run();
  return { working: { url: `/api/v1/reference/items/${encodeURIComponent(id)}/working`, w: s.w, h: s.h } };
}

/** The saved working, to its owner only. */
export async function getWorking(/** @type {{ DB: D1Database, CONTENT: R2Bucket }} */ env, /** @type {User} */ user, /** @type {string} */ id) {
  const it = await loadItem(env.DB, user, id);
  if (!it.working_key) fail(404, 'not_found');
  const obj = await env.CONTENT.get(it.working_key);
  if (!obj) fail(404, 'not_found');
  return /** @type {R2ObjectBody} */ (obj);
}

/**
 * Saves the print layout for a subject.
 * @param {D1Database} DB
 * @param {User} user
 * @param {string} subjectCode
 * @param {any} body
 */
export async function saveSettings(DB, user, subjectCode, body) {
  studentOnly(user);
  const subject = await subjectByCode(DB, subjectCode);
  const cur = settingsView(await DB.prepare(`SELECT * FROM bound_reference_settings WHERE user_id = ?1 AND subject_id = ?2`).bind(user.id, subject.id).first());
  const next = { ...cur, show: { ...cur.show } };
  if ('layout' in body) {
    if (!LAYOUTS.includes(body.layout)) fail(400, 'bad_layout');
    next.layout = body.layout;
  }
  if ('paper' in body) {
    if (!PAPERS.includes(body.paper)) fail(400, 'bad_paper');
    next.paper = body.paper;
  }
  for (const k of /** @type {const} */ (['flow', 'contents', 'tabs'])) if (k in body) next[k] = !!body[k];
  if ('size' in body) {
    const s = Number(body.size);
    if (!Number.isFinite(s) || s < 0.6 || s > 1.4) fail(400, 'bad_size');
    next.size = Math.round(s * 100) / 100;
  }
  if (body.show && typeof body.show === 'object') for (const k of SHOW) if (k in body.show) next.show[k] = !!body.show[k];
  await DB.prepare(
    `INSERT INTO bound_reference_settings (user_id, subject_id, layout, paper, flow, contents, tabs, size, show_question, show_solution, show_working, show_note, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, unixepoch() * 1000)
     ON CONFLICT (user_id, subject_id) DO UPDATE SET layout = excluded.layout, paper = excluded.paper, flow = excluded.flow, contents = excluded.contents,
       tabs = excluded.tabs, size = excluded.size, show_question = excluded.show_question, show_solution = excluded.show_solution,
       show_working = excluded.show_working, show_note = excluded.show_note, updated_at = excluded.updated_at`,
  )
    .bind(user.id, subject.id, next.layout, next.paper, next.flow ? 1 : 0, next.contents ? 1 : 0, next.tabs ? 1 : 0, next.size, next.show.question ? 1 : 0, next.show.solution ? 1 : 0, next.show.working ? 1 : 0, next.show.note ? 1 : 0)
    .run();
  return { settings: next };
}
