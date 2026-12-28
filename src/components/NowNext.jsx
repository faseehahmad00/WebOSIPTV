import { useEffect, useRef, useState } from 'react';
import { cachedGuide, loadGuide, nowAndNext } from '../guide/guide';
import './NowNext.css';

/** The highlight must rest on a channel this long before its guide is asked for */
const REST_MS = 450;
const TICK_MS = 20 * 1000;

function clock(ms) {
  return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/**
 * What is on now and next on a channel, in the TV's local time. Empty until the provider has
 * answered; then it says so if the channel has no guide.
 * `compact` is for on top of video. `name` is shown above the programs.
 */
export default function NowNext({ client, streamId, name = '', compact = false }) {
  const rootRef = useRef(null);
  const [guide, setGuide] = useState({ id: null, programs: null });
  const [at, setAt] = useState(Date.now);

  useEffect(() => {
    if (!client || streamId == null || streamId === '') return undefined;
    let open = true;
    const show = (programs) => {
      if (!open || !programs) return;
      setAt(Date.now());
      setGuide((g) => (g.id === streamId && g.programs === programs ? g : { id: streamId, programs }));
    };
    const load = () => loadGuide(client, streamId).then(show);

    show(cachedGuide(client, streamId));
    const rest = setTimeout(load, REST_MS);
    const tick = setInterval(() => {
      // Not on a page behind another one or behind the player, nor while another app is open
      if (document.hidden || !rootRef.current || !rootRef.current.getClientRects().length) return;
      setAt(Date.now());
      load(); // answers from memory until it is time to ask again
    }, TICK_MS);
    return () => {
      open = false;
      clearTimeout(rest);
      clearInterval(tick);
    };
  }, [client, streamId]);

  const { now, next } = nowAndNext(guide.id === streamId ? guide.programs : null, at);
  const known = guide.id === streamId && !!guide.programs;
  const done = now ? Math.min(100, ((at - now.start) / (now.end - now.start)) * 100) : 0;

  return (
    <div ref={rootRef} className={`now-next ${compact ? 'now-next-compact' : ''}`}>
      {name && known ? <div className="now-next-name">{name}</div> : null}
      {now ? (
        <div className="now-next-row">
          <span className="now-next-label">Now</span>
          <span className="now-next-time">
            {clock(now.start)} – {clock(now.end)}
          </span>
          <span className="now-next-title">{now.title}</span>
          <span className="now-next-track">
            <span className="now-next-fill" style={{ width: `${done}%` }} />
          </span>
        </div>
      ) : null}
      {next ? (
        <div className="now-next-row now-next-later">
          <span className="now-next-label">Next</span>
          <span className="now-next-time">
            {clock(next.start)} – {clock(next.end)}
          </span>
          <span className="now-next-title">{next.title}</span>
        </div>
      ) : null}
      {known && !now && !next ? <div className="now-next-none">No guide available</div> : null}
    </div>
  );
}
