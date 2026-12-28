import { useEffect, useState, useMemo, useRef, useCallback } from 'react';
import { CategoryList, countByCategory } from '../components/CategoryList';
import { PosterCard } from '../components/PosterCard';
import Loader from '../components/Loader';
import { toast } from '../components/Toast';
import { isFavorite } from '../storage/favorites';
import { focusFirstIfLost } from '../navigation/focus';
import { useCatalog, formatRefreshTime } from '../catalog/CatalogContext';
import { IconButton } from '../components/Icons';
import ScreenHeader from '../components/ScreenHeader';

const BATCH = 36;

export default function Series({ onBack, onOpenSeries, view }) {
  const catalog = useCatalog();
  const [categoryId, setCategoryId] = useState(view.categoryId || '');
  const [list, setList] = useState([]);
  const [visibleCount, setVisibleCount] = useState(view.visibleCount || BATCH);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState(view.query || '');
  const gridRef = useRef(null);
  const shownCategoryRef = useRef(categoryId);

  // Kept by the app, so coming back to a rebuilt page shows the same items
  useEffect(() => {
    Object.assign(view, { categoryId, visibleCount, query });
  });

  const categories = catalog.series.categories || [];
  const refreshing = catalog.sectionRefreshing.series;
  const counts = useMemo(
    () => countByCategory(catalog.series.allStreams || []),
    [catalog.series.allStreams]
  );
  const allCount = (catalog.series.allStreams || []).length;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        await catalog.ensureFresh('series');
      } catch (_) {
        /* continue */
      }
      if (!cancelled) setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    if (shownCategoryRef.current !== categoryId) {
      shownCategoryRef.current = categoryId;
      setVisibleCount(BATCH);
    }
    (async () => {
      try {
        const data = await catalog.loadCategory('series', categoryId);
        if (!cancelled) setList(data);
      } catch (e) {
        if (!cancelled) {
          setError(e.message || 'Failed to load series');
          setList([]);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
          setTimeout(() => focusFirstIfLost(), 50);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [categoryId, catalog.series.lastRefresh]); // eslint-disable-line react-hooks/exhaustive-deps

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter((s) => (s.name || '').toLowerCase().includes(q));
  }, [list, query]);

  const visible = filtered.slice(0, visibleCount);
  const hasMore = visibleCount < filtered.length;

  const loadMore = useCallback(() => {
    if (!hasMore || loadingMore) return;
    setLoadingMore(true);
    setTimeout(() => {
      setVisibleCount((c) => Math.min(filtered.length, c + BATCH));
      setLoadingMore(false);
    }, 180);
  }, [hasMore, loadingMore, filtered.length]);

  useEffect(() => {
    const el = gridRef.current;
    if (!el) return undefined;
    const onScroll = () => {
      if (el.scrollTop + el.clientHeight >= el.scrollHeight - 160) loadMore();
    };
    el.addEventListener('scroll', onScroll);
    return () => el.removeEventListener('scroll', onScroll);
  }, [loadMore, loading]);

  async function handleRefresh() {
    try {
      await catalog.refreshSection('series');
      toast('Series refreshed', 'success');
    } catch (e) {
      toast(e.message || 'Refresh failed', 'error');
    }
  }

  return (
    <div className="screen">
      <ScreenHeader
        title="Series"
        subtitle={`${filtered.length} titles · Updated ${formatRefreshTime(catalog.series.lastRefresh)}`}
        onBack={onBack}
        actions={
          <>
            <input
              className="input focusable header-search"
              data-focusable="true"
              placeholder="Search series…"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setVisibleCount(BATCH);
              }}
            />
            <IconButton icon="refresh" label="Refresh" disabled={refreshing} onClick={handleRefresh} />
          </>
        }
      />

      <div className="layout-split">
        <CategoryList
          categories={categories}
          activeId={categoryId}
          onSelect={setCategoryId}
          counts={counts}
          allCount={allCount}
        />
        <div className="content-area">
          {(loading || refreshing) && (
            <div className="content-loader-overlay">
              <Loader message={refreshing ? 'Refreshing series…' : 'Loading series…'} />
            </div>
          )}
          {error ? <div className="error-state">{error}</div> : null}
          {!loading && !error && !visible.length ? <div className="empty">No series</div> : null}

          {!loading ? (
            <div className="grid" ref={gridRef}>
              {visible.map((s, i) => (
                <PosterCard
                  key={`${s.series_id}:${i}`}
                  focusKey={`series:${s.series_id}`}
                  title={s.name}
                  subtitle={
                    isFavorite('series', s.series_id)
                      ? '★ Favorite'
                      : s.rating
                        ? `★ ${s.rating}`
                        : ''
                  }
                  image={s.cover}
                  onClick={() => onOpenSeries(s)}
                  onFocus={() => {
                    if (i >= visible.length - 24) loadMore();
                  }}
                />
              ))}
              {loadingMore || hasMore ? (
                <div className="grid-lazy-loader">
                  {loadingMore ? <Loader message="Loading more…" /> : null}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
