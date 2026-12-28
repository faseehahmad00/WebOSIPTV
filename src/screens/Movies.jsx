import { PosterCard } from '../components/PosterCard';
import SectionPage from '../components/SectionPage';
import { isFavorite } from '../storage/favorites';
import useSectionPage from '../catalog/useSectionPage';

export default function Movies({ onBack, onOpenMovie, view }) {
  const page = useSectionPage('movies', {
    label: 'Movies',
    noun: 'movies',
    idField: 'stream_id',
    view,
  });

  return (
    <SectionPage
      title="Movies"
      unit="titles"
      noun="movies"
      page={page}
      onBack={onBack}
      searchable
      renderItem={(s, key, i) => (
        <PosterCard
          key={key}
          focusKey={`movie:${s.stream_id}`}
          title={s.name}
          subtitle={
            [
              s.rating ? `★ ${s.rating}` : '',
              isFavorite('movie', s.stream_id) ? 'Favorite' : '',
            ]
              .filter(Boolean)
              .join(' · ') || undefined
          }
          image={s.stream_icon}
          onClick={() => onOpenMovie(s)}
          onFocus={() => page.onItemFocus(i)}
        />
      )}
    />
  );
}
