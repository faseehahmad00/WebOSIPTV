import { useEffect } from 'react';
import { clearAllUserData } from '../storage/session';
import { focusFirst } from '../navigation/focus';
import { toast } from '../components/Toast';
import ScreenHeader from '../components/ScreenHeader';
import { getSavedTheme, themeLabel } from '../theme/themes';
import './Settings.css';

export default function Settings({
  session,
  onBack,
  onLogout,
  onPlaybackTest,
  onEditLogin,
  onThemes,
}) {
  useEffect(() => {
    focusFirst();
  }, []);

  const info = session?.userInfo || {};

  return (
    <div className="screen">
      <ScreenHeader title="Settings" subtitle={session.playlistName} onBack={onBack} />

      <div className="settings-body">
        <h2 className="section-title">Account</h2>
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
            onClick={() => {
              clearAllUserData();
              toast('Logged out', 'success');
              onLogout();
            }}
          >
            Logout &amp; clear account data
          </button>
        </div>
        <p className="hint">
          Logging out removes the saved login, favorites and Continue Watching from this TV.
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
    </div>
  );
}
