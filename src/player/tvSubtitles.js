/**
 * Subtitles inside a file (MKV, MP4) on the TV. webOS leaves them out of the video
 * element's textTracks; its media service knows them, and the TV draws them itself.
 * LG doesn't document this service, so without a usable answer there are simply none.
 */

const MEDIA_SERVICE = 'luna://com.webos.media/';
const REPLY_TIMEOUT_MS = 5000;
const ID_CHECK_MS = 200;
/** A jump in the video can make the TV drop the subtitles, so they are chosen again */
const AFTER_SEEK_MS = 600;
const AFTER_REFUSAL_MS = 1500;
/** The TV may ignore a track that is chosen right after the subtitles are switched on */
const AFTER_ENABLE_MS = 500;

function call(method, parameters, { onReply, onFail }) {
  const bridge = new window.PalmServiceBridge();
  bridge.onservicecallback = (text) => {
    let reply = null;
    try {
      reply = JSON.parse(text);
    } catch (_) {
      /* treated as a refusal */
    }
    if (!reply || reply.returnValue === false || reply.errorCode) onFail();
    else onReply(reply);
  };
  bridge.call(MEDIA_SERVICE + method, JSON.stringify(parameters));
  return bridge;
}

function cancel(bridge) {
  try {
    if (bridge) bridge.cancel();
  } catch (_) {
    /* already gone */
  }
}

/** One answer or a failure; a TV that stays silent counts as refusing */
function request(method, parameters) {
  return new Promise((resolve, reject) => {
    let bridge = null;
    const fail = () => reject(new Error(`${method} was refused`));
    const timer = setTimeout(() => {
      cancel(bridge);
      fail();
    }, REPLY_TIMEOUT_MS);
    const done = (finish) => () => {
      clearTimeout(timer);
      finish();
    };
    bridge = call(method, parameters, { onReply: done(resolve), onFail: done(fail) });
  });
}

function readTracks(reply) {
  const { programInfo } = reply.sourceInfo || {};
  const program = Array.isArray(programInfo) ? programInfo[0] : programInfo;
  const list = program && program.subtitleTrackInfo;
  if (!Array.isArray(list)) return null;
  return list.map((track, index) => {
    const language = (track && track.language) || '';
    // webOS 4 writes "(null)" for a language it doesn't tell
    return { index, language: language === '(null)' ? '' : language, name: '' };
  });
}

/** `onFound(count)` when the TV has named the tracks, `onRefused` when it can't show one. */
export function createTvSubtitles({ onFound, onRefused }) {
  let video = null;
  let mediaId = '';
  let subscription = null;
  let idTimer = null;
  let seekTimer = null;
  let tracks = [];
  let selected = null;
  /** Counts the choices, so a late answer to an earlier one changes nothing */
  let turn = 0;

  /** `again` allows a second try: right after a jump the TV may not be ready yet */
  async function apply(index, again = false) {
    turn += 1;
    const mine = turn;
    const id = mediaId;
    try {
      await request('setSubtitleEnable', { mediaId: id, enable: index != null });
      if (mine !== turn || index == null) return;
      await new Promise((resolve) => setTimeout(resolve, AFTER_ENABLE_MS));
      if (mine !== turn) return;
      await request('selectTrack', { mediaId: id, type: 'text', index });
    } catch (_) {
      if (mine !== turn) return;
      if (again) {
        seekTimer = setTimeout(() => apply(index), AFTER_REFUSAL_MS);
        return;
      }
      selected = null;
      if (index != null) request('setSubtitleEnable', { mediaId: id, enable: false }).catch(() => {});
      onRefused();
    }
  }

  function onSeeked() {
    clearTimeout(seekTimer);
    seekTimer = setTimeout(() => {
      if (selected != null) apply(selected, true);
    }, AFTER_SEEK_MS);
  }

  function subscribe() {
    subscription = call(
      'subscribe',
      { mediaId, subscribe: true },
      {
        onReply: (reply) => {
          const found = readTracks(reply);
          if (!found || !video) return;
          tracks = found;
          onFound(found.length);
        },
        onFail: () => {},
      }
    );
  }

  function close() {
    turn += 1;
    clearInterval(idTimer);
    clearTimeout(seekTimer);
    cancel(subscription);
    if (video) video.removeEventListener('seeked', onSeeked);
    video = null;
    mediaId = '';
    subscription = null;
    tracks = [];
    selected = null;
  }

  /** Call when a stream starts loading: the TV may name the tracks only once, early on. */
  function open(nextVideo) {
    close();
    if (typeof window.PalmServiceBridge !== 'function') return;
    video = nextVideo;
    video.addEventListener('seeked', onSeeked);
    const oldId = video.mediaId || '';
    idTimer = setInterval(() => {
      const id = (video && video.mediaId) || '';
      if (!id || id === oldId || id.charAt(0) === '<') return;
      clearInterval(idTimer);
      mediaId = id;
      try {
        subscribe();
      } catch (_) {
        /* plays without a choice of subtitles */
      }
    }, ID_CHECK_MS);
  }

  function select(index) {
    clearTimeout(seekTimer);
    selected = index;
    apply(index);
  }

  return { open, close, select, read: () => tracks, selected: () => selected };
}
