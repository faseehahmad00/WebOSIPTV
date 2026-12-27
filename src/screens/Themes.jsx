import { useEffect, useState } from 'react';
import ScreenHeader from '../components/ScreenHeader';
import { toast } from '../components/Toast';
import { focusSelector } from '../navigation/focus';
import { THEMES, applyTheme, getTheme, previewTheme, showAppliedTheme } from '../theme';
import './Themes.css';

/** Not focusable: only shows how the previewed theme looks. */
function Sample() {
  return (
    <div className="theme-sample" aria-hidden="true">
      <div className="theme-sample-main">
        <h2>Sample heading</h2>
        <p>Normal text, such as a movie title.</p>
        <p className="muted">Muted text, such as a description.</p>
        <span className="btn primary">Primary button</span>
        <div className="list-row is-focused">Highlighted episode</div>
        <div className="list-row">Another episode</div>
      </div>
      <div className="poster-card">
        <div className="thumb-wrap">
          <div className="title-bar">Poster title</div>
        </div>
        <div className="meta">
          <div className="sub">★ 8.1</div>
        </div>
      </div>
    </div>
  );
}

export default function Themes({ onBack }) {
  const [applied, setApplied] = useState(getTheme);
  const [preview, setPreview] = useState(applied);

  useEffect(() => {
    const t = setTimeout(() => focusSelector(`[data-theme-tile="${getTheme()}"]`), 60);
    // However this screen is left, a preview that wasn't applied is dropped
    return () => {
      clearTimeout(t);
      showAppliedTheme();
    };
  }, []);

  const previewName = THEMES.find((t) => t.id === preview).name;

  return (
    <div className="screen">
      <ScreenHeader
        title="Themes"
        subtitle="Press OK on a theme to preview it, then choose Apply"
        onBack={onBack}
      />
      <div className="themes-body">
        <div className="theme-tiles">
          {THEMES.map((t) => (
            <button
              key={t.id}
              type="button"
              className="theme-tile focusable"
              data-focusable="true"
              data-theme-tile={t.id}
              onClick={() => {
                previewTheme(t.id);
                setPreview(t.id);
              }}
            >
              <span className="theme-swatch" data-theme={t.id}>
                <span className="theme-swatch-panel">
                  <span className="theme-swatch-accent" />
                  <span className="theme-swatch-text">Aa</span>
                </span>
                <span className="theme-swatch-focus" />
              </span>
              <span className="theme-tile-name">{t.name}</span>
              <span className="theme-tile-state">
                {t.id === applied ? <span className="theme-applied">✓ Applied</span> : null}
                {t.id === preview && t.id !== applied ? <span>◉ Preview</span> : null}
              </span>
            </button>
          ))}
        </div>

        <div className="themes-side">
          <h2 className="section-title">
            {preview === applied ? `${previewName} (applied)` : `Previewing ${previewName}`}
          </h2>
          <Sample />
          <div className="button-row">
            <button
              type="button"
              className="btn primary focusable"
              data-focusable="true"
              data-theme-apply="true"
              onClick={() => {
                applyTheme(preview);
                setApplied(preview);
                toast(`${previewName} theme applied`, 'success');
              }}
            >
              Apply
            </button>
            <button type="button" className="btn focusable" data-focusable="true" onClick={onBack}>
              Cancel
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
