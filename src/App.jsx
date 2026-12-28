import { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import { ToastHost, toast } from './components/Toast';
import Loader from './components/Loader';
import Player from './components/Player';
import ExitConfirm from './components/ExitConfirm';
import Login from './screens/Login';
import Home from './screens/Home';
import Live from './screens/Live';
import Movies from './screens/Movies';
import MovieDetail from './screens/MovieDetail';
import Series from './screens/Series';
import SeriesDetail from './screens/SeriesDetail';
import Search from './screens/Search';
import Favorites from './screens/Favorites';
import Settings from './screens/Settings';
import PlaybackTest from './screens/PlaybackTest';
import ContinueWatching from './screens/ContinueWatching';
import ConnectionError from './screens/ConnectionError';
import Themes from './screens/Themes';
import { AUTH_REJECTED, authenticate, createXtreamClient, ensureWebOSProxy } from './api/xtream';
import {
  catalogIdOf,
  getPlaylists,
  getSession,
  isSessionUnreadable,
  preparePlaylists,
  removePlaylist,
  setActivePlaylist,
} from './storage/session';
import { bindRemoteKeys, focusSelector, rememberFocus, returnFocus, KEY } from './navigation/focus';
import { CatalogProvider, useCatalog } from './catalog/CatalogContext';
import { readCatalog, removeCatalog } from './catalog/store';
import { registerWatching, resetCheckpointCache } from './storage/checkpoints';

const COLOR_KEY_SCREENS = {
  [KEY.RED]: 'live',
  [KEY.GREEN]: 'movies',
  [KEY.YELLOW]: 'series',
  [KEY.BLUE]: 'search',
};

function snapshotNav(screen, movieItem, seriesItem, detailReturn, views) {
  return {
    screen,
    movieItem,
    seriesItem,
    detailReturn,
    views,
    focus: rememberFocus(),
  };
}

function exitApp() {
  try {
    window.close();
  } catch (_) {
    /* ignore */
  }
}

/**
 * `reachable` is false while the provider can't be reached. `refusal` is set when
 * it refused the saved login after the app had already opened.
 */
function AuthedApp({
  session,
  client,
  reachable,
  refusal,
  onRefused,
  onLogout,
  onSwitchPlaylist,
  onSessionChange,
}) {
  const catalog = useCatalog();
  const [screen, setScreen] = useState('home');
  const [seriesItem, setSeriesItem] = useState(null);
  const [movieItem, setMovieItem] = useState(null);
  const [playerItem, setPlayerItem] = useState(null);
  /** Where list is parked under detail: 'movies' | 'series' | 'continue' | 'search' | 'favorites' */
  const [detailReturn, setDetailReturn] = useState('movies');
  const [resumeTick, setResumeTick] = useState(0);
  const [exitConfirm, setExitConfirm] = useState(false);

  const historyRef = useRef([]);
  /** What each page shows (category, search, season), for coming back to a rebuilt page */
  const viewsRef = useRef({});
  const viewOf = (name) => {
    if (!viewsRef.current[name]) viewsRef.current[name] = {};
    return viewsRef.current[name];
  };
  const exitFocusRef = useRef(null);
  const screenRef = useRef(screen);
  screenRef.current = screen;
  const detailReturnRef = useRef(detailReturn);
  detailReturnRef.current = detailReturn;
  const movieItemRef = useRef(movieItem);
  movieItemRef.current = movieItem;
  const seriesItemRef = useRef(seriesItem);
  seriesItemRef.current = seriesItem;
  const playerItemRef = useRef(playerItem);
  playerItemRef.current = playerItem;
  /** Element that started playback, focused again when the player closes */
  const playbackFocusRef = useRef(null);
  const exitConfirmRef = useRef(exitConfirm);
  exitConfirmRef.current = exitConfirm;

  const playing = !!playerItem;
  const { setPaused } = catalog;
  useEffect(() => {
    setPaused(playing);
  }, [setPaused, playing]);

  // Not while watching, answering a question or already changing the login
  useEffect(() => {
    if (refusal && !playing && !exitConfirm && screen !== 'editLogin' && screen !== 'addLogin') {
      onRefused();
    }
  }, [refusal, playing, exitConfirm, screen, onRefused]);

  const applySnapshot = useCallback((snap) => {
    setScreen(snap.screen || 'home');
    setMovieItem(snap.movieItem || null);
    setSeriesItem(snap.seriesItem || null);
    setDetailReturn(snap.detailReturn || 'movies');
    viewsRef.current = snap.views;
    returnFocus(snap.focus);
  }, []);

  const navigateTo = useCallback(
    (nextScreen, opts = {}) => {
      const current = snapshotNav(
        screenRef.current,
        movieItemRef.current,
        seriesItemRef.current,
        detailReturnRef.current,
        { ...viewsRef.current }
      );
      // Don't push duplicate if already there
      if (current.screen !== nextScreen || opts.forcePush) {
        historyRef.current.push(current);
      }
      // The first entry is always Home, so Back from here goes straight there
      if (opts.fromHome) historyRef.current.length = 1;

      if (opts.detailReturn != null) setDetailReturn(opts.detailReturn);
      if (opts.movieItem !== undefined) setMovieItem(opts.movieItem);
      if (opts.seriesItem !== undefined) setSeriesItem(opts.seriesItem);
      if (opts.clearMovie) setMovieItem(null);
      if (opts.clearSeries) setSeriesItem(null);
      viewsRef.current[nextScreen] = {};
      setScreen(nextScreen);
      setExitConfirm(false);
      returnFocus(null);
    },
    []
  );

  const cancelExit = useCallback(() => {
    setExitConfirm(false);
    returnFocus(exitFocusRef.current, () => focusSelector('[data-home-live="true"]'));
  }, []);

  const goBack = useCallback(() => {
    if (exitConfirmRef.current) {
      cancelExit();
      return;
    }

    const prev = historyRef.current.pop();
    if (prev) {
      applySnapshot(prev);
      return;
    }

    // No history — ask before leaving the app
    if (screenRef.current !== 'home') {
      setMovieItem(null);
      setSeriesItem(null);
      setScreen('home');
      returnFocus(null);
      return;
    }
    exitFocusRef.current = rememberFocus();
    setExitConfirm(true);
  }, [applySnapshot, cancelExit]);

  useEffect(() => {
    if (playerItem || exitConfirm) return undefined;
    return bindRemoteKeys({
      onBack: () => goBack(),
      onMedia: (code) => {
        const target = COLOR_KEY_SCREENS[code];
        if (target && screenRef.current !== target) navigateTo(target, { fromHome: true });
      },
    });
  }, [playerItem, exitConfirm, goBack, navigateTo]);

  const startPlayback = useCallback((item) => {
    if (!playerItemRef.current) playbackFocusRef.current = rememberFocus();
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
          position: Number(item.startAt) || 0,
          duration: 0,
          seriesId: item.seriesId || '',
          season: item.season || '',
          episodeNum: item.episodeNum || '',
          seriesTitle: item.seriesTitle || '',
          startAt: item.startAt,
        });
      }
    } catch (_) {
      /* never block playback */
    }
    setPlayerItem(item);
  }, []);

  const handlePlay = useCallback(
    (item) => {
      startPlayback(item);
    },
    [startPlayback]
  );

  const handleSwitchEpisode = useCallback(
    (ep, index, playlist) => {
      startPlayback({
        ...ep,
        playlist,
        playlistIndex: index,
      });
    },
    [startPlayback]
  );

  const handleSwitchChannel = useCallback(
    (ch, index, channelList) => {
      startPlayback({
        ...ch,
        channelList,
        channelIndex: index,
      });
    },
    [startPlayback]
  );

  if (!catalog.ready || catalog.prefetching) {
    return (
      <>
        <Loader
          fullScreen
          message={catalog.prefetchStatus || 'Updating Live TV, Movies & Series…'}
        />
        {exitConfirm ? <ExitConfirm onCancel={cancelExit} onConfirm={exitApp} /> : null}
      </>
    );
  }

  return (
    <>
      {screen === 'home' ? (
        <Home session={session} reachable={reachable} onNavigate={(s) => navigateTo(s)} />
      ) : null}

      {screen === 'live' ? (
        <Live client={client} view={viewOf('live')} onBack={goBack} onPlay={handlePlay} />
      ) : null}

      {screen === 'continue' ||
      ((screen === 'movieDetail' || screen === 'seriesDetail') && detailReturn === 'continue') ? (
        <div className={screen === 'continue' ? 'screen-host' : 'screen-parked'}>
          <ContinueWatching
            active={screen === 'continue'}
            resumeTick={resumeTick}
            onBack={goBack}
            onOpenItem={(c) => {
              if (c.type === 'movie') {
                navigateTo('movieDetail', {
                  detailReturn: 'continue',
                  movieItem: {
                    stream_id: c.id,
                    name: c.title,
                    stream_icon: c.poster,
                    cover: c.poster,
                  },
                  clearSeries: true,
                });
                return;
              }
              if (c.type === 'episode' && c.seriesId) {
                const seriesName =
                  c.seriesTitle || String(c.title || '').split(' · ')[0] || 'Series';
                navigateTo('seriesDetail', {
                  detailReturn: 'continue',
                  seriesItem: {
                    series_id: c.seriesId,
                    name: seriesName,
                    cover: c.poster,
                    resumeEpisode: { id: c.id, extra: c.extra || '' },
                  },
                  clearMovie: true,
                });
              }
            }}
          />
        </div>
      ) : null}

      {screen === 'movies' || (screen === 'movieDetail' && detailReturn === 'movies') ? (
        <div className={screen === 'movies' ? 'screen-host' : 'screen-parked'}>
          <Movies
            view={viewOf('movies')}
            onBack={goBack}
            onOpenMovie={(m) => {
              navigateTo('movieDetail', {
                detailReturn: 'movies',
                movieItem: m,
                clearSeries: true,
              });
            }}
          />
        </div>
      ) : null}

      {screen === 'movieDetail' && movieItem ? (
        <MovieDetail
          client={client}
          movie={movieItem}
          resumeTick={resumeTick}
          onBack={goBack}
          onPlay={handlePlay}
        />
      ) : null}

      {screen === 'series' || (screen === 'seriesDetail' && detailReturn === 'series') ? (
        <div className={screen === 'series' ? 'screen-host' : 'screen-parked'}>
          <Series
            view={viewOf('series')}
            onBack={goBack}
            onOpenSeries={(s) => {
              navigateTo('seriesDetail', {
                detailReturn: 'series',
                seriesItem: s,
                clearMovie: true,
              });
            }}
          />
        </div>
      ) : null}

      {screen === 'seriesDetail' && seriesItem ? (
        <SeriesDetail
          view={viewOf('seriesDetail')}
          client={client}
          series={seriesItem}
          resumeTick={resumeTick}
          onBack={goBack}
          onPlay={handlePlay}
        />
      ) : null}

      {screen === 'search' || (screen === 'seriesDetail' && detailReturn === 'search') ? (
        <div className={screen === 'search' ? 'screen-host' : 'screen-parked'}>
          <Search
            view={viewOf('search')}
            client={client}
            onBack={goBack}
            onPlay={handlePlay}
            onOpenSeries={(s) => {
              navigateTo('seriesDetail', {
                detailReturn: 'search',
                seriesItem: s,
                clearMovie: true,
              });
            }}
          />
        </div>
      ) : null}

      {screen === 'favorites' || (screen === 'seriesDetail' && detailReturn === 'favorites') ? (
        <div className={screen === 'favorites' ? 'screen-host' : 'screen-parked'}>
          <Favorites
            client={client}
            onBack={goBack}
            onPlay={handlePlay}
            onOpenSeries={(s) => {
              navigateTo('seriesDetail', {
                detailReturn: 'favorites',
                seriesItem: s,
                clearMovie: true,
              });
            }}
          />
        </div>
      ) : null}

      {screen === 'settings' ? (
        <Settings
          session={session}
          onBack={goBack}
          onLogout={onLogout}
          onPlaybackTest={() => navigateTo('playbackTest')}
          onEditLogin={() => navigateTo('editLogin')}
          onAddPlaylist={() => navigateTo('addLogin')}
          onSwitchPlaylist={onSwitchPlaylist}
          onThemes={() => navigateTo('themes')}
        />
      ) : null}

      {screen === 'themes' ? <Themes onBack={goBack} /> : null}

      {screen === 'editLogin' ? (
        <Login
          mode="edit"
          initial={session}
          onSuccess={(next) => {
            if (!onSessionChange(next)) goBack();
          }}
          onCancel={goBack}
        />
      ) : null}

      {screen === 'addLogin' ? (
        <Login key="add" mode="add" onSuccess={onSessionChange} onCancel={goBack} />
      ) : null}

      {screen === 'playbackTest' ? (
        <PlaybackTest client={client} onBack={goBack} />
      ) : null}

      {playerItem ? (
        <Player
          client={client}
          item={playerItem}
          startPosition={Number(playerItem.startAt) || 0}
          onClose={() => {
            setPlayerItem(null);
            setResumeTick((t) => t + 1);
            const mark = playbackFocusRef.current;
            // Detail pages offer "Continue playing" now; elsewhere return to the opened item
            const fromPlayButton = mark && mark.el.closest('.detail-actions, .detail-continue');
            returnFocus(fromPlayButton ? null : mark, () =>
              focusSelector('[data-detail-play="true"]')
            );
          }}
          onSwitchEpisode={handleSwitchEpisode}
          onSwitchChannel={handleSwitchChannel}
        />
      ) : null}

      {exitConfirm ? <ExitConfirm onCancel={cancelExit} onConfirm={exitApp} /> : null}
    </>
  );
}

/** Waits between startup login checks: the network is often not up right after power-on. */
const STARTUP_RETRY_DELAYS_MS = [1500, 3000, 6000];
/** Move on to the next check after this long; a late answer still counts. */
const STARTUP_ATTEMPT_MS = 20000;
/** Later checks when the app opened with its saved lists; the last wait repeats */
const BACKGROUND_RETRY_DELAYS_MS = STARTUP_RETRY_DELAYS_MS.concat(30000, 60000, 300000);

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export default function App() {
  /** 'starting' | 'failed' | 'login' | 'editLogin' | 'ready' */
  const [phase, setPhase] = useState('starting');
  const [startupMessage, setStartupMessage] = useState('Starting HomeTV…');
  /** Why the provider refused the saved login; empty when it could not be reached */
  const [refusal, setRefusal] = useState('');
  const [session, setSession] = useState(null);
  const [exitConfirm, setExitConfirm] = useState(false);
  /** Lists saved on the TV for this account, or null: then they are loaded first */
  const [savedCatalog, setSavedCatalog] = useState(null);
  /** The login check while the app is already open: 'checking' | 'online' | 'offline' */
  const [connection, setConnection] = useState('checking');
  /** Changes whenever a startup check is replaced, so its late results are ignored */
  const checkRef = useRef(0);

  const exitFocusRef = useRef(null);
  /** Changes when the login itself changes, not its name: starts over from Home with a new catalog */
  const [loginId, setLoginId] = useState(0);
  const sessionRef = useRef(null);
  sessionRef.current = session;
  /** Playlist in use and the name its lists are stored under: { id, catalogId } */
  const activeRef = useRef(null);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const client = useMemo(() => (session ? createXtreamClient(session) : null), [loginId, !session]);

  /**
   * Checks the saved login. With saved lists the app opens first and the check
   * runs behind it, unless the user chose Retry and is waiting for the answer.
   */
  const checkSavedLogin = useCallback(async ({ retry = false } = {}) => {
    const check = ++checkRef.current;
    const isCurrent = () => checkRef.current === check;

    preparePlaylists();
    const saved = getSession();
    if (!saved) {
      setPhase('login');
      return;
    }
    setStartupMessage('Starting HomeTV…');
    setRefusal('');
    setConnection('checking');
    setPhase('starting');

    const catalogId = catalogIdOf(saved);
    activeRef.current = { id: saved.id, catalogId };
    const catalog = await readCatalog(catalogId);
    if (!isCurrent()) return;
    const opened = !!catalog && !retry;
    setSavedCatalog(catalog);
    if (opened) {
      setSession(saved);
      setPhase('ready');
    }

    const attempt = () =>
      authenticate(saved.server, saved.username, saved.password).then(
        (data) => {
          if (!isCurrent()) return;
          checkRef.current++;
          setSession({
            ...saved,
            userInfo: data.user_info || saved.userInfo,
            serverInfo: data.server_info || saved.serverInfo,
          });
          setConnection('online');
          setPhase('ready');
        },
        (err) => {
          // Only the provider saying no is final. The saved login is kept either way.
          if (!isCurrent() || !err || err.code !== AUTH_REJECTED) return;
          checkRef.current++;
          setRefusal(err.message);
          if (!opened) setPhase('failed');
        }
      );

    const delays = opened ? BACKGROUND_RETRY_DELAYS_MS : STARTUP_RETRY_DELAYS_MS;
    for (let i = 0; opened || i <= delays.length; i++) {
      if (i > 0) {
        setStartupMessage('Waiting for your provider…');
        await wait(delays[Math.min(i, delays.length) - 1]);
        if (!isCurrent()) return;
      }
      await Promise.race([attempt(), wait(STARTUP_ATTEMPT_MS)]);
      if (!isCurrent()) return;
      if (i >= STARTUP_RETRY_DELAYS_MS.length) setConnection('offline');
    }
    setPhase('failed');
  }, []);

  const showRefusal = useCallback(() => {
    setSession(null);
    setPhase('failed');
  }, []);

  useEffect(() => {
    checkSavedLogin();
    return () => {
      checkRef.current++;
    };
  }, [checkSavedLogin]);

  useEffect(() => {
    // Requests start the service again when needed, so a failed ping isn't fatal
    ensureWebOSProxy().catch(() => {});
  }, []);

  useEffect(() => {
    if (phase !== 'starting' || exitConfirm) return undefined;
    return bindRemoteKeys({ onBack: () => setExitConfirm(true) });
  }, [phase, exitConfirm]);

  const requestExit = useCallback(() => {
    exitFocusRef.current = rememberFocus();
    setExitConfirm(true);
  }, []);
  const cancelExit = useCallback(() => {
    setExitConfirm(false);
    returnFocus(exitFocusRef.current);
  }, []);

  /** The provider has just accepted this login. Returns whether the catalog is loaded again. */
  const startSession = useCallback((next) => {
    const prev = sessionRef.current;
    const old = activeRef.current;
    const catalogId = catalogIdOf(next);
    activeRef.current = { id: next.id, catalogId };
    // Its login changed, so those lists are of no more use. Another playlist keeps its lists.
    if (old && old.id === next.id && old.catalogId !== catalogId) removeCatalog(old.catalogId);
    checkRef.current++;
    setRefusal('');
    setConnection('online');
    const sameLogin =
      !!prev &&
      prev.id === next.id &&
      prev.server === next.server &&
      prev.username === next.username &&
      prev.password === next.password;
    if (!sameLogin) {
      setLoginId((id) => id + 1);
      setSavedCatalog(null);
    }
    setSession(next);
    setPhase('ready');
    return !sameLogin;
  }, []);

  /** Starts over with the playlist that is now in use. */
  const openActive = useCallback(() => {
    checkRef.current++;
    activeRef.current = null;
    setSession(null);
    setSavedCatalog(null);
    setLoginId((id) => id + 1);
    checkSavedLogin();
  }, [checkSavedLogin]);

  const switchPlaylist = useCallback(
    (id) => {
      try {
        const next = setActivePlaylist(id);
        toast(`Now using ${next.playlistName}`, 'success');
        openActive();
      } catch (e) {
        toast(e.message, 'error');
      }
    },
    [openActive]
  );

  const logout = useCallback(() => {
    const { id, catalogId } = activeRef.current;
    try {
      const next = removePlaylist(id);
      resetCheckpointCache();
      removeCatalog(catalogId);
      toast(next ? `Removed. Now using ${next.playlistName}` : 'Logged out', 'success');
      openActive();
    } catch (e) {
      toast(e.message, 'error');
    }
  }, [openActive]);

  let content;
  if (phase === 'ready' && session && client) {
    content = (
      <CatalogProvider
        key={loginId}
        client={client}
        accountId={catalogIdOf(session)}
        saved={savedCatalog}
        online={connection === 'online'}
      >
        <AuthedApp
          session={session}
          client={client}
          reachable={connection !== 'offline'}
          refusal={refusal}
          onRefused={showRefusal}
          onSessionChange={startSession}
          onSwitchPlaylist={switchPlaylist}
          onLogout={logout}
        />
      </CatalogProvider>
    );
  } else if (phase === 'starting') {
    content = <Loader fullScreen message={startupMessage} />;
  } else if (phase === 'failed') {
    content = (
      <ConnectionError
        refusal={refusal}
        name={(getSession() || {}).playlistName}
        others={getPlaylists().filter((p) => p.id !== (getSession() || {}).id)}
        onUse={switchPlaylist}
        onRetry={() => checkSavedLogin({ retry: true })}
        onEditLogin={() => {
          checkRef.current++;
          setPhase('editLogin');
        }}
        onRequestExit={requestExit}
      />
    );
  } else if (phase === 'editLogin') {
    content = (
      <Login
        key="edit"
        mode="edit"
        initial={getSession()}
        onSuccess={startSession}
        onCancel={() => setPhase('failed')}
      />
    );
  } else {
    content = (
      <Login
        key="login"
        notice={
          isSessionUnreadable() ? 'Your saved login could not be read. Please enter it again.' : ''
        }
        onSuccess={startSession}
        onRequestExit={requestExit}
      />
    );
  }

  return (
    <>
      <ToastHost />
      {content}
      {exitConfirm ? <ExitConfirm onCancel={cancelExit} onConfirm={exitApp} /> : null}
    </>
  );
}
