import { useEffect } from 'react';
import { clearAllUserData } from '../storage/session';
import { focusFirst } from '../navigation/focus';
import { toast } from '../components/Toast';
import ScreenHeader from '../components/ScreenHeader';

export default function Settings({ session, onBack, onLogout, onPlaybackTest }) {
  useEffect(() => {
    focusFirst();
  }, []);

  const info = session?.userInfo || {};

  return (
    <div className="screen">
      <ScreenHeader title="Settings" subtitle={session.playlistName} onBack={onBack} />

      <div style={{ padding: '24px 48px', maxWidth: 900 }}>
        <div
          style={{
            background: 'var(--bg-elevated)',
            borderRadius: 12,
            border: '1px solid var(--border)',
            padding: 28,
            marginBottom: 28,
            fontSize: 24,
            lineHeight: 1.6,
          }}
        >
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

        <button
          type="button"
          className="btn focusable"
          data-focusable="true"
          style={{ minWidth: 320, marginRight: 14 }}
          onClick={() => onPlaybackTest && onPlaybackTest()}
        >
          Open playback test
        </button>

        <button
          type="button"
          className="btn danger focusable"
          data-focusable="true"
          style={{ minWidth: 320 }}
          onClick={() => {
            clearAllUserData().then(() => {
              toast('Logged out', 'success');
              onLogout();
            });
          }}
        >
          Logout &amp; clear account data
        </button>
        <p style={{ marginTop: 16, color: 'var(--text-muted)', fontSize: 22 }}>
          Removes saved credentials, favorites, and checkpoints from this TV.
        </p>
      </div>
    </div>
  );
}
