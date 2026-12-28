import { useEffect, useRef, useState } from 'react';
import { authenticate } from '../api/xtream';
import { findSameLogin, normalizeServerUrl, saveSession } from '../storage/session';
import { toast } from '../components/Toast';
import { bindRemoteKeys, focusFirst, moveFocus } from '../navigation/focus';
import './Login.css';

/**
 * Sign-in form. In edit mode it starts from the saved login (`initial`), which
 * stays in storage until the new details have been accepted by the provider. Mode 'add'
 * is for another playlist.
 */
export default function Login({
  mode = 'login',
  initial = null,
  notice = '',
  onSuccess,
  onCancel,
  onRequestExit,
}) {
  const editing = mode === 'edit';
  const adding = mode === 'add';
  const [playlistName, setPlaylistName] = useState(initial?.playlistName || '');
  const [server, setServer] = useState(initial?.server || '');
  const [username, setUsername] = useState(initial?.username || '');
  const [password, setPassword] = useState(initial?.password || '');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState(notice);
  const closedRef = useRef(false);

  useEffect(() => {
    closedRef.current = false;
    return () => {
      closedRef.current = true;
    };
  }, []);

  useEffect(() => {
    const t = setTimeout(() => focusFirst(), 40);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    return bindRemoteKeys({
      onBack: () => {
        if (onCancel) onCancel();
        else if (onRequestExit) onRequestExit();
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
  }, [onCancel, onRequestExit]);

  async function handleSubmit(e) {
    e?.preventDefault?.();
    if (!playlistName.trim() || !server.trim() || !username.trim() || !password) {
      toast('Please fill in all fields', 'error');
      return;
    }
    if (loading) return;
    const normalized = normalizeServerUrl(server);
    const same = findSameLogin({
      id: initial?.id,
      server: normalized,
      username: username.trim(),
    });
    if (same) {
      setMessage(`This login is already saved as ${same.playlistName}`);
      return;
    }
    setLoading(true);
    setMessage('');
    try {
      const data = await authenticate(normalized, username.trim(), password);
      // Cancelled while checking: keep the old login
      if (closedRef.current) return;
      const session = saveSession({
        id: initial?.id,
        playlistName: playlistName.trim(),
        server: normalized,
        username: username.trim(),
        password,
        userInfo: data.user_info || {},
        serverInfo: data.server_info || {},
        savedAt: Date.now(),
      });
      const done = editing ? 'Login updated' : adding ? 'Playlist added' : 'Logged in successfully';
      toast(done, 'success');
      onSuccess(session);
    } catch (err) {
      if (closedRef.current) return;
      const reason = (err && err.message) || 'Login failed';
      const kept = editing ? 'Your previous login is unchanged.' : 'Your other playlists are unchanged.';
      setMessage(editing || adding ? `Not saved: ${reason}. ${kept}` : reason);
      setLoading(false);
    }
  }

  return (
    <div className="screen login-screen">
      <form className="login-card" onSubmit={handleSubmit}>
        <h1>HomeTV</h1>
        <p className="subtitle">
          {editing
            ? 'Edit your saved login'
            : adding
              ? 'Add another playlist. It gets its own favorites and watch progress.'
              : 'Sign in with your Xtream Codes playlist'}
        </p>
        {message ? (
          <p className="login-message" role="alert">
            {message}
          </p>
        ) : null}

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

        <div className="login-actions">
          {/* Stays enabled while checking: disabling it would drop the remote's focus */}
          <button
            type="submit"
            className="btn primary focusable"
            data-focusable="true"
            aria-busy={loading}
          >
            {loading ? 'Checking…' : editing ? 'Save' : adding ? 'Add' : 'Login'}
          </button>
          {onCancel ? (
            <button
              type="button"
              className="btn focusable"
              data-focusable="true"
              onClick={onCancel}
            >
              Cancel
            </button>
          ) : null}
        </div>
      </form>
    </div>
  );
}
