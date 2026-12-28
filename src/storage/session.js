import { storageKey, removeStorageKey } from './keys';

/**
 * Saved playlists (logins). Each has an `id` that stays the same when its login is
 * edited and keeps its favorites, watch progress and other data apart.
 *
 * The playlist in use is also kept under the key from before there could be several.
 * If the list is ever missing or can't be read, the app goes on with that copy, so
 * nobody has to enter a login again.
 */
const PLAYLISTS_KEY = storageKey('playlists');
const ACTIVE_KEY = storageKey('active_playlist');
const SESSION_KEY = storageKey('session');

/** Its data has the names from before there could be several playlists, so it carries over */
const FIRST_ID = 'main';

/** Everything saved for one playlist, apart from its login and its lists */
const PLAYLIST_DATA = ['favorites', 'checkpoints', 'watched', 'search_recent'];

/** Id of the playlist in use. Every card asks for it, so storage is read only once. */
let activeId = null;

function read(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function readJson(key) {
  try {
    return JSON.parse(read(key));
  } catch {
    return null;
  }
}

/** Some TVs drop a write without an error, so it is read back. */
function write(key, text) {
  try {
    localStorage.setItem(key, text);
  } catch {
    return false;
  }
  return read(key) === text;
}

function isLogin(saved) {
  return !!(saved && saved.server && saved.username);
}

/** The stored list, or null when there is none that can be used */
function readList() {
  const saved = readJson(PLAYLISTS_KEY);
  if (!Array.isArray(saved)) return null;
  const list = saved.filter((p) => isLogin(p) && p.id);
  return list.length ? list : null;
}

export function getPlaylists() {
  const list = readList();
  if (list) return list;
  const single = readJson(SESSION_KEY);
  return isLogin(single) ? [{ ...single, id: single.id || FIRST_ID }] : [];
}

/** The playlist in use, or null when signed out */
export function getSession() {
  const list = getPlaylists();
  const id = read(ACTIVE_KEY);
  return list.find((p) => p.id === id) || list[0] || null;
}

/** Something is stored, but getSession() can't use it. */
export function isSessionUnreadable() {
  try {
    const stored = localStorage.getItem(PLAYLISTS_KEY) || localStorage.getItem(SESSION_KEY);
    return !!stored && !getSession();
  } catch {
    return true;
  }
}

function writeCopy(session) {
  const text = JSON.stringify(session);
  return read(SESSION_KEY) === text || write(SESSION_KEY, text);
}

/**
 * Run at startup. Turns the single login of earlier versions into the first playlist and
 * repairs whatever an interrupted change left behind. Nothing is removed, so it can stop
 * anywhere and run again.
 */
export function preparePlaylists() {
  const session = getSession();
  activeId = session ? session.id : null;
  if (!session) return;
  if (!readList()) write(PLAYLISTS_KEY, JSON.stringify([session]));
  if (read(ACTIVE_KEY) !== session.id) write(ACTIVE_KEY, session.id);
  writeCopy(session);
}

/** Throws if the choice could not be stored. */
export function setActivePlaylist(id) {
  const session = getPlaylists().find((p) => p.id === id);
  if (!session || !write(ACTIVE_KEY, id)) throw new Error('This TV could not store the choice');
  activeId = id;
  writeCopy(session);
  return session;
}

/** Another playlist with the same login */
export function findSameLogin({ id, server, username }) {
  return getPlaylists().find((p) => p.id !== id && p.server === server && p.username === username);
}

/**
 * Changes the playlist with this id, or adds one if it has no id yet, and puts it in use.
 * Returns it. Throws if the login is not really stored; the others are then unchanged.
 */
export function saveSession(session) {
  const list = getPlaylists();
  const id = session.id || (list.length ? `p${Date.now().toString(36)}` : FIRST_ID);
  const saved = { ...session, id };
  const index = list.findIndex((p) => p.id === id);
  if (index < 0) list.push(saved);
  else list[index] = saved;

  if (!write(PLAYLISTS_KEY, JSON.stringify(list))) {
    // Without a list, one login can still be kept the way earlier versions did
    if (list.length > 1 || readList() || !writeCopy(saved)) {
      throw new Error('This TV could not store the login');
    }
  }
  write(ACTIVE_KEY, id);
  activeId = id;
  writeCopy(saved);
  return saved;
}

/** Storage key for data of a playlist: the one in use, unless an id is given */
export function playlistKey(name, id) {
  if (!id && !activeId) activeId = (getSession() || {}).id || FIRST_ID;
  const owner = id || activeId;
  return storageKey(owner === FIRST_ID ? name : `${name}_${owner}`);
}

/**
 * Only for the user's own Logout: removes a playlist with everything saved for it. The
 * theme belongs to the TV and stays. Returns the playlist now in use, or null.
 */
export function removePlaylist(id) {
  const rest = getPlaylists().filter((p) => p.id !== id);
  if (rest.length) {
    if (!write(PLAYLISTS_KEY, JSON.stringify(rest))) {
      throw new Error('This TV could not remove the playlist');
    }
    write(ACTIVE_KEY, rest[0].id);
    writeCopy(rest[0]);
  } else {
    // The copy first: while the list is there, it counts
    ['session', 'playlists', 'active_playlist'].forEach(removeStorageKey);
  }
  PLAYLIST_DATA.forEach((name) => {
    try {
      localStorage.removeItem(playlistKey(name, id));
    } catch {
      /* ignore */
    }
  });
  activeId = rest.length ? rest[0].id : null;
  return rest[0] || null;
}

/**
 * Name under which the lists of this login are kept. Its second part is a one-way number
 * made from server and username, so lists from before an edit are never shown.
 */
export function catalogIdOf(session) {
  const source = `${session.server}\n${session.username}`;
  let a = 5381;
  let b = 52711;
  for (let i = 0; i < source.length; i++) {
    a = (a * 33) ^ source.charCodeAt(i);
    b = (b * 33) ^ source.charCodeAt(i);
  }
  return `${session.id}.${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
}

export function normalizeServerUrl(url) {
  let u = (url || '').trim();
  if (!u) return '';
  if (!/^https?:\/\//i.test(u)) {
    u = `http://${u}`;
  }
  return u.replace(/\/+$/, '');
}
