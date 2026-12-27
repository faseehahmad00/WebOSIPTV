import { storageKey } from '../storage/keys';

/**
 * Ids match the [data-theme] blocks in src/styles/themes.css, which holds all the colors.
 * The TizenIPTV app offers the same themes, so keep the two lists in step.
 */
export const THEMES = [
  { id: 'midnight', label: 'Midnight' },
  { id: 'ocean', label: 'Ocean' },
  { id: 'violet', label: 'Violet' },
  { id: 'crimson', label: 'Crimson' },
  { id: 'forest', label: 'Forest' },
  { id: 'sunset', label: 'Sunset' },
  { id: 'rose', label: 'Rose' },
  { id: 'slate', label: 'Slate' },
  { id: 'light', label: 'Light' },
  { id: 'contrast', label: 'High contrast' },
];

const DEFAULT_THEME = 'midnight';
const KEY = storageKey('theme');

/** In-memory copy, so an applied theme lasts until the app closes even if storage fails */
let saved = null;

function findTheme(id) {
  return THEMES.find((t) => t.id === id);
}

export function getSavedTheme() {
  if (saved) return saved;
  try {
    const id = localStorage.getItem(KEY);
    saved = findTheme(id) ? id : DEFAULT_THEME;
  } catch {
    saved = DEFAULT_THEME;
  }
  return saved;
}

export function themeLabel(id) {
  return (findTheme(id) || THEMES[0]).label;
}

/** Recolors the whole app. It is only remembered after saveTheme. */
export function showTheme(id) {
  document.documentElement.setAttribute('data-theme', id);
}

export function saveTheme(id) {
  saved = id;
  showTheme(id);
  try {
    localStorage.setItem(KEY, id);
  } catch {
    /* kept in memory */
  }
}
