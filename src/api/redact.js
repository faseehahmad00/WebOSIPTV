/** Username and password of the login in use, so no message on screen can show them. */
let known = [];

function plusForSpace(text) {
  return text.replace(/%20/g, '+');
}

function variants(secret) {
  const raw = String(secret || '');
  // Hiding a letter or two would garble every message
  if (raw.length < 3) return [];
  const list = [raw];
  try {
    list.push(encodeURI(raw), encodeURIComponent(raw), plusForSpace(encodeURIComponent(raw)));
    // The way URLSearchParams writes it
    list.push(new URLSearchParams({ v: raw }).toString().slice(2));
  } catch (_) {
    /* half a surrogate pair can't be encoded */
  }
  list.push(JSON.stringify(raw).slice(1, -1));
  return list;
}

/** Text without the given secrets, however they are written in it. */
export function maskSecrets(text, secrets = known) {
  const all = [];
  secrets.forEach((secret) => all.push(...variants(secret)));
  return all
    .sort((a, b) => b.length - a.length)
    .reduce((out, secret) => out.split(secret).join('***'), String(text == null ? '' : text));
}

export function rememberSecrets(username, password) {
  [username, password].forEach((secret) => {
    if (secret && known.indexOf(secret) < 0) known = known.concat(secret);
  });
}
