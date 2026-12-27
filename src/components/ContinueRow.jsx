import { PosterCard } from './PosterCard';

export function ContinueRow({ items, onSelect }) {
  if (!items || !items.length) return null;
  return (
    <section style={{ padding: '8px 48px 24px' }}>
      <h2 style={{ marginBottom: 12, fontSize: 30 }}>Continue watching</h2>
      <div className="row-scroll">
        {items.map((item) => {
          const pct =
            item.duration > 0
              ? Math.min(100, Math.round((item.position / item.duration) * 100))
              : 0;
          return (
            <div key={`${item.type}-${item.id}-${item.extra || ''}`} style={{ width: 200, flexShrink: 0 }}>
              <PosterCard
                title={item.title}
                subtitle={pct ? `${pct}%` : item.type}
                image={item.poster}
                onClick={() => onSelect(item)}
              />
            </div>
          );
        })}
      </div>
    </section>
  );
}
