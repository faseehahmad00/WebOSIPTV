import { normalizeServerUrl } from '../storage/session';
import { isSimulator, isWebOS } from '../platform';
import { maskSecrets, rememberSecrets } from './redact';

const PROXY_PORT = 18443;
const SERVICE_URI = 'luna://com.hometv.webosiptv.proxy/';
let proxyReady = null;

function isDevBrowser() {
  return typeof window !== 'undefined' && !isWebOS() && import.meta.env.DEV;
}

function browserUserAgent() {
  const ua = (typeof navigator !== 'undefined' && navigator.userAgent) || '';
  return String(ua).replace(/[\r\n]/g, '').slice(0, 256);
}

/** Keeps the provider's HTTP status on an error, so a refused login can be told apart. */
function withStatus(err, statusCode) {
  err.statusCode = Number(statusCode) || 0;
  return err;
}

function lunaRequest(method, parameters = {}, timeoutMs = 90000) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let timer = null;
    try {
      if (!window.webOS || !window.webOS.service || !window.webOS.service.request) {
        reject(new Error('webOS service API missing'));
        return;
      }
      const finish = (fn, value) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        fn(value);
      };
      timer = setTimeout(() => {
        finish(reject, new Error(`Proxy timeout (${method})`));
      }, timeoutMs);
      window.webOS.service.request(SERVICE_URI, {
        method,
        parameters,
        onSuccess: (res) => finish(resolve, res || {}),
        onFailure: (err) => {
          const text =
            (err && (err.errorText || err.message)) ||
            'Proxy service not running — in Simulator: Service → add WebOSIPTV/service → start it';
          finish(reject, withStatus(new Error(text), err && err.statusCode));
        },
      });
    } catch (e) {
      if (timer) clearTimeout(timer);
      reject(e instanceof Error ? e : new Error(String(e)));
    }
  });
}

export function ensureWebOSProxy() {
  if (!isWebOS()) return Promise.resolve(false);
  if (proxyReady) return proxyReady;

  proxyReady = lunaRequest('ping', {})
    .then(() => true)
    .catch((err) => {
      proxyReady = null;
      throw err;
    });

  return proxyReady;
}

export function proxyImageUrl(imageUrl) {
  if (!imageUrl || !isWebOS()) return imageUrl;
  return `http://127.0.0.1:${PROXY_PORT}/proxy?url=${encodeURIComponent(imageUrl)}`;
}

function formatProviderError(res) {
  if (!res) return 'Proxy fetch failed';
  if (res.errorText) return res.errorText;
  const status = res.statusCode || res.status || 0;
  const parts = [`HTTP ${status}`];
  if (res.server) parts.push(String(res.server));
  if (res.via) parts.push(`via=${res.via}`);
  if (res.transport) parts.push(`transport=${res.transport}`);
  return parts.join(', ');
}

async function readChunkedBody(res) {
  const requestId = res.requestId;
  const bodyLength = Number(res.bodyLength) || 0;
  const chunkSize = Number(res.chunkSize) || 48 * 1024;
  let offset = 0;
  let body = '';

  try {
    while (offset < bodyLength) {
      const chunkRes = await lunaRequest('readChunk', { requestId, offset }, 30000);
      if (!chunkRes || chunkRes.returnValue === false || typeof chunkRes.chunk !== 'string') {
        throw new Error((chunkRes && chunkRes.errorText) || 'Failed to read response chunk');
      }
      body += chunkRes.chunk;
      offset += chunkSize;
    }
  } finally {
    try {
      await lunaRequest('release', { requestId }, 10000);
    } catch (_) {
      /* ignore */
    }
  }

  return body;
}

async function readProviderBody(res) {
  if (res.body != null && res.body !== '' && !res.chunked && !res.bodyUrl) {
    return res.body;
  }

  if (res.bodyUrl) {
    try {
      const httpRes = await fetch(res.bodyUrl);
      if (!httpRes.ok) throw new Error(`HTTP ${httpRes.status} reading catalog body`);
      const text = await httpRes.text();
      if (res.requestId) {
        try {
          await lunaRequest('release', { requestId: res.requestId }, 10000);
        } catch (_) {
          /* ignore */
        }
      }
      return text;
    } catch (e) {
      if (res.chunked && res.requestId) {
        return readChunkedBody(res);
      }
      throw e instanceof Error ? e : new Error(String(e));
    }
  }

  if (res.chunked) {
    return readChunkedBody(res);
  }

  return res.body;
}

async function requestViaLuna(server, username, password, params = {}) {
  await ensureWebOSProxy();

  const extra = {};
  Object.keys(params).forEach((key) => {
    if (key === 'action') return;
    if (params[key] !== undefined && params[key] !== null) {
      extra[key] = String(params[key]);
    }
  });

  // Catalog dumps are large — give the TV service / curl more time.
  const heavy =
    !params.category_id &&
    ['get_live_streams', 'get_vod_streams', 'get_series'].indexOf(params.action) >= 0;
  const guide = params.action === 'get_short_epg';
  const timeoutMs = heavy ? 120000 : guide ? 15000 : 60000;

  const payload = {
    base: normalizeServerUrl(server),
    username,
    password,
    userAgent: browserUserAgent(),
    timeoutMs,
    // Long lists and the guide have their own lanes in the service, so opening something never
    // waits for them
    lane: heavy ? 'bulk' : guide ? 'guide' : 'user',
  };
  if (params.action) payload.action = String(params.action);
  if (Object.keys(extra).length) payload.extra = extra;

  const res = await lunaRequest('request', payload, timeoutMs + 15000);
  if (!res || res.returnValue === false) {
    throw withStatus(new Error(formatProviderError(res)), res && res.statusCode);
  }

  const body = await readProviderBody(res);
  if (body == null || body === '') {
    throw new Error('Empty response from proxy');
  }

  try {
    return JSON.parse(body);
  } catch (e) {
    throw new Error('Invalid JSON from server');
  }
}

/** Error text can quote the request URL. These messages are shown on screen, so hide the login. */
function redactLogin(err, username, password) {
  const message = String((err && err.message) || err || 'Request failed');
  return withStatus(new Error(maskSecrets(message, [username, password])), err && err.statusCode);
}

async function request(server, username, password, params) {
  try {
    return await sendRequest(server, username, password, params);
  } catch (err) {
    throw redactLogin(err, username, password);
  }
}

async function sendRequest(server, username, password, params = {}) {
  const base = normalizeServerUrl(server);
  const query = new URLSearchParams({
    username,
    password,
    ...params,
  });

  const upstream = `${base}/player_api.php?${query.toString()}`;

  if (isDevBrowser()) {
    const headers = { 'x-xtream-target': upstream };
    const pathAndQuery = `/player_api.php?${query.toString()}`;
    const url = `/xtream-proxy${pathAndQuery}`;
    const res = await fetch(url, { headers });
    if (!res.ok) throw withStatus(new Error(`HTTP ${res.status}`), res.status);
    return res.json();
  }

  if (isWebOS()) {
    return requestViaLuna(server, username, password, params);
  }

  const res = await fetch(upstream);
  if (!res.ok) throw withStatus(new Error(`HTTP ${res.status}`), res.status);
  return res.json();
}

/** The provider answered and refused this login. Any other failure may be temporary. */
export const AUTH_REJECTED = 'AUTH_REJECTED';

function rejectedError(message) {
  const err = new Error(message);
  err.code = AUTH_REJECTED;
  return err;
}

export async function authenticate(server, username, password) {
  let data;
  try {
    data = await request(server, username, password);
  } catch (err) {
    if (err.statusCode === 401 || err.statusCode === 403) throw rejectedError(err.message);
    throw err;
  }
  if (!data || !data.user_info) {
    throw new Error('Invalid response from server');
  }
  const { auth, status } = data.user_info;
  if (auth === false || String(auth) === '0') {
    throw rejectedError('Invalid username or password');
  }
  // These accounts can still sign in, but nothing would play
  if (/^(expired|banned|disabled)$/i.test(status || '')) {
    throw rejectedError(`This account is ${status.toLowerCase()}`);
  }
  return data;
}

function uniqueUrls(list) {
  const seen = {};
  const out = [];
  for (let i = 0; i < list.length; i++) {
    const u = list[i];
    if (!u || seen[u]) continue;
    seen[u] = true;
    out.push(u);
  }
  return out;
}

export function createXtreamClient(session) {
  const { server, username, password } = session;
  rememberSecrets(username, password);
  const base = normalizeServerUrl(server);

  const api = (params) => request(server, username, password, params);

  return {
    server: base,
    serverInfo: session.serverInfo,
    username,
    password,

    /** Status of the account, with the number of streams in use and allowed */
    getAccount: async () => (await api({})).user_info || {},

    getLiveCategories: () => api({ action: 'get_live_categories' }),
    getLiveStreams: (categoryId) =>
      api({
        action: 'get_live_streams',
        ...(categoryId != null && categoryId !== ''
          ? { category_id: String(categoryId) }
          : {}),
      }),
    getShortEpg: (streamId, limit = 4) =>
      api({ action: 'get_short_epg', stream_id: String(streamId), limit: String(limit) }),

    getVodCategories: () => api({ action: 'get_vod_categories' }),
    getVodStreams: (categoryId) =>
      api({
        action: 'get_vod_streams',
        ...(categoryId != null && categoryId !== ''
          ? { category_id: String(categoryId) }
          : {}),
      }),
    getVodInfo: (vodId) => api({ action: 'get_vod_info', vod_id: String(vodId) }),

    getSeriesCategories: () => api({ action: 'get_series_categories' }),
    getSeries: (categoryId) =>
      api({
        action: 'get_series',
        ...(categoryId != null && categoryId !== ''
          ? { category_id: String(categoryId) }
          : {}),
      }),
    getSeriesInfo: (seriesId) =>
      api({ action: 'get_series_info', series_id: String(seriesId) }),

    liveUrl(streamId, format = 'ts') {
      const fmt = format === 'm3u8' ? 'm3u8' : 'ts';
      return `${base}/live/${username}/${password}/${streamId}.${fmt}`;
    },
    liveUrlCandidates(streamId) {
      const ts = `${base}/live/${username}/${password}/${streamId}.ts`;
      const m3u8 = `${base}/live/${username}/${password}/${streamId}.m3u8`;
      const bare = `${base}/live/${username}/${password}/${streamId}`;
      return isWebOS() ? [m3u8, ts, bare] : [ts, bare];
    },
    movieUrl(streamId, ext = 'mp4') {
      const e = (ext || 'mp4').replace(/^\./, '');
      return `${base}/movie/${username}/${password}/${streamId}.${e}`;
    },
    movieUrlCandidates(streamId, ext = 'mp4') {
      const e = (ext || 'mp4').replace(/^\./, '');
      const prefix = `${base}/movie/${username}/${password}/${streamId}`;
      if (isWebOS() && !isSimulator()) {
        return uniqueUrls([`${prefix}.${e}`, `${prefix}.mp4`, `${prefix}.m3u8`]);
      }
      if (isSimulator()) {
        return uniqueUrls([`${prefix}.mp4`, `${prefix}.m3u8`, `${prefix}.${e}`]);
      }
      return uniqueUrls([`${prefix}.${e}`, `${prefix}.mp4`, `${prefix}.m3u8`]);
    },
    seriesUrl(episodeId, ext = 'mp4') {
      const e = (ext || 'mp4').replace(/^\./, '');
      return `${base}/series/${username}/${password}/${episodeId}.${e}`;
    },
    seriesUrlCandidates(episodeId, ext = 'mp4') {
      const e = (ext || 'mp4').replace(/^\./, '');
      const prefix = `${base}/series/${username}/${password}/${episodeId}`;
      if (isWebOS() && !isSimulator()) {
        return uniqueUrls([`${prefix}.${e}`, `${prefix}.mp4`, `${prefix}.m3u8`]);
      }
      if (isSimulator()) {
        return uniqueUrls([`${prefix}.m3u8`, `${prefix}.mp4`, `${prefix}.${e}`]);
      }
      return uniqueUrls([`${prefix}.${e}`, `${prefix}.mp4`, `${prefix}.m3u8`]);
    },
  };
}
