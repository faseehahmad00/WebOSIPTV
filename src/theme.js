import { storageKey } from './storage/keys';

const KEY = storageKey('theme');
export const DEFAULT_THEME = 'midnight';

/** Colors are in styles/themes.css, under [data-theme='<id>']. */
export const THEMES = [
  { id: 'midnight', name: 'Midnight' },
  { id: 'ocean', name: 'Ocean' },
  { id: 'violet', name: 'Violet' },
  { id: 'crimson', name: 'Crimson' },
  { id: 'forest', name: 'Forest' },
  { id: 'sunset', name: 'Sunset' },
  { id: 'rose', name: 'Rose' },
  { id: 'slate', name: 'Slate' },
  { id: 'light', name: 'Light' },
  { id: 'high-contrast', name: 'High contrast' },
];

let applied = null;

function validId(id) {
  return THEMES.some((t) => t.id === id) ? id : DEFAULT_THEME;
}

function show(id) {
  document.documentElement.setAttribute('data-theme', id);
}

export function getTheme() {
  if (!applied) {
    let saved = null;
    try {
      saved = localStorage.getItem(KEY);
    } catch (_) {
      /* use the default */
    }
    applied = validId(saved);
  }
  return applied;
}

/** Show a theme without saving it. */
export function previewTheme(id) {
  show(validId(id));
}

/** Go back to the applied theme. Also used at startup, before the first render. */
export function showAppliedTheme() {
  show(getTheme());
}

export function applyTheme(id) {
  applied = validId(id);
  try {
    localStorage.setItem(KEY, applied);
  } catch (_) {
    /* still applies until the app closes */
  }
  show(applied);
}
