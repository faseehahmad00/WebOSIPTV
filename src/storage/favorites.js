import { playlistKey } from './session';

const NAME = 'favorites';

export function getFavorites() {
  try {
    return JSON.parse(localStorage.getItem(playlistKey(NAME)) || '[]');
  } catch {
    return [];
  }
}

export function isFavorite(type, id) {
  return getFavorites().some((f) => f.type === type && String(f.id) === String(id));
}

export function toggleFavorite(item) {
  const list = getFavorites();
  const idx = list.findIndex(
    (f) => f.type === item.type && String(f.id) === String(item.id)
  );
  if (idx >= 0) {
    list.splice(idx, 1);
  } else {
    list.unshift({ ...item, addedAt: Date.now() });
  }
  localStorage.setItem(playlistKey(NAME), JSON.stringify(list));
  return idx < 0;
}

export function removeFavorite(type, id) {
  const list = getFavorites().filter(
    (f) => !(f.type === type && String(f.id) === String(id))
  );
  localStorage.setItem(playlistKey(NAME), JSON.stringify(list));
}
