import { useEffect, useMemo, useState } from 'react';
import { toast } from '../components/Toast';
import Loader from '../components/Loader';
import { isFavorite, toggleFavorite } from '../storage/favorites';
import { getSeriesContinue, formatResumeLabel } from '../storage/checkpoints';
import { focusSelector } from '../navigation/focus';
import ScreenHeader from '../components/ScreenHeader';
import './Detail.css';

function buildPlaylist(episodes, seasonKey, series, client) {
  return episodes.map((ep) => {
    const ext = ep.container_extension || 'mp4';
    const extra = `s${seasonKey}e${ep.episode_num || ep.id}`;
    return {
      type: 'episode',
      id: ep.id,
      extra,
      seriesId: series.series_id,
      seriesTitle: series.name,
      season: seasonKey,
      episodeNum: ep.episode_num,
      title: `${series.name} · S${seasonKey}E${ep.episode_num || ''}`,
      subtitle: ep.title || ep.name || '',
      poster: series.cover,
      url: client.seriesUrl(ep.id, ext),
      urlList: client.seriesUrlCandidates
        ? client.seriesUrlCandidates(ep.id, ext)
        : [client.seriesUrl(ep.id, ext)],
      ext,
      live: false,
    };
  });
}

export default function SeriesDetail({ client, series, onBack, onPlay, resumeTick = 0 }) {
  const [info, setInfo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [seasonKey, setSeasonKey] = useState(null);
  const [error, setError] = useState('');
  const [continueCp, setContinueCp] = useState(() => getSeriesContinue(series.series_id));

  useEffect(() => {
    setContinueCp(getSeriesContinue(series.series_id));
  }, [series.series_id, resumeTick]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        const data = await client.getSeriesInfo(series.series_id);
        if (cancelled) return;
        setInfo(data);
        const seasons = Object.keys(data?.episodes || {}).sort(
          (a, b) => Number(a) - Number(b)
        );
        const cont = getSeriesContinue(series.series_id);
        const preferred =
          cont?.season != null && seasons.includes(String(cont.season))
            ? String(cont.season)
            : seasons[0] || null;
        setSeasonKey(preferred);
      } catch (e) {
        if (!cancelled) setError(e.message || 'Failed to load series');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [client, series.series_id]);

  useEffect(() => {
    if (loading || error) return undefined;
    const t = setTimeout(() => focusSelector('[data-detail-play="true"]'), 50);
    return () => clearTimeout(t);
  }, [loading, error, continueCp, seasonKey]);

  function goBack(e) {
    e?.preventDefault?.();
    e?.stopPropagation?.();
    onBack();
  }

  const seasonKeys = useMemo(
    () => Object.keys(info?.episodes || {}).sort((a, b) => Number(a) - Number(b)),
    [info]
  );

  const episodes = useMemo(() => {
    if (!info?.episodes || seasonKey == null) return [];
    return info.episodes[seasonKey] || [];
  }, [info, seasonKey]);

  const playlist = useMemo(
    () => buildPlaylist(episodes, seasonKey, series, client),
    [episodes, seasonKey, series, client]
  );

  function playEpisode(index, startAt = 0) {
    const item = playlist[index];
    if (!item) return;
    onPlay({
      ...item,
      playlist,
      playlistIndex: index,
      startAt: startAt || 0,
    });
  }

  function continuePlaying() {
    const cont = getSeriesContinue(series.series_id);
    if (!cont || !info?.episodes) return;
    const season = String(cont.season);
    const eps = info.episodes[season] || [];
    const list = buildPlaylist(eps, season, series, client);
    const index = list.findIndex((p) => String(p.id) === String(cont.id));
    if (index < 0) {
      toast('Could not find saved episode', 'error');
      return;
    }
    if (String(seasonKey) !== season) setSeasonKey(season);
    onPlay({
      ...list[index],
      playlist: list,
      playlistIndex: index,
      startAt: cont.position || 0,
    });
  }

  const canContinue = !!continueCp;

  return (
    <div className="screen detail-screen">
      <ScreenHeader
        title={series.name}
        subtitle={
          info?.info?.plot
            ? String(info.info.plot).slice(0, 140) + (info.info.plot.length > 140 ? '…' : '')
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
                e.currentTarget.style.opacity = '0.3';
              }}
            />
            {info?.info?.plot ? (
              <p className="detail-plot" style={{ marginTop: 20, fontSize: 22 }}>
                {info.info.plot}
              </p>
            ) : null}
            {canContinue ? (
              <button
                type="button"
                className="btn primary focusable"
                data-focusable="true"
                data-detail-play="true"
                style={{ marginTop: 16, width: '100%' }}
                onClick={continuePlaying}
              >
                Continue playing
                <span style={{ display: 'block', fontSize: 18, opacity: 0.9, marginTop: 4 }}>
                  S{continueCp.season}E{continueCp.episodeNum || ''} ·{' '}
                  {formatResumeLabel(continueCp.position, continueCp.duration)}
                </span>
              </button>
            ) : null}
          </div>
          <div className="detail-info">
            <div className="layout-split" style={{ height: '100%', padding: 0 }}>
              <div className="sidebar">
                {seasonKeys.map((k) => (
                  <button
                    key={k}
                    type="button"
                    className={`sidebar-item focusable ${String(seasonKey) === String(k) ? 'active' : ''}`}
                    data-focusable="true"
                    onClick={() => setSeasonKey(k)}
                  >
                    Season {k}
                  </button>
                ))}
              </div>
              <div className="content-area" style={{ position: 'relative' }}>
                <div style={{ padding: '8px 12px 32px', overflow: 'auto', height: '100%' }}>
                  {episodes.map((ep, index) => (
                    <button
                      key={ep.id}
                      type="button"
                      className="btn focusable"
                      data-focusable="true"
                      data-detail-play={!canContinue && index === 0 ? 'true' : undefined}
                      style={{
                        display: 'block',
                        width: '100%',
                        textAlign: 'left',
                        marginBottom: 12,
                      }}
                      onClick={() => playEpisode(index, 0)}
                    >
                      E{ep.episode_num || index + 1}
                      {ep.title || ep.name ? ` · ${ep.title || ep.name}` : ''}
                    </button>
                  ))}
                  {!episodes.length ? <div className="empty">No episodes</div> : null}
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
