/**
 * webOS HTML5 video controller + browser / Simulator fallbacks.
 * Real TV: native <source> + mediaOption (HLS).
 * Simulator: no mediaOption (unsupported); HLS via hls.js.
 */

import Hls from 'hls.js';
import { isSimulator, isWebOS } from '../platform';
import { createTrackSelector } from './tracks';
import { createTvSubtitles } from './tvSubtitles';
import { createPlaybackDiagnostics, detectUrlKind, sanitizePlaybackUrl } from './diagnostics';

const SEEK_LOCK_MS = 5000;
const SEEK_STICKY_MS = 10000;
const OPEN_TIMEOUT_MS = 18000;
const FRAME_WAIT_MS = 10000;
/** Errors this soon after the start are reported a little later: some pass by themselves */
const EARLY_ERROR_MS = 2500;

function openTimeoutMs(opts) {
  const n = opts && Number(opts.timeoutMs);
  if (n > 2000 && n < 120000) return n;
  return OPEN_TIMEOUT_MS;
}

function pathOfUrl(url) {
  const s = String(url || '');
  const noHash = s.split('#')[0];
  const noQuery = noHash.split('?')[0];
  return noQuery.toLowerCase();
}

function isHlsUrl(url) {
  return pathOfUrl(url).slice(-5) === '.m3u8';
}

function isMp4Url(url) {
  const p = pathOfUrl(url);
  return p.slice(-4) === '.mp4' || p.slice(-4) === '.m4v';
}

function mimeForUrl(url) {
  if (isHlsUrl(url)) return 'application/vnd.apple.mpegurl';
  if (isMp4Url(url)) return 'video/mp4';
  const u = pathOfUrl(url);
  if (u.slice(-3) === '.ts' || /\.ts$/i.test(u)) return 'video/mp2t';
  return 'video/mp4';
}

function mediaErrorMessage(video, fallback) {
  try {
    const err = video && video.error;
    if (err && typeof err.code === 'number') {
      return `${fallback || 'HTML5 media error'} (code ${err.code})`;
    }
  } catch (_) {
    /* ignore */
  }
  return fallback || 'HTML5 media error';
}

function mediaStateSuffix(video) {
  if (!video) return '';
  try {
    const err = video.error;
    const parts = [
      `readyState=${Number(video.readyState) || 0}`,
      `networkState=${Number(video.networkState) || 0}`,
      `currentTime=${Number.isFinite(video.currentTime) ? video.currentTime.toFixed(2) : 'n/a'}`,
    ];
    if (err && typeof err.code === 'number') {
      parts.push(`errorCode=${err.code}`);
      if (err.message) parts.push(`errorMessage=${err.message}`);
    }
    return ` [${parts.join(', ')}]`;
  } catch (_) {
    return '';
  }
}

function withTimeout(promise, ms, label) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(label || 'Timeout')), ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      }
    );
  });
}

function unmute(video) {
  try {
    video.muted = false;
    video.defaultMuted = false;
    video.volume = 1;
    if (typeof video.setAttribute === 'function') {
      video.removeAttribute('muted');
    }
  } catch (_) {
    /* ignore */
  }
}

export function createPlayerController({
  onBuffering,
  onError,
  onEnded,
  onTimeUpdate,
  onDiagnostics,
  onTracks,
  onTrackRefused,
  trackChoices,
} = {}) {
  const mode = 'html5';
  let videoEl = null;
  let hls = null;
  let timeTimer = null;
  let prepared = false;
  /** When false, media errors are ignored (avoids retry toasts during open/failover). */
  let emitMediaErrors = false;
  let isLive = false;
  let lastKnownTime = 0;
  let lastKnownDuration = 0;
  let seekLockUntil = 0;
  let seekStickyUntil = 0;
  let seekTargetSec = 0;
  const diagnostics = createPlaybackDiagnostics({ onUpdate: onDiagnostics });
  const tvSubtitles = createTvSubtitles({
    onFound: (count) => diagnostics.log('subtitles', { detail: `${count} in the file` }),
    onRefused: () => {
      diagnostics.log('subtitles', { detail: 'refused by the TV' });
      delete (trackChoices || {}).text;
      if (onTrackRefused) onTrackRefused('text');
    },
  });
  const tracks = createTrackSelector({
    choices: trackChoices,
    onTracks,
    onRefused: onTrackRefused,
    tvSubtitles,
  });

  function stateSuffix(video) {
    const base = mediaStateSuffix(video);
    const snapshot = diagnostics.snapshot();
    const entries = snapshot.entries || [];
    const last = entries.length ? entries[entries.length - 1] : null;
    if (!last) return base;
    return `${base} [lastEvent=${last.event}@${(last.t / 1000).toFixed(1)}s]`;
  }

  function clearTimer() {
    if (timeTimer) {
      clearInterval(timeTimer);
      timeTimer = null;
    }
  }

  function destroyHls() {
    if (hls) {
      try {
        hls.destroy();
      } catch (_) {
        /* ignore */
      }
      hls = null;
    }
  }

  function emitTime(force = false) {
    const now = Date.now();
    if (!force && (now < seekLockUntil || now < seekStickyUntil)) {
      if (onTimeUpdate) onTimeUpdate(seekTargetSec, lastKnownDuration);
      return;
    }
    if (onTimeUpdate) onTimeUpdate(lastKnownTime, lastKnownDuration);
  }

  function acceptEngineTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return;
    const now = Date.now();

    if (now < seekLockUntil || now < seekStickyUntil) {
      if (Math.abs(sec - seekTargetSec) <= 2.5) {
        seekLockUntil = 0;
        seekStickyUntil = 0;
        lastKnownTime = sec;
        emitTime(true);
        return;
      }
      if (now < seekStickyUntil) {
        if (onTimeUpdate) onTimeUpdate(seekTargetSec, lastKnownDuration);
        return;
      }
      seekLockUntil = 0;
      seekStickyUntil = 0;
    }

    if (sec === 0 && lastKnownTime > 3) return;
    lastKnownTime = sec;
    emitTime(true);
  }

  function startTimer() {
    clearTimer();
    timeTimer = setInterval(() => {
      try {
        if (videoEl) {
          if (Number.isFinite(videoEl.duration) && videoEl.duration > 0) {
            lastKnownDuration = videoEl.duration;
          }
          acceptEngineTime(videoEl.currentTime);
          tracks.update();
        }
      } catch (_) {
        /* ignore */
      }
    }, 350);
  }

  function getCurrentTime() {
    const now = Date.now();
    if (now < seekLockUntil || now < seekStickyUntil) return seekTargetSec;
    return lastKnownTime;
  }

  function getDuration() {
    return lastKnownDuration;
  }

  function armSeekLock(target) {
    seekTargetSec = target;
    lastKnownTime = target;
    seekLockUntil = Date.now() + SEEK_LOCK_MS;
    seekStickyUntil = Date.now() + SEEK_STICKY_MS;
    emitTime(true);
  }

  function seekTo(seconds, { fromUser = true } = {}) {
    if (isLive) return;
    const dur = lastKnownDuration;
    let target = Math.max(0, Number(seconds) || 0);
    if (dur > 0) target = Math.min(target, Math.max(0, dur - 1));

    if (fromUser) armSeekLock(target);
    else {
      seekTargetSec = target;
      lastKnownTime = target;
    }

    if (videoEl) {
      try {
        videoEl.currentTime = target;
        seekLockUntil = Date.now() + 500;
        seekStickyUntil = Date.now() + 1500;
      } catch (_) {
        seekLockUntil = 0;
        seekStickyUntil = 0;
      }
    }
  }

  function seekBy(deltaSeconds) {
    if (isLive) return;
    seekTo(getCurrentTime() + deltaSeconds, { fromUser: true });
  }

  function ensureVideo() {
    if (videoEl) return videoEl;
    videoEl = document.createElement('video');
    videoEl.id = 'iptv-html5-player';
    videoEl.setAttribute('playsinline', 'true');
    videoEl.setAttribute('webkit-playsinline', 'true');
    videoEl.preload = 'auto';
    unmute(videoEl);
    Object.assign(videoEl.style, {
      position: 'fixed',
      left: '0',
      top: '0',
      width: '1920px',
      height: '1080px',
      zIndex: '150',
      background: 'var(--video-bg)',
      objectFit: 'contain',
    });
    document.body.appendChild(videoEl);
    diagnostics.attach(videoEl);
    videoEl.addEventListener('waiting', () => onBuffering && onBuffering(true));
    videoEl.addEventListener('playing', () => {
      unmute(videoEl);
      onBuffering && onBuffering(false);
    });
    videoEl.addEventListener('canplay', () => onBuffering && onBuffering(false));
    videoEl.addEventListener('ended', () => onEnded && onEnded());
    videoEl.addEventListener('error', () => {
      if (!emitMediaErrors || !prepared) return;
      if (onError) onError(mediaErrorMessage(videoEl, 'HTML5 media error'));
    });
    // Late events of a closed video still arrive
    videoEl.addEventListener('timeupdate', () => {
      if (!videoEl) return;
      if (Number.isFinite(videoEl.duration) && videoEl.duration > 0) {
        lastKnownDuration = videoEl.duration;
      }
      acceptEngineTime(videoEl.currentTime);
    });
    videoEl.addEventListener('seeked', () => {
      seekLockUntil = 0;
      seekStickyUntil = 0;
      if (videoEl && Number.isFinite(videoEl.currentTime)) {
        lastKnownTime = videoEl.currentTime;
        emitTime(true);
      }
    });
    return videoEl;
  }

  function clearSources(video) {
    destroyHls();
    try {
      while (video.firstChild) video.removeChild(video.firstChild);
    } catch (_) {
      /* ignore */
    }
    try {
      video.removeAttribute('src');
      video.load();
    } catch (_) {
      /* ignore */
    }
  }

  function waitForPlaying(video, ms) {
    return withTimeout(
      new Promise((resolve, reject) => {
        if (!video.paused && video.readyState >= 2) {
          resolve();
          return;
        }
        const onPlaying = () => {
          cleanup();
          resolve();
        };
        const onCanPlay = () => {
          unmute(video);
          video
            .play()
            .then(() => {
              cleanup();
              resolve();
            })
            .catch(() => {
              /* keep waiting */
            });
        };
        const onErr = () => {
          cleanup();
          reject(
            new Error(mediaErrorMessage(video, 'HTML5 media error') + stateSuffix(video))
          );
        };
        function cleanup() {
          video.removeEventListener('playing', onPlaying);
          video.removeEventListener('canplay', onCanPlay);
          video.removeEventListener('error', onErr);
        }
        video.addEventListener('playing', onPlaying);
        video.addEventListener('canplay', onCanPlay);
        video.addEventListener('error', onErr);
        unmute(video);
        video.play().catch(() => {
          /* autoplay may need canplay first */
        });
      }),
      ms,
      'Playback start timeout' + stateSuffix(video)
    );
  }

  /**
   * Prefer a decoded frame; also accept advancing currentTime (HLS sometimes
   * reports dimensions late). Do not probe audio — that caused false retries.
   */
  function waitForVideoFrame(video, ms) {
    return withTimeout(
      new Promise((resolve, reject) => {
        const check = () => {
          const hasFrame = video.videoWidth > 0 && video.videoHeight > 0;
          const advancing = !video.paused && video.currentTime > 0.25;
          if (hasFrame || advancing) {
            cleanup();
            resolve();
          }
        };
        const onErr = () => {
          cleanup();
          reject(
            new Error(mediaErrorMessage(video, 'HTML5 media error') + stateSuffix(video))
          );
        };
        function cleanup() {
          video.removeEventListener('loadeddata', check);
          video.removeEventListener('loadedmetadata', check);
          video.removeEventListener('playing', check);
          video.removeEventListener('timeupdate', check);
          video.removeEventListener('resize', check);
          video.removeEventListener('error', onErr);
        }
        video.addEventListener('loadeddata', check);
        video.addEventListener('loadedmetadata', check);
        video.addEventListener('playing', check);
        video.addEventListener('timeupdate', check);
        video.addEventListener('resize', check);
        video.addEventListener('error', onErr);
        check();
      }),
      ms,
      'No video frame (codec unsupported in Simulator?)' + stateSuffix(video)
    );
  }

  async function openWithHlsJs(video, url) {
    if (!Hls.isSupported()) {
      throw new Error('HLS.js not supported');
    }
    destroyHls();
    hls = new Hls({
      enableWorker: false,
      lowLatencyMode: false,
      maxBufferLength: 30,
      // Prefer AAC when multiple audio renditions exist
      defaultAudioCodec: undefined,
    });
    await withTimeout(
      new Promise((resolve, reject) => {
        hls.loadSource(url);
        hls.attachMedia(video);
        hls.on(Hls.Events.MANIFEST_PARSED, (_e, data) => {
          try {
            if (data && data.levels && data.audioTracks && data.audioTracks.length) {
              // pick first audio track explicitly
              hls.audioTrack = 0;
            }
          } catch (_) {
            /* ignore */
          }
          resolve();
        });
        hls.on(Hls.Events.LEVEL_LOADING, () => {
          diagnostics.log('hls-level-loading');
        });
        hls.on(Hls.Events.FRAG_LOADING, () => {
          diagnostics.log('hls-frag-loading');
        });
        hls.on(Hls.Events.ERROR, (_evt, data) => {
          if (data && data.fatal) {
            diagnostics.log('hls-error', {
              detail: data.details || '',
              fatal: !!data.fatal,
              type: data.type || '',
            });
            reject(new Error((data.details || data.type || 'HLS fatal error') + stateSuffix(video)));
          }
        });
      }),
      OPEN_TIMEOUT_MS,
      'HLS manifest timeout'
    );
    unmute(video);
    await waitForPlaying(video, OPEN_TIMEOUT_MS);
    await waitForVideoFrame(video, FRAME_WAIT_MS);
    unmute(video);
  }

  async function openNativeTv(video, url, live, startAt, forceHls, timeoutMs) {
    const hls = forceHls || isHlsUrl(url);
    const mime = hls ? 'application/vnd.apple.mpegurl' : mimeForUrl(url);
    const source = document.createElement('source');
    source.setAttribute('src', url);
    const waitMs = timeoutMs || OPEN_TIMEOUT_MS;

    if (hls) {
      // Same open as Live TV: HLS transport + adaptiveStreaming (proven on webOS 4.4).
      const options = {
        option: {
          transmission: {
            playTime: { start: 0 },
          },
          adaptiveStreaming: {
            adaptiveResolution: true,
            bps: { start: 500000 },
          },
        },
      };
      source.setAttribute(
        'type',
        `${mime};mediaOption=${encodeURI(JSON.stringify(options))}`
      );
    } else {
      // Progressive MP4: URI transport only (no adaptiveStreaming).
      const resumeMs = !live && startAt > 5 ? Math.floor(startAt * 1000) : 0;
      if (resumeMs > 0) {
        const options = {
          option: {
            transmission: {
              playTime: { start: resumeMs },
            },
          },
        };
        source.setAttribute(
          'type',
          `video/mp4;mediaOption=${encodeURI(JSON.stringify(options))}`
        );
      } else {
        source.setAttribute('type', 'video/mp4');
      }
    }

    video.appendChild(source);
    video.load();
    tvSubtitles.open(video);
    unmute(video);
    await waitForPlaying(video, waitMs);
    await waitForVideoFrame(video, Math.min(FRAME_WAIT_MS, waitMs));
    unmute(video);

    if (hls && !live && startAt > 5) {
      try {
        video.currentTime = startAt;
        lastKnownTime = startAt;
        seekTargetSec = startAt;
      } catch (_) {
        /* ignore */
      }
    }
  }

  async function openPlain(video, url, live, startAt, timeoutMs) {
    const waitMs = timeoutMs || OPEN_TIMEOUT_MS;
    video.src = url;
    video.load();
    unmute(video);
    await waitForPlaying(video, waitMs);
    await waitForVideoFrame(video, Math.min(FRAME_WAIT_MS, waitMs));
    unmute(video);
    if (!live && startAt > 5) {
      video.currentTime = startAt;
      lastKnownTime = startAt;
    }
  }

  async function open(url, { live = false, startAt = 0, hls: wantHls = false, timeoutMs } = {}) {
    prepared = false;
    isLive = !!live;
    seekLockUntil = 0;
    seekStickyUntil = 0;
    lastKnownTime = !live && startAt > 0 ? startAt : 0;
    lastKnownDuration = 0;
    seekTargetSec = lastKnownTime;

    const video = ensureVideo();
    video.style.display = 'block';
    emitMediaErrors = false;
    clearSources(video);
    unmute(video);

    const sim = isSimulator();
    const onDevice = isWebOS() && !sim;
    const forceHls = !!wantHls;
    const isM3u8 = forceHls || isHlsUrl(url);
    const isTs = /\.ts(\?|$)/i.test(pathOfUrl(url));
    const softDesktop = sim || (!isWebOS() && import.meta.env.DEV);
    const waitMs = openTimeoutMs({ timeoutMs });
    diagnostics.clear({
      url: sanitizePlaybackUrl(url),
      urlKind: detectUrlKind(url),
      playerType:
        sim || (!isWebOS() && import.meta.env.DEV)
          ? forceHls || isHlsUrl(url)
            ? 'hls.js'
            : 'plain'
          : onDevice
            ? 'native-tv'
            : 'plain',
      live: !!live,
    });
    diagnostics.log('open-start');
    if (onBuffering) onBuffering(true);

    try {
      if (softDesktop) {
        if (isTs) {
          throw new Error('MPEG-TS not playable in Simulator — try .m3u8');
        }
        if (isM3u8) {
          await openWithHlsJs(video, url);
        } else {
          await openPlain(video, url, live, startAt, waitMs);
        }
      } else if (onDevice) {
        await openNativeTv(video, url, live, startAt, forceHls, waitMs);
      } else {
        if (isM3u8) {
          throw new Error('HLS (.m3u8) not supported in browser — use Simulator/TV');
        }
        await openPlain(video, url, live, startAt, waitMs);
      }

      prepared = true;
      diagnostics.log('open-complete', {
        urlKind: detectUrlKind(url),
        playerType: diagnostics.snapshot().context.playerType,
      });
      unmute(video);
      if (onBuffering) onBuffering(false);
      tracks.open(video, hls);
      startTimer();
      // Allow media errors only after a stable start (skip transient open glitches)
      setTimeout(() => {
        if (!prepared || videoEl !== video) return;
        emitMediaErrors = true;
        // A stream that broke off meanwhile won't report it again
        if (video.error && onError) onError(mediaErrorMessage(video, 'HTML5 media error'));
      }, EARLY_ERROR_MS);
    } catch (e) {
      diagnostics.log('open-failed', {
        detail: e && e.message ? e.message : String(e),
      });
      emitMediaErrors = false;
      // Stop any partially started stream so retries don't leave audio/video in the background
      try {
        video.pause();
      } catch (_) {
        /* ignore */
      }
      clearSources(video);
      prepared = false;
      throw e;
    }
  }

  function play() {
    try {
      if (videoEl) {
        unmute(videoEl);
        videoEl.play();
      }
    } catch (_) {
      /* ignore */
    }
  }

  function pause() {
    try {
      if (videoEl) videoEl.pause();
    } catch (_) {
      /* ignore */
    }
  }

  function togglePlay() {
    try {
      if (videoEl) {
        if (videoEl.paused) play();
        else pause();
      }
    } catch (_) {
      /* ignore */
    }
  }

  function close() {
    tracks.close();
    tvSubtitles.close();
    emitMediaErrors = false;
    prepared = false;
    clearTimer();
    destroyHls();
    seekLockUntil = 0;
    seekStickyUntil = 0;
    diagnostics.log('close');
    if (videoEl) {
      try {
        videoEl.pause();
        clearSources(videoEl);
        videoEl.remove();
      } catch (_) {
        /* ignore */
      }
      videoEl = null;
    }
    diagnostics.detach();
  }

  function isPlaying() {
    try {
      return !!(videoEl && !videoEl.paused);
    } catch {
      return false;
    }
  }

  return {
    open,
    play,
    pause,
    togglePlay,
    seekTo,
    seekBy,
    close,
    selectTrack: tracks.select,
    getCurrentTime,
    getDuration,
    isPlaying,
    getMode: () => mode,
    isPrepared: () => prepared,
    getDiagnostics: () => diagnostics.snapshot(),
  };
}
