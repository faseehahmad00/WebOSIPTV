/** Functions this app uses that Chromium 53 (webOS 4) does not have. */

function define(target, name, value) {
  if (!target[name]) {
    Object.defineProperty(target, name, { value, writable: true, configurable: true });
  }
}

define(Object, 'values', (obj) => Object.keys(obj).map((key) => obj[key]));
define(Object, 'entries', (obj) => Object.keys(obj).map((key) => [key, obj[key]]));
define(Object, 'fromEntries', (pairs) => {
  const obj = {};
  Array.from(pairs).forEach(([key, value]) => {
    obj[key] = value;
  });
  return obj;
});
define(String.prototype, 'padStart', function padStart(length, fill = ' ') {
  let text = String(this);
  while (text.length < length) text = fill + text;
  return text;
});
