/* Wheekly — ui.js
   DOM helpers, icons, sheets, toast, image compression. No data access. */
import { esc } from './text.js';
import { fmtGrams, fmtShort, fmtDate, uid, formSnapshot } from './model.js';
import { t, num } from './i18n/index.js';
import { reloadPlan } from './update.js';

export { esc };

/** Escaped translation — the safe form for any HTML string built here. */
export const T = (key, params) => esc(t(key, params));

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

export { uid };

/* ------------------------------------------------------------------ */
/* object URLs                                                         */
/* ------------------------------------------------------------------ */
import { blobURL, revokeUrls } from './bloburls.js';
export { blobURL, revokeUrls };
/* one avatar component for every Chon, everywhere */
export { pigAvatar, faceSvg } from './avatar.js';

/* ------------------------------------------------------------------ */
/* tiny event bus (data layer never imports views)                     */
/* ------------------------------------------------------------------ */
export function emit(name, detail) {
  document.dispatchEvent(new CustomEvent(name, { detail }));
}
export function on(name, fn) {
  document.addEventListener(name, fn);
}

/* ------------------------------------------------------------------ */
/* toast                                                               */
/* ------------------------------------------------------------------ */
const toastEl = () => document.getElementById('toast');

export function toast(msg, opts = {}) {
  const el = toastEl();
  if (!el) return;
  const { action, onAction, timeout = 2600 } = opts;
  el.innerHTML = `<span>${esc(msg)}</span>`;
  el.classList.add('with-action');
  if (action) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'toast-btn';
    btn.textContent = action;
    btn.addEventListener('click', () => {
      hideToast();
      if (onAction) onAction();
    });
    el.appendChild(btn);
  } else {
    el.classList.remove('with-action');
  }
  el.classList.add('show');
  clearTimeout(toast._t);
  /* timeout: 0 keeps the message until the person acts on it (stale tab). */
  if (timeout > 0) toast._t = setTimeout(hideToast, timeout);
}

export function hideToast() {
  const el = toastEl();
  if (!el) return;
  clearTimeout(toast._t);
  el.classList.remove('show');
}

/* ------------------------------------------------------------------ */
/* central error handling — every write funnels through here           */
/* ------------------------------------------------------------------ */
export function reportError(err, fallback = t('error.generic')) {
  console.error('Wheekly:', err);
  const name = err && err.name;
  if (name === 'QuotaExceededError') {
    toast(t('error.quota'));
  } else if (name === 'InvalidStateError' || name === 'AbortError') {
    toast(t('error.busy'));
  } else if (name === 'VersionError') {
    toast(t('error.version'));
  } else {
    toast(`${fallback}. ${t('error.nothing_saved')}`);
  }
  emit('wheekly:error', err);
}

/** Run an async write; on failure show one clear toast and return null. */
export async function guarded(fn, fallback) {
  try {
    return await fn();
  } catch (err) {
    reportError(err, fallback);
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* icons                                                               */
/* ------------------------------------------------------------------ */
export const ICONS = {
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="M4.5 12.5 9.5 17.5 19.5 6.5"/>',
  chevron: '<path d="m9 5 7 7-7 7"/>',
  back: '<path d="M15 5 8 12l7 7"/>',
  more: '<circle cx="5.5" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="18.5" cy="12" r="1.4" fill="currentColor" stroke="none"/>',
  edit: '<path d="M4 20h4l10-10-4-4L4 16Z"/><path d="m14.5 5.5 4 4"/>',
  trash: '<path d="M4 7h16"/><path d="M9 7V4.5h6V7"/><path d="M6.5 7 7.6 20h8.8L17.5 7"/><path d="M10 11v5.5M14 11v5.5"/>',
  camera: '<path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1L9 4h6l1.5 2h1A2.5 2.5 0 0 1 20 8.5v8A2.5 2.5 0 0 1 17.5 19h-11A2.5 2.5 0 0 1 4 16.5Z"/><circle cx="12" cy="12.5" r="3.5"/>',
  pdf: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5"/><path d="M9 13h6M9 17h4"/>',
  scale: '<path d="M12 4v3"/><rect x="3.5" y="7" width="17" height="13" rx="4"/><path d="M8.4 13.1a4.2 4.2 0 0 1 7.2 0"/><circle cx="12" cy="13.6" r="1.4"/>',
  heart: '<path d="M20.4 5.9a5 5 0 0 0-7.1 0L12 7.2l-1.3-1.3a5 5 0 1 0-7.1 7.1L12 21l8.4-8a5 5 0 0 0 0-7.1Z"/>',
  alert: '<path d="M12 8v5"/><circle cx="12" cy="16.6" r=".9" fill="currentColor" stroke="none"/><path d="M10.3 3.9 2.6 17.2A2 2 0 0 0 4.3 20h15.4a2 2 0 0 0 1.7-2.8L13.7 3.9a2 2 0 0 0-3.4 0Z"/>',
  download: '<path d="M12 4v11"/><path d="m7 11 5 5 5-5"/><path d="M5 20h14"/>',
  upload: '<path d="M12 16V5"/><path d="m7 9 5-5 5 5"/><path d="M5 20h14"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M8 3v4M16 3v4M3.5 10h17"/>',
  pill: '<rect x="2.5" y="8" width="19" height="8" rx="4"/><path d="M12 8v8"/>',
  pig: '<circle cx="8" cy="6" r="2.2"/><circle cx="16" cy="6" r="2.2"/><path d="M12 8.4c-3.1 0-5.6 2.9-5.6 6.4 0 2.9 2.1 4.9 5.6 4.9s5.6-2 5.6-4.9c0-3.5-2.5-6.4-5.6-6.4Z"/>',
  scissors: '<circle cx="6" cy="18" r="2.6"/><circle cx="18" cy="18" r="2.6"/><path d="M8.1 16.1 18.5 4M15.9 16.1 5.5 4"/>',
  basket: '<path d="M4 10h16l-1.6 8.4a2 2 0 0 1-2 1.6H7.6a2 2 0 0 1-2-1.6Z"/><path d="M8.5 10 12 4l3.5 6"/><path d="M9.5 14v2.5M14.5 14v2.5"/>',
  receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2Z"/><path d="M9 7.5h6M9 11h6M9 14.5h3"/>',
  home: '<path d="M3.5 10.4 12 3.5l8.5 6.9V20a1 1 0 0 1-1 1h-5v-6h-5v6h-5a1 1 0 0 1-1-1Z"/>',
  chart: '<path d="M4 19V5M4 19h16"/><path d="m7 15 4-4 3 2 5-6"/>',
  leaf: '<path d="M20 4s-2 9-7.5 12.5S5 20 5 20s-.5-4 2-7.5S14 6 20 4Z"/><path d="M4 20c0-5 4-9 9-11"/>',
  pause: '<rect x="7" y="5" width="3.6" height="14" rx="1.2"/><rect x="13.4" y="5" width="3.6" height="14" rx="1.2"/>',
  play: '<path d="M8 5.5v13l11-6.5Z"/>',
  archive: '<rect x="3.5" y="4.5" width="17" height="4" rx="1.5"/><path d="M5 8.5V19a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8.5"/><path d="M10 12h4"/>',
  note: '<path d="M5 5.5A1.5 1.5 0 0 1 6.5 4h8L19 8.5v10a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 18.5Z"/><path d="M14 4v5h5"/>',
};

export function icon(name, cls = '') {
  return `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] || ''}</svg>`;
}

/* ------------------------------------------------------------------ */
/* small render helpers                                                */
/* ------------------------------------------------------------------ */
export function pageHead(title, sub) {
  return `<div class="page-head"><div><h1>${esc(title)}</h1>${sub ? `<p>${esc(sub)}</p>` : ''}</div></div>`;
}

/* SVG chart: last 8 weigh-ins. `interactive` makes each point a button that
   opens that weigh-in for editing. */
export function weightChart(points, opts = {}) {
  if (!points.length) {
    return `<div class="empty chart-empty"><span class="empty-art">${icon('chart')}</span>${esc(t('chart.empty'))}</div>`;
  }
  const pts = points.slice(-8);
  const W = 320, H = 160, L = 14, R = 14, T = 24, B = 30;
  const xs = pts.map((p, i) => (pts.length === 1 ? W / 2 : L + (i * (W - L - R)) / (pts.length - 1)));
  let min = Math.min(...pts.map((p) => p.grams));
  let max = Math.max(...pts.map((p) => p.grams));
  if (max - min < 40) { min -= 20; max += 20; }
  const padY = (max - min) * 0.18;
  min -= padY; max += padY;
  const y = (g) => T + (1 - (g - min) / (max - min)) * (H - T - B);
  const xy = pts.map((p, i) => [xs[i], y(p.grams)]);

  let line = `M${xy[0][0].toFixed(1)},${xy[0][1].toFixed(1)}`;
  if (xy.length === 2) {
    line += ` L${xy[1][0].toFixed(1)},${xy[1][1].toFixed(1)}`;
  } else {
    for (let i = 0; i < xy.length - 1; i++) {
      const [x0, y0] = xy[i], [x1, y1] = xy[i + 1];
      const mx = (x0 + x1) / 2;
      line += ` C${mx.toFixed(1)},${y0.toFixed(1)} ${mx.toFixed(1)},${y1.toFixed(1)} ${x1.toFixed(1)},${y1.toFixed(1)}`;
    }
  }
  const dots = xy.map(([cx, cy], i) => {
    const p = pts[i];
    const last = i === xy.length - 1;
    const visible = `<circle class="dot${last ? ' last' : ''}" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${last ? 4.6 : 3.4}"/>`;
    if (!opts.interactive || !p.id) return visible;
    return `<g class="chart-point" data-action="edit-weight" data-weight="${esc(p.id)}" tabindex="0" role="button" aria-label="${esc(t('chart.edit_aria', { grams: fmtGrams(p.grams), date: fmtDate(p.at) }))}">
      <circle class="dot-hit" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="28"/>${visible}</g>`;
  }).join('');
  const first = pts[0], last = pts[pts.length - 1];
  const lastVal = `<text class="point-label" x="${Math.min(W - R, Math.max(R, xy[xy.length - 1][0])).toFixed(1)}" y="${Math.max(12, xy[xy.length - 1][1] - 12).toFixed(1)}" text-anchor="${xy.length > 4 ? 'end' : 'middle'}">${fmtGrams(last.grams)} g</text>`;
  const firstVal = (xy.length > 1 && Math.abs(xy[0][0] - xy[xy.length - 1][0]) > 70)
    ? `<text class="point-label" x="${xy[0][0].toFixed(1)}" y="${Math.max(12, xy[0][1] - 12).toFixed(1)}" text-anchor="start">${fmtGrams(first.grams)} g</text>`
    : '';
  const dateLabels = xy.length > 1
    ? `<text x="${L}" y="${H - 8}" text-anchor="start">${esc(fmtShort(first.at))}</text>
       <text x="${W - R}" y="${H - 8}" text-anchor="end">${esc(fmtShort(last.at))}</text>`
    : `<text x="${W / 2}" y="${H - 8}" text-anchor="middle">${esc(fmtShort(last.at))}</text>`;
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(t('chart.trend_aria', { points: pts.map((p) => t('chart.point', { grams: fmtGrams(p.grams), date: fmtShort(p.at) })).join(', ') }))}">
    <path class="grid" d="M${L},${H - B} H${W - R}"/>
    <path class="line" d="${line}"/>
    ${dots}${firstVal}${lastVal}
    ${dateLabels}
  </svg>`;
}

export function deltaChip(delta) {
  if (delta == null) return '';
  if (delta === 0) return `<span class="delta">${esc(t('delta.none'))}</span>`;
  const cls = delta < 0 ? 'down' : 'up';
  const arrow = delta < 0 ? '↓' : '↑';
  return `<span class="delta ${cls}">${arrow} ${fmtGrams(Math.abs(delta))} g</span>`;
}

export function alertBlock(alert, pigName, opts = {}) {
  if (!alert) return '';
  if (opts.compact) {
    /* fmtShort already ends with a dot in French ("18 nov."), so the tail is
       collapsed to a single full stop. */
    const tail = t('alert.compact_tail', { date: fmtShort(alert.from.at) }).replace(/\.\s*\.$/, '.');
    return `<div class="alert compact"><div class="alert-text">
      <b>${esc(t('alert.compact_name', { name: pigName, grams: fmtGrams(alert.delta) }))}</b>${esc(tail)}
      ${opts.pigId ? `<a class="alert-link" href="#/pig/${esc(opts.pigId)}?tab=weight">${esc(t('alert.details'))}</a>` : ''}</div></div>`;
  }
  return `<div class="alert">${icon('alert')}<div><b>${esc(t('alert.title'))}</b>
    ${esc(t('alert.body', { name: pigName, grams: fmtGrams(alert.delta), date: fmtDate(alert.from.at), days: t('alert.days_ago', { n: alert.days }) }))}</div></div>`;
}

/* ------------------------------------------------------------------ */
/* sheets                                                              */
/* ------------------------------------------------------------------ */
const modalRoot = () => document.getElementById('modal-root');

let sheetDirty = false;
let sheetReturnFocus = null;
let lastPointerTarget = null;
document.addEventListener('pointerdown', (e) => {
  const el = e.target && e.target.closest && e.target.closest('button, a, [data-action]');
  if (el) lastPointerTarget = el;
}, true);

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

/* One set of delegated listeners for the life of the page: adding them on
   every openSheet leaked a pair per opening (and an old confirmSheet could
   still answer the next sheet's click). */
let sheetListenersBound = false;
let activeConfirm = null;
function bindSheetListeners(root) {
  if (!root || sheetListenersBound) return;
  sheetListenersBound = true;
  root.addEventListener('input', () => { if (root.classList.contains('open')) sheetDirty = true; });
  root.addEventListener('change', () => { if (root.classList.contains('open')) sheetDirty = true; });
  root.addEventListener('click', (ev) => {
    if (!activeConfirm) return;
    const btn = ev.target.closest('[data-confirm]');
    if (btn) {
      const v = btn.dataset.confirm;
      activeConfirm(v === 'yes' ? true : v === 'extra' ? activeConfirm.extra : false);
      return;
    }
    if (ev.target.closest('[data-action="close-sheet"]')) activeConfirm(null);
  });
}
/** The open confirmSheet, if any, forgets its promise (closed from outside). */
function settleConfirm(value) {
  if (!activeConfirm) return;
  const fn = activeConfirm;
  activeConfirm = null;
  fn(value);
}
document.addEventListener('wheekly:sheet-closed', () => settleConfirm(null));

export function openSheet(html, label = t('sheet.dialog')) {
  const root = modalRoot();
  if (!root) return;
  sheetDirty = false;
  const active = document.activeElement;
  sheetReturnFocus = (active instanceof HTMLElement && active !== document.body && active.id !== 'view')
    ? active : (lastPointerTarget || null);
  root.innerHTML = `<div class="backdrop" data-action="close-sheet"></div>
    <div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(label)}">
      <div class="sheet-grip"></div>${html}</div>`;
  root.classList.add('open');
  document.body.style.overflow = 'hidden';
  /* Remember, per form, the values it opened with: a save can then write only
     the fields the person actually changed (two tabs, one record). */
  for (const form of root.querySelectorAll('form')) {
    form.__initial = formSnapshot([...new FormData(form).entries()]);
  }
  bindSheetListeners(root);
  enableSheetDrag(root.querySelector('.sheet'));
  setTimeout(() => {
    const first = root.querySelector('input:not([type=file]):not([type=hidden]):not([type=color]), select, textarea, textarea');
    if (first) first.focus({ preventScroll: true });
  }, 220);
}

/** Ask before throwing away a half-filled form, without replacing it. */
function askDiscard(opts = {}) {
  const { message = t('discard.msg'), onKeep = null, onDrop = null } = opts;
  const root = modalRoot();
  const sheet = root && root.querySelector('.sheet');
  if (!sheet || sheet.querySelector('.discard-bar')) return;
  const bar = document.createElement('div');
  bar.className = 'discard-bar';
  bar.setAttribute('role', 'alert');
  bar.innerHTML = `<span>${esc(message)}</span>
    <span class="discard-actions">
      <button class="btn sm ghost" type="button" data-discard="keep">${esc(t('discard.keep'))}</button>
      <button class="btn sm" type="button" data-discard="drop">${esc(t('discard.drop'))}</button>
    </span>`;
  bar.querySelector('[data-discard=keep]').addEventListener('click', () => {
    bar.remove();
    if (onKeep) onKeep();
  });
  bar.querySelector('[data-discard=drop]').addEventListener('click', () => {
    if (onDrop) onDrop();
    else closeSheet(true);
  });
  sheet.appendChild(bar);
  bar.querySelector('[data-discard=keep]').focus({ preventScroll: true });
}

/**
 * Before reloading for a new version: never throw a half-filled form away
 * silently. Resolves true when it is safe to reload (no sheet, or the person
 * confirmed), false when they chose to keep editing.
 */
export function leaveSheetForReload() {
  return new Promise((resolve) => {
    const root = modalRoot();
    const open = !!(root && root.classList.contains('open') && root.querySelector('.sheet'));
    const plan = reloadPlan({ hasSheet: open, dirty: open && sheetDirty });
    if (plan === 'reload') { resolve(true); return; }
    if (plan === 'close-then-reload') { closeSheet(true); resolve(true); return; }
    askDiscard({
      message: t('discard.update_msg'),
      onKeep: () => resolve(false),
      onDrop: () => { closeSheet(true); resolve(true); },
    });
  });
}

/**
 * Swipe the sheet down to close, from the grip or the title bar only.
 * - the content itself keeps scrolling normally (no gesture fight),
 * - resistance past 120 px so the sheet always feels attached,
 * - a release closes on distance (> 110 px) or a real flick (> 0.55 px/ms),
 * - prefers-reduced-motion only removes the spring, never the gesture.
 */
function enableSheetDrag(sheet) {
  if (!sheet) return;
  const mobile = () => window.matchMedia('(max-width: 719px)').matches;
  let startY = 0, startX = 0, dy = 0, startedAt = 0, dragging = false, pointerId = null;

  const reset = () => {
    const root = modalRoot();
    if (root) root.classList.remove('dragging');
    sheet.style.transform = '';
  };

  sheet.addEventListener('pointerdown', (event) => {
    if (!mobile() || event.button !== 0) return;
    if (!event.target.closest('.sheet-grip, .sheet-head')) return;
    if (event.target.closest('button, a, input')) return;
    dragging = true;
    pointerId = event.pointerId;
    startY = event.clientY;
    startX = event.clientX;
    dy = 0;
    startedAt = performance.now();
    const root = modalRoot();
    if (root) root.classList.add('dragging');
    try { sheet.setPointerCapture(pointerId); } catch { /* not capturable, still fine */ }
  });

  sheet.addEventListener('pointermove', (event) => {
    if (!dragging || event.pointerId !== pointerId) return;
    const deltaY = event.clientY - startY;
    const deltaX = Math.abs(event.clientX - startX);
    if (deltaY <= 0 || (deltaX > Math.abs(deltaY) && deltaY < 12)) { reset(); dragging = false; return; }
    dy = deltaY;
    const eased = dy <= 120 ? dy : 120 + (dy - 120) * 0.35;
    sheet.style.transform = `translateY(${eased}px)`;
  });

  const finish = (event) => {
    if (!dragging || (event && event.pointerId !== pointerId)) return;
    dragging = false;
    if (pointerId != null && sheet.hasPointerCapture && sheet.hasPointerCapture(pointerId)) {
      try { sheet.releasePointerCapture(pointerId); } catch { /* already gone */ }
    }
    pointerId = null;
    const elapsed = Math.max(1, performance.now() - startedAt);
    const velocity = dy / elapsed;
    const shouldClose = dy > 120 || (velocity > 0.9 && dy > 60);
    const root = modalRoot();
    if (root) root.classList.remove('dragging');
    if (shouldClose) {
      /* Leave the transform to closeSheet: it clears the sheet anyway. */
      closeSheet();
      return;
    }
    sheet.style.transform = '';
  };

  sheet.addEventListener('pointerup', finish);
  sheet.addEventListener('pointercancel', finish);
}

/** Close the sheet. With unsaved edits, the first call asks instead of closing;
 * pass `force` after the person confirmed.
 */
export function closeSheet(force = false) {
  const root = modalRoot();
  if (!root) return;
  /* A swipe leaves an inline transform; clear it before deciding, so a sheet
     kept open by the discard bar is back in place. */
  const sheetEl = root.querySelector('.sheet');
  if (sheetEl) sheetEl.style.transform = '';
  root.classList.remove('dragging');
  if (!force && sheetDirty && root.classList.contains('open')) { askDiscard(); return; }
  root.classList.remove('open');
  root.innerHTML = '';
  sheetDirty = false;
  document.body.style.overflow = '';
  emit('wheekly:sheet-closed');
  if (sheetReturnFocus && document.contains(sheetReturnFocus)) {
    try { sheetReturnFocus.focus({ preventScroll: true }); } catch { /* detached */ }
  }
  sheetReturnFocus = null;
}

/** Keep Tab inside the open sheet and let Escape close it. */
export function trapSheetTab(event) {
  const root = modalRoot();
  if (!root || !root.classList.contains('open') || event.key !== 'Tab') return false;
  const sheet = root.querySelector('.sheet');
  if (!sheet) return false;
  const items = Array.from(sheet.querySelectorAll(FOCUSABLE)).filter((el) => el.offsetParent !== null || el === document.activeElement);
  if (!items.length) return false;
  const first = items[0], last = items[items.length - 1];
  if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); return true; }
  if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); return true; }
  if (!sheet.contains(document.activeElement)) { event.preventDefault(); first.focus(); return true; }
  return false;
}

export function sheetHead(title) {
  return `<div class="sheet-head"><h2>${esc(title)}</h2><button class="sheet-close" data-action="close-sheet" aria-label="${esc(t('common.close'))}"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>`;
}

/**
 * Small confirm sheet. Resolves to the `value` of the clicked button
 * (defaults true/false), or null when dismissed.
 */
export function confirmSheet({ title, body = '', okLabel = t('common.confirm'), cancelLabel = t('common.cancel'), danger = false, extra = null }) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (value) => {
      if (settled) return;
      settled = true;
      if (activeConfirm === done) activeConfirm = null;
      closeSheet();
      resolve(value);
    };
    done.extra = extra && extra.value;
    activeConfirm = done;
    openSheet(`${sheetHead(title)}
      <div class="confirm-body">${body}</div>
      <div class="btn-row btn-col">
        <button class="btn block ${danger ? 'danger' : ''}" type="button" data-confirm="yes">${esc(okLabel)}</button>
        ${extra ? `<button class="btn block ghost" type="button" data-confirm="extra">${esc(extra.label)}</button>` : ''}
        <button class="btn block ghost" type="button" data-confirm="no">${esc(cancelLabel)}</button>
      </div>`, title);
  });
}

/* ------------------------------------------------------------------ */
/* images                                                              */
/* ------------------------------------------------------------------ */
export async function compressImage(file, maxDim = 1200, quality = 0.82) {
  if (!file || !file.type.startsWith('image/')) throw new Error('Not an image');
  let bmp;
  let objectUrl = null;
  try {
    bmp = await createImageBitmap(file);
  } catch {
    bmp = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      objectUrl = URL.createObjectURL(file);
      img.src = objectUrl;
    });
  }
  try {
    const w = bmp.width || bmp.naturalWidth, h = bmp.height || bmp.naturalHeight;
    const scale = Math.min(1, maxDim / Math.max(w, h));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#FFFDFB';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (!blob) throw new Error('Could not process that photo');
    return blob;
  } finally {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    if (bmp && typeof bmp.close === 'function') bmp.close();
  }
}

/* A route that points at a Chon that no longer exists: one door back. */
export function missingPig() {
  return `<a class="link" href="#/pigs">${esc(t('common.back'))}</a>
  <div class="empty mt-16"><span class="empty-art">${icon('pig')}</span>${esc(t('pig.missing'))}<br><a class="link" href="#/pigs">${esc(t('pig.back_pigs'))}</a></div>`;
}
