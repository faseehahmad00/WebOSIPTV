import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from '../components/Toast';
import Loader from '../components/Loader';
import { isFavorite, toggleFavorite } from '../storage/favorites';
import {
  getCheckpoint,
  getSeriesContinue,
  formatResumeLabel,
  isNearlyFinished,
  normalizeDuration,
} from '../storage/checkpoints';
import { focusSelector } from '../navigation/focus';
import ScreenHeader from '../components/ScreenHeader';
import EpisodeRow from '../components/EpisodeRow';
import { toSeasons } from '../catalog/episodes';
import { text } from '../catalog/lists';
import { getWatched } from '../storage/watched';
import './Detail.css';

/**
 * Episodes in order, so playback goes on into the next season. Season 0 holds
 * specials, which are neither before the first season nor after the last.
 */
function buildPlaylist(seasons, specials, series, client) {
  const list = [];
  seasons.forEach(({ season, episodes }) => {
    if ((Number(season) === 0) !== specials) return;
    episodes.forEach((ep, index) => {
      const number = ep.num || index + 1;
      list.push({
        type: 'episode',
        id: ep.id,
        extra: `s${season}e${ep.num || ep.id}`,
        seriesId: series.series_id,
        seriesTitle: series.name,
        season,
        episodeNum: number,
        title: `${series.name} · S${season}E${number}`,
        subtitle: ep.title,
        poster: series.cover,
        url: client.seriesUrl(ep.id, ep.ext),
        urlList: client.seriesUrlCandidates(ep.id, ep.ext),
        ext: ep.ext,
        live: false,
      });
    });
  });
  return list;
}

export default function SeriesDetail({ client, series, onBack, onPlay, view, resumeTick = 0 }) {
  const [info, setInfo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [seasonKey, setSeasonKey] = useState(null);
  const [error, setError] = useState('');
  const openedTickRef = useRef(resumeTick);

  /**
   * What "Continue playing" resumes: the episode of the Continue Watching card
   * this page was opened from, or else the one watched last. Once something has
   * been played from here, that is the latest again.
   */
  const findContinue = useCallback(() => {
    const picked = series.resumeEpisode;
    if (picked && openedTickRef.current === resumeTick) {
      const cp = getCheckpoint('episode', picked.id, picked.extra);
      if (cp && !isNearlyFinished(cp.position, cp.duration)) return cp;
    }
    return getSeriesContinue(series.series_id);
  }, [series, resumeTick]);

  const [continueCp, setContinueCp] = useState(findContinue);

  useEffect(() => {
    setContinueCp(findContinue());
  }, [findContinue]);

  useEffect(() => {
    if (seasonKey != null) Object.assign(view, { seasonKey });
  }, [view, seasonKey]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        const data = await client.getSeriesInfo(series.series_id);
        if (cancelled) return;
        const list = toSeasons(data?.episodes);
        setInfo({ plot: text(data?.info?.plot), seasons: list });
        const seasons = list.map((group) => group.season);
        const wanted = view.seasonKey || findContinue()?.season;
        const preferred =
          wanted != null && seasons.includes(String(wanted)) ? String(wanted) : seasons[0] || null;
        setSeasonKey(preferred);
      } catch (e) {
        if (!cancelled) {
          setError(
            `Could not load the episodes: ${e.message || 'unknown error'}. Go back and open the series again to retry.`
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [client, series.series_id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (loading || error) return undefined;
    const t = setTimeout(() => {
      const active = document.activeElement;
      if (active && active.closest('.detail-body')) return;
      focusSelector('[data-detail-play="true"]');
    }, 50);
    return () => clearTimeout(t);
  }, [loading, error]);

  function goBack(e) {
    e?.preventDefault?.();
    e?.stopPropagation?.();
    onBack();
  }

  const seasons = info ? info.seasons : [];
  const episodes = (seasons.find((group) => group.season === seasonKey) || { episodes: [] }).episodes;
  // Read again after playing something
  const watched = useMemo(getWatched, [resumeTick]);

  function play(id, startAt) {
    // By id: the provider may have moved a saved episode to another season
    const group = seasons.find((g) => g.episodes.some((ep) => String(ep.id) === String(id)));
    if (!group) {
      toast('Could not find saved episode', 'error');
      return;
    }
    const playlist = buildPlaylist(seasons, Number(group.season) === 0, series, client);
    const index = playlist.findIndex((item) => String(item.id) === String(id));
    setSeasonKey(group.season);
    onPlay({ ...playlist[index], playlist, playlistIndex: index, startAt });
  }

  const canContinue = !!continueCp;

  return (
    <div className="screen">
      <ScreenHeader
        title={series.name}
        subtitle={
          info?.plot
            ? info.plot.slice(0, 140) + (info.plot.length > 140 ? '…' : '')
            : 'Series detail'
        }
        onBack={goBack}
        actions={
          <button
            type="button"
            className="btn focusable"
            data-focusable="true"
            onClick={() => {
              const added = toggleFavorite({
                type: 'series',
                id: series.series_id,
                title: series.name,
                poster: series.cover,
              });
              toast(added ? 'Added to favorites' : 'Removed from favorites', 'success');
            }}
          >
            {isFavorite('series', series.series_id) ? '★ Favorite' : '☆ Favorite'}
          </button>
        }
      />

      {loading ? <Loader message="Loading episodes…" /> : null}
      {error ? <div className="error-state">{error}</div> : null}

      {!loading && !error ? (
        <div className="detail-body series-detail-body">
          <div className="detail-poster-wrap">
            <img
              className="detail-poster"
              src={series.cover || ''}
              alt=""
              onError={(e) => {
                e.currentTarget.classList.add('image-missing');
              }}
            />
            {canContinue ? (
              <button
                type="button"
                className="btn primary focusable detail-continue"
                data-focusable="true"
                data-detail-play="true"
                onClick={() => play(continueCp.id, continueCp.position || 0)}
              >
                <span>Continue playing</span>
                <span className="detail-continue-sub">
                  S{continueCp.season}E{continueCp.episodeNum || ''} ·{' '}
                  {formatResumeLabel(continueCp.position, continueCp.duration)}
                </span>
              </button>
            ) : null}
            {info.plot ? <p className="detail-plot">{info.plot}</p> : null}
          </div>
          <div className="sidebar" data-focus-column="active" data-focus-left=".detail-continue">
            {seasons.map(({ season: k }) => (
              <button
                key={k}
                type="button"
                className={`sidebar-item focusable ${seasonKey === k ? 'active' : ''}`}
                data-focusable="true"
                onClick={() => setSeasonKey(k)}
              >
                Season {k}
              </button>
            ))}
          </div>
          <div className="episode-list">
            {episodes.map((ep, index) => {
              const cp = getCheckpoint('episode', ep.id, `s${seasonKey}e${ep.num || ep.id}`);
              const position = cp && !isNearlyFinished(cp.position, cp.duration) ? cp.position : 0;
              const duration = ep.duration || normalizeDuration(position, cp && cp.duration);
              return (
                <EpisodeRow
                  key={ep.id}
                  focusKey={`episode:${ep.id}`}
                  number={ep.num || index + 1}
                  title={ep.title}
                  image={ep.image}
                  duration={duration}
                  position={position}
                  watched={!!watched[ep.id]}
                  isDefault={!canContinue && index === 0}
                  onClick={() => play(ep.id, 0)}
                />
              );
            })}
            {!episodes.length ? <div className="empty">No episodes</div> : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
