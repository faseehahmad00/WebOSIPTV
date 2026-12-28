import { maskSecrets } from '../api/redact';

const EVENT_NAMES = [
  'loadstart',
  'loadedmetadata',
  'loadeddata',
  'canplay',
  'canplaythrough',
  'play',
  'playing',
  'waiting',
  'stalled',
  'suspend',
  'progress',
  'pause',
  'ended',
  'abort',
  'error',
];

function nowMs(startedAt) {
  return Math.max(0, Date.now() - startedAt);
}

function safeNumber(value) {
  return Number.isFinite(value) ? Number(value) : null;
}

function readError(video) {
  try {
    const err = video && video.error;
    if (!err) return { code: 0, message: '' };
    return {
      code: Number(err.code) || 0,
      message: String(err.message || ''),
    };
  } catch (_) {
    return { code: 0, message: '' };
  }
}

/** Public sample hosts used by Playback Test, and the TV itself: shown in full */
const READABLE_HOSTS = ['media.w3.org', 'test-streams.mux.dev', '127.0.0.1', 'localhost'];

/**
 * Hide the provider's address, login and query string: this text is shown on
 * screen and ends up in photos. The kind of path and the extension stay visible.
 */
export function sanitizePlaybackUrl(url) {
  const raw = maskSecrets(url).trim();
  if (!raw) return '';
  const parts = raw.match(/^([a-z][a-z0-9+.-]*:\/\/)([^/?#]*)([^?#]*)(.*)$/i);
  if (!parts) return '***';
  const [, scheme, host, path, rest] = parts;
  const query = rest ? '?***' : '';
  if (READABLE_HOSTS.indexOf(host.toLowerCase().replace(/:\d+$/, '')) >= 0) {
    const shown = path.replace(/\/(movie|series|live)\/[^/]+\/[^/]+\//i, '/$1/***/***/');
    return `${scheme}${host.replace(/^.*@/, '')}${shown}${query}`;
  }
  const xtream = path.match(/\/(movie|series|live)\/[^/]+\/[^/]+\/([^/]+)$/i);
  if (xtream) return `${scheme}***/${xtream[1]}/***/***/${xtream[2]}${query}`;
  const ext = path.match(/\.(m3u8|mp4|m4v|ts|mkv|avi|php)$/i);
  return `${scheme}***/***${ext ? ext[0] : ''}${query}`;
}

/** Error text can quote the stream address or its parameters. */
export function sanitizeText(value) {
  const text = value && value.message ? value.message : value;
  // With spaces or quotes in a login there is no telling where an address ends: hide the rest
  return maskSecrets(text)
    .replace(/[a-z][a-z0-9+.-]*:\/\/.*/gi, (url) => sanitizePlaybackUrl(url))
    .replace(/\b(username|password)(=|%3D)[^&\n]*/gi, '$1=***');
}

export function detectUrlKind(url) {
  const raw = String(url || '').toLowerCase();
  if (!raw) return 'unknown';
  const path = raw.split(/[?#]/)[0];
  if (/^[a-z]+:\/\/127\.0\.0\.1(:|\/|$)/.test(path)) {
    return path.indexOf('/vod/') >= 0 ? 'loopback-remux' : 'loopback-proxy';
  }
  const ext = path.match(/\.(m3u8|mp4|m4v|ts|mkv|avi)$/);
  if (!ext) return 'unknown';
  if (ext[1] === 'm3u8') return 'hls';
  return ext[1] === 'm4v' ? 'mp4' : ext[1];
}

function buildEntry(video, startedAt, eventName, extra = {}) {
  const err = readError(video);
  return {
    t: nowMs(startedAt),
    event: eventName,
    currentTime: safeNumber(video && video.currentTime),
    duration: safeNumber(video && video.duration),
    readyState: video ? Number(video.readyState) || 0 : 0,
    networkState: video ? Number(video.networkState) || 0 : 0,
    errorCode: err.code,
    errorMessage: sanitizeText(err.message),
    ...extra,
    detail: sanitizeText(extra.detail),
  };
}

export function createPlaybackDiagnostics({ limit = 12, onUpdate } = {}) {
  let video = null;
  let startedAt = Date.now();
  let handlers = [];
  let entries = [];
  let context = {
    url: '',
    urlKind: 'unknown',
    playerType: 'unknown',
    live: false,
  };

  function emit() {
    if (onUpdate) {
      onUpdate({
        entries: entries.slice(),
        context: { ...context },
      });
    }
  }

  function push(eventName, extra = {}) {
    const entry = buildEntry(video, startedAt, eventName, extra);
    entries = entries.concat(entry).slice(-limit);
    emit();
  }

  function detach() {
    if (!video || !handlers.length) return;
    for (let i = 0; i < handlers.length; i++) {
      const { name, fn } = handlers[i];
      video.removeEventListener(name, fn);
    }
    handlers = [];
  }

  function attach(nextVideo) {
    detach();
    video = nextVideo || null;
    if (!video) {
      emit();
      return;
    }
    handlers = EVENT_NAMES.map((name) => {
      const fn = () => push(name);
      video.addEventListener(name, fn);
      return { name, fn };
    });
    emit();
  }

  function clear(nextContext = {}) {
    startedAt = Date.now();
    entries = [];
    context = {
      url: '',
      urlKind: 'unknown',
      playerType: 'unknown',
      live: false,
      ...nextContext,
    };
    emit();
  }

  function setContext(nextContext = {}) {
    context = {
      ...context,
      ...nextContext,
    };
    emit();
  }

  return {
    attach,
    detach,
    clear,
    setContext,
    log: push,
    snapshot() {
      return {
        entries: entries.slice(),
        context: { ...context },
      };
    },
  };
}
