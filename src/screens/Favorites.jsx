import { useMemo, useState, useEffect } from 'react';
import { PosterCard } from '../components/PosterCard';
import { getFavorites, removeFavorite } from '../storage/favorites';
import { getCheckpoint } from '../storage/checkpoints';
import { focusFirst } from '../navigation/focus';
import { toast } from '../components/Toast';
import ScreenHeader from '../components/ScreenHeader';

export default function Favorites({ client, onBack, onPlay, onOpenSeries }) {
  const [tick, setTick] = useState(0);
  const favorites = useMemo(() => getFavorites(), [tick]);

  useEffect(() => {
    focusFirst();
  }, [tick]);

  async function openItem(item) {
    if (item.type === 'live') {
      onPlay({
        type: 'live',
        id: item.id,
        title: item.title,
        poster: item.poster,
        url: client.liveUrl(item.id, 'ts'),
        urlList: client.liveUrlCandidates ? client.liveUrlCandidates(item.id) : undefined,
        live: true,
      });
      return;
    }
    if (item.type === 'movie') {
      let ext = 'mp4';
      try {
        const info = await client.getVodInfo(item.id);
        ext =
          info?.movie_data?.container_extension ||
          info?.info?.container_extension ||
          'mp4';
      } catch {
        /* use default */
      }
      const cp = getCheckpoint('movie', item.id);
      onPlay({
        type: 'movie',
        id: item.id,
        title: item.title,
        poster: item.poster,
        url: client.movieUrl(item.id, ext),
        urlList: client.movieUrlCandidates
          ? client.movieUrlCandidates(item.id, ext)
          : [client.movieUrl(item.id, ext)],
        ext,
        live: false,
        startAt: cp?.position || 0,
      });
      return;
    }
    if (item.type === 'series') {
      onOpenSeries({ series_id: item.id, name: item.title, cover: item.poster });
    }
  }

  return (
    <div className="screen">
      <ScreenHeader
        title="Favorites"
        subtitle={`${favorites.length} saved`}
        onBack={onBack}
      />

      {!favorites.length ? <div className="empty">No favorites yet</div> : null}

      <div className="grid grid-fixed" style={{ padding: '0 48px 48px', maxHeight: 900 }}>
        {favorites.map((f) => (
          <div key={`${f.type}-${f.id}`} style={{ position: 'relative' }}>
            <PosterCard
              channel={f.type === 'live'}
              title={f.title}
              subtitle={f.type}
              image={f.poster}
              onClick={() => openItem(f)}
            />
            <button
              type="button"
              className="btn focusable"
              data-focusable="true"
              style={{ marginTop: 8, width: '100%' }}
              onClick={() => {
                removeFavorite(f.type, f.id);
                toast('Removed', 'success');
                setTick((t) => t + 1);
              }}
            >
              Remove
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
