export function EpgPanel({ programs, loading, error }) {
  return (
    <div className="panel epg-panel">
      <h3 className="section-title">EPG</h3>
      {loading ? <div className="loading">Loading guide…</div> : null}
      {error ? <div className="error-state">{error}</div> : null}
      {!loading && !error && (!programs || !programs.length) ? (
        <div className="empty">No EPG data</div>
      ) : null}
      <ul>
        {(programs || []).map((p, i) => (
          <li key={i}>
            <strong>{p.title || p.name || 'Program'}</strong>
            {p.start || p.end ? (
              <span className="epg-time">
                {p.start || ''}
                {p.end ? ` – ${p.end}` : ''}
              </span>
            ) : null}
            {p.description ? (
              <div className="epg-description">
                {p.description}
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
