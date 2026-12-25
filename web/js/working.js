// Working that's saved with homework and practice exams: ink from the pad, a typed answer and
// photos of paper working (/api/v1/working/). Saves by itself a moment after the student
// stops. Teachers and handed-in work use the read-only view.
import { drawInk } from './ink.js';

/** @typedef {{ strokes: import('./ink.js').Stroke[], typed: string, photos: { id: string }[] }} Work */
/** @typedef {(path: string, init?: RequestInit) => Promise<{ status: number, data: any }>} Api */

export const emptyWork = () => /** @type {Work} */ ({ strokes: [], typed: '', photos: [] });
export const hasWork = (/** @type {Work | undefined} */ w) => !!w && !!(w.strokes.length || w.typed.trim() || w.photos.length);
const esc = (/** @type {string} */ s) => s.replace(/[&<>]/g, (c) => /** @type {Record<string, string>} */ ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
const CAMERA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h3l1.6-2.5h6.8L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="3.6"/></svg>';
const KEYS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 10h.01M11 10h.01M15 10h.01M8 14h8"/></svg>';

/** A photo no wider or taller than 1800px, as a JPEG, so a phone photo uploads quickly. */
async function shrink(/** @type {File} */ file) {
  const img = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const k = Math.min(1, 1800 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * k);
  c.height = Math.round(img.height * k);
  const ctx = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return /** @type {Promise<Blob | null>} */ (new Promise((r) => c.toBlob(r, 'image/jpeg', 0.84)));
}

/** Shows a photo full size. */
export function zoomPhoto(/** @type {string} */ src) {
  const d = document.createElement('dialog');
  d.className = 'wk-zoom';
  d.setAttribute('aria-label', 'Photo of working');
  const img = document.createElement('img');
  img.src = src;
  img.alt = 'Photo of working';
  d.append(img);
  d.addEventListener('click', () => d.close());
  d.addEventListener('close', () => d.remove());
  document.body.append(d);
  d.showModal();
}

/**
 * Read-only working: the ink on white paper, what was typed, and the photos.
 * @param {HTMLElement} host
 * @param {Work} w
 * @param {(photoId: string) => string} photoUrl
 */
export function showWork(host, w, photoUrl) {
  host.className = 'wk-ro';
  host.innerHTML = hasWork(w)
    ? `${w.strokes.length ? '<canvas role="img" aria-label="Handwritten working"></canvas>' : ''}${w.typed.trim() ? `<div class="typed">${esc(w.typed)}</div>` : ''}${w.photos.length ? `<div class="wk-photos">${w.photos.map((p, i) => `<div class="wk-ph"><img src="${photoUrl(p.id)}" alt="Photo ${i + 1} of working" tabindex="0" role="button"></div>`).join('')}</div>` : ''}`
    : '<p class="muted small">No working was saved for this question.</p>';
  const c = host.querySelector('canvas');
  if (c) drawInk(c, w.strokes);
  wireZoom(host);
}
function wireZoom(/** @type {HTMLElement} */ host) {
  host.querySelectorAll('.wk-ph img').forEach((/** @type {any} */ i) => {
    i.onclick = () => zoomPhoto(i.src);
    i.onkeydown = (/** @type {KeyboardEvent} */ e) => e.key === 'Enter' && zoomPhoto(i.src);
  });
}

/** Loads, autosaves and adds photos for every question of one homework or exam. */
export class WorkStore {
  /**
   * @param {'homework' | 'exam'} kind
   * @param {string} id
   * @param {Api} api
   */
  constructor(kind, id, api) {
    this.base = `/api/v1/working/${kind}/${encodeURIComponent(id)}/`;
    this.api = api;
    /** @type {Map<string, Work>} */ this.works = new Map();
    /** @type {Map<string, any>} */ this.timers = new Map();
    /** @type {Map<string, 'saving' | 'saved' | 'bad' | 'closed'>} */ this.states = new Map();
    /** Told when a question's saving state changes. @type {(questionId: string) => void} */
    this.onState = () => {};
    addEventListener('pagehide', () => this.flush(true));
    addEventListener('beforeunload', (e) => {
      if ([...this.states.values()].includes('bad')) e.preventDefault();
    });
  }
  url(/** @type {string} */ q) {
    return this.base + encodeURIComponent(q);
  }
  photoUrl(/** @type {string} */ q, /** @type {string} */ id) {
    return id.startsWith('data:') || id.startsWith('blob:') ? id : `${this.url(q)}/photos/${encodeURIComponent(id)}`;
  }
  get(/** @type {string} */ q) {
    let w = this.works.get(q);
    if (!w) this.works.set(q, (w = emptyWork()));
    return w;
  }
  /** From the server, once per question. Returns false if it couldn't be read. */
  async load(/** @type {string} */ q) {
    if (this.works.has(q)) return true;
    const { status, data } = await this.api(this.url(q));
    if (status !== 200) return false;
    if (!this.works.has(q)) this.works.set(q, { strokes: data.strokes ?? [], typed: data.typed ?? '', photos: data.photos ?? [] });
    return true;
  }
  /** Something changed: save it soon. */
  changed(/** @type {string} */ q) {
    clearTimeout(this.timers.get(q));
    this.timers.set(q, setTimeout(() => this.save(q), 1200));
    this.set(q, 'saving');
  }
  set(/** @type {string} */ q, /** @type {'saving' | 'saved' | 'bad' | 'closed'} */ s) {
    this.states.set(q, s);
    this.onState(q);
  }
  async save(/** @type {string} */ q, keepalive = false) {
    clearTimeout(this.timers.get(q));
    this.timers.delete(q);
    const w = this.get(q);
    const body = JSON.stringify({ strokes: w.strokes, typed: w.typed });
    // Browsers cap requests that outlive the page at 64 KB; bigger ones are sent normally.
    const { status } = await this.api(this.url(q), { method: 'PUT', body, keepalive: keepalive && body.length < 60_000 }).catch(() => ({ status: 0 }));
    if (this.timers.has(q)) return; // changed again meanwhile
    this.set(q, status === 200 ? 'saved' : status === 409 ? 'closed' : 'bad');
    // Offline: try again until it goes through.
    if (status !== 200 && status !== 409) this.timers.set(q, setTimeout(() => this.save(q), 8000));
  }
  /** Sends anything still waiting now. */
  async flush(keepalive = false) {
    await Promise.all([...this.timers.keys()].map((q) => this.save(q, keepalive)));
    return ![...this.states.values()].includes('bad');
  }
  /** @returns {Promise<string>} '' when added, else what went wrong */
  async addPhoto(/** @type {string} */ q, /** @type {File} */ file) {
    if (this.get(q).photos.length >= 4) return 'Up to 4 photos for each question.';
    const blob = await shrink(file).catch(() => null);
    if (!blob) return "That file isn't a photo we can read. Try a JPEG or PNG.";
    const { status, data } = await this.api(`${this.url(q)}/photos`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: blob }).catch(() => ({ status: 0, data: null }));
    if (status !== 200) return status === 409 && data?.error !== 'too_many_photos' ? "It's been handed in, so photos can't be added." : 'The photo did not upload. Check your connection and try again.';
    this.get(q).photos = [...this.get(q).photos, data.photo];
    return '';
  }
  async removePhoto(/** @type {string} */ q, /** @type {string} */ id) {
    const { status, data } = await this.api(`${this.url(q)}/photos/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => ({ status: 0, data: null }));
    if (status === 200) this.get(q).photos = data.photos;
    return status === 200;
  }
}

/**
 * Under the ink pad: type instead, add photos, and whether it's saved.
 * @param {HTMLElement} host
 * @param {WorkStore} store
 * @param {string} q question id
 * @param {{ toast: (text: string, ok?: boolean) => void }} o
 */
export function mountWorkTools(host, store, q, o) {
  const w = store.get(q);
  host.innerHTML = `<div class="wk-photos"></div>
    <textarea class="wk-typed" maxlength="8000" placeholder="Type your answer or working" aria-label="Typed working" ${w.typed ? '' : 'hidden'}></textarea>
    <div class="wk-more"><button type="button" class="wk-btn" data-type ${w.typed ? 'hidden' : ''}>${KEYS}Type it</button>
      <label class="wk-btn">${CAMERA}<span>Add photos of paper working</span><input type="file" accept="image/*" multiple></label><span class="wk-st" role="status"></span></div>`;
  const $ = (/** @type {string} */ s) => /** @type {any} */ (host.querySelector(s));
  const area = $('.wk-typed');
  area.value = w.typed;
  area.addEventListener('input', () => {
    store.get(q).typed = area.value;
    store.changed(q);
  });
  $('[data-type]').addEventListener('click', () => {
    area.hidden = false;
    $('[data-type]').hidden = true;
    area.focus();
  });
  const photos = () => {
    $('.wk-photos').innerHTML = store.get(q).photos.map((p, i) => `<div class="wk-ph"><img src="${store.photoUrl(q, p.id)}" alt="Photo ${i + 1} of working" tabindex="0" role="button"><button type="button" data-rm="${i}" aria-label="Remove photo ${i + 1}">×</button></div>`).join('');
    wireZoom(host);
    host.querySelectorAll('[data-rm]').forEach((/** @type {any} */ b) =>
      b.addEventListener('click', async () => {
        b.disabled = true;
        if (!(await store.removePhoto(q, store.get(q).photos[Number(b.dataset.rm)].id))) o.toast('Could not remove the photo. Try again.', false);
        photos();
      }),
    );
  };
  photos();
  const input = $('input[type=file]');
  input.addEventListener('change', async () => {
    const files = [...input.files];
    input.value = '';
    for (const [i, f] of files.entries()) {
      status(`Adding photo ${i + 1} of ${files.length}…`);
      const err = await store.addPhoto(q, f);
      if (err) {
        o.toast(err, false);
        break;
      }
      photos();
    }
    state();
  });
  const status = (/** @type {string} */ t, bad = false) => {
    const el = $('.wk-st');
    if (!el) return;
    el.textContent = t;
    el.classList.toggle('bad', bad);
  };
  const state = () => {
    const s = store.states.get(q) ?? (hasWork(store.get(q)) ? 'saved' : '');
    status({ saving: 'Saving…', saved: 'Working saved', bad: 'Not saved yet. Trying again…', closed: "Can't be changed now", '': '' }[s] ?? '', s === 'bad');
  };
  store.onState = (id) => id === q && host.isConnected && state();
  state();
}
