/**
 * Spatial focus for LG Magic Remote (pointer + 5-way) and conventional remotes.
 */

const KEY = {
  LEFT: 37,
  UP: 38,
  RIGHT: 39,
  DOWN: 40,
  ENTER: 13,
  BACK: 461,
  RETURN: 461,
  ESCAPE: 27,
  PLAY: 415,
  PAUSE: 19,
  PLAY_PAUSE: 10252,
  MEDIA_PLAY_PAUSE: 10252,
  STOP: 413,
  FF: 417,
  REW: 412,
  RED: 403,
  GREEN: 404,
  YELLOW: 405,
  BLUE: 406,
  CH_UP: 33,
  CH_DOWN: 34,
};

const handlerStack = [];
let listenerAttached = false;
let lastNavAt = 0;
let lastNavKey = 0;
let lastKeyAt = 0;
let lastHovered = null;
const NAV_COOLDOWN_MS = 120;

/**
 * Area the active key handler owns. Overlays (player, dialogs) pass a `root`
 * element or getter so the page behind them can't take focus or clicks.
 * Returns null while an overlay's element is missing.
 */
function handlerRoot(cfg) {
  if (!cfg || !cfg.root) return document;
  return typeof cfg.root === 'function' ? cfg.root() || null : cfg.root;
}

function activeRoot() {
  return handlerRoot(topHandler());
}

/** Pages focus themselves after loading; that must not reach into an open overlay. */
function pageRoot() {
  const cfg = topHandler();
  return cfg && cfg.root ? null : document;
}

/** Room kept around a focused element; more above it so section headings stay visible. */
const SCROLL_PAD_TOP = 64;
const SCROLL_PAD = 24;

function isScrollable(value) {
  return value === 'auto' || value === 'scroll' || value === 'overlay';
}

/**
 * Scroll only real scroll panes, by the smallest amount. Element.scrollIntoView
 * also moves overflow:hidden parents, which pushes screen headers out of view,
 * and Chromium 53 ignores its options.
 */
function scrollFocusIntoView(el) {
  let pane = el && el.parentElement;
  while (pane && pane !== document.body && pane !== document.documentElement) {
    const style = window.getComputedStyle(pane);
    const r = el.getBoundingClientRect();
    const p = pane.getBoundingClientRect();
    if (isScrollable(style.overflowY) && pane.scrollHeight > pane.clientHeight) {
      if (r.top < p.top + SCROLL_PAD_TOP) pane.scrollTop -= p.top + SCROLL_PAD_TOP - r.top;
      else if (r.bottom > p.bottom - SCROLL_PAD) pane.scrollTop += r.bottom - p.bottom + SCROLL_PAD;
    }
    if (isScrollable(style.overflowX) && pane.scrollWidth > pane.clientWidth) {
      if (r.left < p.left + SCROLL_PAD) pane.scrollLeft -= p.left + SCROLL_PAD - r.left;
      else if (r.right > p.right - SCROLL_PAD) pane.scrollLeft += r.right - p.right + SCROLL_PAD;
    }
    pane = pane.parentElement;
  }
}

function focusEl(el) {
  // Chromium 53 ignores the option and scrolls natively
  el.focus({ preventScroll: true });
  scrollFocusIntoView(el);
  return el;
}

function isVisible(el) {
  if (!el) return false;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden') return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

export function getFocusables(root = activeRoot()) {
  if (!root) return [];
  return Array.from(root.querySelectorAll('[data-focusable="true"]')).filter(
    (el) => !el.hasAttribute('disabled') && isVisible(el)
  );
}

function overlapAxis(a0, a1, b0, b1) {
  return Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
}

function scoreCandidate(current, candidate, dir) {
  const a = current.getBoundingClientRect();
  const b = candidate.getBoundingClientRect();
  const acx = a.left + a.width / 2;
  const acy = a.top + a.height / 2;
  const bcx = b.left + b.width / 2;
  const bcy = b.top + b.height / 2;

  let primary = Infinity;
  let secondary = 0;
  let inDirection = false;

  if (dir === 'left') {
    inDirection = bcx < acx - 4;
    primary = acx - bcx;
    secondary = Math.abs(acy - bcy) - overlapAxis(a.top, a.bottom, b.top, b.bottom) * 0.5;
  } else if (dir === 'right') {
    inDirection = bcx > acx + 4;
    primary = bcx - acx;
    secondary = Math.abs(acy - bcy) - overlapAxis(a.top, a.bottom, b.top, b.bottom) * 0.5;
  } else if (dir === 'up') {
    inDirection = bcy < acy - 4;
    primary = acy - bcy;
    const ox = overlapAxis(a.left, a.right, b.left, b.right);
    secondary = Math.abs(acx - bcx) - ox * 1.2;
  } else if (dir === 'down') {
    inDirection = bcy > acy + 4;
    primary = bcy - acy;
    const ox = overlapAxis(a.left, a.right, b.left, b.right);
    secondary = Math.abs(acx - bcx) - ox * 1.2;
  }

  if (!inDirection || primary < 0) return Infinity;
  return primary * 3 + Math.max(0, secondary) * 1.2;
}

function moveFocusInPosterGrid(dir, current) {
  const grid = current.closest && current.closest('.grid');
  if (!grid) return undefined;

  const items = getFocusables(grid).filter((el) => el.classList.contains('poster-card'));
  const idx = items.indexOf(current);
  if (idx < 0 || items.length < 2) return undefined;

  const firstTop = Math.round(items[0].getBoundingClientRect().top);
  let cols = 0;
  for (let i = 0; i < items.length; i++) {
    if (Math.abs(Math.round(items[i].getBoundingClientRect().top) - firstTop) <= 12) cols++;
    else break;
  }
  cols = Math.max(1, cols);

  let nextIdx = -1;
  if (dir === 'left') {
    if (idx % cols === 0) return undefined;
    nextIdx = idx - 1;
  } else if (dir === 'right') {
    nextIdx = idx + 1;
    if (nextIdx >= items.length) return current;
  } else if (dir === 'up') {
    nextIdx = idx - cols;
    if (nextIdx < 0) return undefined;
  } else if (dir === 'down') {
    nextIdx = idx + cols;
    if (nextIdx >= items.length) {
      // More cards are on their way: wait, so a held Down keeps its column
      if (grid.querySelector('.grid-lazy-loader')) return current;
      if (idx < items.length - 1 && Math.floor(idx / cols) < Math.floor((items.length - 1) / cols)) {
        nextIdx = items.length - 1;
      } else {
        return current;
      }
    }
  }

  if (nextIdx < 0 || nextIdx >= items.length) return current;
  const best = items[nextIdx];
  if (!best || best === current) return current;
  return focusEl(best);
}

/** Left/right inside a horizontal row stays in that row until its end. */
function moveFocusInRow(dir, current) {
  if (dir !== 'left' && dir !== 'right') return undefined;
  const row = current.closest && current.closest('.row-scroll');
  if (!row) return undefined;
  const items = getFocusables(row);
  const next = items[items.indexOf(current) + (dir === 'right' ? 1 : -1)];
  if (next) return focusEl(next);
  return dir === 'right' ? current : undefined;
}

/**
 * Up/down inside a [data-focus-column] steps through it and stops at its end; up from
 * the top goes on to the page header. A [data-focus-column="active"] is entered at its
 * active item, whatever is nearest (see moveFocus).
 */
function moveFocusInColumn(dir, current) {
  if (dir !== 'up' && dir !== 'down') return undefined;
  const column = current.closest('[data-focus-column]');
  if (!column) return undefined;
  const items = getFocusables(column);
  const next = items[items.indexOf(current) + (dir === 'down' ? 1 : -1)];
  if (next) return focusEl(next);
  return dir === 'down' ? current : undefined;
}

export function moveFocus(dir, root = activeRoot()) {
  const items = getFocusables(root);
  if (!items.length) return null;

  const active = document.activeElement;
  let current = items.includes(active) ? active : null;
  if (!current) {
    return focusEl(items[0]);
  }

  const rowResult = moveFocusInRow(dir, current);
  if (rowResult !== undefined) return rowResult;

  const columnResult = moveFocusInColumn(dir, current);
  if (columnResult !== undefined) return columnResult;

  if ((current.classList && current.classList.contains('poster-card')) || (current.closest && current.closest('.grid'))) {
    const gridResult = moveFocusInPosterGrid(dir, current);
    if (gridResult !== undefined) return gridResult;
  }

  // Left out of an area marked with [data-focus-left] goes to that element, if it is there
  const area = dir === 'left' && current.closest('[data-focus-left]');
  const beside = area && items.find((el) => el.matches(area.getAttribute('data-focus-left')));
  if (beside) return focusEl(beside);

  let best = null;
  let bestScore = Infinity;
  for (let i = 0; i < items.length; i++) {
    const el = items[i];
    if (el === current) continue;
    const s = scoreCandidate(current, el, dir);
    if (s < bestScore) {
      bestScore = s;
      best = el;
    }
  }

  const column = best && best.closest('[data-focus-column="active"]');
  if (column && !column.contains(current)) best = column.querySelector('.active') || best;

  if (best) focusEl(best);
  return best;
}

export function focusFirst(root = pageRoot()) {
  const items = getFocusables(root);
  return items[0] ? focusEl(items[0]) : null;
}

export function focusSelector(selector, root = pageRoot()) {
  if (!root) return null;
  const el = root.querySelector(selector);
  if (el && isVisible(el)) return focusEl(el);
  return focusFirst(root);
}

function focusIsLost() {
  const active = document.activeElement;
  return !active || active === document.body || !isVisible(active);
}

/** For pages that finish loading: don't take focus from something already chosen. */
export function focusFirstIfLost() {
  if (focusIsLost()) focusFirst();
}

/**
 * Remember what has focus before leaving a page. `data-focus-key` finds the
 * same item again when the page has been rebuilt in the meantime.
 */
export function rememberFocus() {
  const el = document.activeElement;
  if (!el || el === document.body) return null;
  const panes = [];
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    if (p.scrollTop || p.scrollLeft) panes.push({ p, top: p.scrollTop, left: p.scrollLeft });
  }
  return { el, key: el.getAttribute('data-focus-key'), panes };
}

function findRemembered(mark) {
  const usable = (el) => !el.hasAttribute('disabled') && isVisible(el);
  if (document.body.contains(mark.el) && usable(mark.el)) return mark.el;
  if (!mark.key) return null;
  return (
    Array.from(document.querySelectorAll('[data-focus-key]')).find(
      (el) => el.getAttribute('data-focus-key') === mark.key && usable(el)
    ) || null
  );
}

const RETURN_FOCUS_MS = 8000;
let returnTimer = null;

/**
 * Focus a remembered element again. A rebuilt page may still be loading, so
 * keep looking for a while, but stop as soon as the user presses a key.
 */
export function returnFocus(mark, fallback = focusFirst) {
  if (returnTimer) clearTimeout(returnTimer);
  const startedAt = Date.now();
  const attempt = () => {
    returnTimer = null;
    if (lastKeyAt > startedAt || !pageRoot()) return;
    const el = mark && findRemembered(mark);
    if (el) {
      mark.panes.forEach(({ p, top, left }) => {
        p.scrollTop = top;
        p.scrollLeft = left;
      });
      focusEl(el);
      return;
    }
    if (focusIsLost()) fallback();
    if (mark && mark.key && Date.now() - startedAt < RETURN_FOCUS_MS) {
      returnTimer = setTimeout(attempt, 80);
    }
  };
  // After the page's own first focus
  returnTimer = setTimeout(attempt, 90);
}

function topHandler() {
  return handlerStack[handlerStack.length - 1] || null;
}

function findFocusableFrom(target) {
  let el = target;
  while (el && el !== document && el !== document.body) {
    if (el.getAttribute && el.getAttribute('data-focusable') === 'true' && !el.hasAttribute('disabled')) {
      return el;
    }
    el = el.parentElement;
  }
  return null;
}

function findScrollable(from) {
  let el = from;
  while (el && el !== document.body && el !== document.documentElement) {
    if (el.nodeType === 1) {
      const style = window.getComputedStyle(el);
      const oy = style.overflowY;
      if ((oy === 'auto' || oy === 'scroll' || oy === 'overlay') && el.scrollHeight > el.clientHeight + 4) {
        return el;
      }
    }
    el = el.parentElement;
  }
  return null;
}

function onDocumentKeyDown(e) {
  const code = e.keyCode || e.which;
  const cfg = topHandler();
  if (!cfg) return;
  lastKeyAt = Date.now();

  const root = handlerRoot(cfg);
  const isArrow =
    code === KEY.LEFT || code === KEY.RIGHT || code === KEY.UP || code === KEY.DOWN;

  if (isArrow) {
    e.preventDefault();
    e.stopPropagation();
    if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();

    const now = Date.now();
    if (!e.repeat && now - lastNavAt < NAV_COOLDOWN_MS && lastNavKey === code) {
      return;
    }
    lastNavAt = now;
    lastNavKey = code;

    const dir =
      code === KEY.LEFT ? 'left' : code === KEY.RIGHT ? 'right' : code === KEY.UP ? 'up' : 'down';
    if (cfg.onArrow && cfg.onArrow(dir, e) === true) return;
    moveFocus(dir, root);
    return;
  }

  if (code === KEY.ENTER) {
    e.preventDefault();
    e.stopPropagation();
    if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
    if (cfg.onEnter) {
      cfg.onEnter(e);
    } else {
      const el = document.activeElement;
      if (
        el &&
        root &&
        root.contains(el) &&
        el.getAttribute('data-focusable') === 'true' &&
        typeof el.click === 'function'
      ) {
        el.click();
      }
    }
  } else if (code === KEY.BACK || code === KEY.ESCAPE || code === KEY.RETURN) {
    e.preventDefault();
    e.stopPropagation();
    if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
    if (cfg.onBack) cfg.onBack(e);
  } else if (
    code === KEY.PLAY ||
    code === KEY.PAUSE ||
    code === KEY.PLAY_PAUSE ||
    code === KEY.STOP ||
    code === KEY.FF ||
    code === KEY.REW ||
    code === KEY.RED ||
    code === KEY.GREEN ||
    code === KEY.YELLOW ||
    code === KEY.BLUE ||
    code === KEY.CH_UP ||
    code === KEY.CH_DOWN
  ) {
    if (cfg.onMedia) cfg.onMedia(code, e);
  }
}

function onMouseOver(e) {
  const focusable = findFocusableFrom(e.target);
  if (!focusable || !isVisible(focusable)) return;
  const root = activeRoot();
  if (!root || !root.contains(focusable)) return;
  lastHovered = focusable;
  if (document.activeElement !== focusable) {
    try {
      focusable.focus({ preventScroll: true });
    } catch (_) {
      /* ignore */
    }
  }
}

function onCursorStateChange(e) {
  const visible = e && e.detail && e.detail.visibility;
  if (visible) return;
  const root = activeRoot();
  if (lastHovered && root && root.contains(lastHovered) && isVisible(lastHovered)) {
    try {
      lastHovered.focus();
    } catch (_) {
      /* ignore */
    }
  }
}

function onWheel(e) {
  const cfg = topHandler();
  const root = handlerRoot(cfg);
  if (!root) return;
  const hovered = lastHovered && root.contains(lastHovered) ? lastHovered : null;
  const from = hovered || document.activeElement || e.target;
  const scrollable = findScrollable(from);
  const delta = e.deltaY != null ? e.deltaY : -(e.wheelDelta || 0);

  if (scrollable && Math.abs(delta) > 0) {
    const before = scrollable.scrollTop;
    scrollable.scrollTop += delta;
    if (scrollable.scrollTop !== before) {
      e.preventDefault();
      return;
    }
  }

  if (cfg) {
    e.preventDefault();
    moveFocus(delta > 0 ? 'down' : 'up', root);
  }
}

function ensureListener() {
  if (listenerAttached) return;
  document.addEventListener('keydown', onDocumentKeyDown, true);
  document.addEventListener('mouseover', onMouseOver, false);
  document.addEventListener('cursorStateChange', onCursorStateChange, false);
  document.addEventListener('wheel', onWheel, { passive: false });
  document.addEventListener('mousewheel', onWheel, { passive: false });
  listenerAttached = true;
}

/**
 * Handle remote keys until the returned function is called; the latest binding
 * wins. `root` (an element, or a getter for one) limits focus to that element.
 */
export function bindRemoteKeys(opts = {}) {
  const entry = {
    onBack: opts.onBack,
    onEnter: opts.onEnter,
    onMedia: opts.onMedia,
    onArrow: opts.onArrow,
    root: opts.root,
  };
  handlerStack.push(entry);
  ensureListener();

  let active = true;
  return () => {
    if (!active) return;
    active = false;
    const idx = handlerStack.indexOf(entry);
    if (idx >= 0) handlerStack.splice(idx, 1);
  };
}

export { KEY };
