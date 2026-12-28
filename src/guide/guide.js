/**
 * Program guide: what is on now and next on one channel.
 * Kept in memory per client, so every playlist has its own and nothing is written to the TV.
 */

const MINUTE = 60 * 1000;
/** The TV's service handles these one at a time */
const MAX_ACTIVE = 1;
/** A guide can change, so it is read again after this long even if it still has programs */
const MAX_AGE_MS = 60 * MINUTE;
const NO_GUIDE_MS = 15 * MINUTE;
const FAILED_MS = 2 * MINUTE;
/** Failures or channels without a guide, in a row, before leaving the provider alone for a while */
const FAILURES_BEFORE_PAUSE = 3;
const EMPTY_BEFORE_PAUSE = 12;

/** Titles are base64 in most panels, plain text in some. "News" is both: then it is not valid UTF-8 */
export function decodeText(value) {
  const text = String(value == null ? '' : value).trim();
  if (!text || text.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(text)) return text;
  try {
    const bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
    const decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes).trim();
    // eslint-disable-next-line no-control-regex
    return /[\x00-\x08\x0e-\x1f]/.test(decoded) ? text : decoded;
  } catch (_) {
    return text;
  }
}

/** "2026-12-27 20:00:00" as if it were UTC, NaN if it is something else */
function wallClock(value) {
  const m = /^(\d{4})-(\d\d)-(\d\d)[ T](\d\d):(\d\d)(?::(\d\d))?/.exec(String(value || ''));
  return m ? Date.UTC(m[1], m[2] - 1, m[3], m[4], m[5], m[6] || 0) : NaN;
}

/** How far a time zone is ahead of UTC at a moment. Throws for a zone the TV does not know */
function zoneOffset(timeZone, at) {
  // As text, because formatToParts() needs a newer browser than webOS 4 has
  const shown = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour12: false,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).format(new Date(at));
  const [month, day, year, hour, minute, second] = shown.match(/\d+/g).map(Number);
  return Date.UTC(year, month - 1, day, hour % 24, minute, second) - Math.floor(at / 1000) * 1000;
}

/**
 * Turns the server's own clock time into a moment. The sign-in answer (`serverInfo`) names the
 * server's time zone, and has the same moment as clock time and as a timestamp.
 */
function serverTime(value, serverInfo) {
  const wall = wallClock(value);
  if (!Number.isFinite(wall)) return NaN;
  const { timezone, time_now: timeNow, timestamp_now: timestampNow } = serverInfo || {};
  if (timezone) {
    try {
      const guess = wall - zoneOffset(timezone, wall);
      return wall - zoneOffset(timezone, guess); // again, in case the clocks change in between
    } catch (_) {
      /* unknown zone */
    }
  }
  const offset = wallClock(timeNow) - Number(timestampNow) * 1000;
  if (Number.isFinite(offset) && Number(timestampNow) > 0) {
    return wall - Math.round(offset / (15 * MINUTE)) * 15 * MINUTE;
  }
  // Nothing known about the server: assume it is in the same zone as the TV
  return wall + new Date(wall).getTimezoneOffset() * MINUTE;
}

function moment(timestamp, text, serverInfo) {
  const sec = Number(timestamp);
  return sec > 0 ? sec * 1000 : serverTime(text, serverInfo);
}

/** Programs in order, each { title, start, end } in milliseconds */
export function parseGuide(data, serverInfo) {
  const listings = (data && data.epg_listings) || [];
  return Object.keys(listings)
    .map((key) => listings[key])
    .filter((p) => p && typeof p === 'object')
    .map((p) => ({
      title: decodeText(p.title),
      start: moment(p.start_timestamp, p.start, serverInfo),
      end: moment(p.stop_timestamp, p.end || p.stop, serverInfo),
    }))
    .filter((p) => p.title && p.end > p.start)
    .sort((a, b) => a.start - b.start);
}

/** What is on at `at`, and what follows. Either can be null */
export function nowAndNext(programs, at) {
  const list = programs || [];
  // Overlapping programs: the one that started last
  const now = list.filter((p) => p.start <= at && at < p.end).pop() || null;
  const next = list.find((p) => p.start > at) || null;
  return { now, next };
}

const states = new WeakMap();

function stateOf(client) {
  if (!states.has(client)) {
    states.set(client, {
      entries: new Map(),
      active: new Map(),
      waiting: null,
      failures: 0,
      empty: 0,
      pausedUntil: 0,
    });
  }
  return states.get(client);
}

function remember(state, id, programs, forMs) {
  const entry = { programs, until: Date.now() + forMs };
  state.entries.set(id, entry);
  return entry;
}

function keepFor(programs) {
  const { now, next } = nowAndNext(programs, Date.now());
  if (!now && !next) return NO_GUIDE_MS;
  // Once the last known program has started there is no next one to show
  const last = programs[programs.length - 1].start - Date.now();
  return Math.min(MAX_AGE_MS, Math.max(last, 2 * MINUTE));
}

async function fetchGuide(client, state, id) {
  try {
    const programs = parseGuide(await client.getShortEpg(id), client.serverInfo);
    state.failures = 0;
    state.empty = programs.length ? 0 : state.empty + 1;
    if (state.empty >= EMPTY_BEFORE_PAUSE) {
      state.empty = 0;
      state.pausedUntil = Date.now() + NO_GUIDE_MS;
    }
    return remember(state, id, programs, keepFor(programs));
  } catch (_) {
    state.failures += 1;
    if (state.failures >= FAILURES_BEFORE_PAUSE) {
      state.failures = 0;
      state.pausedUntil = Date.now() + NO_GUIDE_MS / 3;
    }
    const old = state.entries.get(id);
    return remember(state, id, old ? old.programs : [], FAILED_MS);
  }
}

function run(client, state, id) {
  const promise = fetchGuide(client, state, id).then((entry) => {
    state.active.delete(id);
    const { waiting } = state;
    state.waiting = null;
    if (waiting) waiting.resolve(loadGuide(client, waiting.id));
    return entry;
  });
  state.active.set(id, promise);
  return promise;
}

/** The programs already here for a channel, up to date or not. null if there are none yet */
export function cachedGuide(client, streamId) {
  const entry = stateOf(client).entries.get(String(streamId));
  return entry ? entry.programs : null;
}

/**
 * Resolves with the programs of a channel, or null if they were not asked for: the provider keeps
 * failing, or another channel was wanted before this one had its turn. Never rejects.
 */
export function loadGuide(client, streamId) {
  const state = stateOf(client);
  const id = String(streamId);
  const entry = state.entries.get(id);
  if (entry && Date.now() < entry.until) return Promise.resolve(entry.programs);
  if (state.active.has(id)) return state.active.get(id).then((e) => e.programs);
  if (Date.now() < state.pausedUntil) return Promise.resolve(entry ? entry.programs : null);
  if (state.active.size < MAX_ACTIVE) return run(client, state, id).then((e) => e.programs);
  // Only the latest channel waits
  if (state.waiting) state.waiting.resolve(null);
  return new Promise((resolve) => {
    state.waiting = { id, resolve };
  });
}
