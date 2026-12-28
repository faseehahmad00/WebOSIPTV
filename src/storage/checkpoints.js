import { playlistKey } from './session';
import { markWatched } from './watched';

const NAME = 'checkpoints';
const MAX_ITEMS = 40;

/** In-memory mirror — Continue Watching works even if localStorage flakes on TV */
let memoryCache = null;
/** Storage key the mirror belongs to: another playlist has another one */
let cachedKey = '';

function readStore() {
  const key = playlistKey(NAME);
  if (memoryCache && cachedKey === key) return memoryCache;
  cachedKey = key;
  try {
    memoryCache = JSON.parse(localStorage.getItem(key) || '{}') || {};
  } catch {
    memoryCache = {};
  }
  return memoryCache;
}

function writeStore(all) {
  memoryCache = all;
  cachedKey = playlistKey(NAME);
  try {
    localStorage.setItem(cachedKey, JSON.stringify(all));
  } catch {
    /* keep memory even if disk write fails */
  }
}

export function getCheckpoints() {
  return { ...readStore() };
}

function checkpointKey(type, id, extra = '') {
  return `${type}:${String(id)}${extra ? `:${extra}` : ''}`;
}

/** Normalize engine duration (sec). Reject impossible values. */
export function normalizeDuration(positionSec, durationSec) {
  let d = Number(durationSec) || 0;
  const p = Number(positionSec) || 0;
  if (d <= 0) return 0;
  if (d > 100000) d = d / 1000;
  if (p > 10 && d + 2 < p) return 0;
  return d;
}

/** Only treat as finished when duration is trustworthy. */
export function isNearlyFinished(positionSec, durationSec) {
  const p = Number(positionSec) || 0;
  const d = normalizeDuration(p, durationSec);
  if (d < 60) return false;
  if (p + 2 < d * 0.9) return false;
  return p / d >= 0.95;
}

export function getCheckpoint(type, id, extra = '') {
  const all = readStore();
  return all[checkpointKey(type, id, extra)] || null;
}

export function getSeriesContinue(seriesId) {
  return (
    Object.values(readStore())
      .filter(
        (c) =>
          c.type === 'episode' &&
          String(c.seriesId) === String(seriesId) &&
          !isNearlyFinished(c.position, c.duration)
      )
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))[0] || null
  );
}

function buildEntry(data, position, duration) {
  return {
    type: data.type,
    id: data.id,
    extra: data.extra || '',
    title: data.title || '',
    poster: data.poster || '',
    url: data.url || '',
    ext: data.ext || '',
    position,
    duration,
    seriesId: data.seriesId || '',
    season: data.season || '',
    episodeNum: data.episodeNum || '',
    seriesTitle: data.seriesTitle || '',
    updatedAt: Date.now(),
  };
}

function commitEntry(key, entry) {
  const all = { ...readStore() };
  all[key] = entry;
  const entries = Object.entries(all).sort(
    (a, b) => (b[1].updatedAt || 0) - (a[1].updatedAt || 0)
  );
  writeStore(Object.fromEntries(entries.slice(0, MAX_ITEMS)));
  return true;
}

/**
 * Call as soon as playback starts — guarantees an entry in Continue Watching.
 */
export function registerWatching(data) {
  if (!data || data.live || data.type === 'live') return false;
  if (!data.type || data.id == null || data.id === '') return false;

  const position = Math.max(Number(data.position) || 0, Number(data.startAt) || 0, 1);
  const duration = normalizeDuration(position, data.duration);
  if (isNearlyFinished(position, duration)) return false;

  const key = checkpointKey(data.type, data.id, data.extra || '');
  const prev = readStore()[key];
  // Opening a title says nothing about where the viewer got to; saveCheckpoint does that
  const pos = Number(prev?.position) || position;
  return commitEntry(key, buildEntry({ ...prev, ...data }, pos, duration || Number(prev?.duration) || 0));
}

/** Watched to the end: no longer in progress, and an episode is marked as watched. */
export function finishWatching({ type, id, extra }) {
  removeCheckpoint(type, id, extra || '');
  if (type === 'episode') markWatched(id);
}

/**
 * Persist progress during playback. Returns true if stored.
 * Stores the position as given, also when it is lower than before (rewind, replay),
 * so call it only once the stream is really playing.
 */
export function saveCheckpoint(data) {
  if (!data || data.live || data.type === 'live') return false;
  if (!data.type || data.id == null || data.id === '') return false;

  const position = Number(data.position) || 0;
  const duration = normalizeDuration(position, data.duration);

  if (isNearlyFinished(position, duration)) {
    finishWatching(data);
    return false;
  }

  const key = checkpointKey(data.type, data.id, data.extra || '');
  const prev = readStore()[key];
  if (!prev && position < 1) return false;

  return commitEntry(
    key,
    buildEntry({ ...prev, ...data }, Math.max(position, 1), duration || Number(prev?.duration) || 0)
  );
}

export function getContinueWatching(limit = 40) {
  return Object.values(readStore())
    .filter((c) => c && c.type && c.id != null && !isNearlyFinished(c.position, c.duration))
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
    .slice(0, limit);
}

export function removeCheckpoint(type, id, extra = '') {
  const all = { ...readStore() };
  delete all[checkpointKey(type, id, extra)];
  writeStore(all);
}

/** Forget the in-memory copy, so data removed from storage isn't written back. */
export function resetCheckpointCache() {
  memoryCache = null;
}

export function clearAllCheckpoints() {
  writeStore({});
}

export function formatResumeLabel(position, duration) {
  const fmt = (sec) => {
    const s = Math.max(0, Math.floor(sec || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
    return `${m}:${String(r).padStart(2, '0')}`;
  };
  const p = Number(position) || 0;
  const d = normalizeDuration(p, duration);
  if (p < 2 && !d) return 'Just started';
  if (d > 0) return `${fmt(p)} / ${fmt(d)}`;
  return fmt(p);
}
