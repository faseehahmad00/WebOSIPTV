import { useEffect, useState } from 'react';
import { authenticate } from '../api/xtream';
import { normalizeServerUrl, saveSession } from '../storage/session';
import { toast } from '../components/Toast';
import { bindRemoteKeys, focusFirst, moveFocus } from '../navigation/focus';
import './Login.css';

export default function Login({ onSuccess, onRequestExit }) {
  const [playlistName, setPlaylistName] = useState('');
  const [server, setServer] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => focusFirst(), 40);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    return bindRemoteKeys({
      onBack: () => {
        if (onRequestExit) onRequestExit();
      },
      onArrow: (dir) => {
        // Vertical form: always step between fields with up/down
        if (dir === 'up' || dir === 'down') {
          moveFocus(dir);
          return true;
        }
        const el = document.activeElement;
        if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) {
          const start = el.selectionStart;
          const end = el.selectionEnd;
          const len = String(el.value || '').length;
          const caretOk = typeof start === 'number' && start === end;
          if (dir === 'left' && caretOk && start > 0) {
            try {
              el.setSelectionRange(start - 1, start - 1);
            } catch (_) {
              /* ignore */
            }
            return true;
          }
          if (dir === 'right' && caretOk && start < len) {
            try {
              el.setSelectionRange(start + 1, start + 1);
            } catch (_) {
              /* ignore */
            }
            return true;
          }
        }
        moveFocus(dir);
        return true;
      },
      onEnter: () => {
        const el = document.activeElement;
        if (!el) return;
        if (el.tagName === 'BUTTON' || el.getAttribute('type') === 'submit') {
          el.click();
          return;
        }
        if (el.tagName === 'INPUT') {
          moveFocus('down');
        }
      },
    });
  }, [onRequestExit]);

  async function handleSubmit(e) {
    e?.preventDefault?.();
    if (!playlistName.trim() || !server.trim() || !username.trim() || !password) {
      toast('Please fill in all fields', 'error');
      return;
    }
    setLoading(true);
    try {
      const normalized = normalizeServerUrl(server);
      const data = await authenticate(normalized, username.trim(), password);
      const session = {
        playlistName: playlistName.trim(),
        server: normalized,
        username: username.trim(),
        password,
        userInfo: data.user_info || {},
        serverInfo: data.server_info || {},
        savedAt: Date.now(),
      };
      await saveSession(session);
      toast('Logged in successfully', 'success');
      onSuccess(session);
    } catch (err) {
      toast(err.message || 'Login failed', 'error');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="screen login-screen">
      <form className="login-card" onSubmit={handleSubmit}>
        <h1>HomeTV</h1>
        <p className="subtitle">Sign in with your Xtream Codes playlist</p>

        <div className="field">
          <label className="label" htmlFor="playlistName">
            Playlist name
          </label>
          <input
            id="playlistName"
            className="input focusable"
            data-focusable="true"
            data-login-field="true"
            value={playlistName}
            onChange={(e) => setPlaylistName(e.target.value)}
            autoComplete="off"
          />
        </div>
        <div className="field">
          <label className="label" htmlFor="server">
            Server URL
          </label>
          <input
            id="server"
            className="input focusable"
            data-focusable="true"
            data-login-field="true"
            placeholder="http://example.com:8080"
            value={server}
            onChange={(e) => setServer(e.target.value)}
            autoComplete="off"
          />
        </div>
        <div className="field">
          <label className="label" htmlFor="username">
            Username
          </label>
          <input
            id="username"
            className="input focusable"
            data-focusable="true"
            data-login-field="true"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="off"
          />
        </div>
        <div className="field">
          <label className="label" htmlFor="password">
            Password
          </label>
          <input
            id="password"
            type="password"
            className="input focusable"
            data-focusable="true"
            data-login-field="true"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="off"
          />
        </div>

        <button
          type="submit"
          className="btn primary focusable login-submit"
          data-focusable="true"
          disabled={loading}
        >
          {loading ? 'Connecting…' : 'Login'}
        </button>
      </form>
    </div>
  );
}
