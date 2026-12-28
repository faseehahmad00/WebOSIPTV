import { PosterCard } from '../components/PosterCard';
import SectionPage from '../components/SectionPage';
import { isFavorite } from '../storage/favorites';
import useSectionPage from '../catalog/useSectionPage';

export default function Live({ client, onBack, onPlay, view }) {
  const page = useSectionPage('live', {
    label: 'Live TV',
    noun: 'channels',
    idField: 'stream_id',
    view,
  });

  function playChannel(index) {
    const list = page.items.map((s) => {
      const urlList = client.liveUrlCandidates(s.stream_id);
      return {
        type: 'live',
        id: s.stream_id,
        title: s.name,
        poster: s.stream_icon,
        url: urlList[0],
        urlList,
        live: true,
      };
    });
    onPlay({ ...list[index], channelList: list, channelIndex: index });
  }

  return (
    <SectionPage
      title="Live TV"
      unit="channels"
      noun="channels"
      page={page}
      onBack={onBack}
      gridClassName="grid-channels"
      renderItem={(s, key, i) => (
        <PosterCard
          key={key}
          focusKey={`live:${s.stream_id}`}
          channel
          title={s.name}
          subtitle={isFavorite('live', s.stream_id) ? '★ Favorite' : ''}
          image={s.stream_icon}
          onClick={() => playChannel(i)}
          onFocus={() => page.onItemFocus(i)}
        />
      )}
    />
  );
}
