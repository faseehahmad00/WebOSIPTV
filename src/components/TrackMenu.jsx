import { useEffect, useRef } from 'react';
import { bindRemoteKeys, focusSelector } from '../navigation/focus';
import { Icon } from './Icons';

function TrackList({ title, options, selected, onSelect }) {
  return (
    <div className="track-menu-column">
      <h2>{title}</h2>
      <div className="track-menu-list" data-focus-column>
        {options.map((option) => {
          const active = option.index === selected;
          return (
            <button
              key={String(option.index)}
              type="button"
              className="track-option focusable"
              data-focusable="true"
              data-track-active={active ? 'true' : undefined}
              onClick={() => onSelect(option.index)}
            >
              <span className="track-option-check">{active ? <Icon name="check" size={26} /> : null}</span>
              <span className="track-option-label">{option.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Choice of audio and subtitles. Takes the remote's keys until it closes; media keys go on to the player. */
export default function TrackMenu({ tracks, onSelect, onMedia, onClose }) {
  const menuRef = useRef(null);
  const handlersRef = useRef(null);
  handlersRef.current = { onMedia, onClose };

  useEffect(() => {
    const unbind = bindRemoteKeys({
      root: () => menuRef.current,
      onBack: () => handlersRef.current.onClose(),
      onMedia: (code) => handlersRef.current.onMedia(code),
    });
    focusSelector('[data-track-active="true"]', menuRef.current);
    return unbind;
  }, []);

  return (
    <div className="track-menu" ref={menuRef}>
      <div className="track-menu-columns">
        {tracks.audio.length > 1 ? (
          <TrackList
            title="Audio"
            options={tracks.audio}
            selected={tracks.selected.audio}
            onSelect={(index) => onSelect('audio', index)}
          />
        ) : null}
        {tracks.text.length ? (
          <TrackList
            title="Subtitles"
            options={[{ index: null, label: 'Off' }].concat(tracks.text)}
            selected={tracks.selected.text}
            onSelect={(index) => onSelect('text', index)}
          />
        ) : null}
      </div>
      <div className="track-menu-hint">Press Back to close</div>
    </div>
  );
}
