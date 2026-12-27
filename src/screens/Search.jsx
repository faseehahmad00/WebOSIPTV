import { useEffect, useMemo, useRef, useState } from 'react';
import { PosterCard } from '../components/PosterCard';
import { toast } from '../components/Toast';
import { focusFirst } from '../navigation/focus';
import { getCheckpoint } from '../storage/checkpoints';
import ScreenHeader from '../components/ScreenHeader';

import { storageKey, removeStorageKey } from '../storage/keys';

const RECENT_KEY = storageKey('search_recent');
/** Only commit a recent entry after typing has fully stopped */
const RECENT_COMMIT_MS = 1400;

function getRecent() {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
  } catch {
    return [];
  }
}

function pushRecent(q) {
  const normalized = String(q || '').trim();
  if (normalized.length < 3) return;

  const b = normalized.toLowerCase();
  const list = getRecent().filter((x) => {
    const a = String(x || '').toLowerCase();
    if (!a || a === b) return false;
    if (b.startsWith(a) || a.startsWith(b)) return false;
    return true;
  });
  list.unshift(normalized);
  localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, 10)));
}

function clearRecent() {
  removeStorageKey('search_recent');
}

export default function Search({ client, onBack, onPlay, onOpenSeries }) {
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [live, setLive] = useState([]);
  const [movies, setMovies] = useState([]);
  const [series, setSeries] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [recent, setRecent] = useState(getRecent);
  const recentTimer = useRef(null);
  const lastCommitted = useRef('');

  useEffect(() => {
    focusFirst();
  }, []);

  // Filter debounce (fast)
  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 300);
    return () => clearTimeout(t);
  }, [query]);

  // Recent-search commit (slow) — only final term after idle
  useEffect(() => {
    const q = query.trim();
    if (recentTimer.current) clearTimeout(recentTimer.current);
    if (q.length < 3) return undefined;

    recentTimer.current = setTimeout(() => {
      if (q === lastCommitted.current) return;
      lastCommitted.current = q;
      pushRecent(q);
      setRecent(getRecent());
    }, RECENT_COMMIT_MS);

    return () => {
      if (recentTimer.current) clearTimeout(recentTimer.current);
    };
  }, [query]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const [l, m, s] = await Promise.all([
          client.getLiveStreams(''),
          client.getVodStreams(''),
          client.getSeries(''),
        ]);
        if (cancelled) return;
        setLive(Array.isArray(l) ? l : []);
        setMovies(Array.isArray(m) ? m : []);
        setSeries(Array.isArray(s) ? s : []);
        setLoaded(true);
      } catch (e) {
        toast(e.message || 'Search index failed', 'error');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [client]);

  const results = useMemo(() => {
    if (!debounced || debounced.length < 2) {
      return { live: [], movies: [], series: [] };
    }
    const q = debounced.toLowerCase();
    const filterName = (arr) =>
      (arr || []).filter((x) => (x.name || '').toLowerCase().includes(q)).slice(0, 24);
    return {
      live: filterName(live),
      movies: filterName(movies),
      series: filterName(series),
    };
  }, [debounced, live, movies, series]);

  const hasResults =
    results.live.length || results.movies.length || results.series.length;

  function commitRecentNow(term) {
    const q = String(term || query).trim();
    if (q.length < 3) return;
    lastCommitted.current = q;
    pushRecent(q);
    setRecent(getRecent());
  }

  return (
    <div className="screen">
      <ScreenHeader title="Search" onBack={onBack} />
      <div style={{ padding: '0 48px 16px' }}>
        <input
          className="input focusable"
          data-focusable="true"
          style={{ maxWidth: 800 }}
          placeholder="Search live, movies, series…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.keyCode === 13 || e.key === 'Enter') {
              commitRecentNow(query);
            }
          }}
        />
      </div>

      {loading && !loaded ? <div className="loading">Building search index…</div> : null}

      {!query.trim() && recent.length ? (
        <section style={{ padding: '0 48px' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 12,
            }}
          >
            <h2 style={{ fontSize: 28, margin: 0 }}>Recent searches</h2>
            <button
              type="button"
              className="btn danger focusable"
              data-focusable="true"
              onClick={() => {
                clearRecent();
                setRecent([]);
                lastCommitted.current = '';
                toast('Recent searches cleared', 'success');
              }}
            >
              Clear recent
            </button>
          </div>
          <div className="row-scroll">
            {recent.map((r) => (
              <button
                key={r}
                type="button"
                className="btn focusable"
                data-focusable="true"
                style={{ marginRight: 12 }}
                onClick={() => setQuery(r)}
              >
                {r}
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {debounced.length >= 2 && !hasResults && loaded ? (
        <div className="empty">No results for “{debounced}”</div>
      ) : null}

      {results.live.length ? (
        <section style={{ padding: '16px 48px' }}>
          <h2 style={{ fontSize: 28, marginBottom: 12 }}>Live</h2>
          <div className="grid grid-fixed grid-channels" style={{ maxHeight: 280 }}>
            {results.live.map((s) => (
              <PosterCard
                key={`l-${s.stream_id}`}
                channel
                title={s.name}
                image={s.stream_icon}
                onClick={() => {
                  commitRecentNow(debounced);
                  onPlay({
                    type: 'live',
                    id: s.stream_id,
                    title: s.name,
                    poster: s.stream_icon,
                    url: client.liveUrl(s.stream_id, 'ts'),
                    urlList: client.liveUrlCandidates
                      ? client.liveUrlCandidates(s.stream_id)
                      : undefined,
                    live: true,
                  });
                }}
              />
            ))}
          </div>
        </section>
      ) : null}

      {results.movies.length ? (
        <section style={{ padding: '16px 48px' }}>
          <h2 style={{ fontSize: 28, marginBottom: 12 }}>Movies</h2>
          <div className="grid grid-fixed" style={{ maxHeight: 360 }}>
            {results.movies.map((s) => (
              <PosterCard
                key={`m-${s.stream_id}`}
                title={s.name}
                image={s.stream_icon || s.cover}
                onClick={() => {
                  commitRecentNow(debounced);
                  const ext = s.container_extension || 'mp4';
                  const cp = getCheckpoint('movie', s.stream_id);
                  onPlay({
                    type: 'movie',
                    id: s.stream_id,
                    title: s.name,
                    poster: s.stream_icon || s.cover,
                    url: client.movieUrl(s.stream_id, ext),
                    urlList: client.movieUrlCandidates
                      ? client.movieUrlCandidates(s.stream_id, ext)
                      : [client.movieUrl(s.stream_id, ext)],
                    ext,
                    live: false,
                    startAt: cp?.position || 0,
                  });
                }}
              />
            ))}
          </div>
        </section>
      ) : null}

      {results.series.length ? (
        <section style={{ padding: '16px 48px' }}>
          <h2 style={{ fontSize: 28, marginBottom: 12 }}>Series</h2>
          <div className="grid grid-fixed" style={{ maxHeight: 360 }}>
            {results.series.map((s) => (
              <PosterCard
                key={`s-${s.series_id}`}
                title={s.name}
                image={s.cover}
                onClick={() => {
                  commitRecentNow(debounced);
                  onOpenSeries(s);
                }}
              />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
