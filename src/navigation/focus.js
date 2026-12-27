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
let lastHovered = null;
const NAV_COOLDOWN_MS = 120;
let scrollIntoViewSupportsOptions = null;

function canScrollIntoViewOptions() {
  if (scrollIntoViewSupportsOptions != null) return scrollIntoViewSupportsOptions;
  // Options object support landed around Chrome 61; earlier engines coerce objects to true.
  try {
    const m = (navigator.userAgent || '').match(/Chrome\/(\d+)/);
    const major = m ? parseInt(m[1], 10) : 999;
    scrollIntoViewSupportsOptions = !(major > 0 && major < 61);
  } catch (e) {
    scrollIntoViewSupportsOptions = false;
  }
  return scrollIntoViewSupportsOptions;
}

function scrollFocusIntoView(el) {
  if (!el || typeof el.scrollIntoView !== 'function') return;
  if (canScrollIntoViewOptions()) {
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    return;
  }
  // Chrome 53–60: boolean only — false ≈ align without jumping to top
  el.scrollIntoView(false);
}

function isVisible(el) {
  if (!el) return false;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden') return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

export function getFocusables(root = document) {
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

  const items = Array.from(grid.querySelectorAll('[data-focusable="true"]')).filter(
    (el) => !el.hasAttribute('disabled') && isVisible(el)
  );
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
  best.focus();
  scrollFocusIntoView(best);
  return best;
}

export function moveFocus(dir, root = document) {
  const items = getFocusables(root);
  if (!items.length) return null;

  const active = document.activeElement;
  let current = items.includes(active) ? active : null;
  if (!current) {
    current = items[0];
    current.focus();
    return current;
  }

  if ((current.classList && current.classList.contains('poster-card')) || (current.closest && current.closest('.grid'))) {
    const gridResult = moveFocusInPosterGrid(dir, current);
    if (gridResult !== undefined) return gridResult;
  }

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

  if (best) {
    best.focus();
    scrollFocusIntoView(best);
  }
  return best;
}

export function focusFirst(root = document) {
  const items = getFocusables(root);
  if (items[0]) {
    items[0].focus();
    return items[0];
  }
  return null;
}

export function focusSelector(selector, root = document) {
  const el = (root || document).querySelector(selector);
  if (el && isVisible(el)) {
    el.focus();
    return el;
  }
  return focusFirst(root);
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

  const root = cfg.root;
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
      if (el && el.getAttribute('data-focusable') === 'true' && typeof el.click === 'function') {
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
  lastHovered = focusable;
  if (document.activeElement !== focusable) {
    try {
      focusable.focus();
    } catch (_) {
      /* ignore */
    }
  }
}

function onCursorStateChange(e) {
  const visible = e && e.detail && e.detail.visibility;
  if (visible) return;
  if (lastHovered && isVisible(lastHovered)) {
    try {
      lastHovered.focus();
    } catch (_) {
      /* ignore */
    }
  }
}

function onWheel(e) {
  const cfg = topHandler();
  const from = lastHovered || document.activeElement || e.target;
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
    moveFocus(delta > 0 ? 'down' : 'up', cfg.root);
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
