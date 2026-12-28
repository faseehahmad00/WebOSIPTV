import { useEffect } from 'react';
import { focusSelector } from '../navigation/focus';
import { IconButton } from '../components/Icons';
import { formatRefreshTime, useCatalog } from '../catalog/CatalogContext';
import { SECTIONS } from '../catalog/store';
import './Home.css';

/** How current the lists are; nothing while all is well */
function listStatus(catalog, reachable) {
  const times = SECTIONS.map((s) => catalog[s].lastRefresh).filter(Boolean);
  const age = times.length ? ` · Lists from ${formatRefreshTime(Math.min(...times))}` : '';
  if (!reachable) return `Can’t reach your provider${age}`;
  if (SECTIONS.some((s) => catalog.loading[s])) return `Updating lists…${age}`;
  if (SECTIONS.some((s) => catalog.errors[s])) return `Could not update all lists${age}`;
  return '';
}

export default function Home({ session, reachable, onNavigate }) {
  const status = listStatus(useCatalog(), reachable);

  useEffect(() => {
    setTimeout(() => focusSelector('[data-home-live="true"]'), 40);
  }, []);

  const expiry = session?.userInfo?.exp_date
    ? new Date(Number(session.userInfo.exp_date) * 1000).toLocaleDateString()
    : null;

  return (
    <div className="screen home-screen">
      <header className="home-topbar">
        <div className="home-brand-wrap">
          <div className="home-brand">HomeTV</div>
          <div className="home-meta">
            {session.playlistName}
            {session.username ? ` · ${session.username}` : ''}
            {expiry ? ` · Expires ${expiry}` : ''}
          </div>
          <div className="home-status">{status}</div>
        </div>
        <div className="home-top-actions">
          <IconButton icon="search" label="Search" size={30} focusKey="home:search" onClick={() => onNavigate('search')} />
          <IconButton icon="heart" label="Favorites" size={30} focusKey="home:favorites" onClick={() => onNavigate('favorites')} />
          <IconButton icon="settings" label="Settings" size={30} focusKey="home:settings" onClick={() => onNavigate('settings')} />
        </div>
      </header>

      <div className="home-hubs home-hubs-fill home-hubs-spacer">
        <div className="home-row">
          <button
            type="button"
            className="home-hero live focusable"
            data-focusable="true"
            data-home-live="true"
            data-focus-key="home:live"
            onClick={() => onNavigate('live')}
          >
            <div className="home-hero-kicker">Watch now</div>
            <h2>Live TV</h2>
            <p>Channels &amp; live streams</p>
          </button>
          <button
            type="button"
            className="home-hero movies focusable"
            data-focusable="true"
            data-focus-key="home:movies"
            onClick={() => onNavigate('movies')}
          >
            <div className="home-hero-kicker">On demand</div>
            <h2>Movies</h2>
            <p>Films &amp; VOD library</p>
          </button>
        </div>

        <div className="home-row">
          <button
            type="button"
            className="home-hero series focusable"
            data-focusable="true"
            data-focus-key="home:series"
            onClick={() => onNavigate('series')}
          >
            <div className="home-hero-kicker">Binge</div>
            <h2>Series</h2>
            <p>Seasons &amp; episodes</p>
          </button>
          <button
            type="button"
            className="home-hero continue focusable"
            data-focusable="true"
            data-focus-key="home:continue"
            onClick={() => onNavigate('continue')}
          >
            <div className="home-hero-kicker">Pick up</div>
            <h2>Continue</h2>
            <p>Resume where you left off</p>
          </button>
        </div>
      </div>
    </div>
  );
}
