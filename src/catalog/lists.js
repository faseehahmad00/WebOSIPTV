/** The provider's lists, reduced to the fields this app shows. */

export function text(value) {
  return value == null ? '' : String(value);
}

/** Panels send a list as an array or an object, and may include empty items */
function asArray(data) {
  if (!data || typeof data !== 'object') return [];
  if (data.user_info) throw new Error('Your provider refused the login');
  return Object.values(data).filter((item) => item && typeof item === 'object');
}

export function toCategories(data) {
  return asArray(data)
    .filter((c) => c.category_id != null)
    .map((c) => ({ category_id: text(c.category_id), category_name: text(c.category_name) }));
}

/** Categories of an item besides category_id, on the panels that allow several */
function otherCategories(item) {
  if (!Array.isArray(item.category_ids)) return null;
  const main = text(item.category_id);
  const others = item.category_ids.map(text).filter((id) => id && id !== main);
  return others.length ? others : null;
}

const toItem = {
  live: (s) => ({
    stream_id: s.stream_id,
    name: text(s.name),
    stream_icon: text(s.stream_icon),
    category_id: text(s.category_id),
  }),
  movies: (s) => ({
    stream_id: s.stream_id,
    name: text(s.name),
    stream_icon: text(s.stream_icon || s.cover),
    category_id: text(s.category_id),
    rating: text(s.rating),
    container_extension: text(s.container_extension),
    year: text(s.year),
  }),
  series: (s) => ({
    series_id: s.series_id,
    name: text(s.name),
    cover: text(s.cover),
    category_id: text(s.category_id),
    rating: text(s.rating),
  }),
};

export function toItems(section, data) {
  const id = section === 'series' ? 'series_id' : 'stream_id';
  return asArray(data)
    .filter((s) => s[id] != null)
    .map((s) => {
      const item = toItem[section](s);
      const others = otherCategories(s);
      if (others) item.category_ids = others;
      return item;
    });
}

export function itemsInCategory(items, categoryId) {
  const id = text(categoryId);
  if (!id) return items;
  return items.filter(
    (item) =>
      item.category_id === id || (item.category_ids && item.category_ids.indexOf(id) >= 0)
  );
}

/** category_id → number of items */
export function countByCategory(items) {
  const map = {};
  const add = (id) => {
    if (id) map[id] = (map[id] || 0) + 1;
  };
  items.forEach((item) => {
    add(item.category_id);
    if (item.category_ids) item.category_ids.forEach(add);
  });
  return map;
}

/** React keys that stay unique when a list contains the same item twice */
export function uniqueKeys(items, idField) {
  const seen = {};
  return items.map((item) => {
    const id = text(item[idField]);
    seen[id] = (seen[id] || 0) + 1;
    return seen[id] > 1 ? `${id}#${seen[id]}` : id;
  });
}
