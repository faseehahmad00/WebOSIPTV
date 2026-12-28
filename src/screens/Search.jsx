import { useEffect, useRef, useState } from 'react';
import { PosterCard } from '../components/PosterCard';
import { toast } from '../components/Toast';
import { focusFirst } from '../navigation/focus';
import { getCheckpoint } from '../storage/checkpoints';
import ScreenHeader from '../components/ScreenHeader';
import { useCatalog } from '../catalog/CatalogContext';
import { searchLists } from '../catalog/search';
import { uniqueKeys } from '../catalog/lists';

import { playlistKey } from '../storage/session';
import './Search.css';

const RECENT = 'search_recent';
/** Only commit a recent entry after typing has fully stopped */
const RECENT_COMMIT_MS = 1400;
const MAX_RESULTS = 24;
const NO_RESULTS = { live: [], movies: [], series: [] };

function getRecent() {
  try {
    return JSON.parse(localStorage.getItem(playlistKey(RECENT)) || '[]');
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
  localStorage.setItem(playlistKey(RECENT), JSON.stringify(list.slice(0, 10)));
}

function clearRecent() {
  try {
    localStorage.removeItem(playlistKey(RECENT));
  } catch {
    /* ignore */
  }
}

export default function Search({ client, onBack, onPlay, onOpenSeries, view }) {
  const [query, setQuery] = useState(view.query || '');
  const [debounced, setDebounced] = useState(query);
  const catalog = useCatalog();
  const catalogRef = useRef(catalog);
  catalogRef.current = catalog;
  const [results, setResults] = useState(NO_RESULTS);
  /** The text `results` belong to */
  const [searched, setSearched] = useState('');
  /** Lists that could not be loaded at startup are loaded here */
  const [loading, setLoading] = useState(false);
  const [loadedTick, setLoadedTick] = useState(0);
  const [recent, setRecent] = useState(getRecent);
  const recentTimer = useRef(null);
  const lastCommitted = useRef('');

  useEffect(() => {
    focusFirst();
  }, []);

  // Kept by the app, so coming back to a rebuilt page shows the same results
  useEffect(() => {
    Object.assign(view, { query });
  });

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
    const missing = ['live', 'movies', 'series'].filter(
      (section) => !catalogRef.current[section].allStreams.length
    );
    if (!missing.length) return undefined;
    let cancelled = false;
    let problem = null;
    setLoading(true);
    Promise.all(
      missing.map((section) =>
        catalogRef.current.ensureFresh(section).catch((e) => {
          problem = e;
        })
      )
    ).then(() => {
      if (cancelled) return;
      if (problem) toast(`Not everything can be searched: ${problem.message || 'failed'}`, 'error');
      setLoading(false);
      setLoadedTick((n) => n + 1);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Only a new text searches again: a background refresh must not move the results
  useEffect(() => {
    if (debounced.length < 2) {
      setResults(NO_RESULTS);
      setSearched('');
      return undefined;
    }
    const { live, movies, series } = catalogRef.current;
    return searchLists(
      [live.allStreams, movies.allStreams, series.allStreams],
      debounced,
      MAX_RESULTS,
      (found) => {
        setResults({ live: found[0], movies: found[1], series: found[2] });
        setSearched(debounced);
      }
    );
  }, [debounced, loadedTick]);

  const keys = {
    live: uniqueKeys(results.live, 'stream_id'),
    movies: uniqueKeys(results.movies, 'stream_id'),
    series: uniqueKeys(results.series, 'series_id'),
  };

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
      <div className="search-box">
        <input
          className="input focusable"
          data-focusable="true"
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

      <div className="search-results">
      {loading ? <div className="loading">Loading lists…</div> : null}

      {!query.trim() && recent.length ? (
        <section className="search-section">
          <div className="section-head">
            <h2 className="section-title">Recent searches</h2>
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
                onClick={() => setQuery(r)}
              >
                {r}
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {searched && searched === debounced && !hasResults && !loading ? (
        <div className="empty">No results for “{debounced}”</div>
      ) : null}

      {results.live.length ? (
        <section className="search-section">
          <h2 className="section-title">Live</h2>
          <div className="row-scroll">
            {results.live.map((s, i) => (
              <PosterCard
                key={keys.live[i]}
                focusKey={`live:${s.stream_id}`}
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
        <section className="search-section">
          <h2 className="section-title">Movies</h2>
          <div className="row-scroll">
            {results.movies.map((s, i) => (
              <PosterCard
                key={keys.movies[i]}
                focusKey={`movie:${s.stream_id}`}
                title={s.name}
                image={s.stream_icon}
                onClick={() => {
                  commitRecentNow(debounced);
                  const ext = s.container_extension || 'mp4';
                  const cp = getCheckpoint('movie', s.stream_id);
                  onPlay({
                    type: 'movie',
                    id: s.stream_id,
                    title: s.name,
                    poster: s.stream_icon,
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
        <section className="search-section">
          <h2 className="section-title">Series</h2>
          <div className="row-scroll">
            {results.series.map((s, i) => (
              <PosterCard
                key={keys.series[i]}
                focusKey={`series:${s.series_id}`}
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
    </div>
  );
}
