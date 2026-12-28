/**
 * The lists of the last visit, so the app can open without waiting for the
 * provider. They are only a copy: whatever goes wrong here, the app loads the
 * lists again as if nothing had been saved.
 */
import { maskSecrets } from '../api/redact';

const DB_NAME = 'hometv_catalog';
const STORE = 'sections';
/** Raise when the fields in lists.js change; older copies are then ignored */
const FORMAT = 1;
/** Some TVs leave a request unanswered */
const TIMEOUT_MS = 5000;

export const SECTIONS = ['live', 'movies', 'series'];

let opening = null;

function openDb() {
  if (opening) return opening;
  opening = new Promise((resolve, reject) => {
    const req = window.indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => db.close();
      db.onclose = () => {
        opening = null;
      };
      resolve(db);
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('blocked'));
  });
  opening.catch(() => {
    opening = null;
  });
  return opening;
}

function withTimeout(promise) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('No answer')), TIMEOUT_MS)),
  ]);
}

/** Runs `work` in one transaction; resolves with its request's result once that is on disk. */
function run(mode, work) {
  return withTimeout(
    openDb().then(
      (db) =>
        new Promise((resolve, reject) => {
          const tx = db.transaction(STORE, mode);
          const req = work(tx.objectStore(STORE));
          tx.oncomplete = () => resolve(req && req.result);
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error || new Error('Not stored'));
        })
    )
  );
}

function recordKey(accountId, section) {
  return `${accountId}/${section}`;
}

function parse(record) {
  if (!record || record.format !== FORMAT) return null;
  const { categories, items } = JSON.parse(record.data);
  if (!Array.isArray(categories) || !Array.isArray(items) || !items.length) return null;
  return { categories, allStreams: items, lastRefresh: Number(record.savedAt) || 0 };
}

/** { live, movies, series } with what was saved, or null when there is nothing to show. */
export async function readCatalog(accountId) {
  const found = {};
  try {
    await Promise.all(
      SECTIONS.map((section) =>
        run('readonly', (store) => store.get(recordKey(accountId, section))).then((record) => {
          const lists = parse(record);
          if (lists) found[section] = lists;
        })
      )
    );
  } catch (_) {
    /* use what could be read */
  }
  return Object.keys(found).length ? found : null;
}

/** Icon addresses can contain the login on some panels; those are left out. */
function withoutSecrets(items, secrets) {
  return items.map((item) => {
    const field = item.cover ? 'cover' : 'stream_icon';
    const image = item[field];
    return image && maskSecrets(image, secrets) !== image ? { ...item, [field]: '' } : item;
  });
}

/** Never fails: without a saved copy the next start loads the lists again. */
export async function saveSection(accountId, section, lists, secrets) {
  try {
    const data = JSON.stringify({
      categories: lists.categories,
      items: withoutSecrets(lists.allStreams, secrets),
    });
    await run('readwrite', (store) =>
      store.put({ format: FORMAT, savedAt: lists.lastRefresh, data }, recordKey(accountId, section))
    );
  } catch (_) {
    /* full or unavailable */
  }
}

export async function removeCatalog(accountId) {
  try {
    await run('readwrite', (store) => {
      SECTIONS.forEach((section) => store.delete(recordKey(accountId, section)));
    });
  } catch (_) {
    /* ignore */
  }
}
