/** Seasons and episodes from the provider's series details, which differ between panels. */
import { text } from './lists';

function toSeconds(value) {
  const raw = text(value).trim();
  const clock = /^(\d+):(\d{1,2})(?::(\d{1,2}))?$/.exec(raw);
  if (clock) {
    const [, a, b, c] = clock.map(Number);
    return clock[3] === undefined ? a * 60 + b : a * 3600 + b * 60 + c;
  }
  const minutes = /^(\d+)\s*(m|min|mins|minutes)\b/i.exec(raw);
  return minutes ? Number(minutes[1]) * 60 : 0;
}

function toEpisode(ep) {
  // An episode without details has an empty list here
  const info = ep.info && typeof ep.info === 'object' ? ep.info : {};
  const image = info.movie_image || info.cover_big;
  return {
    id: ep.id,
    num: ep.episode_num,
    title: text(ep.title || ep.name),
    ext: text(ep.container_extension) || 'mp4',
    image: typeof image === 'string' ? image : '',
    duration: Number(info.duration_secs) || toSeconds(info.duration),
  };
}

/**
 * [{ season, episodes }] in order. Panels send the seasons as an object, or as a
 * list (then the episodes know their season), with gaps and empty items.
 */
export function toSeasons(data) {
  const groups = {};
  Object.keys(data || {}).forEach((key) => {
    const group = data[key];
    if (!group || typeof group !== 'object') return;
    const episodes = group.id == null ? Object.keys(group).map((k) => group[k]) : [group];
    episodes.forEach((ep) => {
      if (!ep || ep.id == null) return;
      let season = key;
      if (Array.isArray(data)) season = ep.season == null ? Number(key) + 1 : ep.season;
      (groups[season] = groups[season] || []).push(toEpisode(ep));
    });
  });
  return Object.keys(groups)
    .sort((a, b) => Number(a) - Number(b))
    .map((season) => ({ season, episodes: groups[season] }));
}

/** "45 min", "1 h 5 min", or '' when unknown */
export function formatDuration(seconds) {
  const minutes = Math.round((Number(seconds) || 0) / 60);
  if (minutes < 1) return '';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return [h ? `${h} h` : '', m ? `${m} min` : ''].filter(Boolean).join(' ');
}
