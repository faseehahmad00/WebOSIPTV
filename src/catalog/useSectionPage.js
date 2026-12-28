import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from '../components/Toast';
import { focusFirstIfLost } from '../navigation/focus';
import { formatRefreshTime, useCatalog } from './CatalogContext';
import { countByCategory, itemsInCategory, uniqueKeys } from './lists';

const BATCH = 36;
/** Load more while this many items are still below, so a held Down doesn't run out */
const LOAD_AHEAD = 24;
const TYPING_MS = 250;

/**
 * What Live TV, Movies and Series have in common: categories, the list, its
 * filter and loading more while scrolling. `view` is kept by the app, so coming
 * back to a rebuilt page shows the same items.
 *
 * An open page keeps the lists it was opened with: a background refresh must not
 * move what the user is looking at. It takes the new ones on Refresh, or when
 * another category is chosen.
 */
export default function useSectionPage(section, { label, noun, idField, view }) {
  const catalog = useCatalog();
  const latest = catalog[section];
  const [shown, setShown] = useState(latest);
  const [categoryId, setCategoryId] = useState(view.categoryId || '');
  const [query, setQueryText] = useState(view.query || '');
  const [filter, setFilter] = useState(query);
  const [visibleCount, setVisibleCount] = useState(view.visibleCount || BATCH);
  const [loadingMore, setLoadingMore] = useState(false);
  /** Result of asking for one category, for panels whose full list lacks it */
  const [remote, setRemote] = useState({ categoryId: '', items: null, error: '' });
  const gridRef = useRef(null);

  useEffect(() => {
    Object.assign(view, { categoryId, visibleCount, query });
  });

  if (latest !== shown && (latest.byUser || !shown.allStreams.length)) setShown(latest);

  useEffect(() => {
    catalog.ensureFresh(section).catch(() => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const counts = useMemo(() => countByCategory(shown.allStreams), [shown]);
  const local = useMemo(() => itemsInCategory(shown.allStreams, categoryId), [shown, categoryId]);
  const askProvider = !!categoryId && !!shown.allStreams.length && !local.length;

  useEffect(() => {
    if (!askProvider) return undefined;
    let cancelled = false;
    const finish = (items, error) => {
      if (!cancelled) setRemote({ categoryId, items, error });
    };
    setRemote({ categoryId, items: null, error: '' });
    catalog.loadCategory(section, categoryId).then(
      (items) => finish(items, ''),
      (e) => finish([], e.message || 'failed')
    );
    return () => {
      cancelled = true;
    };
  }, [askProvider, categoryId]); // eslint-disable-line react-hooks/exhaustive-deps

  const remoteReady = remote.categoryId === categoryId && !!remote.items;
  const all = askProvider ? (remoteReady ? remote.items : null) : local;

  useEffect(() => {
    const t = setTimeout(() => setFilter(query), TYPING_MS);
    return () => clearTimeout(t);
  }, [query]);

  const items = useMemo(() => {
    const wanted = filter.trim().toLowerCase();
    if (!all || !wanted) return all || [];
    return all.filter((item) => item.name.toLowerCase().indexOf(wanted) >= 0);
  }, [all, filter]);

  const refreshing = catalog.loading[section] === 'user';
  const loading = refreshing || !all;
  const visible = items.slice(0, visibleCount);
  const hasMore = visibleCount < items.length;

  useEffect(() => {
    if (loading) return undefined;
    const t = setTimeout(() => focusFirstIfLost(), 50);
    return () => clearTimeout(t);
  }, [loading, categoryId]);

  const loadMore = useCallback(() => {
    if (!hasMore || loadingMore) return;
    setLoadingMore(true);
    setTimeout(() => {
      setVisibleCount((c) => Math.min(items.length, c + BATCH));
      setLoadingMore(false);
    }, 180);
  }, [hasMore, loadingMore, items.length]);

  useEffect(() => {
    const el = gridRef.current;
    if (!el) return undefined;
    const onScroll = () => {
      if (el.scrollTop + el.clientHeight >= el.scrollHeight - 160) loadMore();
    };
    el.addEventListener('scroll', onScroll);
    return () => el.removeEventListener('scroll', onScroll);
  }, [loadMore]);

  const problem = catalog.errors[section];
  let message = '';
  if (!loading && !items.length) {
    const reason = askProvider ? remote.error : !shown.allStreams.length && problem;
    message = reason
      ? `Could not load ${noun}: ${reason}. Choose Refresh to try again.`
      : `No ${noun}`;
  }

  return {
    categories: shown.categories,
    counts,
    allCount: shown.allStreams.length,
    categoryId,
    selectCategory: (id) => {
      setShown(latest);
      setCategoryId(id);
      setVisibleCount(BATCH);
    },
    query,
    setQuery: (value) => {
      setQueryText(value);
      setVisibleCount(BATCH);
    },
    items,
    visible,
    keys: uniqueKeys(visible, idField),
    hasMore,
    loadingMore,
    gridRef,
    onItemFocus: (index) => {
      if (index >= visible.length - LOAD_AHEAD) loadMore();
    },
    loading,
    refreshing,
    message,
    updated:
      `Updated ${formatRefreshTime(shown.lastRefresh)}` +
      (problem && shown.allStreams.length ? ' · Could not refresh' : ''),
    refresh: async () => {
      if (refreshing) return;
      try {
        await catalog.refreshSection(section);
        toast(`${label} refreshed`, 'success');
      } catch (e) {
        toast(`Could not refresh ${label}: ${e.message || 'failed'}`, 'error');
      }
    },
  };
}
