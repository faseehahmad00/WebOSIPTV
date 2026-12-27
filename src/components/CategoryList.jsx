export function CategoryList({ categories, activeId, onSelect, counts = {}, allCount }) {
  const total =
    typeof allCount === 'number'
      ? allCount
      : Object.values(counts).reduce((n, v) => n + (Number(v) || 0), 0);

  return (
    <div className="sidebar">
      <button
        type="button"
        className={`sidebar-item focusable ${activeId == null || activeId === '' ? 'active' : ''}`}
        data-focusable="true"
        onClick={() => onSelect('')}
      >
        <span className="sidebar-item-label">All</span>
        <span className="sidebar-item-count">{total}</span>
      </button>
      {(categories || []).map((c) => {
        const id = String(c.category_id);
        const count = counts[id] != null ? counts[id] : '—';
        return (
          <button
            key={c.category_id}
            type="button"
            className={`sidebar-item focusable ${String(activeId) === id ? 'active' : ''}`}
            data-focusable="true"
            onClick={() => onSelect(c.category_id)}
          >
            <span className="sidebar-item-label">{c.category_name}</span>
            <span className="sidebar-item-count">{count}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Build category_id → count from an item list */
export function countByCategory(items) {
  const map = {};
  (items || []).forEach((item) => {
    const id = item?.category_id;
    if (id == null || id === '') return;
    const key = String(id);
    map[key] = (map[key] || 0) + 1;
  });
  return map;
}
