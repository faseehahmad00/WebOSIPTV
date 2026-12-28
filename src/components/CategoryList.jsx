export function CategoryList({ categories, activeId, onSelect, counts, allCount }) {
  return (
    <div className="sidebar" data-focus-column="active">
      <button
        type="button"
        className={`sidebar-item focusable ${activeId == null || activeId === '' ? 'active' : ''}`}
        data-focusable="true"
        onClick={() => onSelect('')}
      >
        <span className="sidebar-item-label">All</span>
        <span className="sidebar-item-count">{allCount}</span>
      </button>
      {categories.map((c) => {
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
