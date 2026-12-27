export function Pagination({ page, pageCount, onPrev, onNext }) {
  if (pageCount <= 1) return null;
  return (
    <div className="pager">
      <button
        type="button"
        className="btn focusable"
        data-focusable="true"
        disabled={page <= 0}
        onClick={onPrev}
      >
        Prev
      </button>
      <span>
        Page {page + 1} / {pageCount}
      </span>
      <button
        type="button"
        className="btn focusable"
        data-focusable="true"
        disabled={page >= pageCount - 1}
        onClick={onNext}
      >
        Next
      </button>
    </div>
  );
}

export function paginate(items, page, pageSize) {
  const list = items || [];
  const pageCount = Math.max(1, Math.ceil(list.length / pageSize));
  const safePage = Math.min(Math.max(0, page), pageCount - 1);
  const start = safePage * pageSize;
  return {
    page: safePage,
    pageCount,
    slice: list.slice(start, start + pageSize),
  };
}
