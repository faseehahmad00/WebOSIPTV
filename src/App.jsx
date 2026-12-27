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
import { authenticate, createXtreamClient, ensureWebOSProxy } from './api/xtream';
import { getSession, clearSession } from './storage/session';
import { bindRemoteKeys, focusFirst, KEY } from './navigation/focus';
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

function AuthedApp({ session, client, onLogout }) {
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
          <div
            style={{
              position: 'fixed',
              bottom: 80,
              left: 0,
              right: 0,
              zIndex: 510,
              display: 'flex',
              justifyContent: 'center',
            }}
          >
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
        />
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

export default function App() {
  const [booting, setBooting] = useState(true);
  const [session, setSession] = useState(null);
  const [loginExitConfirm, setLoginExitConfirm] = useState(false);

  const client = useMemo(() => (session ? createXtreamClient(session) : null), [session]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const saved = getSession();
      if (!saved) {
        if (!cancelled) setBooting(false);
        return;
      }
      try {
        const data = await authenticate(saved.server, saved.username, saved.password);
        if (cancelled) return;
        setSession({
          ...saved,
          userInfo: data.user_info || saved.userInfo,
          serverInfo: data.server_info || saved.serverInfo,
        });
      } catch (e) {
        clearSession();
        if (!cancelled) toast('Session expired — please login again', 'error');
      } finally {
        if (!cancelled) setBooting(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    ensureWebOSProxy();
  }, []);

  if (booting) {
    return (
      <>
        <Loader fullScreen message="Starting HomeTV…" />
        <ToastHost />
      </>
    );
  }

  if (!session || !client) {
    return (
      <>
        <Login
          onSuccess={(s) => setSession(s)}
          onRequestExit={() => setLoginExitConfirm(true)}
        />
        <ToastHost />
        {loginExitConfirm ? (
          <ExitConfirm
            onCancel={() => setLoginExitConfirm(false)}
            onConfirm={exitApp}
          />
        ) : null}
      </>
    );
  }

  return (
    <>
      <ToastHost />
      <CatalogProvider client={client} enabled>
        <AuthedApp session={session} client={client} onLogout={() => setSession(null)} />
      </CatalogProvider>
    </>
  );
}
