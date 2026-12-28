import { useEffect, useRef, useState } from 'react';
import { proxyImageUrl } from '../api/xtream';
import { Icon } from './Icons';
import { formatDuration } from '../catalog/episodes';

/** Becomes true once the element comes near the visible part of its list, and stays so. */
function useNearView(ref) {
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') {
      setNear(true);
      return undefined;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.intersectionRatio > 0 || e.isIntersecting)) {
        setNear(true);
        observer.disconnect();
      }
    });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [ref]);
  return near;
}

/** The picture straight from the provider, then through the TV's service, then none */
function Thumbnail({ image }) {
  const ref = useRef(null);
  const near = useNearView(ref);
  const [tries, setTries] = useState(0);
  const sources = [image, proxyImageUrl(image)].filter((src, i, all) => src && all.indexOf(src) === i);
  const src = near && sources[tries];
  return (
    <span className="episode-thumb" ref={ref}>
      <Icon name="play" size={34} />
      {src ? <img src={src} alt="" onError={() => setTries(tries + 1)} /> : null}
    </span>
  );
}

/** Less than this was only opened */
const STARTED_SEC = 5;
/** A watched episode keeps its mark for longer */
const STARTED_AGAIN_SEC = 30;

/** `position` is where the episode was left, 0 when it was not started or is finished. */
export default function EpisodeRow({
  number,
  title,
  image,
  duration,
  position,
  watched,
  isDefault,
  focusKey,
  onClick,
}) {
  const started = position >= (watched ? STARTED_AGAIN_SEC : STARTED_SEC);
  const showProgress = started && duration > position;
  const details = [
    formatDuration(duration),
    showProgress ? `${formatDuration(duration - position) || '1 min'} left` : '',
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <button
      type="button"
      className="list-row episode-row focusable"
      data-focusable="true"
      data-focus-key={focusKey}
      data-detail-play={isDefault ? 'true' : undefined}
      onClick={onClick}
    >
      <Thumbnail image={image} />
      <span className="episode-text">
        <span className="episode-title">{[`E${number}`, title].filter(Boolean).join(' · ')}</span>
        {details ? <span className="episode-details">{details}</span> : null}
        {showProgress ? (
          <span className="episode-track">
            <span
              className="episode-fill"
              style={{ width: `${Math.max(1, (position / duration) * 100)}%` }}
            />
          </span>
        ) : null}
      </span>
      {watched && !started ? (
        <span className="episode-watched">
          <Icon name="check" size={26} />
          Watched
        </span>
      ) : null}
    </button>
  );
}
