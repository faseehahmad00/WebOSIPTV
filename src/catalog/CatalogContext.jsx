import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

const CatalogContext = createContext(null);
const ONE_HOUR = 60 * 60 * 1000;

const emptySection = () => ({
  categories: [],
  allStreams: [],
  byCategory: {},
  lastRefresh: null,
});

function asArray(data) {
  if (!data) return [];
  if (Array.isArray(data)) return data;
  if (typeof data === 'object') return Object.values(data);
  return [];
}

export function CatalogProvider({ client, children, enabled }) {
  const [live, setLive] = useState(emptySection);
  const [movies, setMovies] = useState(emptySection);
  const [series, setSeries] = useState(emptySection);
  const [prefetching, setPrefetching] = useState(false);
  const [prefetchError, setPrefetchError] = useState('');
  const [prefetchStatus, setPrefetchStatus] = useState('');
  const [ready, setReady] = useState(false);
  const [sectionRefreshing, setSectionRefreshing] = useState({
    live: false,
    movies: false,
    series: false,
  });
  const stateRef = useRef({ live, movies, series });
  stateRef.current = { live, movies, series };

  const refreshSection = useCallback(
    async (section) => {
      if (!client) return;
      setSectionRefreshing((s) => ({ ...s, [section]: true }));
      try {
        if (section === 'live') {
          // Sequential on webOS — parallel mega-downloads stall Node 0.12 / Luna.
          const categories = await client.getLiveCategories();
          let cats = asArray(categories);
          let streams = asArray(await client.getLiveStreams(''));
          if (!streams.length && cats[0]?.category_id != null) {
            streams = asArray(await client.getLiveStreams(cats[0].category_id));
          }
          setLive({
            categories: cats,
            allStreams: streams,
            byCategory: {},
            lastRefresh: Date.now(),
          });
        } else if (section === 'movies') {
          const categories = await client.getVodCategories();
          let cats = asArray(categories);
          let streams = asArray(await client.getVodStreams(''));
          if (!streams.length && cats[0]?.category_id != null) {
            streams = asArray(await client.getVodStreams(cats[0].category_id));
          }
          setMovies({
            categories: cats,
            allStreams: streams,
            byCategory: {},
            lastRefresh: Date.now(),
          });
        } else if (section === 'series') {
          const categories = await client.getSeriesCategories();
          let cats = asArray(categories);
          let streams = asArray(await client.getSeries(''));
          if (!streams.length && cats[0]?.category_id != null) {
            streams = asArray(await client.getSeries(cats[0].category_id));
          }
          setSeries({
            categories: cats,
            allStreams: streams,
            byCategory: {},
            lastRefresh: Date.now(),
          });
        }
      } finally {
        setSectionRefreshing((s) => ({ ...s, [section]: false }));
      }
    },
    [client]
  );

  /** Refresh if never loaded, empty, or older than 1 hour */
  const ensureFresh = useCallback(
    async (section) => {
      const bucket = stateRef.current[section];
      const age = bucket?.lastRefresh ? Date.now() - bucket.lastRefresh : Infinity;
      const empty = !(bucket?.allStreams && bucket.allStreams.length);
      if (empty || age >= ONE_HOUR) {
        await refreshSection(section);
      }
    },
    [refreshSection]
  );

  const refreshAllSections = useCallback(async () => {
    const errors = [];
    const steps = [
      ['live', 'Loading Live TV…'],
      ['movies', 'Loading Movies…'],
      ['series', 'Loading Series…'],
    ];
    for (let i = 0; i < steps.length; i++) {
      const [section, label] = steps[i];
      setPrefetchStatus(label);
      try {
        await refreshSection(section);
      } catch (e) {
        errors.push(`${section}: ${e.message || 'failed'}`);
      }
    }
    setPrefetchStatus('');
    if (errors.length) {
      setPrefetchError(errors.join(' · '));
    }
  }, [refreshSection]);

  const refreshAll = useCallback(async () => {
    if (!client) return;
    setPrefetching(true);
    setPrefetchError('');
    try {
      await refreshAllSections();
      setReady(true);
    } catch (e) {
      setPrefetchError(e.message || 'Failed to refresh catalog');
      setReady(true);
    } finally {
      setPrefetching(false);
      setPrefetchStatus('');
    }
  }, [client, refreshAllSections]);

  useEffect(() => {
    if (!enabled || !client) {
      setReady(false);
      return undefined;
    }
    let cancelled = false;
    (async () => {
      setPrefetching(true);
      setPrefetchError('');
      try {
        await refreshAllSections();
      } catch (e) {
        if (!cancelled) setPrefetchError(e.message || 'Failed to load catalog');
      } finally {
        if (!cancelled) {
          setPrefetching(false);
          setPrefetchStatus('');
          setReady(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [client, enabled]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadCategory = useCallback(
    async (section, categoryId) => {
      if (!client) return [];
      const key = categoryId === '' || categoryId == null ? '' : String(categoryId);
      const bucket =
        section === 'live'
          ? stateRef.current.live
          : section === 'movies'
            ? stateRef.current.movies
            : stateRef.current.series;

      if (key === '') {
        return bucket.allStreams || [];
      }
      if (bucket.byCategory && bucket.byCategory[key]) {
        return bucket.byCategory[key];
      }

      let list = [];
      if (section === 'live') list = asArray(await client.getLiveStreams(key));
      else if (section === 'movies') list = asArray(await client.getVodStreams(key));
      else list = asArray(await client.getSeries(key));

      const setter = section === 'live' ? setLive : section === 'movies' ? setMovies : setSeries;
      setter((prev) => ({
        ...prev,
        byCategory: { ...prev.byCategory, [key]: list },
      }));
      return list;
    },
    [client]
  );

  const value = useMemo(
    () => ({
      live,
      movies,
      series,
      prefetching,
      prefetchError,
      prefetchStatus,
      ready,
      sectionRefreshing,
      refreshAll,
      refreshSection,
      ensureFresh,
      loadCategory,
    }),
    [
      live,
      movies,
      series,
      prefetching,
      prefetchError,
      prefetchStatus,
      ready,
      sectionRefreshing,
      refreshAll,
      refreshSection,
      ensureFresh,
      loadCategory,
    ]
  );

  return <CatalogContext.Provider value={value}>{children}</CatalogContext.Provider>;
}

export function useCatalog() {
  const ctx = useContext(CatalogContext);
  if (!ctx) {
    throw new Error('useCatalog must be used within CatalogProvider');
  }
  return ctx;
}

export function formatRefreshTime(ts) {
  if (!ts) return 'Never';
  try {
    return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '—';
  }
}
