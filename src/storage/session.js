import { storageKey, removeStorageKey } from './keys';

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
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function saveSession(session) {
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

export function clearSession() {
  removeStorageKey('session');
}

export function clearAllUserData() {
  clearSession();
  removeStorageKey('favorites');
  removeStorageKey('checkpoints');
  removeStorageKey('search_recent');
}
