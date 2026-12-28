import { PosterCard } from '../components/PosterCard';
import SectionPage from '../components/SectionPage';
import { isFavorite } from '../storage/favorites';
import useSectionPage from '../catalog/useSectionPage';

export default function Series({ onBack, onOpenSeries, view }) {
  const page = useSectionPage('series', {
    label: 'Series',
    noun: 'series',
    idField: 'series_id',
    view,
  });

  return (
    <SectionPage
      title="Series"
      unit="titles"
      noun="series"
      page={page}
      onBack={onBack}
      searchable
      renderItem={(s, key, i) => (
        <PosterCard
          key={key}
          focusKey={`series:${s.series_id}`}
          title={s.name}
          subtitle={
            isFavorite('series', s.series_id) ? '★ Favorite' : s.rating ? `★ ${s.rating}` : ''
          }
          image={s.cover}
          onClick={() => onOpenSeries(s)}
          onFocus={() => page.onItemFocus(i)}
        />
      )}
    />
  );
}
