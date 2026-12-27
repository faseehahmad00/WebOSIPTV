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

export function sanitizePlaybackUrl(url) {
  const raw = String(url || '');
  if (!raw) return '';
  return raw.replace(
    /(\/(?:movie|series|live)\/)([^/]+)\/([^/]+)\//i,
    '$1***/***/'
  );
}

export function detectUrlKind(url) {
  const clean = sanitizePlaybackUrl(url).toLowerCase();
  if (!clean) return 'unknown';
  if (clean.indexOf('127.0.0.1') >= 0 && clean.indexOf('/vod/') >= 0) return 'loopback-remux';
  if (clean.indexOf('127.0.0.1') >= 0) return 'loopback-proxy';
  if (/\.m3u8(\?|#|$)/i.test(clean)) return 'hls';
  if (/\.mp4(\?|#|$)/i.test(clean) || /\.m4v(\?|#|$)/i.test(clean)) return 'mp4';
  if (/\.ts(\?|#|$)/i.test(clean)) return 'ts';
  if (/\.mkv(\?|#|$)/i.test(clean)) return 'mkv';
  if (/\.avi(\?|#|$)/i.test(clean)) return 'avi';
  return 'unknown';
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
    errorMessage: err.message || '',
    ...extra,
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
