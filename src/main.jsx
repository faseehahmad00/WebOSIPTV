import './polyfills';
import React from 'react';
import ReactDOM from 'react-dom/client';
import './styles/themes.css';
import './styles/global.css';
import App from './App.jsx';
import { getSavedTheme, showTheme } from './theme/themes';

showTheme(getSavedTheme());

function showBootError(parent, text) {
  const el = document.createElement('div');
  el.className = 'boot-error';
  el.textContent = text;
  parent.innerHTML = '';
  parent.appendChild(el);
}

const rootEl = document.getElementById('root');
if (!rootEl) {
  showBootError(document.body, 'Failed to start: #root missing');
} else {
  try {
    ReactDOM.createRoot(rootEl).render(
      <React.StrictMode>
        <App />
      </React.StrictMode>
    );
  } catch (err) {
    showBootError(rootEl, `App error: ${err && err.message ? err.message : err}`);
  }
}
