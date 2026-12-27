export function EpgPanel({ programs, loading, error }) {
  return (
    <div
      style={{
        marginTop: 16,
        padding: 20,
        background: 'var(--bg-elevated)',
        borderRadius: 12,
        border: '1px solid var(--border)',
        minHeight: 140,
      }}
    >
      <h3 style={{ marginBottom: 12, fontSize: 26 }}>EPG</h3>
      {loading ? <div className="loading">Loading guide…</div> : null}
      {error ? <div className="error-state">{error}</div> : null}
      {!loading && !error && (!programs || !programs.length) ? (
        <div className="empty">No EPG data</div>
      ) : null}
      <ul style={{ listStyle: 'none' }}>
        {(programs || []).map((p, i) => (
          <li key={i} style={{ marginBottom: 10, fontSize: 22 }}>
            <strong>{p.title || p.name || 'Program'}</strong>
            {p.start || p.end ? (
              <span style={{ color: 'var(--text-muted)', marginLeft: 12 }}>
                {p.start || ''}
                {p.end ? ` – ${p.end}` : ''}
              </span>
            ) : null}
            {p.description ? (
              <div style={{ color: 'var(--text-muted)', fontSize: 20, marginTop: 4 }}>
                {p.description}
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
