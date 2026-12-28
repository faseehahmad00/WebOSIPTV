/** Name search over long lists. */

/** list → its names in lower case, built once per list */
const lowerNames = new WeakMap();
/** Stay under one frame, so the remote and the text field keep responding */
const SLICE_MS = 8;
const CHECK_EVERY = 500;

function namesOf(list) {
  if (!lowerNames.has(list)) lowerNames.set(list, []);
  return lowerNames.get(list);
}

/**
 * First `limit` items of each list whose name contains the text. Works in short
 * slices and calls `done` with the results; returns a function that stops it.
 */
export function searchLists(lists, query, limit, done) {
  const wanted = query.toLowerCase();
  const results = lists.map(() => []);
  let which = 0;
  let index = 0;
  let timer = null;

  function slice() {
    const until = Date.now() + SLICE_MS;
    while (which < lists.length) {
      const list = lists[which];
      const names = namesOf(list);
      const found = results[which];
      while (index < list.length && found.length < limit) {
        if (names.length <= index) names.push(list[index].name.toLowerCase());
        if (names[index].indexOf(wanted) >= 0) found.push(list[index]);
        index++;
        if (index % CHECK_EVERY === 0 && Date.now() > until) {
          timer = setTimeout(slice, 0);
          return;
        }
      }
      which++;
      index = 0;
    }
    done(results);
  }

  timer = setTimeout(slice, 0);
  return () => clearTimeout(timer);
}
