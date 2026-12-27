import { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import { ToastHost } from './components/Toast';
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
import { getSession } from './storage/session';
import { bindRemoteKeys, focusFirst, restoreFocus, KEY } from './navigation/focus';
import { CatalogProvider, useCatalog } from './catalog/CatalogContext';
import { registerWatching } from './storage/checkpoints';

function snapshotNav(screen, movieItem, seriesItem, detailReturn) {
  return {
    screen,
    movieItem,
    seriesItem,
    detailReturn,
  };
}

function exitApp() {
  try {
    window.close();
  } catch (_) {
    /* ignore */
  }
}

function AuthedApp({ session, client, onLogout, onSessionChange }) {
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

  const applySnapshot = useCallback((snap) => {
    setScreen(snap.screen || 'home');
    setMovieItem(snap.movieItem || null);
    setSeriesItem(snap.seriesItem || null);
    setDetailReturn(snap.detailReturn || 'movies');
    setTimeout(() => focusFirst(), 50);
  }, []);

  const navigateTo = useCallback(
    (nextScreen, opts = {}) => {
      const current = snapshotNav(
        screenRef.current,
        movieItemRef.current,
        seriesItemRef.current,
        detailReturnRef.current
      );
      // Don't push duplicate if already there
      if (current.screen !== nextScreen || opts.forcePush) {
        historyRef.current.push(current);
      }

      if (opts.detailReturn != null) setDetailReturn(opts.detailReturn);
      if (opts.movieItem !== undefined) setMovieItem(opts.movieItem);
      if (opts.seriesItem !== undefined) setSeriesItem(opts.seriesItem);
      if (opts.clearMovie) setMovieItem(null);
      if (opts.clearSeries) setSeriesItem(null);
      setScreen(nextScreen);
      setExitConfirm(false);
      setTimeout(() => focusFirst(), 50);
    },
    []
  );

  const goBack = useCallback(() => {
    if (exitConfirmRef.current) {
      setExitConfirm(false);
      setTimeout(() => focusFirst(), 40);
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
      setTimeout(() => focusFirst(), 50);
      return;
    }
    setExitConfirm(true);
  }, [applySnapshot]);

  useEffect(() => {
    if (playerItem || exitConfirm) return undefined;
    return bindRemoteKeys({
      onBack: () => goBack(),
      onMedia: (code) => {
        if (code === KEY.RED) navigateTo('live');
        else if (code === KEY.GREEN) navigateTo('movies');
        else if (code === KEY.YELLOW) navigateTo('series');
        else if (code === KEY.BLUE) navigateTo('search');
      },
    });
  }, [playerItem, exitConfirm, goBack, navigateTo]);

  const startPlayback = useCallback((item) => {
    if (!playerItemRef.current) playbackFocusRef.current = document.activeElement;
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
          message={
            catalog.prefetchError
              ? `Catalog warning: ${catalog.prefetchError}`
              : catalog.prefetchStatus || 'Updating Live TV, Movies & Series…'
          }
        />
        {catalog.prefetchError ? (
          <div className="loader-action">
            <button
              type="button"
              className="btn primary focusable"
              data-focusable="true"
              onClick={() => catalog.refreshAll()}
            >
              Retry
            </button>
          </div>
        ) : null}
      </>
    );
  }

  return (
    <>
      {screen === 'home' ? (
        <Home session={session} onNavigate={(s) => navigateTo(s)} />
      ) : null}

      {screen === 'live' ? (
        <Live client={client} onBack={goBack} onPlay={handlePlay} />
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
          onThemes={() => navigateTo('themes')}
        />
      ) : null}

      {screen === 'themes' ? <Themes onBack={goBack} /> : null}

      {screen === 'editLogin' ? (
        <Login mode="edit" initial={session} onSuccess={onSessionChange} onCancel={goBack} />
      ) : null}

      {screen === 'playbackTest' ? (
        <PlaybackTest client={client} onBack={goBack} />
      ) : null}

      {playerItem ? (
        <Player
          item={playerItem}
          startPosition={Number(playerItem.startAt) || 0}
          onClose={() => {
            setPlayerItem(null);
            setResumeTick((t) => t + 1);
            setTimeout(() => restoreFocus(playbackFocusRef.current), 60);
          }}
          onSwitchEpisode={handleSwitchEpisode}
          onSwitchChannel={handleSwitchChannel}
        />
      ) : null}

      {exitConfirm ? (
        <ExitConfirm
          onCancel={() => {
            setExitConfirm(false);
            setTimeout(() => focusFirst(), 40);
          }}
          onConfirm={exitApp}
        />
      ) : null}
    </>
  );
}

/** Waits between startup login checks: the network is often not up right after power-on. */
const STARTUP_RETRY_DELAYS_MS = [1500, 3000, 6000];
/** Move on to the next check after this long; a late answer still counts. */
const STARTUP_ATTEMPT_MS = 20000;

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export default function App() {
  /** 'starting' | 'unreachable' | 'login' | 'rejected' | 'editLogin' | 'ready' */
  const [phase, setPhase] = useState('starting');
  const [startupMessage, setStartupMessage] = useState('Starting HomeTV…');
  const [loginNotice, setLoginNotice] = useState('');
  const [session, setSession] = useState(null);
  const [exitConfirm, setExitConfirm] = useState(false);
  /** Changes whenever a startup check is replaced, so its late results are ignored */
  const checkRef = useRef(0);

  const client = useMemo(() => (session ? createXtreamClient(session) : null), [session]);

  const checkSavedLogin = useCallback(async () => {
    const check = ++checkRef.current;
    const isCurrent = () => checkRef.current === check;

    const saved = getSession();
    if (!saved) {
      setPhase('login');
      return;
    }
    setStartupMessage('Starting HomeTV…');
    setPhase('starting');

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
          setPhase('ready');
        },
        (err) => {
          // Only the provider saying no is final. The saved login is kept either way.
          if (!isCurrent() || !err || err.code !== AUTH_REJECTED) return;
          checkRef.current++;
          setLoginNotice(`Your provider rejected this login: ${err.message}. Check the details below.`);
          setPhase('rejected');
        }
      );

    for (let i = 0; i <= STARTUP_RETRY_DELAYS_MS.length; i++) {
      if (i > 0) {
        setStartupMessage('Waiting for your provider…');
        await wait(STARTUP_RETRY_DELAYS_MS[i - 1]);
        if (!isCurrent()) return;
      }
      await Promise.race([attempt(), wait(STARTUP_ATTEMPT_MS)]);
      if (!isCurrent()) return;
    }
    setPhase('unreachable');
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

  const requestExit = useCallback(() => setExitConfirm(true), []);
  const cancelExit = useCallback(() => {
    setExitConfirm(false);
    setTimeout(() => focusFirst(), 40);
  }, []);

  const startSession = useCallback((next) => {
    setSession(next);
    setPhase('ready');
  }, []);

  let content;
  if (phase === 'ready' && session && client) {
    content = (
      // A new login starts over from Home with its own catalog
      <CatalogProvider key={session.savedAt || 0} client={client} enabled>
        <AuthedApp
          session={session}
          client={client}
          onSessionChange={startSession}
          onLogout={() => {
            setSession(null);
            setPhase('login');
          }}
        />
      </CatalogProvider>
    );
  } else if (phase === 'starting') {
    content = <Loader fullScreen message={startupMessage} />;
  } else if (phase === 'unreachable') {
    content = (
      <ConnectionError
        onRetry={checkSavedLogin}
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
        onCancel={() => setPhase('unreachable')}
      />
    );
  } else if (phase === 'rejected') {
    content = (
      <Login
        key="rejected"
        mode="edit"
        initial={getSession()}
        notice={loginNotice}
        onSuccess={startSession}
        onRequestExit={requestExit}
      />
    );
  } else {
    content = <Login key="login" onSuccess={startSession} onRequestExit={requestExit} />;
  }

  return (
    <>
      <ToastHost />
      {content}
      {exitConfirm ? <ExitConfirm onCancel={cancelExit} onConfirm={exitApp} /> : null}
    </>
  );
}
