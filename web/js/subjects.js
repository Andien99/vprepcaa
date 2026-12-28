// Subjects shared by the student pages: each subject's colour (General Wattle blue,
// Methods petrol, Chemistry amber, and so on; students can choose their own),
// its Units 3&4 study design (areas of study and their dot points, as in the Wattle
// onboarding at /welcome/buddy/), and what the student has said their class has covered.

/** Which study design a subject code is: 0 General, 1 Methods, 2 Specialist, 3 Foundation, 4 Chemistry, 5 Physics, -1 unknown. */
export function subjectKind(/** @type {string} */ code) {
  const c = String(code ?? '').toUpperCase();
  return c.startsWith('GEN') ? 0 : c.startsWith('MM') || c.startsWith('METH') ? 1 : c.startsWith('SPEC') || c.startsWith('SM') ? 2
    : c.startsWith('FOUND') || c.startsWith('FM') ? 3 : c.startsWith('CHEM') ? 4 : c.startsWith('PHYS') ? 5 : -1;
}

/** Default colour and short name for each kind of subject. The colour themes the whole
 *  dashboard (header, hero, buttons) when that subject is picked, so each is deep enough
 *  for white text. Students can pick their own (setTheme). */
const KINDS = [
  { colour: '#1570ff', short: 'General' },
  { colour: '#0f766e', short: 'Methods' },
  { colour: '#6a5ae0', short: 'Specialist' },
  { colour: '#138f83', short: 'Foundation' },
  { colour: '#b8730d', short: 'Chemistry' },
  { colour: '#d4571f', short: 'Physics' },
];
const OTHER = '#1570ff';

/** Colours offered in the theme picker. */
export const THEME_SWATCHES = ['#1570ff', '#0f766e', '#6a5ae0', '#138f83', '#b8730d', '#d4571f', '#d63a6a', '#2e7d32', '#0b7fab', '#8e44ad', '#c0392b', '#37474f'];

/** hex colour mixed with white (t > 0) or black (t < 0), t in -1..1. */
export function shade(/** @type {string} */ hex, /** @type {number} */ t) {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => Math.round(t >= 0 ? c + (255 - c) * t : c * (1 + t)));
  return `#${ch.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

const THEME_KEY = 'vprepcaa.themes';
const DIRTY_KEY = 'vprepcaa.prefsDirty';
/** Colours and covered ticks also go to the server with the other settings (prefs.js). Pages
 *  without prefs.js leave this mark, so the next page that has it sends them. */
export const prefsDirty = () => {
  try {
    return localStorage.getItem(DIRTY_KEY) === '1';
  } catch {
    return false;
  }
};
export function markPrefsDirty(/** @type {boolean} */ on) {
  try {
    if (on) localStorage.setItem(DIRTY_KEY, '1');
    else localStorage.removeItem(DIRTY_KEY);
  } catch {
    /* private mode */
  }
}
function changed() {
  markPrefsDirty(true);
  document.dispatchEvent(new CustomEvent('prefs:changed'));
}
/** @returns {Record<string, string>} the student's own colours, by subject code */
export function getThemes() {
  try {
    return JSON.parse(localStorage.getItem(THEME_KEY) ?? '{}') ?? {};
  } catch {
    return {};
  }
}
/** Saves a colour for one subject; null goes back to the default. */
export function setTheme(/** @type {string} */ code, /** @type {string | null} */ hex) {
  const all = getThemes();
  if (hex && /^#[0-9a-f]{6}$/i.test(hex)) all[code] = hex.toLowerCase();
  else delete all[code];
  try {
    localStorage.setItem(THEME_KEY, JSON.stringify(all));
  } catch {
    /* private mode */
  }
  changed();
}
/** All of them at once, from the server (prefs.js). */
export function replaceThemes(/** @type {Record<string, string>} */ all) {
  try {
    localStorage.setItem(THEME_KEY, JSON.stringify(all));
  } catch {
    /* private mode */
  }
}
export const defaultColour = (/** @type {string} */ code) => KINDS[subjectKind(code)]?.colour ?? OTHER;

/** @returns {{ colour: string, soft: string, short: string, custom: boolean }} */
export function subjectStyle(/** @type {string} */ code, /** @type {string} */ name = '') {
  const own = getThemes()[code];
  const colour = own ?? defaultColour(code);
  const dark = document.documentElement.dataset.theme === 'dark';
  return { colour, soft: shade(colour, dark ? -0.7 : 0.88), short: KINDS[subjectKind(code)]?.short ?? name.replace(/ Units 3&4$/, ''), custom: !!own };
}

/** Units 3&4 study designs (VCAA: Maths 2023-2027, Chemistry and Physics 2024-2027). Same lists as the onboarding. */
export const STUDY_DESIGNS = [
  [ // General Mathematics
    {u:'Unit 3', t:'Data analysis', c:['Data distributions','Associations between two variables','Linear regression & residuals','Time series & smoothing']},
    {u:'Unit 3', t:'Recursion & finance', c:['Recurrence relations','Depreciation','Compound interest','Reducing balance loans','Annuities & perpetuities','Investments with additions']},
    {u:'Unit 4', t:'Matrices', c:['Matrix arithmetic','Binary & permutation matrices','Communication & dominance','Inverses & simultaneous equations','Transition matrices']},
    {u:'Unit 4', t:'Networks', c:['Graphs & networks basics','Euler & Hamiltonian paths','Shortest paths & spanning trees','Network flow','Matching & allocation','Critical path analysis']},
  ],
  [ // Mathematical Methods
    {u:'AOS 1', t:'Functions & graphs', c:['Transformations','Polynomial functions','Exponential & log functions','Circular functions','Inverse & composite functions']},
    {u:'AOS 2', t:'Algebra', c:['Solving equations','Simultaneous & literal equations','Composite & inverse algebra','Functional equations']},
    {u:'AOS 3', t:'Calculus', c:['Rules of differentiation','Tangents & stationary points','Optimisation & rates of change','Antidifferentiation','Definite integrals & area','Average value']},
    {u:'AOS 4', t:'Probability & stats', c:['Discrete random variables','Binomial distribution','Continuous random variables','Normal distribution','Sample proportions & confidence intervals']},
  ],
  [ // Specialist Mathematics
    {u:'AOS 1', t:'Logic & proof', c:['Direct proof & contrapositive','Proof by contradiction','Mathematical induction','Quantifiers & counterexamples']},
    {u:'AOS 2', t:'Functions & graphs', c:['Rational functions','Reciprocal circular functions','Inverse circular functions']},
    {u:'AOS 3', t:'Complex numbers', c:['Polar form','De Moivre’s theorem','Roots of complex numbers','Regions in the complex plane','Factorising polynomials']},
    {u:'AOS 4', t:'Calculus', c:['Implicit differentiation','Integration techniques','Volumes & arc length','Differential equations','Kinematics']},
    {u:'AOS 5', t:'Vectors', c:['Vectors in 3D','Lines & planes','Vector calculus & motion']},
    {u:'AOS 6', t:'Probability & stats', c:['Linear combinations of random variables','Sample means','Confidence intervals','Hypothesis testing']},
  ],
  [ // Foundation Mathematics
    {u:'AOS 1', t:'Algebra & number', c:['Formulas & substitution','Linear relations','Rates & ratios']},
    {u:'AOS 2', t:'Data & statistics', c:['Collecting & displaying data','Summary statistics','Interpreting data in context']},
    {u:'AOS 3', t:'Money maths', c:['Budgets & wages','Interest & loans','Comparing purchases']},
    {u:'AOS 4', t:'Space & measurement', c:['Units & conversions','Area, volume & capacity','Scale drawings & maps']},
  ],
  [ // Chemistry
    {u:'Unit 3 · AOS 1', t:'Energy options', c:['Carbon-based fuels','Measuring energy changes','Galvanic & fuel cells']},
    {u:'Unit 3 · AOS 2', t:'Rate & yield', c:['Rates of reaction','Extent of reaction (equilibrium)','Electrolysis']},
    {u:'Unit 4 · AOS 1', t:'Organic synthesis', c:['Structure, naming & properties','Reactions of organic compounds','Synthetic pathways']},
    {u:'Unit 4 · AOS 2', t:'Organic analysis', c:['Laboratory analysis','Instrumental analysis','Medicinal chemistry']},
    {u:'Unit 4 · AOS 3', t:'Investigation poster', c:['Investigation design','Scientific evidence','Science communication']},
  ],
  [ // Physics
    {u:'Unit 3 · AOS 1', t:'Motion in 2D', c:['Newton’s laws','Projectile motion','Circular motion','Force, energy & mass']},
    {u:'Unit 3 · AOS 2', t:'Fields', c:['Fields & interactions','Effects of fields','Applying field concepts']},
    {u:'Unit 3 · AOS 3', t:'Electricity generation', c:['Generating electricity','Transmitting electricity']},
    {u:'Unit 4 · AOS 1', t:'Light & matter', c:['Light as a wave','Light as a particle','Special relativity','Energy & mass']},
    {u:'Unit 4 · AOS 2', t:'Investigation', c:['Investigation design','Scientific evidence','Science communication']},
  ],
];

/** @returns {{ u: string, t: string, c: string[] }[] | null} */
export const studyDesign = (/** @type {string} */ code) => STUDY_DESIGNS[subjectKind(code)] ?? null;

// ---- What the class has covered (kept on this device, and with the settings on the server) ------------------------------------
// { [subject code]: boolean[][] }, one array per area of study, one flag per dot point.
// The onboarding writes the same key; older onboardings kept it, by subject position, in
// vprepcaa.buddy.coverage, which coveredFrom() can bring across.
const KEY = 'vprepcaa.covered';

/** @returns {Record<string, boolean[][]>} */
function readAll() {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {};
  } catch {
    return {};
  }
}
export function hasCovered() {
  try {
    return localStorage.getItem(KEY) != null;
  } catch {
    return true; // no storage: nothing to bring across
  }
}

/** The ticks for one subject, shaped to its study design (missing ticks are false). */
export function getCovered(/** @type {string} */ code) {
  const sd = studyDesign(code);
  if (!sd) return [];
  const saved = readAll()[code] ?? [];
  return sd.map((a, ai) => a.c.map((_, ci) => !!saved[ai]?.[ci]));
}
export function setCovered(/** @type {string} */ code, /** @type {boolean[][]} */ ticks) {
  const all = readAll();
  all[code] = ticks;
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    /* private mode: nothing kept */
  }
  changed();
}
export const allCovered = () => readAll();
/** All of them at once, from the server (prefs.js). */
export function replaceCovered(/** @type {Record<string, boolean[][]>} */ all) {
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    /* private mode */
  }
}
/** Covered dot points out of all of them, for one subject. */
export function coveredCount(/** @type {string} */ code) {
  const flat = getCovered(code).flat();
  return { done: flat.filter(Boolean).length, total: flat.length };
}

export function hasOldOnboarding() {
  try {
    return localStorage.getItem('vprepcaa.buddy') != null;
  } catch {
    return false;
  }
}

/** Brings the old onboarding's ticks (by subject position in /api/v1/subjects) across, once. */
export function coveredFrom(/** @type {{ code: string }[]} */ subjects) {
  if (hasCovered()) return;
  let old;
  try {
    old = JSON.parse(localStorage.getItem('vprepcaa.buddy') ?? 'null')?.coverage;
  } catch {
    return;
  }
  if (!old) return;
  /** @type {Record<string, boolean[][]>} */ const all = {};
  for (const [i, ticks] of Object.entries(old)) if (subjects[+i] && Array.isArray(ticks)) all[subjects[+i].code] = ticks;
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    /* ignore */
  }
}

// ---- Units and areas of study (study_areas) --------------------------------------------------
// The question bank's study areas, named the way the VCAA study design does: Unit and AOS.
// General's areas are Unit 3 (data, recursion) and Unit 4 (matrices, networks); Methods and
// Specialist are taught as Units 3 & 4 together; Chemistry's codes already say U3A1 etc.
const GENERAL_AOS = /** @type {Record<string, [number, number]>} */ ({ DATA: [3, 1], RECUR: [3, 2], MATRIX: [4, 1], NETWORK: [4, 2] });

/** { unit: 'Unit 3' | 'Units 3 & 4' | 'Other', aos: 'AOS 1' | '', title } for a study area. */
export function areaLabel(/** @type {string} */ subjectCode, /** @type {{ code: string, name: string }} */ area) {
  const code = area.code.toUpperCase();
  const title = area.name.replace(/^U\d\s*/i, '').replace(/^AoS\s*\d+\s*/i, '').replace(/\s+and\s+/g, ' & ').replace(/^./, (c) => c.toUpperCase());
  const g = subjectKind(subjectCode) === 0 ? GENERAL_AOS[code] : null;
  if (g) return { unit: `Unit ${g[0]}`, aos: `AOS ${g[1]}`, title };
  let m = code.match(/^U(\d)A(\d)$/);
  if (m) return { unit: `Unit ${m[1]}`, aos: `AOS ${m[2]}`, title };
  m = code.match(/^AOS(\d)$/);
  if (m) return { unit: 'Units 3 & 4', aos: `AOS ${m[1]}`, title };
  return { unit: 'Other', aos: '', title };
}
