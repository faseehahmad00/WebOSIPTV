import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { toCategories, toItems } from './lists';
import { SECTIONS, saveSection } from './store';

const CatalogContext = createContext(null);
const ONE_HOUR = 60 * 60 * 1000;

const LABELS = { live: 'Live TV', movies: 'Movies', series: 'Series' };

const REQUESTS = {
  live: {
    categories: (client) => client.getLiveCategories(),
    items: (client, category) => client.getLiveStreams(category),
  },
  movies: {
    categories: (client) => client.getVodCategories(),
    items: (client, category) => client.getVodStreams(category),
  },
  series: {
    categories: (client) => client.getSeriesCategories(),
    items: (client, category) => client.getSeries(category),
  },
};

const EMPTY = { categories: [], allStreams: [], lastRefresh: null };

/** Categories first, then the items: the TV's service can't handle two big answers at once. */
async function downloadSection(client, section) {
  const { categories, items } = REQUESTS[section];
  const cats = toCategories(await categories(client));
  let list = toItems(section, await items(client, ''));
  // Some panels only answer for one category at a time
  if (!list.length && cats[0]) list = toItems(section, await items(client, cats[0].category_id));
  return { categories: cats, allStreams: list, lastRefresh: Date.now() };
}

/**
 * Holds the lists of one account. With a saved catalog the app is ready at once
 * and the lists are refreshed in the background as soon as the login has been
 * checked (`online`); without one everything is loaded first.
 */
export function CatalogProvider({ client, accountId, saved, online, children }) {
  const [sections, setSections] = useState(() => ({
    live: EMPTY,
    movies: EMPTY,
    series: EMPTY,
    ...saved,
  }));
  const [prefetching, setPrefetching] = useState(!saved);
  const [prefetchStatus, setPrefetchStatus] = useState('');
  const [ready, setReady] = useState(!!saved);
  /** 'user' (shown on the page), 'background' or '' */
  const [loading, setLoading] = useState({ live: '', movies: '', series: '' });
  /** Why the last load of a section failed, '' after it worked */
  const [errors, setErrors] = useState({ live: '', movies: '', series: '' });

  const sectionsRef = useRef(sections);
  sectionsRef.current = sections;
  const aliveRef = useRef(true);
  /** One download at a time, those the user waits for first */
  const jobsRef = useRef([]);
  const pausedRef = useRef(false);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  const runNext = useCallback(async () => {
    const jobs = jobsRef.current;
    if (!aliveRef.current || jobs.some((j) => j.running)) return;
    const job = jobs.find((j) => j.byUser) || (pausedRef.current ? null : jobs[0]);
    if (!job) return;

    const { section } = job;
    job.running = true;
    setLoading((s) => ({ ...s, [section]: job.byUser ? 'user' : 'background' }));
    let failure = null;
    try {
      const lists = await downloadSection(client, section);
      if (!aliveRef.current) return;
      if (!job.byUser && !lists.allStreams.length && sectionsRef.current[section].allStreams.length) {
        throw new Error('the provider sent an empty list');
      }
      // Pages take a new list on their own only if the user asked for it
      setSections((s) => ({ ...s, [section]: { ...lists, byUser: job.byUser } }));
      saveSection(accountId, section, lists, [client.password]);
    } catch (e) {
      failure = e;
    }
    if (!aliveRef.current) return;
    jobsRef.current = jobsRef.current.filter((j) => j !== job);
    setErrors((s) => ({ ...s, [section]: failure ? failure.message || 'failed' : '' }));
    setLoading((s) => ({ ...s, [section]: '' }));
    if (failure) job.reject(failure);
    else job.resolve();
    runNext();
  }, [client, accountId]);

  const load = useCallback(
    (section, byUser) => {
      let job = jobsRef.current.find((j) => j.section === section);
      if (!job) {
        job = { section, byUser: false, running: false };
        job.promise = new Promise((resolve, reject) => {
          job.resolve = resolve;
          job.reject = reject;
        });
        // Not every caller waits for the result; the reason is kept in `errors`
        job.promise.catch(() => {});
        jobsRef.current.push(job);
      }
      if (byUser && !job.byUser) {
        job.byUser = true;
        setLoading((s) => ({ ...s, [section]: 'user' }));
      }
      runNext();
      return job.promise;
    },
    [runNext]
  );

  /** The user asked for it or is waiting for it */
  const refreshSection = useCallback((section) => load(section, true), [load]);

  /** For pages being opened: loads a missing list, and an old one in the background. */
  const ensureFresh = useCallback(
    (section) => {
      const { allStreams, lastRefresh } = sectionsRef.current[section];
      if (!allStreams.length) return load(section, true);
      if (Date.now() - (lastRefresh || 0) >= ONE_HOUR) load(section, false);
      return Promise.resolve();
    },
    [load]
  );

  /** Background downloads wait while something plays */
  const setPaused = useCallback(
    (paused) => {
      pausedRef.current = paused;
      if (!paused) runNext();
    },
    [runNext]
  );

  const loadAll = useCallback(async () => {
    setPrefetching(true);
    for (let i = 0; i < SECTIONS.length; i++) {
      setPrefetchStatus(`Loading ${LABELS[SECTIONS[i]]}…`);
      try {
        await load(SECTIONS[i], true);
      } catch (_) {
        /* the page says why, and offers Refresh */
      }
      if (!aliveRef.current) return;
    }
    setPrefetchStatus('');
    setPrefetching(false);
    setReady(true);
  }, [load]);

  useEffect(() => {
    if (saved || !online) return;
    loadAll();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!saved || !online) return;
    // Missing lists first
    SECTIONS.slice()
      .sort(
        (a, b) =>
          Number(!!sectionsRef.current[a].allStreams.length) -
          Number(!!sectionsRef.current[b].allStreams.length)
      )
      .forEach((section) => load(section, false));
  }, [online]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Items of a category the full list has nothing of; some panels only list them separately. */
  const loadCategory = useCallback(
    async (section, categoryId) =>
      toItems(section, await REQUESTS[section].items(client, categoryId)),
    [client]
  );

  const value = useMemo(
    () => ({
      ...sections,
      prefetching,
      prefetchStatus,
      ready,
      loading,
      errors,
      refreshSection,
      ensureFresh,
      loadCategory,
      setPaused,
    }),
    [
      sections,
      prefetching,
      prefetchStatus,
      ready,
      loading,
      errors,
      refreshSection,
      ensureFresh,
      loadCategory,
      setPaused,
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

/** Time of day, with the date unless it was today */
export function formatRefreshTime(ts) {
  if (!ts) return 'never';
  try {
    const date = new Date(ts);
    const time = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    if (date.toDateString() === new Date().toDateString()) return time;
    return `${date.toLocaleDateString([], { day: 'numeric', month: 'short' })}, ${time}`;
  } catch {
    return '—';
  }
}
