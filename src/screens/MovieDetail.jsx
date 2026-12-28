import { useEffect, useState } from 'react';
import { toast } from '../components/Toast';
import Loader from '../components/Loader';
import { isFavorite, toggleFavorite } from '../storage/favorites';
import { getCheckpoint, formatResumeLabel } from '../storage/checkpoints';
import { focusSelector } from '../navigation/focus';
import ScreenHeader from '../components/ScreenHeader';
import './Detail.css';

export default function MovieDetail({ client, movie, onBack, onPlay, resumeTick = 0 }) {
  const [info, setInfo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [fav, setFav] = useState(() => isFavorite('movie', movie.stream_id));
  const [checkpoint, setCheckpoint] = useState(() => getCheckpoint('movie', movie.stream_id));

  useEffect(() => {
    setCheckpoint(getCheckpoint('movie', movie.stream_id));
  }, [movie.stream_id, resumeTick]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        const data = await client.getVodInfo(movie.stream_id);
        if (!cancelled) setInfo(data);
      } catch (e) {
        if (!cancelled) setError(`Could not load the movie details: ${e.message || 'unknown error'}`);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [client, movie.stream_id]);

  useEffect(() => {
    if (loading) return undefined;
    const t = setTimeout(() => focusSelector('[data-detail-play="true"]'), 50);
    return () => clearTimeout(t);
  }, [loading, checkpoint, movie.stream_id]);

  function goBack(e) {
    e?.preventDefault?.();
    e?.stopPropagation?.();
    onBack();
  }

  const plot =
    info?.info?.plot ||
    info?.info?.description ||
    info?.movie_data?.plot ||
    '';
  const year = info?.info?.releasedate || info?.info?.year || movie.year || '';
  const rating = info?.info?.rating || movie.rating || '';
  const ext =
    info?.movie_data?.container_extension ||
    info?.info?.container_extension ||
    movie.container_extension ||
    'mp4';
  const poster = movie.stream_icon || movie.cover || info?.info?.movie_image || '';

  function play(resume) {
    const startAt = resume && checkpoint ? checkpoint.position : 0;
    onPlay({
      type: 'movie',
      id: movie.stream_id,
      title: movie.name,
      poster,
      url: client.movieUrl(movie.stream_id, ext),
      urlList: client.movieUrlCandidates
        ? client.movieUrlCandidates(movie.stream_id, ext)
        : [client.movieUrl(movie.stream_id, ext)],
      ext,
      live: false,
      startAt,
    });
  }

  const canContinue = !!checkpoint;

  return (
    <div className="screen">
      <ScreenHeader
        title={movie.name}
        subtitle={[year, rating ? `★ ${rating}` : ''].filter(Boolean).join(' · ') || 'Movie'}
        onBack={goBack}
      />

      {loading ? <Loader message="Loading movie details…" /> : null}
      {error ? <div className="error-state">{error}</div> : null}

      {!loading ? (
        <div className="detail-body">
          <div className="detail-poster-wrap">
            <img
              className="detail-poster"
              src={poster}
              alt=""
              onError={(e) => {
                e.currentTarget.classList.add('image-missing');
              }}
            />
          </div>
          <div className="detail-info">
            {plot ? <p className="detail-plot">{plot}</p> : <p className="detail-plot">No description available.</p>}
            <div className="detail-actions">
              {canContinue ? (
                <button
                  type="button"
                  className="btn primary focusable"
                  data-focusable="true"
                  data-detail-play="true"
                  onClick={() => play(true)}
                >
                  Continue playing · {formatResumeLabel(checkpoint.position, checkpoint.duration)}
                </button>
              ) : null}
              <button
                type="button"
                className={`btn ${canContinue ? '' : 'primary'} focusable`}
                data-focusable="true"
                data-detail-play={canContinue ? undefined : 'true'}
                onClick={() => play(false)}
              >
                {canContinue ? 'Play from start' : 'Play'}
              </button>
              <button
                type="button"
                className="btn focusable"
                data-focusable="true"
                onClick={() => {
                  const added = toggleFavorite({
                    type: 'movie',
                    id: movie.stream_id,
                    title: movie.name,
                    poster,
                  });
                  setFav(added);
                  toast(added ? 'Added to favorites' : 'Removed from favorites', 'success');
                }}
              >
                {fav ? '★ Favorite' : '☆ Favorite'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
