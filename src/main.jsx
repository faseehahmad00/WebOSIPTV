import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import './styles/global.css';

const rootEl = document.getElementById('root');
if (!rootEl) {
  document.body.innerHTML =
    '<div style="padding:48px;font-size:32px;color:#fff;background:#111">Failed to start: #root missing</div>';
} else {
  try {
    ReactDOM.createRoot(rootEl).render(
      <React.StrictMode>
        <App />
      </React.StrictMode>
    );
  } catch (err) {
    rootEl.innerHTML =
      '<div style="padding:48px;font-size:28px;color:#ffb4ac">App error: ' +
      String(err && err.message ? err.message : err) +
      '</div>';
  }
}
