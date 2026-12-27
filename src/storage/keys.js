/** Storage key names for HomeTV on webOS. */

export function storageKey(name) {
  return `hometv_${name}`;
}

export function removeStorageKey(name) {
  try {
    localStorage.removeItem(`hometv_${name}`);
  } catch {
    /* ignore */
  }
}
