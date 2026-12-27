import { storageKey, removeStorageKey } from './keys';
import { resetCheckpointCache } from './checkpoints';

const SESSION_KEY = storageKey('session');

export function normalizeServerUrl(url) {
  let u = (url || '').trim();
  if (!u) return '';
  if (!/^https?:\/\//i.test(u)) {
    u = `http://${u}`;
  }
  return u.replace(/\/+$/, '');
}

export function getSession() {
  try {
    const saved = JSON.parse(localStorage.getItem(SESSION_KEY));
    return saved && saved.server && saved.username ? saved : null;
  } catch {
    return null;
  }
}

/** Something is stored, but getSession() can't use it. */
export function isSessionUnreadable() {
  try {
    return !!localStorage.getItem(SESSION_KEY) && !getSession();
  } catch {
    return true;
  }
}

/** Throws if the login is not really stored: some TVs drop a write without an error. */
export function saveSession(session) {
  const text = JSON.stringify(session);
  let stored = false;
  try {
    localStorage.setItem(SESSION_KEY, text);
    stored = localStorage.getItem(SESSION_KEY) === text;
  } catch {
    /* reported below */
  }
  if (!stored) throw new Error('This TV could not store the login');
}

/** Only for Logout. No failure may ever remove the saved login. */
function clearSession() {
  removeStorageKey('session');
}

/** Logout: removes the login and everything tied to it. The theme belongs to the TV and stays. */
export function clearAllUserData() {
  clearSession();
  removeStorageKey('favorites');
  removeStorageKey('checkpoints');
  resetCheckpointCache();
  removeStorageKey('search_recent');
}
