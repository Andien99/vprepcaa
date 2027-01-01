import { Hono } from 'hono';
import { and, eq, asc } from 'drizzle-orm';
import { createAuth } from '../../auth/index.js';
import { getDb, schema } from '../../db/client.js';
import { normaliseCode, findClassByCode, enrolStudent, listMyClasses, createClass } from '../../lib/classes.js';
import { makeJoinCookie, clearJoinCookie, readJoinCode } from '../../lib/join-cookie.js';
import { buildDashboard } from '../../lib/dashboard.js';
import { planPage, savePlan, PlanError } from '../../lib/plan.js';
import { localDate } from '../../lib/daily.js';
import { buildClassOverview, buildStudentStats } from '../../lib/teacher.js';
import { listHomework, getHomework, createHomework, updateHomework, removeHomework } from '../../lib/homework.js';
import { buildSession, questionAccess, getSolution, recordAttempt, submitHomework, similarQuestion, PracticeError } from '../../lib/practice.js';
import { getProfile, saveProfile, claimInvites, listInvites, addInvites, removeInvite, ProfileError } from '../../lib/profile.js';
import { getPrefs, savePrefs } from '../../lib/prefs.js';
import { listNotices, addNotice, editNotice, removeNotice } from '../../lib/notices.js';
import { getNote, saveNote, reportQuestion, listReports, resolveReport } from '../../lib/notes.js';
import { getWork, saveWork, addPhoto, removePhoto, getPhoto, MAX_INK, MAX_PHOTO } from '../../lib/working.js';
import { listExams, startExam, examSession, answerExam, submitExam, removeExam, markExam, examTakesMark, listClassTests, classTest } from '../../lib/exams.js';
import { nextQuestions, myRuns } from '../../lib/nonstop.js';
import { markingSheet, saveMarking, reopenHomework } from '../../lib/marking.js';
import { listReference, referenceIds, addItem, updateItem, removeItem, saveWorking, getWorking, saveSettings, ReferenceError } from '../../lib/reference.js';
import { plusFor, requirePlus, billingPage, startCheckout, openPortal, handleEvent, listBillingClasses, setClassIncluded, BillingError } from '../../lib/billing.js';
import { readWebhook, StripeError } from '../../lib/stripe.js';
import { bankSubjects, bankMeta, bankQuestions, setStar, updateQuestion, saveSolution, saveImage, createPaper, createQuestion, createType, updateType, mergeType, updateArea, BankError } from '../../lib/bank.js';

/**
 * @typedef {{ id: string, name: string, email: string, image: string | null, role: string }} SessionUser
 * @typedef {{ Bindings: import('../../lib/env.js').Env, Variables: { user: SessionUser } }} AppEnv
 */

/** @type {Hono<AppEnv>} */
export const v1 = new Hono();

const isHttps = (/** @type {string} */ url) => new URL(url).protocol === 'https:';

/** Loads the signed-in user into c.var.user, or answers 401. */
/** @type {import('hono').MiddlewareHandler<AppEnv>} */
const requireUser = async (c, next) => {
  const session = await createAuth(c.env).api.getSession({ headers: c.req.raw.headers });
  if (!session) return c.json({ error: 'unauthenticated' }, 401);
  const u = /** @type {any} */ (session.user);
  c.set('user', { id: u.id, name: u.name, email: u.email, image: u.image ?? null, role: u.platformRole });
  await next();
};

/** @type {import('hono').MiddlewareHandler<AppEnv>} */
const requireTeacher = async (c, next) => {
  if (!['teacher', 'admin'].includes(c.var.user.role)) return c.json({ error: 'forbidden' }, 403);
  await next();
};

/** Public view of a class, safe to show before sign-in. */
const publicClass = (/** @type {any} */ cls) => ({
  name: cls.name,
  subjectName: cls.subjectName,
  schoolName: cls.schoolName ?? null,
  academicYear: cls.academicYear,
});

/** Rejects writes sent from another site (a browser always sends Origin on these). */
const sameOriginEarly = async (/** @type {any} */ c, /** @type {() => Promise<void>} */ next) => {
  const origin = c.req.header('Origin');
  if (origin && origin !== new URL(c.req.url).origin) return c.json({ error: 'bad_origin' }, 403);
  await next();
};

v1.get('/health', (c) => c.json({ ok: true, service: 'vprepcaa', version: 'v1' }));

/**
 * The signed-in user, their profile and classes. Students are also put into any class
 * that has added their email since they last signed in (so "Check again" works).
 */
v1.get('/me', requireUser, async (c) => {
  const user = c.var.user;
  c.header('Cache-Control', 'no-store');
  const joined = user.role === 'student' ? await claimInvites(c.env.DB, user.id, user.email) : [];
  const [classes, profile, prefs, plus] = await Promise.all([listMyClasses(getDb(c.env), user.id), getProfile(c.env.DB, user.id), getPrefs(c.env.DB, user.id), plusFor(c.env, user)]);
  return c.json({ ...user, profile, prefs, plus, onboarded: profile.onboarded, classes, joinedByEmail: joined });
});

/** Runs a profile/invite handler, turning ProfileError into a JSON error response. */
const prof = (/** @type {(c: any) => Promise<any>} */ fn) => async (/** @type {any} */ c) => {
  try {
    c.header('Cache-Control', 'no-store');
    return c.json(await fn(c));
  } catch (e) {
    if (e instanceof ProfileError) return c.json({ error: e.code }, /** @type {any} */ (e.status));
    throw e;
  }
};

/** Saves the profile from /welcome (first and last name, school, year level, subjects). */
v1.put('/me/profile', sameOriginEarly, requireUser, prof(async (c) => ({ profile: await saveProfile(c.env.DB, c.var.user, await c.req.json().catch(() => ({}))) })));

/** Saves the settings from /settings/ (and colours and ticks changed on the dashboard). */
v1.put('/me/prefs', sameOriginEarly, requireUser, prof(async (c) => savePrefs(c.env.DB, c.var.user.id, await c.req.json().catch(() => ({})))));

/**
 * The student dashboard: progress per subject, chapters, homework, today's daily
 * questions (chosen and stored on the first request of the day), streak, recent
 * results and the recommended next activity. Students only; staff get 403.
 */
v1.get('/dashboard', requireUser, async (c) => {
  if (c.var.user.role !== 'student') return c.json({ error: 'students_only' }, 403);
  c.header('Cache-Control', 'no-store');
  return c.json(await buildDashboard(c.env.DB, c.var.user.id));
});

/**
 * The daily-question set-up (/welcome/daily/): how many questions, daily or weekly, which
 * days, mistakes and spaced review, difficulty, and Units / areas of study per subject.
 * GET also lists the student's subjects with their areas of study. Students only.
 */
v1.get('/me/study-plan', requireUser, async (c) => {
  if (c.var.user.role !== 'student') return c.json({ error: 'students_only' }, 403);
  c.header('Cache-Control', 'no-store');
  return c.json(await planPage(c.env.DB, c.var.user.id));
});
v1.put('/me/study-plan', sameOriginEarly, requireUser, async (c) => {
  if (c.var.user.role !== 'student') return c.json({ error: 'students_only' }, 403);
  c.header('Cache-Control', 'no-store');
  try {
    return c.json(await savePlan(c.env.DB, c.var.user.id, await c.req.json().catch(() => ({})), { today: localDate(Date.now()) }));
  } catch (e) {
    if (e instanceof PlanError) return c.json({ error: e.code }, /** @type {any} */ (e.status));
    throw e;
  }
});

// ---- Practice --------------------------------------------------------------------

/** Runs a practice handler, turning PracticeError into a JSON error response. */
const practice = (/** @type {(c: any) => Promise<any>} */ fn) => async (/** @type {any} */ c) => {
  try {
    return c.json(await fn(c));
  } catch (e) {
    // Reading a student's working checks the teacher's class, which answers with a ProfileError.
    if (e instanceof PracticeError || e instanceof ProfileError || e instanceof BillingError) return c.json({ error: e.code }, /** @type {any} */ (e.status));
    throw e;
  }
};

/**
 * A practice set: ?mode=daily|fix|mixed&subject=GEN34, ?mode=topic&chapter=<id>,
 * or ?assignment=<id> for homework.
 */
v1.get(
  '/practice/session',
  requireUser,
  practice(async (c) => {
    c.header('Cache-Control', 'no-store');
    if (c.var.user.role !== 'student') throw new PracticeError(403, 'students_only');
    const q = c.req.query();
    if (q.mode === 'nonstop') {
      await requirePlus(c.env, c.var.user, 'nonstop');
      return nextQuestions(c.env.DB, c.var.user, q);
    }
    return buildSession(c.env.DB, c.var.user, { mode: q.mode ?? '', subject: q.subject, chapter: q.chapter, assignment: q.assignment, ids: q.ids });
  }),
);

/** The question image, streamed from the private bucket to students who may see it. */
v1.get('/questions/:id/image', requireUser, async (c) => {
  const acc = await questionAccess(c.env.DB, c.var.user, c.req.param('id'));
  if (!acc?.canSee || !acc.q.imageKey) return c.json({ error: 'not_found' }, 404);
  const obj = await c.env.CONTENT.get(acc.q.imageKey);
  if (!obj) return c.json({ error: 'not_found' }, 404);
  return new Response(obj.body, {
    headers: { 'Content-Type': obj.httpMetadata?.contentType ?? 'image/png', 'Cache-Control': 'private, max-age=86400', ETag: obj.httpEtag },
  });
});

/** Worked solution, split by part, plus the answer key for multiple choice. */
v1.get(
  '/questions/:id/solution',
  requireUser,
  practice(async (c) => {
    c.header('Cache-Control', 'private, no-store');
    return getSolution(c.env, c.var.user, c.req.param('id'));
  }),
);

/** Another question like this one (same question type, topic or study area): "Try a similar question". */
v1.get(
  '/questions/:id/similar',
  requireUser,
  practice(async (c) => {
    c.header('Cache-Control', 'no-store');
    const exclude = String(c.req.query('exclude') ?? '').split(',').map((x) => x.trim()).filter(Boolean).slice(0, 50);
    return similarQuestion(c.env.DB, c.var.user, c.req.param('id'), exclude);
  }),
);

/** POSTs that change a student's record must come from this site (on top of SameSite cookies). */
const sameOrigin = async (/** @type {any} */ c, /** @type {() => Promise<void>} */ next) => {
  const origin = c.req.header('Origin');
  if (origin && origin !== new URL(c.req.url).origin) return c.json({ error: 'bad_origin' }, 403);
  await next();
};

/** Records an answer: auto-marked (multiple choice) or self-marked by part (written). */
v1.post(
  '/attempts',
  sameOrigin,
  requireUser,
  practice(async (c) => {
    const b = await c.req.json().catch(() => ({}));
    if (!b.examId) return recordAttempt(c.env.DB, c.var.user, b);
    // A written question from a practice exam that's been handed in.
    await examTakesMark(c.env.DB, c.var.user, String(b.examId), String(b.questionId ?? ''));
    const r = await recordAttempt(c.env.DB, c.var.user, { ...b, mode: 'mixed', assignmentId: null });
    await markExam(c.env.DB, c.var.user, String(b.examId), String(b.questionId), r.marksAwarded ?? 0);
    return r;
  }),
);

/** Hands in homework. */
v1.post(
  '/assignments/:id/submit',
  sameOrigin,
  requireUser,
  practice(async (c) => submitHomework(c.env.DB, c.var.user, c.req.param('id'))),
);

// ---- Practice exams (/exams/) --------------------------------------------------------------
/** Papers the student can sit, areas for a custom exam, and past goes: ?subject=GEN34 */
v1.get('/exams', requireUser, practice((c) => (c.header('Cache-Control', 'no-store'), listExams(c.env.DB, c.var.user, c.req.query('subject') ?? ''))));
/** Starts one: { subject, paperId | custom: { minutes, areas, format, fresh }, timed, reading, extra }. */
v1.post('/exams', sameOrigin, requireUser, practice(async (c) => {
  const b = await c.req.json().catch(() => ({}));
  if (!b?.paperId) await requirePlus(c.env, c.var.user, 'custom_exam');
  return startExam(c.env.DB, c.var.user, b);
}));
v1.get('/exams/:id', requireUser, practice((c) => (c.header('Cache-Control', 'no-store'), examSession(c.env.DB, c.var.user, c.req.param('id')))));
/** A choice or a flag: { questionId, selectedOption?, flagged? }. */
v1.put('/exams/:id/answer', sameOrigin, requireUser, practice(async (c) => answerExam(c.env.DB, c.var.user, c.req.param('id'), await c.req.json().catch(() => ({})))));
v1.post('/exams/:id/submit', sameOrigin, requireUser, practice((c) => submitExam(c.env.DB, c.var.user, c.req.param('id'))));
v1.delete('/exams/:id', sameOrigin, requireUser, practice((c) => removeExam(c.env, c.var.user, c.req.param('id'))));

// ---- Saved working (homework and exams): ink, typed answer, photos ---------------------------
const workRef = (/** @type {any} */ c) => ({ kind: c.req.param('kind'), id: c.req.param('id'), questionId: c.req.param('q'), studentId: c.req.query('student') || null });
/** Refuses a body that says it's too big before reading it. */
const under = (/** @type {number} */ max) => async (/** @type {any} */ c, /** @type {() => Promise<void>} */ next) => {
  if (Number(c.req.header('Content-Length') ?? 0) > max) return c.json({ error: 'too_big' }, 413);
  await next();
};
v1.get('/working/:kind/:id/:q', requireUser, practice((c) => (c.header('Cache-Control', 'no-store'), getWork(c.env, c.var.user, workRef(c)))));
v1.put('/working/:kind/:id/:q', sameOrigin, under(MAX_INK), requireUser, practice(async (c) => saveWork(c.env, c.var.user, workRef(c), await c.req.text())));
v1.post('/working/:kind/:id/:q/photos', sameOrigin, under(MAX_PHOTO), requireUser, practice(async (c) => addPhoto(c.env, c.var.user, workRef(c), await c.req.arrayBuffer(), (c.req.header('Content-Type') ?? '').split(';')[0])));
v1.delete('/working/:kind/:id/:q/photos/:photo', sameOrigin, requireUser, practice((c) => removePhoto(c.env, c.var.user, workRef(c), c.req.param('photo'))));
v1.get('/working/:kind/:id/:q/photos/:photo', requireUser, async (c) => {
  try {
    const { obj, type } = await getPhoto(c.env, c.var.user, workRef(c), c.req.param('photo'));
    return new Response(obj.body, { headers: { 'Content-Type': type, 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' } });
  } catch (e) {
    if (e instanceof PracticeError || e instanceof ProfileError) return c.json({ error: e.code }, /** @type {any} */ (e.status));
    throw e;
  }
});

// ---- Private notes and problem reports ----------------------------------------------------------
v1.get('/questions/:id/note', requireUser, practice((c) => (c.header('Cache-Control', 'no-store'), getNote(c.env.DB, c.var.user, c.req.param('id')))));
v1.put('/questions/:id/note', sameOrigin, requireUser, practice(async (c) => saveNote(c.env.DB, c.var.user, c.req.param('id'), await c.req.json().catch(() => ({})))));
v1.post('/questions/:id/report', sameOrigin, requireUser, practice(async (c) => reportQuestion(c.env.DB, c.var.user, c.req.param('id'), await c.req.json().catch(() => ({})))));
v1.get('/reports', requireUser, practice((c) => (c.header('Cache-Control', 'no-store'), listReports(c.env.DB, c.var.user))));
v1.post('/reports/:id/resolve', sameOrigin, requireUser, practice((c) => resolveReport(c.env.DB, c.var.user, c.req.param('id'))));

// ---- vprepcaa Plus (the subscription) ------------------------------------------------------------

/** Runs a billing handler, turning its errors into JSON. Stripe's own message stays in the log. */
const bill = (/** @type {(c: any) => Promise<any>} */ fn) => async (/** @type {any} */ c) => {
  try {
    c.header('Cache-Control', 'no-store');
    return c.json(await fn(c));
  } catch (e) {
    if (e instanceof BillingError) return c.json({ error: e.code }, /** @type {any} */ (e.status));
    if (!(e instanceof StripeError)) throw e;
    console.error('billing: stripe', e.status, e.code, e.message);
    return c.json({ error: 'payment_unavailable' }, 502);
  }
};
const siteOrigin = (/** @type {any} */ c) => new URL(c.env.BETTER_AUTH_URL || c.req.url).origin;

/** Whether billing is on, whether the user has Plus and why, their subscription, and the prices. */
v1.get('/billing', requireUser, bill((c) => billingPage(c.env, c.var.user)));
/** Starts Stripe Checkout: { interval: 'month' | 'year' } -> { url }. */
v1.post('/billing/checkout', sameOrigin, requireUser, bill(async (c) => startCheckout(c.env, c.var.user, await c.req.json().catch(() => ({})), siteOrigin(c))));
/** Stripe's page for the card, invoices and cancelling -> { url }. */
v1.post('/billing/portal', sameOrigin, requireUser, bill((c) => openPortal(c.env, c.var.user, siteOrigin(c))));
/** Which classes cover Plus for their students (admins). */
v1.get('/billing/classes', requireUser, bill((c) => listBillingClasses(c.env, c.var.user)));
v1.put('/billing/classes/:id', sameOrigin, requireUser, bill(async (c) => setClassIncluded(c.env, c.var.user, c.req.param('id'), await c.req.json().catch(() => ({})))));
/** Called by Stripe, not by a browser: the signature is the sign-in. */
v1.post('/billing/webhook', async (c) => {
  if (!c.env.STRIPE_SECRET_KEY || !c.env.STRIPE_WEBHOOK_SECRET) return c.json({ error: 'billing_off' }, 503);
  const event = await readWebhook(await c.req.text(), c.req.header('Stripe-Signature'), c.env.STRIPE_WEBHOOK_SECRET);
  if (!event?.id) return c.json({ error: 'bad_signature' }, 400);
  return bill(async () => ({ received: true, ...(await handleEvent(c.env, event)) }))(c);
});

// ---- Question bank (the Notion bank design) -----------------------------------------

/** Runs a bank handler, turning BankError into a JSON error response. */
const bank = (/** @type {(c: any) => Promise<any>} */ fn) => async (/** @type {any} */ c) => {
  try {
    c.header('Cache-Control', 'no-store');
    return c.json(await fn(c));
  } catch (e) {
    if (e instanceof BankError) return c.json({ error: e.code }, /** @type {any} */ (e.status));
    throw e;
  }
};
const body = async (/** @type {any} */ c) => c.req.json().catch(() => ({}));

/** Subjects this user can open in the bank. */
v1.get('/bank/subjects', requireUser, bank((c) => bankSubjects(c.env.DB, c.var.user)));
/** Areas, question types, papers, chapters of a subject, and what the user may edit. */
v1.get('/bank/meta', requireUser, bank((c) => bankMeta(c.env.DB, c.var.user, c.req.query('subject') ?? '')));
/** The bank's rows for a subject (students: what they may see, with their results). */
v1.get('/bank/questions', requireUser, bank((c) => bankQuestions(c.env.DB, c.var.user, c.req.query('subject') ?? '')));
/** Star / unstar a question. */
v1.put('/bank/stars/:id', sameOrigin, requireUser, bank((c) => setStar(c.env.DB, c.var.user, c.req.param('id'), true)));
v1.delete('/bank/stars/:id', sameOrigin, requireUser, bank((c) => setStar(c.env.DB, c.var.user, c.req.param('id'), false)));
/** Editing (admins: shared bank; teachers: their school's questions). */
v1.patch('/bank/questions/:id', sameOrigin, requireUser, bank(async (c) => updateQuestion(c.env.DB, c.var.user, c.req.param('id'), await body(c))));
v1.put('/bank/questions/:id/solution', sameOrigin, requireUser, bank(async (c) => saveSolution(c.env, c.var.user, c.req.param('id'), await body(c))));
v1.put(
  '/bank/questions/:id/image',
  sameOrigin,
  requireUser,
  bank(async (c) => saveImage(c.env, c.var.user, c.req.param('id'), await c.req.arrayBuffer(), c.req.header('Content-Type') ?? '')),
);
v1.post('/bank/papers', sameOrigin, requireUser, bank(async (c) => createPaper(c.env.DB, c.var.user, await body(c))));
v1.post('/bank/questions', sameOrigin, requireUser, bank(async (c) => createQuestion(c.env.DB, c.var.user, await body(c))));
/** Taxonomy (admins): question types and study design areas. */
v1.post('/bank/types', sameOrigin, requireUser, bank(async (c) => createType(c.env.DB, c.var.user, await body(c))));
v1.patch('/bank/types/:id', sameOrigin, requireUser, bank(async (c) => updateType(c.env.DB, c.var.user, c.req.param('id'), await body(c))));
v1.post('/bank/types/:id/merge', sameOrigin, requireUser, bank(async (c) => mergeType(c.env.DB, c.var.user, c.req.param('id'), (await body(c)).into)));
v1.patch('/bank/areas/:id', sameOrigin, requireUser, bank(async (c) => updateArea(c.env.DB, c.var.user, c.req.param('id'), await body(c))));

// ---- Bound reference -----------------------------------------------------------------
// A student's questions for the exam room: added from the practice screen with one tap,
// laid out and printed from /reference/ (worker/src/lib/reference.js).

/** Runs a bound reference handler, turning ReferenceError into a JSON error response. */
const ref = (/** @type {(c: any) => Promise<any>} */ fn) => async (/** @type {any} */ c) => {
  try {
    c.header('Cache-Control', 'no-store');
    return c.json(await fn(c));
  } catch (e) {
    if (e instanceof ReferenceError) return c.json({ error: e.code }, /** @type {any} */ (e.status));
    throw e;
  }
};

/** The reference for a subject: questions by study design area, and the print settings. */
v1.get('/reference', requireUser, ref((c) => listReference(c.env.DB, c.var.user, c.req.query('subject') ?? '')));
/** Which questions are already in the reference (the practice screen's button). */
v1.get('/reference/ids', requireUser, ref((c) => referenceIds(c.env.DB, c.var.user, c.req.query('subject') ?? '')));
/** One-tap add: { questionId }. Already there -> returns it (created: false). */
v1.post('/reference/items', sameOrigin, requireUser, ref(async (c) => addItem(c.env.DB, c.var.user, await body(c))));
/** Title, area, note, what prints, size, or move up/down. */
v1.patch('/reference/items/:id', sameOrigin, requireUser, ref(async (c) => updateItem(c.env.DB, c.var.user, c.req.param('id'), await body(c))));
v1.delete('/reference/items/:id', sameOrigin, requireUser, ref((c) => removeItem(c.env, c.var.user, c.req.param('id'))));
/** A PNG snapshot of the student's working for this question. */
v1.put(
  '/reference/items/:id/working',
  sameOrigin,
  requireUser,
  ref(async (c) => saveWorking(c.env, c.var.user, c.req.param('id'), await c.req.arrayBuffer(), c.req.header('Content-Type') ?? '')),
);
v1.get('/reference/items/:id/working', requireUser, async (c) => {
  try {
    const obj = await getWorking(c.env, c.var.user, c.req.param('id'));
    return new Response(obj.body, { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'private, no-cache', ETag: obj.httpEtag } });
  } catch (e) {
    if (e instanceof ReferenceError) return c.json({ error: e.code }, /** @type {any} */ (e.status));
    throw e;
  }
});
/** Print layout for a subject (layout, paper, flow, contents, tabs, size, what prints). */
v1.put('/reference/settings', sameOrigin, requireUser, ref(async (c) => saveSettings(c.env.DB, c.var.user, c.req.query('subject') ?? '', await body(c))));

// ---- Joining a class with a code ------------------------------------------

/** Checks a class code before sign-in (shows the student which class they're joining). */
v1.get('/join/:code', async (c) => {
  const cls = await findClassByCode(getDb(c.env), normaliseCode(c.req.param('code')));
  if (!cls) return c.json({ error: 'invalid_code' }, 404);
  return c.json({ class: publicClass(cls) });
});

/**
 * Remembers a valid code across the Google redirect (signed, HttpOnly, 15 minutes).
 * The browser then starts Google sign-in; Better Auth's hooks read the cookie.
 */
v1.post('/join/start', async (c) => {
  if (!c.env.BETTER_AUTH_SECRET) return c.json({ error: 'auth_not_configured' }, 503);
  const body = await c.req.json().catch(() => ({}));
  const code = normaliseCode(body?.code);
  const cls = await findClassByCode(getDb(c.env), code);
  if (!cls) return c.json({ error: 'invalid_code' }, 404);
  c.header('Set-Cookie', await makeJoinCookie(c.env.BETTER_AUTH_SECRET, code, isHttps(c.req.url)));
  return c.json({ class: publicClass(cls) });
});

/**
 * Called by the dashboard after sign-in: confirms the enrolment from the pending code
 * (the session hook normally did it already; this is idempotent) and clears the cookie.
 */
v1.post('/join/finish', requireUser, async (c) => {
  const db = getDb(c.env);
  const code = await readJoinCode(c.env.BETTER_AUTH_SECRET, c.req.header('cookie'));
  c.header('Set-Cookie', clearJoinCookie(isHttps(c.req.url)));
  if (!code) return c.json({ joined: null });
  const cls = await findClassByCode(db, code);
  if (!cls) return c.json({ joined: null, error: 'invalid_code' });
  if (c.var.user.role !== 'student') return c.json({ joined: null, error: 'not_a_student', class: publicClass(cls) });
  const status = await enrolStudent(db, cls.id, c.var.user.id);
  return c.json({ joined: publicClass(cls), status });
});

/** A signed-in student joins another class. */
v1.post('/classes/join', requireUser, async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const db = getDb(c.env);
  const cls = await findClassByCode(db, normaliseCode(body?.code));
  if (!cls) return c.json({ error: 'invalid_code' }, 404);
  if (c.var.user.role !== 'student') return c.json({ error: 'not_a_student' }, 403);
  const status = await enrolStudent(db, cls.id, c.var.user.id);
  return c.json({ joined: publicClass(cls), status });
});

// ---- Teachers ---------------------------------------------------------------

/** Active subjects (for the profile form and creating classes). */
v1.get('/subjects', requireUser, async (c) => {
  const rows = await getDb(c.env)
    .select({ id: schema.subjects.id, code: schema.subjects.code, name: schema.subjects.name })
    .from(schema.subjects)
    .where(eq(schema.subjects.isActive, true))
    .orderBy(asc(schema.subjects.position))
    .all();
  return c.json({ subjects: rows });
});

/** Creates a class (with a join code) taught by the signed-in teacher. */
v1.post('/classes', requireUser, requireTeacher, async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const name = String(body?.name ?? '').trim();
  const academicYear = Number(body?.academicYear);
  const subjectId = String(body?.subjectId ?? '');
  if (name.length < 1 || name.length > 60) return c.json({ error: 'invalid_name' }, 400);
  if (!Number.isInteger(academicYear) || academicYear < 2020 || academicYear > 2100) return c.json({ error: 'invalid_year' }, 400);
  const db = getDb(c.env);
  const subject = await db
    .select({ id: schema.subjects.id })
    .from(schema.subjects)
    .where(and(eq(schema.subjects.id, subjectId), eq(schema.subjects.isActive, true)))
    .get();
  if (!subject) return c.json({ error: 'invalid_subject' }, 400);
  const created = await createClass(db, { name, subjectId, academicYear, createdBy: c.var.user.id });
  return c.json({ class: { id: created.id, name, academicYear, joinCode: created.joinCode } }, 201);
});

// ---- Class lists by email ------------------------------------------------------------
// Teachers add students' emails to a class; those students are put into the class when
// they sign in, without needing the code.

/** Teacher dashboard for one class: students, activity, topics, homework and latest answers. */
v1.get('/classes/:id/overview', requireUser, prof((c) => buildClassOverview(c.env.DB, c.var.user, c.req.param('id'))));
/** One student in that class: questions tried and wrong, topics, practice calendar, homework. */
v1.get('/classes/:id/students/:studentId', requireUser, prof((c) => buildStudentStats(c.env.DB, c.var.user, c.req.param('id'), c.req.param('studentId'))));

/** The student's latest goes at non-stop practice: ?subject=GEN34 */
v1.get('/practice/runs', requireUser, practice((c) => (c.header('Cache-Control', 'no-store'), myRuns(c.env.DB, c.var.user, c.req.query('subject') ?? ''))));

/** Exams and non-stop practice the class's students did by themselves: ?student=<id> for one student. */
v1.get('/classes/:id/tests', requireUser, practice((c) => (c.header('Cache-Control', 'no-store'), listClassTests(c.env.DB, c.var.user, c.req.param('id'), c.req.query('student') ?? ''))));
v1.get('/classes/:id/tests/:testId', requireUser, practice((c) => (c.header('Cache-Control', 'no-store'), classTest(c.env.DB, c.var.user, c.req.param('id'), c.req.param('testId')))));

// ---- Homework (teachers) ---------------------------------------------------------------
/** The class's homework, newest first. */
v1.get('/classes/:id/homework', requireUser, prof((c) => listHomework(c.env.DB, c.var.user, c.req.param('id'))));
/** Sets homework: { title, dueAt, instructions?, solutionsVisibility?, allowLate?, questionIds, draft? }. */
v1.post('/classes/:id/homework', sameOriginEarly, requireUser, prof(async (c) => createHomework(c.env.DB, c.var.user, c.req.param('id'), await c.req.json().catch(() => ({})))));
/** One homework with its questions. */
v1.get('/homework/:id', requireUser, prof((c) => getHomework(c.env.DB, c.var.user, c.req.param('id'))));
/** Changes details, questions (until started) or status ('published' | 'closed'). */
v1.patch('/homework/:id', sameOriginEarly, requireUser, prof(async (c) => updateHomework(c.env.DB, c.var.user, c.req.param('id'), await c.req.json().catch(() => ({})))));
/** Deletes homework nobody has handed in. */
v1.delete('/homework/:id', sameOriginEarly, requireUser, prof((c) => removeHomework(c.env.DB, c.var.user, c.req.param('id'))));

// ---- Marking (teachers) -----------------------------------------------------------------
/** Everything handed in for one homework: questions, students, answers and marks. */
v1.get('/homework/:id/marking', requireUser, prof((c) => markingSheet(c.env.DB, c.var.user, c.req.param('id'))));
/** Marks one student's homework: { marks: { [question id]: { marks, parts?, comment? } }, feedback }. */
v1.put('/homework/:id/marking/:studentId', sameOriginEarly, requireUser, prof(async (c) => saveMarking(c.env.DB, c.var.user, c.req.param('id'), c.req.param('studentId'), await c.req.json().catch(() => ({})))));
/** Gives it back to the student for another go: { feedback? }. */
v1.post('/homework/:id/marking/:studentId/reopen', sameOriginEarly, requireUser, prof(async (c) => reopenHomework(c.env.DB, c.var.user, c.req.param('id'), c.req.param('studentId'), await c.req.json().catch(() => ({})))));

// ---- Class notices, SAC and exam dates (teachers) -------------------------------------------
v1.get('/classes/:id/notices', requireUser, prof((c) => listNotices(c.env.DB, c.var.user, c.req.param('id'))));
v1.post('/classes/:id/notices', sameOriginEarly, requireUser, prof(async (c) => addNotice(c.env.DB, c.var.user, c.req.param('id'), await c.req.json().catch(() => ({})))));
v1.patch('/notices/:id', sameOriginEarly, requireUser, prof(async (c) => editNotice(c.env.DB, c.var.user, c.req.param('id'), await c.req.json().catch(() => ({})))));
v1.delete('/notices/:id', sameOriginEarly, requireUser, prof((c) => removeNotice(c.env.DB, c.var.user, c.req.param('id'))));

/** The class's email list (who has joined) and its students. */
v1.get('/classes/:id/invites', requireUser, prof((c) => listInvites(c.env.DB, c.var.user, c.req.param('id'))));
/** Adds emails (pasted text or a list). Existing student accounts join straight away. */
v1.post('/classes/:id/invites', sameOriginEarly, requireUser, prof(async (c) => addInvites(c.env.DB, c.var.user, c.req.param('id'), await c.req.json().catch(() => ({})))));
/** Removes an email from the list (a student already in the class stays in it). */
v1.delete('/classes/:id/invites/:inviteId', sameOriginEarly, requireUser, prof((c) => removeInvite(c.env.DB, c.var.user, c.req.param('id'), c.req.param('inviteId'))));
