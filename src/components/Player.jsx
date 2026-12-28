import { useEffect, useRef, useState, useCallback } from 'react';
import { createPlayerController } from '../player/html5';
import { sanitizeText } from '../player/diagnostics';
import { bindRemoteKeys, KEY, focusSelector } from '../navigation/focus';
import { saveCheckpoint, finishWatching, isNearlyFinished, registerWatching } from '../storage/checkpoints';
import { toast } from './Toast';
import { Icon } from './Icons';
import NowNext from './NowNext';
import NextEpisodeCard from './NextEpisodeCard';
import TrackMenu from './TrackMenu';
import './Player.css';

function isHlsCandidate(url) {
  return /\.m3u8(\?|#|$)/i.test(String(url || ''));
}

/** Never two at once: many accounts allow a single stream, and need a moment to notice it ended */
const RETRY_DELAYS_MS = [5000, 12000, 20000];
/** Between two addresses of the same stream, for the same reason */
const NEXT_ADDRESS_MS = 1500;
/** Our own closed stream no longer counts after this long */
const ACCOUNT_CHECK_MS = 10000;
/** Save often — 2 min alone is too sparse if pause hooks miss */
const CHECKPOINT_INTERVAL_MS = 30 * 1000;
/** If a resumed stream hasn't reached its position by now, it is playing from elsewhere */
const RESUME_SETTLE_MS = 60 * 1000;
/** A stream counts as really playing after this much playback, and as stable after the second */
const PLAYED_SEC = 2;
const STABLE_SEC = 30;
/** An end this close to the full length is a real one, also for very short videos */
const END_SLACK_SEC = 5;
/** Controls stay this long after the last key */
const CONTROLS_MS = 6000;
const NO_TRACKS = { audio: [], text: [], selected: { audio: null, text: null } };
const DEBUG_STORAGE_KEY = 'hometv.debugPlayback';

function readDebugFlag() {
  try {
    return localStorage.getItem(DEBUG_STORAGE_KEY) === '1';
  } catch (_) {
    return false;
  }
}

function writeDebugFlag(value) {
  try {
    localStorage.setItem(DEBUG_STORAGE_KEY, value ? '1' : '0');
  } catch (_) {
    /* ignore */
  }
}

function formatTime(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  return `${m}:${String(r).padStart(2, '0')}`;
}

/**
 * Arrow keys between the controls. The nearest one is not a good guide here: play/pause and
 * the two buttons above it are far apart, and the middle of the long seek bar can be nearer
 * than the next button of the row below it.
 * Returns whether the key was used.
 */
function moveInPlayer(dir, from, root) {
  if (!from || !root) return false;
  const find = (selector) => root.querySelector(selector);
  const play = find('[data-player-play="true"]');
  const back = find('[data-player-back="true"]');
  const tracksButton = find('[data-player-tracks="true"]');
  const row = from.closest('.player-transport');
  let next = null;
  if (row) {
    if (dir === 'up') next = find('.player-seek') || play;
    else if (dir !== 'down') {
      const buttons = Array.from(row.querySelectorAll('.player-chip')).filter((el) => !el.disabled);
      next = buttons[buttons.indexOf(from) + (dir === 'right' ? 1 : -1)];
    }
  } else if (from === play) {
    if (dir === 'down') return false;
    next = dir === 'left' ? back : tracksButton || (dir === 'up' ? back : null);
  } else if (from === back) {
    next = dir === 'down' ? play : dir === 'right' ? tracksButton || play : null;
  } else if (from === tracksButton) {
    next = dir === 'down' ? play : dir === 'left' ? back : null;
  } else {
    return false;
  }
  if (next) next.focus();
  return true;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export default function Player({
  client,
  item,
  startPosition = 0,
  onClose,
  onSwitchEpisode,
  onSwitchChannel,
}) {
  const [controlsVisible, setControlsVisible] = useState(true);
  const [buffering, setBuffering] = useState(false);
  const [current, setCurrent] = useState(startPosition || 0);
  const [duration, setDuration] = useState(0);
  const [paused, setPaused] = useState(false);
  const [retryLabel, setRetryLabel] = useState('');
  /** Shown with it when the provider says every stream of the account is taken */
  const [accountNote, setAccountNote] = useState('');
  const [sliderPct, setSliderPct] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [tracks, setTracks] = useState(NO_TRACKS);
  const [trackMenuOpen, setTrackMenuOpen] = useState(false);
  const [nextCardOpen, setNextCardOpen] = useState(false);
  const [debugEnabled, setDebugEnabled] = useState(() => readDebugFlag());
  const [diagnostics, setDiagnostics] = useState({
    entries: [],
    context: { url: '', urlKind: 'unknown', playerType: 'unknown', live: false },
  });

  const playerRef = useRef(null);
  const hideTimer = useRef(null);
  const resumeAtRef = useRef(startPosition || 0);
  const urlIndexRef = useRef(0);
  const draggingRef = useRef(false);
  const durationRef = useRef(0);
  const scrubCommitTimer = useRef(null);
  const lastCommitAt = useRef(0);
  const sliderPctRef = useRef(0);
  /**
   * The item the current controller is playing. Set when playback starts, not on
   * render: when the episode changes, the old one must still be saved as itself.
   */
  const playingRef = useRef(item);
  const overlayRef = useRef(null);
  /** Whether the current position is real, see persistProgress */
  const streamOpenRef = useRef(false);
  const streamOpenedAtRef = useRef(0);
  const startAtRef = useRef(0);
  const positionTrustedRef = useRef(false);
  /** Seconds the current stream has really played */
  const playedSecRef = useRef(0);
  const switchChannelRef = useRef(null);
  const onMediaRef = useRef(null);
  /** Audio and subtitles the user picked, kept for the next episode or channel */
  const trackChoicesRef = useRef({});
  const controlsVisibleRef = useRef(true);
  /** Control that had focus when the controls were hidden: hiding it takes its focus away */
  const lastControlRef = useRef(null);
  const currentRef = useRef(startPosition || 0);
  const durationUiRef = useRef(0);

  const persistProgress = useCallback((force = false) => {
    try {
      const it = playingRef.current;
      if (!it || it.live || it.type === 'live') return;
      if (!it.type || it.id == null || it.id === '') return;

      // A stream that failed or is still opening must not replace a good position
      if (!streamOpenRef.current) return;

      const p = playerRef.current;
      let t = Number(currentRef.current) || 0;
      try {
        if (p && p.isPrepared()) {
          const pt = p.getCurrentTime();
          if (Number.isFinite(pt)) t = pt;
        }
      } catch (_) {
        /* keep UI time */
      }

      if (!positionTrustedRef.current) {
        const startAt = startAtRef.current;
        // Resuming: wait until the player has jumped there, unless it plainly didn't
        const arrived =
          startAt > 5
            ? t >= startAt - 10 ||
              (playedSecRef.current > PLAYED_SEC &&
                Date.now() - streamOpenedAtRef.current > RESUME_SETTLE_MS)
            : t >= 5;
        if (!arrived) return;
        positionTrustedRef.current = true;
      }

      let d = Math.max(Number(durationRef.current) || 0, Number(durationUiRef.current) || 0);
      try {
        if (p) {
          const pd = p.getDuration();
          if (Number.isFinite(pd) && pd > 0) d = Math.max(d, pd);
        }
      } catch (_) {
        /* ignore */
      }

      if (!force && t < 5) return;

      const ok = saveCheckpoint({
        type: it.type,
        id: it.id,
        extra: it.extra || '',
        title: it.title || '',
        poster: it.poster || '',
        url: it.url || '',
        ext: it.ext || '',
        position: t,
        duration: d,
        seriesId: it.seriesId || '',
        season: it.season || '',
        episodeNum: it.episodeNum || '',
        seriesTitle: it.seriesTitle || '',
      });
      return ok;
    } catch (_) {
      return false;
    }
  }, []);

  const exitPlayer = useCallback(() => {
    try {
      persistProgress(true);
    } catch (_) {
      /* ignore */
    }
    try {
      playerRef.current?.close();
    } catch (_) {
      /* ignore */
    }
    onClose();
  }, [onClose, persistProgress]);

  const exitPlayerRef = useRef(exitPlayer);
  exitPlayerRef.current = exitPlayer;
  const persistProgressRef = useRef(persistProgress);
  persistProgressRef.current = persistProgress;
  const openedAtRef = useRef(0);

  const playlist = item.playlist || null;
  const playlistIndex = typeof item.playlistIndex === 'number' ? item.playlistIndex : -1;
  const hasPrevEp = playlist && playlistIndex > 0;
  const hasNextEp = playlist && playlistIndex >= 0 && playlistIndex < playlist.length - 1;
  const isSeries = !!playlist;
  const channelList = item.channelList || null;
  const channelIndex = typeof item.channelIndex === 'number' ? item.channelIndex : -1;
  const hasPrevCh = channelList && channelIndex > 0;
  const hasNextCh = channelList && channelIndex >= 0 && channelIndex < channelList.length - 1;
  const urlList = item.urlList && item.urlList.length ? item.urlList : [item.url];

  const bumpControls = useCallback(() => {
    controlsVisibleRef.current = true;
    setControlsVisible(true);
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => {
      const el = document.activeElement;
      const root = overlayRef.current;
      lastControlRef.current = root && root.contains(el) ? el : null;
      controlsVisibleRef.current = false;
      setControlsVisible(false);
    }, CONTROLS_MS);
  }, []);

  /** Focus play/pause unless a player control already has focus. */
  const ensurePlayerFocus = useCallback(() => {
    const root = overlayRef.current;
    if (!root) return;
    const el = document.activeElement;
    if (el && root.contains(el) && !el.disabled) return;
    const last = lastControlRef.current;
    if (last && root.contains(last) && !last.disabled) {
      last.focus();
      return;
    }
    focusSelector('[data-player-play="true"]', root);
  }, []);

  const syncPaused = useCallback(() => {
    const p = playerRef.current;
    if (p) setPaused(!p.isPlaying());
  }, []);

  const toggleDiagnostics = useCallback(() => {
    setDebugEnabled((prev) => {
      const next = !prev;
      writeDebugFlag(next);
      return next;
    });
    bumpControls();
  }, [bumpControls]);

  const setPct = useCallback((pct) => {
    const clamped = Math.max(0, Math.min(100, pct));
    sliderPctRef.current = clamped;
    setSliderPct(clamped);
    return clamped;
  }, []);

  const commitSeekSeconds = useCallback(
    (sec) => {
      if (item.live) return;
      const p = playerRef.current;
      if (!p || !p.isPrepared()) return;
      const now = Date.now();
      if (now - lastCommitAt.current < 200) return;
      lastCommitAt.current = now;

      const d = durationRef.current || p.getDuration() || 0;
      const target = Math.max(0, d > 0 ? Math.min(sec, d - 1) : sec);
      resumeAtRef.current = target;
      currentRef.current = target;
      setCurrent(target);
      if (d > 0) setPct(Math.min(100, (target / d) * 100));
      positionTrustedRef.current = true;
      p.seekTo(target, { fromUser: true });
      bumpControls();
    },
    [item.live, bumpControls, setPct]
  );

  const doSeekBy = useCallback(
    (delta) => {
      if (item.live) return;
      const p = playerRef.current;
      if (!p || !p.isPrepared()) return;
      const base = p.getCurrentTime() || resumeAtRef.current || 0;
      commitSeekSeconds(base + delta);
    },
    [item.live, commitSeekSeconds]
  );

  const previewPct = useCallback(
    (pct) => {
      draggingRef.current = true;
      setDragging(true);
      const clamped = setPct(pct);
      const d = durationRef.current;
      if (d > 0) setCurrent((clamped / 100) * d);
      bumpControls();
      if (scrubCommitTimer.current) clearTimeout(scrubCommitTimer.current);
      scrubCommitTimer.current = setTimeout(() => {
        const dur = durationRef.current;
        if (dur > 0) commitSeekSeconds((clamped / 100) * dur);
        draggingRef.current = false;
        setDragging(false);
        scrubCommitTimer.current = null;
      }, 450);
    },
    [bumpControls, commitSeekSeconds, setPct]
  );

  useEffect(() => {
    let cancelled = false;
    let retrying = false;
    /** Streams that open but fail again soon share one set of retries, so this always ends */
    let retriesUsed = 0;
    let lastSec = 0;
    /** Some engines cut the length down to where a broken stream stopped */
    let longestSec = 0;
    let falseEndAt = -1;
    setNextCardOpen(false);
    setTrackMenuOpen(false);
    playingRef.current = item;
    streamOpenRef.current = false;
    positionTrustedRef.current = false;
    startAtRef.current = startPosition || 0;
    resumeAtRef.current = startPosition || 0;
    currentRef.current = startPosition || 0;
    urlIndexRef.current = 0;
    setCurrent(startPosition || 0);
    sliderPctRef.current = 0;
    setSliderPct(0);
    setDuration(0);
    durationRef.current = 0;
    durationUiRef.current = 0;
    const focusTimer = setTimeout(ensurePlayerFocus, 40);

    // Ensure continue-watching has this title as soon as player opens
    try {
      if (item && !item.live && item.type !== 'live' && item.type && item.id != null) {
        registerWatching({
          type: item.type,
          id: item.id,
          extra: item.extra || '',
          title: item.title || '',
          poster: item.poster || '',
          url: item.url || '',
          ext: item.ext || '',
          position: startPosition || 0,
          duration: 0,
          seriesId: item.seriesId || '',
          season: item.season || '',
          episodeNum: item.episodeNum || '',
          seriesTitle: item.seriesTitle || '',
          startAt: startPosition,
        });
      }
    } catch (_) {
      /* never block playback */
    }

    openedAtRef.current = Date.now();

    const controller = createPlayerController({
      onBuffering: (v) => {
        if (!retrying) setBuffering(v);
      },
      onError: async (err) => {
        if (cancelled || retrying) return;
        await runRetries(String(err || 'Playback error'));
      },
      onEnded: () => {
        if (cancelled) return;
        const it = item;
        const t = Math.max(currentRef.current || 0, resumeAtRef.current || 0);
        const d = longestSec;
        const atEnd = isNearlyFinished(t, d) || (d > 0 && t >= d - END_SLACK_SEC);
        const aliveMs = Date.now() - (openedAtRef.current || 0);

        // Ignore bogus ended events early (common with some Xtream streams)
        if (aliveMs < 20000 && !atEnd) {
          try {
            persistProgressRef.current(true);
          } catch (_) {
            /* ignore */
          }
          return;
        }

        if (it && !it.live && atEnd) {
          finishWatching(it);
          // Nothing left to save for this one
          streamOpenRef.current = false;
          if (hasNextEp && onSwitchEpisode) {
            setTrackMenuOpen(false);
            setNextCardOpen(true);
            return;
          }
        } else if (it && !it.live) {
          persistProgressRef.current(true);
          // The stream broke off before the end: go on from there, unless it just did so here
          if (d > 0 && !(falseEndAt >= 0 && Math.abs(t - falseEndAt) < 10)) {
            falseEndAt = t;
            runRetries('The stream stopped before the end');
            return;
          }
        }
        exitPlayerRef.current();
      },
      onTimeUpdate: (t, d) => {
        if (t > lastSec && t - lastSec < 2) playedSecRef.current += t - lastSec;
        lastSec = t;
        if (playedSecRef.current > STABLE_SEC) retriesUsed = 0;
        if (draggingRef.current) return;
        if (d > longestSec) longestSec = d;
        if (d > 0) {
          durationRef.current = d;
          durationUiRef.current = d;
          setDuration(d);
        }
        currentRef.current = t;
        setCurrent(t);
        // A stream that fails right away must not move the place to resume from
        if (playedSecRef.current > PLAYED_SEC) resumeAtRef.current = t;
        if (d > 0) setPct(Math.min(100, (t / d) * 100));
      },
      onDiagnostics: (next) => {
        setDiagnostics(next);
      },
      trackChoices: trackChoicesRef.current,
      onTracks: (next) => {
        if (cancelled) return;
        setTracks(next);
        // A new start: the menu must not come back by itself
        if (next.audio.length < 2 && !next.text.length) setTrackMenuOpen(false);
      },
      onTrackRefused: (kind) => {
        if (cancelled) return;
        toast(`This TV could not switch the ${kind === 'text' ? 'subtitles' : 'audio'}`, 'error');
      },
    });
    playerRef.current = controller;

    // Periodic continue-watching save (every 2 minutes)
    const checkpointTimer = setInterval(() => {
      if (cancelled) return;
      persistProgressRef.current();
    }, CHECKPOINT_INTERVAL_MS);

    async function tryOpen(url, startAt) {
      playedSecRef.current = 0;
      lastSec = startAt || 0;
      await controller.open(url, {
        live: !!item.live,
        startAt: item.live ? 0 : startAt,
        hls: isHlsCandidate(url),
      });
      if (cancelled) return;
      startAtRef.current = startAt || 0;
      positionTrustedRef.current = false;
      streamOpenedAtRef.current = Date.now();
      streamOpenRef.current = true;
    }

    async function openFailFast(startAt) {
      let lastError = null;
      for (let i = 0; i < urlList.length; i++) {
        if (cancelled) return;
        const url = urlList[i] || item.url;
        urlIndexRef.current = i;
        if (i > 0) {
          await sleep(NEXT_ADDRESS_MS);
          if (cancelled) return;
        }
        try {
          await tryOpen(url, startAt);
          return;
        } catch (e) {
          lastError = e;
          try {
            controller.close();
          } catch (_) {
            /* ignore */
          }
        }
      }
      throw lastError || new Error('All stream URLs failed');
    }

    /**
     * A second device on the same account is a common reason for a stream to break off. Only
     * asked while nothing of ours has been open for a while: the provider goes on counting a
     * closed stream for some seconds.
     */
    async function checkAccount() {
      try {
        const account = await client.getAccount();
        const allowed = Number(account.max_connections) || 0;
        const used = Number(account.active_cons) || 0;
        if (cancelled || !retrying) return;
        setAccountNote(
          allowed && used >= allowed
            ? `Your provider says all streams of your account are in use (${used} of ${allowed}). If another device is playing, stop it there.`
            : ''
        );
      } catch (_) {
        /* the retries go on without it */
      }
    }

    async function runRetries(reason) {
      if (retrying || cancelled) return;
      retrying = true;
      persistProgressRef.current(true);
      /** This address worked, so it is tried again before the others */
      let sameFirst = streamOpenRef.current;
      setAccountNote('');
      streamOpenRef.current = false;
      const startAt = item.live ? 0 : resumeAtRef.current || 0;
      let lastError = reason;
      try {
        controller.close();
      } catch (_) {
        /* ignore */
      }

      for (let attempt = retriesUsed + 1; attempt <= RETRY_DELAYS_MS.length; attempt++) {
        if (cancelled) return;
        retriesUsed = attempt;
        const delay = RETRY_DELAYS_MS[attempt - 1];
        setRetryLabel(`Failed — retry ${attempt}/3 in ${Math.round(delay / 1000)}s…`);
        setBuffering(true);
        if (delay > ACCOUNT_CHECK_MS) {
          await sleep(ACCOUNT_CHECK_MS);
          if (cancelled) return;
          checkAccount();
          await sleep(delay - ACCOUNT_CHECK_MS);
        } else {
          await sleep(delay);
        }
        if (cancelled) return;

        setRetryLabel(`Retrying ${attempt}/3…`);
        try {
          if (urlList.length > 1) {
            if (!sameFirst) urlIndexRef.current = (urlIndexRef.current + 1) % urlList.length;
            sameFirst = false;
            const rotated = [
              ...urlList.slice(urlIndexRef.current),
              ...urlList.slice(0, urlIndexRef.current),
            ];
            let opened = false;
            let err = null;
            for (let i = 0; i < rotated.length; i++) {
              if (i > 0) {
                await sleep(NEXT_ADDRESS_MS);
                if (cancelled) return;
              }
              try {
                await tryOpen(rotated[i], startAt);
                opened = true;
                break;
              } catch (e) {
                if (cancelled) return;
                err = e;
                try {
                  controller.close();
                } catch (_) {
                  /* ignore */
                }
              }
            }
            if (!opened) throw err || new Error('Retry failed');
          } else {
            await tryOpen(item.url, startAt);
          }
          if (cancelled) return;
          setRetryLabel('');
          setAccountNote('');
          setBuffering(false);
          setPaused(false);
          retrying = false;
          bumpControls();
          return;
        } catch (e) {
          if (cancelled) return;
          lastError = e?.message || String(e);
          try {
            controller.close();
          } catch (_) {
            /* ignore */
          }
        }
      }
      setRetryLabel('This stream can’t be played. Press Back and try again later.');
      setBuffering(false);
      retrying = false;
      try {
        controller.close();
      } catch (_) {
        /* ignore */
      }
      // The part in brackets is for the diagnostics overlay
      toast(sanitizeText(lastError).split(' [')[0] || 'Playback failed after 3 retries', 'error');
    }

    (async () => {
      setRetryLabel('');
      setAccountNote('');
      setBuffering(true);
      try {
        await openFailFast(resumeAtRef.current);
        if (cancelled) return;
        setBuffering(false);
        setPaused(false);
        bumpControls();
        setTimeout(ensurePlayerFocus, 80);
      } catch (e) {
        if (!cancelled) await runRetries(e?.message || 'Failed to start playback');
      }
    })();

    const togglePlayback = () => {
      const wasPlaying = controller.isPlaying();
      controller.togglePlay();
      syncPaused();
      if (wasPlaying) persistProgressRef.current(true);
    };

    const onMedia = (code) => {
      bumpControls();
      if (code === KEY.PLAY) {
        controller.play();
        setPaused(false);
      } else if (code === KEY.PAUSE) {
        controller.pause();
        setPaused(true);
        persistProgressRef.current(true);
      } else if (code === KEY.PLAY_PAUSE || code === KEY.MEDIA_PLAY_PAUSE) {
        togglePlayback();
      } else if (code === KEY.STOP) {
        exitPlayerRef.current();
      } else if (code === KEY.YELLOW) {
        toggleDiagnostics();
      } else if (code === KEY.FF && !item.live) {
        doSeekBy(30);
      } else if (code === KEY.REW && !item.live) {
        doSeekBy(-30);
      } else if ((code === KEY.CH_UP || code === KEY.CH_DOWN) && channelList) {
        switchChannelRef.current(code === KEY.CH_UP ? 1 : -1);
      }
    };
    onMediaRef.current = onMedia;

    const unbind = bindRemoteKeys({
      root: () => overlayRef.current,
      onBack: () => {
        exitPlayerRef.current();
      },
      onArrow: (dir) => {
        const wasHidden = !controlsVisibleRef.current;
        bumpControls();
        if (wasHidden) {
          // First press only brings the controls back
          setTimeout(ensurePlayerFocus, 40);
          return true;
        }
        const el = document.activeElement;
        if (!item.live && el && el.classList.contains('player-seek') && (dir === 'left' || dir === 'right')) {
          const d = durationRef.current;
          const stepPct = d > 0 ? Math.max(0.5, (30 / d) * 100) : 2;
          const next = sliderPctRef.current + (dir === 'right' ? stepPct : -stepPct);
          previewPct(next);
          return true; // consume — don't move focus
        }
        return moveInPlayer(dir, el, overlayRef.current);
      },
      onEnter: () => {
        const wasHidden = !controlsVisibleRef.current;
        bumpControls();
        const root = overlayRef.current;
        const active = document.activeElement;
        const el = !wasHidden && root && active && root.contains(active) ? active : null;
        if (el && el.classList.contains('player-seek')) {
          if (scrubCommitTimer.current) {
            clearTimeout(scrubCommitTimer.current);
            scrubCommitTimer.current = null;
          }
          const d = durationRef.current;
          if (d > 0 && draggingRef.current) {
            commitSeekSeconds((sliderPctRef.current / 100) * d);
            draggingRef.current = false;
            setDragging(false);
          }
          return;
        }
        if (el && el.getAttribute('data-focusable') === 'true' && el.tagName !== 'INPUT') {
          el.click();
          return;
        }
        togglePlayback();
        // Pressing OK again must undo this
        setTimeout(() => focusSelector('[data-player-play="true"]', overlayRef.current), 40);
      },
      onMedia,
    });

    return () => {
      cancelled = true;
      clearTimeout(focusTimer);
      clearInterval(checkpointTimer);
      try {
        persistProgressRef.current(true);
      } catch (_) {
        /* ignore */
      }
      if (hideTimer.current) clearTimeout(hideTimer.current);
      if (scrubCommitTimer.current) clearTimeout(scrubCommitTimer.current);
      unbind();
      try {
        controller.close();
      } catch (_) {
        /* ignore */
      }
    };
  }, [item.url, item.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Any pause (UI / remote) → save continue watching
  useEffect(() => {
    if (!paused || item.live || item.type === 'live') return undefined;
    const t = setTimeout(() => {
      try {
        persistProgressRef.current(true);
      } catch (_) {
        /* ignore */
      }
    }, 80);
    return () => clearTimeout(t);
  }, [paused, item.live, item.type]);

  function onSliderInput(e) {
    const pct = Number(e.target.value);
    draggingRef.current = true;
    setDragging(true);
    setPct(pct);
    const d = durationRef.current;
    if (d > 0) {
      const next = (pct / 100) * d;
      currentRef.current = next;
      setCurrent(next);
    }
    bumpControls();
  }

  function onSliderCommit(e) {
    const pct = setPct(Number(e.target.value));
    const d = durationRef.current;
    if (d > 0) commitSeekSeconds((pct / 100) * d);
    draggingRef.current = false;
    setDragging(false);
  }

  function switchEpisode(delta) {
    if (!playlist || !onSwitchEpisode) return;
    const next = playlistIndex + delta;
    if (next < 0 || next >= playlist.length) return;
    persistProgress(true);
    onSwitchEpisode(playlist[next], next, playlist);
  }

  function switchChannel(delta) {
    if (!channelList || !onSwitchChannel) return;
    const next = channelIndex + delta;
    if (next < 0 || next >= channelList.length) return;
    onSwitchChannel(channelList[next], next, channelList);
  }

  // The key handler outlives a switch between two entries of the same channel
  switchChannelRef.current = switchChannel;

  function closeTrackMenu() {
    setTrackMenuOpen(false);
    bumpControls();
    setTimeout(() => focusSelector('[data-player-tracks="true"]', overlayRef.current), 40);
  }

  const canChooseTracks = tracks.audio.length > 1 || tracks.text.length > 0;

  const displayCurrent = dragging
    ? duration > 0
      ? (sliderPct / 100) * duration
      : current
    : current;
  const debugEntries = diagnostics.entries || [];
  const debugContext = diagnostics.context || {};

  return (
    <div
      ref={overlayRef}
      className={`player-overlay ${retryLabel ? 'is-closed' : ''}`}
      onMouseMove={bumpControls}
      onClick={() => {
        if (!controlsVisible) bumpControls();
      }}
    >
      {buffering || retryLabel ? (
        <div className="player-buffer">
          {retryLabel || 'Buffering…'}
          {retryLabel && accountNote ? <div className="player-buffer-note">{accountNote}</div> : null}
        </div>
      ) : null}

      {debugEnabled ? (
        <div className="player-diagnostics" aria-live="polite">
          <div className="player-diagnostics-head">
            <span>Diagnostics</span>
            <span>{debugContext.playerType || 'unknown'}</span>
          </div>
          <div className="player-diagnostics-meta">
            <div>{`url: ${debugContext.urlKind || 'unknown'}`}</div>
            <div>{`live: ${debugContext.live ? 'yes' : 'no'}`}</div>
            <div className="player-diagnostics-url">{debugContext.url || 'n/a'}</div>
          </div>
          <div className="player-diagnostics-log">
            {debugEntries.length ? (
              debugEntries.map((entry, idx) => (
                <div key={`${entry.t}-${entry.event}-${idx}`} className="player-diagnostics-line">
                  <span>{`${(entry.t / 1000).toFixed(1)}s`}</span>
                  <span>{entry.event}</span>
                  <span>{`ct=${entry.currentTime ?? 'n/a'}`}</span>
                  <span>{`dur=${entry.duration ?? 'n/a'}`}</span>
                  <span>{`rs=${entry.readyState}`}</span>
                  <span>{`ns=${entry.networkState}`}</span>
                  <span>{`err=${entry.errorCode || 0}`}</span>
                  {entry.detail ? <span>{entry.detail}</span> : null}
                </div>
              ))
            ) : (
              <div className="player-diagnostics-line">No events yet</div>
            )}
          </div>
        </div>
      ) : null}

      <div className={`player-ui ${controlsVisible ? 'is-visible' : 'is-hidden'}`}>
        <div className="player-top">
          <div className="player-top-left">
            <button
              type="button"
              className="icon-btn player-back-icon focusable"
              data-focusable="true"
              data-player-back="true"
              aria-label="Back"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                exitPlayer();
              }}
            >
              <Icon name="back" size={28} />
            </button>
            <div>
              <div className="player-title">{item.title}</div>
              {item.subtitle ? <div className="player-sub">{item.subtitle}</div> : null}
            </div>
          </div>
          {canChooseTracks ? (
            <button
              type="button"
              className="player-chip player-tracks-btn focusable"
              data-focusable="true"
              data-player-tracks="true"
              onClick={() => setTrackMenuOpen(true)}
            >
              {[tracks.audio.length > 1 && 'Audio', tracks.text.length > 0 && 'Subtitles']
                .filter(Boolean)
                .join(' & ')}
            </button>
          ) : null}
        </div>

        <div className="player-center-zone">
          <button
            type="button"
            className="player-play-btn focusable"
            data-focusable="true"
            data-player-play="true"
            aria-label={paused ? 'Play' : 'Pause'}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              const p = playerRef.current;
              const wasPlaying = p?.isPlaying?.();
              p?.togglePlay();
              syncPaused();
              if (wasPlaying) persistProgress(true);
              bumpControls();
            }}
          >
            <Icon name={paused ? 'play' : 'pause'} size={44} />
          </button>
        </div>

        <div className="player-bottom">
          {!item.live ? (
            <>
              <div className="player-time-row">
                <span>{formatTime(displayCurrent)}</span>
                <span>{formatTime(duration)}</span>
              </div>
              <div className="player-seek-wrap">
                <div className="player-seek-fill" style={{ width: `${sliderPct}%` }} />
                <input
                  type="range"
                  className="player-seek focusable"
                  data-focusable="true"
                  min={0}
                  max={100}
                  step={0.05}
                  value={sliderPct}
                  onFocus={bumpControls}
                  onMouseDown={() => {
                    draggingRef.current = true;
                    setDragging(true);
                  }}
                  onTouchStart={() => {
                    draggingRef.current = true;
                    setDragging(true);
                  }}
                  onInput={onSliderInput}
                  onChange={onSliderCommit}
                  onMouseUp={onSliderCommit}
                  onTouchEnd={onSliderCommit}
                  onBlur={() => {
                    if (scrubCommitTimer.current) return;
                    draggingRef.current = false;
                    setDragging(false);
                  }}
                />
              </div>

              <div className="player-transport">
                <button
                  type="button"
                  className="player-chip focusable"
                  data-focusable="true"
                  aria-label="Rewind 30 seconds"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    doSeekBy(-30);
                  }}
                >
                  <Icon name="rewind" size={28} />
                </button>

                {isSeries ? (
                  <button
                    type="button"
                    className="player-chip focusable"
                    data-focusable="true"
                    disabled={!hasPrevEp}
                    aria-label="Previous episode"
                    onClick={() => switchEpisode(-1)}
                  >
                    <Icon name="prev" size={26} />
                    <span>Ep</span>
                  </button>
                ) : null}

                {isSeries ? (
                  <button
                    type="button"
                    className="player-chip focusable"
                    data-focusable="true"
                    disabled={!hasNextEp}
                    aria-label="Next episode"
                    onClick={() => switchEpisode(1)}
                  >
                    <span>Ep</span>
                    <Icon name="next" size={26} />
                  </button>
                ) : null}

                <button
                  type="button"
                  className="player-chip focusable"
                  data-focusable="true"
                  aria-label="Forward 30 seconds"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    doSeekBy(30);
                  }}
                >
                  <Icon name="forward" size={28} />
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="player-guide">
                <NowNext compact client={client} streamId={item.id} />
              </div>
              <div className="player-transport player-live-transport">
                <span className="badge">LIVE</span>
                <button
                  type="button"
                  className="player-chip focusable"
                  data-focusable="true"
                  disabled={!hasPrevCh}
                  aria-label="Previous channel"
                  onClick={() => switchChannel(-1)}
                >
                  <Icon name="prev" size={26} />
                </button>
                <button
                  type="button"
                  className="player-chip focusable"
                  data-focusable="true"
                  disabled={!hasNextCh}
                  aria-label="Next channel"
                  onClick={() => switchChannel(1)}
                >
                  <Icon name="next" size={26} />
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {trackMenuOpen && canChooseTracks ? (
        <TrackMenu
          tracks={tracks}
          onSelect={(kind, index) => {
            if (playerRef.current) playerRef.current.selectTrack(kind, index);
          }}
          onMedia={(code) => onMediaRef.current && onMediaRef.current(code)}
          onClose={closeTrackMenu}
        />
      ) : null}

      {nextCardOpen && hasNextEp ? (
        <NextEpisodeCard
          episode={playlist[playlistIndex + 1]}
          onPlay={() => switchEpisode(1)}
          onCancel={exitPlayer}
        />
      ) : null}
    </div>
  );
}
