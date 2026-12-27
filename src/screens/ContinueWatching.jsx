import { useEffect, useState } from 'react';
import { PosterCard } from '../components/PosterCard';
import ScreenHeader from '../components/ScreenHeader';
import { focusFirst } from '../navigation/focus';
import { toast } from '../components/Toast';
import {
  getContinueWatching,
  removeCheckpoint,
  clearAllCheckpoints,
  formatResumeLabel,
} from '../storage/checkpoints';
import './ContinueWatching.css';

export default function ContinueWatching({ onBack, onOpenItem, active = true, resumeTick = 0 }) {
  const [items, setItems] = useState(() => getContinueWatching());

  function refresh() {
    setItems(getContinueWatching());
  }

  useEffect(() => {
    if (!active) return;
    refresh();
    const t = setTimeout(() => focusFirst(), 40);
    return () => clearTimeout(t);
  }, [active, resumeTick]);

  return (
    <div className="screen continue-screen">
      <ScreenHeader
        title="Continue Watching"
        subtitle={`${items.length} in progress`}
        onBack={onBack}
        actions={
          items.length ? (
            <button
              type="button"
              className="btn danger focusable"
              data-focusable="true"
              onClick={() => {
                clearAllCheckpoints();
                refresh();
                toast('Continue watching cleared', 'success');
              }}
            >
              Clear all
            </button>
          ) : null
        }
      />

      {!items.length ? (
        <div className="empty">Nothing to continue — start a movie or episode</div>
      ) : (
        <div className="continue-list">
          {items.map((c) => (
            <div key={`${c.type}-${c.id}-${c.extra || ''}`} className="continue-item">
              <PosterCard
                title={c.type === 'episode' && c.seriesTitle ? c.seriesTitle : c.title}
                subtitle={
                  c.type === 'episode'
                    ? `S${c.season}E${c.episodeNum || ''} · ${formatResumeLabel(c.position, c.duration)}`
                    : formatResumeLabel(c.position, c.duration)
                }
                image={c.poster}
                onClick={() => onOpenItem(c)}
              />
              <button
                type="button"
                className="btn focusable continue-remove"
                data-focusable="true"
                onClick={() => {
                  removeCheckpoint(c.type, c.id, c.extra || '');
                  refresh();
                  toast('Removed', 'success');
                }}
              >
                Remove
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
