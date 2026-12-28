import { useEffect } from 'react';
import { bindRemoteKeys, focusFirst } from '../navigation/focus';
import './Login.css';

/**
 * Startup could not sign in: the provider refused the login (`refusal` says why) or
 * could not be reached. The saved login is still there. `others` are the other playlists.
 */
export default function ConnectionError({
  refusal,
  name,
  others,
  onUse,
  onRetry,
  onEditLogin,
  onRequestExit,
}) {
  useEffect(() => {
    const t = setTimeout(() => focusFirst(), 40);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => bindRemoteKeys({ onBack: onRequestExit }), [onRequestExit]);

  return (
    <div className="screen login-screen">
      <div className="login-card">
        <h1>{refusal ? 'Your provider refused the login' : 'Can’t reach your provider'}</h1>
        {refusal ? (
          <p className="login-message" role="alert">
            {refusal}
          </p>
        ) : null}
        <p className="subtitle">
          {refusal
            ? 'Your login is still saved on this TV. Try again, or edit it if your provider’s details changed.'
            : 'Your login is still saved. Check that the TV is online, then try again. If your provider’s details changed, edit the login.'}
        </p>
        {others.length ? <p className="subtitle">Playlist: {name}</p> : null}
        <div className="login-actions">
          <button
            type="button"
            className="btn primary focusable"
            data-focusable="true"
            onClick={onRetry}
          >
            Retry
          </button>
          <button
            type="button"
            className="btn focusable"
            data-focusable="true"
            onClick={onEditLogin}
          >
            Edit login
          </button>
        </div>
        {others.map((p) => (
          <button
            key={p.id}
            type="button"
            className="btn focusable login-other"
            data-focusable="true"
            onClick={() => onUse(p.id)}
          >
            Use {p.playlistName}
          </button>
        ))}
      </div>
    </div>
  );
}
