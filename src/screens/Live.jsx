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

export default function Live({ client, onBack, onPlay, view }) {
  const catalog = useCatalog();
  const [categoryId, setCategoryId] = useState(view.categoryId || '');
  const [streams, setStreams] = useState([]);
  const [visibleCount, setVisibleCount] = useState(view.visibleCount || BATCH);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const gridRef = useRef(null);
  const shownCategoryRef = useRef(categoryId);

  // Kept by the app, so coming back to a rebuilt page shows the same items
  useEffect(() => {
    Object.assign(view, { categoryId, visibleCount });
  });

  const categories = catalog.live.categories || [];
  const refreshing = catalog.sectionRefreshing.live;
  const counts = useMemo(
    () => countByCategory(catalog.live.allStreams || []),
    [catalog.live.allStreams]
  );
  const allCount = (catalog.live.allStreams || []).length;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await catalog.ensureFresh('live');
      } catch (_) {
        /* ignore */
      }
      if (cancelled) return;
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
        const list = await catalog.loadCategory('live', categoryId);
        if (!cancelled) setStreams(list);
      } catch (e) {
        if (!cancelled) {
          setError(e.message || 'Failed to load channels');
          setStreams([]);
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
  }, [categoryId, catalog.live.lastRefresh]); // eslint-disable-line react-hooks/exhaustive-deps

  const visible = streams.slice(0, visibleCount);
  const hasMore = visibleCount < streams.length;

  const loadMore = useCallback(() => {
    if (!hasMore || loadingMore) return;
    setLoadingMore(true);
    setTimeout(() => {
      setVisibleCount((c) => Math.min(streams.length, c + BATCH));
      setLoadingMore(false);
    }, 180);
  }, [hasMore, loadingMore, streams.length]);

  useEffect(() => {
    const el = gridRef.current;
    if (!el) return undefined;
    const onScroll = () => {
      if (el.scrollTop + el.clientHeight >= el.scrollHeight - 160) loadMore();
    };
    el.addEventListener('scroll', onScroll);
    return () => el.removeEventListener('scroll', onScroll);
  }, [loadMore, loading]);

  function playChannel(stream) {
    const list = streams.map((s) => ({
      type: 'live',
      id: s.stream_id,
      title: s.name,
      poster: s.stream_icon,
      url: (client.liveUrlCandidates
        ? client.liveUrlCandidates(s.stream_id)
        : [client.liveUrl(s.stream_id, 'ts')])[0],
      urlList: client.liveUrlCandidates
        ? client.liveUrlCandidates(s.stream_id)
        : [client.liveUrl(s.stream_id, 'ts')],
      live: true,
    }));
    const idx = streams.findIndex((s) => String(s.stream_id) === String(stream.stream_id));
    onPlay({
      ...list[Math.max(0, idx)],
      channelList: list,
      channelIndex: Math.max(0, idx),
    });
  }

  async function handleRefresh() {
    try {
      await catalog.refreshSection('live');
      toast('Live TV refreshed', 'success');
    } catch (e) {
      toast(e.message || 'Refresh failed', 'error');
    }
  }

  return (
    <div className="screen">
      <ScreenHeader
        title="Live TV"
        subtitle={`${streams.length} channels · Updated ${formatRefreshTime(catalog.live.lastRefresh)}`}
        onBack={onBack}
        actions={
          <IconButton
            icon="refresh"
            label="Refresh"
            disabled={refreshing}
            onClick={handleRefresh}
          />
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
              <Loader message={refreshing ? 'Refreshing Live TV…' : 'Loading channels…'} />
            </div>
          )}
          {error ? <div className="error-state">{error}</div> : null}
          {!loading && !error && !visible.length ? <div className="empty">No channels</div> : null}

          {!loading ? (
            <div className="grid grid-channels" ref={gridRef}>
              {visible.map((s, i) => (
                <PosterCard
                  key={s.stream_id}
                  focusKey={`live:${s.stream_id}`}
                  channel
                  title={s.name}
                  subtitle={isFavorite('live', s.stream_id) ? '★ Favorite' : ''}
                  image={s.stream_icon}
                  onClick={() => playChannel(s)}
                  onFocus={() => {
                    if (i >= visible.length - 6) loadMore();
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
