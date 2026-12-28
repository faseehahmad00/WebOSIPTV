import { useEffect, useRef, useState } from 'react';
import { bindRemoteKeys, focusSelector, KEY } from '../navigation/focus';

const COUNTDOWN_SEC = 10;

/** Announces the next episode after the end of this one. Has the remote's keys while it shows. */
export default function NextEpisodeCard({ episode, onPlay, onCancel }) {
  const [seconds, setSeconds] = useState(COUNTDOWN_SEC);
  const cardRef = useRef(null);
  const handlersRef = useRef(null);
  handlersRef.current = { onPlay, onCancel };

  useEffect(() => {
    const unbind = bindRemoteKeys({
      root: () => cardRef.current,
      onBack: () => handlersRef.current.onCancel(),
      onMedia: (code) => {
        if (code === KEY.STOP) handlersRef.current.onCancel();
        else if (code === KEY.PLAY || code === KEY.PLAY_PAUSE) handlersRef.current.onPlay();
      },
    });
    focusSelector('[data-next-play="true"]', cardRef.current);
    // Waits while another app is in front
    const timer = setInterval(() => {
      if (!document.hidden) setSeconds((s) => Math.max(0, s - 1));
    }, 1000);
    return () => {
      clearInterval(timer);
      unbind();
    };
  }, []);

  useEffect(() => {
    if (seconds === 0) handlersRef.current.onPlay();
  }, [seconds]);

  return (
    <div className="next-episode" ref={cardRef}>
      <div className="next-episode-count">Next episode in {seconds}</div>
      <div className="next-episode-title">
        S{episode.season}E{episode.episodeNum}
        {episode.subtitle ? ` · ${episode.subtitle}` : ''}
      </div>
      <div className="next-episode-actions">
        <button
          type="button"
          className="player-chip focusable"
          data-focusable="true"
          data-next-play="true"
          onClick={onPlay}
        >
          Play now
        </button>
        <button type="button" className="player-chip focusable" data-focusable="true" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}
