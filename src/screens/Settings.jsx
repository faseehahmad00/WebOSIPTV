import { useCallback, useEffect, useState } from 'react';
import { getPlaylists } from '../storage/session';
import { focusFirst, focusSelector } from '../navigation/focus';
import { toast } from '../components/Toast';
import ConfirmDialog from '../components/ConfirmDialog';
import ScreenHeader from '../components/ScreenHeader';
import { getSavedTheme, themeLabel } from '../theme/themes';
import './Settings.css';

export default function Settings({
  session,
  onBack,
  onLogout,
  onPlaybackTest,
  onEditLogin,
  onAddPlaylist,
  onSwitchPlaylist,
  onThemes,
}) {
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    focusFirst();
  }, []);

  const cancelLogout = useCallback(() => {
    setConfirming(false);
    setTimeout(() => focusSelector('[data-settings-logout="true"]'), 40);
  }, []);

  const info = session?.userInfo || {};
  const playlists = getPlaylists();
  const several = playlists.length > 1;
  const name = session.playlistName || 'this playlist';

  return (
    <div className="screen">
      <ScreenHeader title="Settings" subtitle={session.playlistName} onBack={onBack} />

      <div className="settings-body">
        <h2 className="section-title">Playlists</h2>
        {playlists.map((p) => {
          const active = p.id === session.id;
          return (
            <button
              key={p.id}
              type="button"
              className={`btn focusable settings-playlist ${active ? 'active' : ''}`}
              data-focusable="true"
              data-focus-key={`settings:playlist:${p.id}`}
              onClick={() => {
                if (active) toast(`${p.playlistName} is already in use`);
                else onSwitchPlaylist(p.id);
              }}
            >
              <span className="settings-playlist-name">{p.playlistName}</span>
              <span className="settings-playlist-state">{active ? 'In use' : 'Switch to this'}</span>
            </button>
          );
        })}
        <div className="button-row">
          <button
            type="button"
            className="btn focusable"
            data-focusable="true"
            data-focus-key="settings:add"
            onClick={onAddPlaylist}
          >
            Add playlist
          </button>
        </div>
        <p className="hint">
          Each playlist has its own login, favorites, watch progress and recent searches.
        </p>

        <h2 className="section-title">{several ? `Account of ${name}` : 'Account'}</h2>
        <div className="panel settings-panel">
          <div>
            <strong>Server:</strong> {session.server}
          </div>
          <div>
            <strong>Username:</strong> {session.username}
          </div>
          <div>
            <strong>Status:</strong> {info.status || info.auth || '—'}
          </div>
          <div>
            <strong>Expiry:</strong>{' '}
            {info.exp_date
              ? new Date(Number(info.exp_date) * 1000).toLocaleString()
              : '—'}
          </div>
          <div>
            <strong>Connections:</strong> {info.active_cons || '—'} / {info.max_connections || '—'}
          </div>
        </div>
        <div className="button-row">
          <button
            type="button"
            className="btn focusable"
            data-focusable="true"
            data-focus-key="settings:login"
            onClick={onEditLogin}
          >
            Edit login
          </button>
          <button
            type="button"
            className="btn danger focusable"
            data-focusable="true"
            data-settings-logout="true"
            onClick={() => setConfirming(true)}
          >
            {several ? 'Remove this playlist' : 'Logout & clear account data'}
          </button>
        </div>
        <p className="hint">
          Edit login keeps your favorites and watch progress.{' '}
          {several
            ? 'Removing a playlist deletes its login, favorites and watch progress from this TV. The others stay.'
            : 'Logout removes them, along with the saved login, from this TV.'}
        </p>

        <h2 className="section-title">App</h2>
        <div className="button-row">
          <button
            type="button"
            className="btn focusable"
            data-focusable="true"
            data-focus-key="settings:theme"
            onClick={onThemes}
          >
            Theme: {themeLabel(getSavedTheme())}
          </button>
          <button
            type="button"
            className="btn focusable"
            data-focusable="true"
            data-focus-key="settings:test"
            onClick={onPlaybackTest}
          >
            Open playback test
          </button>
        </div>
      </div>

      {confirming ? (
        <ConfirmDialog
          title={several ? `Remove ${name}?` : `Log out of ${name}?`}
          confirmLabel={several ? 'Remove' : 'Log out'}
          onCancel={cancelLogout}
          onConfirm={() => {
            setConfirming(false);
            onLogout();
          }}
        >
          This deletes its login, favorites, watch progress and recent searches from this TV.
          {several ? ' Your other playlists stay.' : ''}
        </ConfirmDialog>
      ) : null}
    </div>
  );
}
