import { playlistKey } from './session';

/**
 * Episodes watched to the end, as { episodeId: time }. Apart from Continue
 * Watching, which only keeps a few unfinished titles.
 */
const NAME = 'watched';
const MAX_ITEMS = 5000;

function read() {
  try {
    return JSON.parse(localStorage.getItem(playlistKey(NAME))) || {};
  } catch {
    return {};
  }
}

/** All ids at once: a season shows many episodes */
export function getWatched() {
  return read();
}

export function markWatched(id) {
  const all = read();
  // Seconds, to keep it small
  all[String(id)] = Math.floor(Date.now() / 1000);
  let ids = Object.keys(all);
  if (ids.length > MAX_ITEMS) {
    ids = ids.sort((a, b) => all[b] - all[a]).slice(0, MAX_ITEMS);
  }
  const next = {};
  ids.forEach((key) => {
    next[key] = all[key];
  });
  try {
    localStorage.setItem(playlistKey(NAME), JSON.stringify(next));
  } catch {
    /* no room: the mark is lost, playback goes on */
  }
}
