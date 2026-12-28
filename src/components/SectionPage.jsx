import ScreenHeader from './ScreenHeader';
import { IconButton } from './Icons';
import { CategoryList } from './CategoryList';
import Loader from './Loader';

/** Layout of Live TV, Movies and Series; `page` comes from useSectionPage. */
export default function SectionPage({
  title,
  unit,
  noun,
  page,
  onBack,
  searchable = false,
  gridClassName = '',
  headerExtra = null,
  renderItem,
}) {
  return (
    <div className="screen">
      <ScreenHeader
        title={title}
        subtitle={`${page.items.length} ${unit} · ${page.updated}`}
        onBack={onBack}
        actions={
          <>
            {headerExtra}
            {searchable ? (
              <input
                className="input focusable header-search"
                data-focusable="true"
                placeholder={`Search ${noun}…`}
                value={page.query}
                onChange={(e) => page.setQuery(e.target.value)}
              />
            ) : null}
            <IconButton icon="refresh" label="Refresh" onClick={page.refresh} />
          </>
        }
      />

      <div className="layout-split">
        <CategoryList
          categories={page.categories}
          activeId={page.categoryId}
          onSelect={page.selectCategory}
          counts={page.counts}
          allCount={page.allCount}
        />
        <div className="content-area">
          {page.loading ? (
            <div className="content-loader-overlay">
              <Loader message={`${page.refreshing ? 'Refreshing' : 'Loading'} ${title}…`} />
            </div>
          ) : null}
          {page.message ? <div className="empty">{page.message}</div> : null}
          <div className={`grid ${gridClassName}`} ref={page.gridRef}>
            {page.visible.map((item, i) => renderItem(item, page.keys[i], i))}
            {page.hasMore ? (
              <div className="grid-lazy-loader">
                {page.loadingMore ? <Loader message="Loading more…" /> : null}
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
