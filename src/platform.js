/** webOS / Simulator environment helpers (no heavy imports). */

export function isWebOS() {
  return typeof window !== 'undefined' && !!(window.PalmSystem || window.webOS);
}

/** webOS TV Simulator runs on desktop Chromium and does not support mediaOption. */
export function isSimulator() {
  if (!isWebOS()) return false;
  const platform = navigator.platform || '';
  if (/Mac|Win|Linux x86|i386|x86_64/i.test(platform)) return true;
  const ua = navigator.userAgent || '';
  if (/Electron/i.test(ua)) return true;
  return false;
}
