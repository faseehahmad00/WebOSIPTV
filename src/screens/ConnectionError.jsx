import { useEffect } from 'react';
import { bindRemoteKeys, focusFirst } from '../navigation/focus';
import './Login.css';

/** Startup could not reach the provider. The saved login is still there. */
export default function ConnectionError({ onRetry, onEditLogin, onRequestExit }) {
  useEffect(() => {
    const t = setTimeout(() => focusFirst(), 40);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => bindRemoteKeys({ onBack: onRequestExit }), [onRequestExit]);

  return (
    <div className="screen login-screen">
      <div className="login-card">
        <h1>Can’t reach your provider</h1>
        <p className="subtitle">
          Your login is still saved. Check that the TV is online, then try again. If your
          provider’s details changed, edit the login.
        </p>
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
      </div>
    </div>
  );
}
