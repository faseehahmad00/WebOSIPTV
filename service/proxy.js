/**
 * HomeTV proxy / provider network service.
 * Plain ES5 for Node 0.12 (webOS 4) through modern Node on newer TVs.
 *
 * Luna API (NextFlix-style):
 *   request { base, username, password, action?, extra?, userAgent, timeoutMs?, lane? }
 *   readChunk { requestId, offset }
 *   release { requestId }
 *   ping / keepAlive — start loopback HTTP image proxy
 */
var Service = require('webos-service');
var http = require('http');
var https = require('https');
var url = require('url');
var querystring = require('querystring');
var fs = require('fs');
var path = require('path');
var childProcess = require('child_process');
var os = require('os');

var PORT = 18443;
var APP_ID = 'com.hometv.webosiptv';
var SERVICE_ID = 'com.hometv.webosiptv.proxy';
// Keep Luna replies tiny on webOS 4 — large inline JSON hangs the bus.
var INLINE_MAX = 16 * 1024;
var CHUNK_SIZE = 48 * 1024;
var MAX_BODY_SIZE = 32 * 1024 * 1024;
// One request of each kind at a time: a long list or the guide must not hold up what the user opens.
var LANES = ['user', 'bulk', 'guide'];
var DEFAULT_UA =
  'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/53.0.2785.34 Safari/537.36';
var CURL_BIN = '/usr/bin/curl';

var service = new Service(SERVICE_ID);
var serverStarted = false;
var httpServer = null;
var nextChunkId = 0;
var chunkStore = Object.create(null);
var upstreamQueue = { user: [], bulk: [], guide: [] };
var upstreamActive = { user: false, bulk: false, guide: false };

function sanitizeUserAgent(ua) {
  var s = String(ua || DEFAULT_UA).replace(/[\r\n]/g, '').slice(0, 256);
  return s || DEFAULT_UA;
}

function isAllowedCaller(message) {
  var sender = String(message.sender || '');
  return sender === APP_ID || sender.indexOf(APP_ID + ' ') === 0 || !sender;
}

function respond(message, payload) {
  try {
    message.respond(payload);
  } catch (ignore) {
    /* cancelled */
  }
}

function fail(message, text, extra) {
  var payload = { returnValue: false, errorText: text };
  if (extra) {
    Object.keys(extra).forEach(function (k) {
      payload[k] = extra[k];
    });
  }
  respond(message, payload);
}

function setCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept, x-xtream-target, X-Xtream-Target');
  res.setHeader('Access-Control-Max-Age', '86400');
}

function sendJson(res, status, obj) {
  setCors(res);
  var body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function isPrivateOrLocalHost(hostname) {
  var host = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '::' ||
    host === '0' ||
    host.slice(-6) === '.local' ||
    host.slice(-10) === '.localhost'
  ) {
    return true;
  }
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
    var parts = host.split('.');
    var a = parseInt(parts[0], 10);
    var b = parseInt(parts[1], 10);
    if (a === 127) return true;
    if (a === 10) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 169 && b === 254) return true;
    if (a === 0) return true;
  }
  return false;
}

function isAllowedTarget(targetUrl) {
  if (!targetUrl || typeof targetUrl !== 'string') return false;
  var parsed;
  try {
    parsed = url.parse(targetUrl);
  } catch (e) {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
  if (!parsed.hostname) return false;
  if (isPrivateOrLocalHost(parsed.hostname)) return false;
  return true;
}

function sameOrigin(a, b) {
  var cur = url.parse(a);
  var next = url.parse(b);
  return (
    cur.protocol === next.protocol &&
    cur.hostname === next.hostname &&
    String(cur.port || '') === String(next.port || '')
  );
}

function providerUrl(payload) {
  if (
    !payload ||
    typeof payload.base !== 'string' ||
    typeof payload.username !== 'string' ||
    typeof payload.password !== 'string'
  ) {
    throw new Error('Invalid provider request.');
  }
  var parsed = url.parse(payload.base);
  if (
    (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
    !parsed.hostname ||
    parsed.auth
  ) {
    throw new Error('Enter a valid HTTP or HTTPS provider URL.');
  }
  if (isPrivateOrLocalHost(parsed.hostname)) {
    throw new Error('Provider host is not allowed.');
  }
  if (parsed.search || parsed.hash) {
    throw new Error('Provider URL must not contain query parameters or a fragment.');
  }

  var query = {
    username: payload.username,
    password: payload.password,
  };
  if (payload.action) query.action = String(payload.action);
  var extra = payload.extra && typeof payload.extra === 'object' ? payload.extra : {};
  Object.keys(extra).forEach(function (key) {
    if (key === 'username' || key === 'password' || key === 'action') return;
    if (extra[key] !== undefined && extra[key] !== null) {
      query[key] = String(extra[key]);
    }
  });

  var pathname = (parsed.pathname || '').replace(/\/+$/, '');
  return url.format({
    protocol: parsed.protocol,
    hostname: parsed.hostname,
    port: parsed.port || undefined,
    pathname: pathname + '/player_api.php',
    search: '?' + querystring.stringify(query),
  });
}

function formatHttpError(result) {
  var status = (result && result.statusCode) || 0;
  var parts = ['HTTP ' + status];
  if (result && result.server) parts.push(String(result.server));
  if (result && result.via) parts.push('via=' + String(result.via));
  if (result && result.transport) parts.push('transport=' + result.transport);
  if (typeof result.redirectCount === 'number' && result.redirectCount > 0) {
    parts.push('redirects=' + result.redirectCount);
  }
  return parts.join(', ');
}

function shouldFallbackToCurl(err, result) {
  if (err) {
    var msg = err.message || String(err);
    if (/CERT|SSL|TLS|UNABLE_TO_VERIFY|SELF_SIGNED|certificate|ECONNRESET|ETIMEDOUT|ENOTFOUND|socket/i.test(msg)) {
      return true;
    }
    if (
      err.code === 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' ||
      err.code === 'CERT_HAS_EXPIRED' ||
      err.code === 'DEPTH_ZERO_SELF_SIGNED_CERT' ||
      err.code === 'ECONNRESET' ||
      err.code === 'ETIMEDOUT'
    ) {
      return true;
    }
    return false;
  }
  if (!result) return false;
  var status = result.statusCode || 0;
  return status === 511 || status === 403 || status === 451;
}

function curlAvailable() {
  try {
    return fs.existsSync(CURL_BIN);
  } catch (e) {
    return false;
  }
}

/**
 * Fetch via /usr/bin/curl (Glasshouse pattern for webOS 4 Node 0.12 HTTPS).
 * Verified TLS first; one insecure retry only on cert failure.
 */
function curlGet(targetUrl, userAgent, timeoutMs, insecure, callback) {
  if (!curlAvailable()) {
    callback(new Error('curl not available on device'));
    return;
  }

  var tmpBody = path.join(
    os.tmpdir(),
    'hometv-curl-' + Date.now() + '-' + Math.floor(Math.random() * 1e6) + '.body'
  );
  var args = [
    '-sS',
    '-L',
    '--max-redirs',
    '5',
    '--max-time',
    String(Math.max(5, Math.floor(timeoutMs / 1000))),
    '-A',
    userAgent,
    '-H',
    'Accept: */*',
    '-D',
    '-',
    '-o',
    tmpBody,
  ];
  if (insecure) {
    args.push('-k');
  }
  args.push(targetUrl);

  var child;
  try {
    child = childProcess.spawn(CURL_BIN, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (e) {
    callback(e instanceof Error ? e : new Error(String(e)));
    return;
  }

  var headerChunks = [];
  var errChunks = [];
  var finished = false;
  var killTimer = setTimeout(function () {
    try {
      child.kill('SIGKILL');
    } catch (e) {
      /* ignore */
    }
  }, timeoutMs + 2000);

  child.stdout.on('data', function (buf) {
    headerChunks.push(buf);
  });
  child.stderr.on('data', function (buf) {
    errChunks.push(buf);
  });

  function cleanup() {
    try {
      fs.unlinkSync(tmpBody);
    } catch (e) {
      /* ignore */
    }
  }

  function done(err, result) {
    if (finished) return;
    finished = true;
    clearTimeout(killTimer);
    if (err) cleanup();
    callback(err, result);
  }

  child.on('error', function (err) {
    done(err);
  });

  child.on('close', function (code) {
    var stderr = Buffer.concat(errChunks).toString('utf8');
    var headerText = Buffer.concat(headerChunks).toString('utf8');

    if (code !== 0 && !headerText) {
      var certFail = /SSL|TLS|certificate|CERT/i.test(stderr);
      if (!insecure && certFail) {
        cleanup();
        curlGet(targetUrl, userAgent, timeoutMs, true, callback);
        return;
      }
      done(new Error(stderr.trim() || 'curl exited ' + code));
      return;
    }

    // curl -D - writes all redirect headers; take the last response block
    var blocks = headerText.split(/\r?\n\r?\n/);
    var lastHeaders = '';
    for (var i = blocks.length - 1; i >= 0; i--) {
      if (/^HTTP\/\d/i.test(blocks[i].trim())) {
        lastHeaders = blocks[i].trim();
        break;
      }
    }
    if (!lastHeaders && blocks.length) lastHeaders = blocks[0].trim();

    var status = 0;
    var contentType = '';
    var server = '';
    var via = '';
    var lines = lastHeaders.split(/\r?\n/);
    if (lines.length) {
      var sm = lines[0].match(/HTTP\/\d(?:\.\d)?\s+(\d+)/i);
      if (sm) status = parseInt(sm[1], 10);
    }
    for (var h = 1; h < lines.length; h++) {
      var line = lines[h];
      var idx = line.indexOf(':');
      if (idx < 0) continue;
      var name = line.slice(0, idx).toLowerCase();
      var val = line.slice(idx + 1).replace(/^\s+/, '');
      if (name === 'content-type') contentType = val;
      else if (name === 'server') server = val;
      else if (name === 'via') via = val;
    }

    var body = '';
    try {
      body = fs.readFileSync(tmpBody, 'utf8');
    } catch (e) {
      done(new Error('Could not read curl body'));
      return;
    }
    cleanup();

    if (Buffer.byteLength(body, 'utf8') > MAX_BODY_SIZE) {
      done(new Error('Provider response is too large.'));
      return;
    }

    var parsed = url.parse(targetUrl);
    done(null, {
      statusCode: status,
      contentType: contentType,
      server: server,
      via: via,
      redirectCount: 0,
      body: body,
      responseOrigin: parsed.protocol + '//' + parsed.host,
      transport: 'curl',
    });
  });
}

function nodeGetOnce(targetUrl, userAgent, timeoutMs, allowInsecure, redirectCount, callback) {
  if (!isAllowedTarget(targetUrl)) {
    callback(new Error('Invalid or missing target URL'));
    return;
  }
  if (redirectCount > 5) {
    callback(new Error('Too many provider redirects.'));
    return;
  }

  var parsed = url.parse(targetUrl);
  var isHttps = parsed.protocol === 'https:';
  var lib = isHttps ? https : http;
  var completed = false;

  function finish(err, result) {
    if (completed) return;
    completed = true;
    callback(err, result);
  }

  var options = {
    protocol: parsed.protocol,
    hostname: parsed.hostname,
    port: parsed.port || (isHttps ? 443 : 80),
    path: (parsed.pathname || '/') + (parsed.search || ''),
    method: 'GET',
    headers: {
      Accept: '*/*',
      'User-Agent': userAgent,
    },
  };
  if (isHttps) {
    options.rejectUnauthorized = !allowInsecure;
  }

  var req = lib.request(options, function (response) {
    var status = Number(response.statusCode) || 0;
    var location = response.headers.location;

    if (status >= 300 && status < 400 && location) {
      var nextTarget = url.resolve(targetUrl, location);
      response.resume();
      if (!sameOrigin(targetUrl, nextTarget)) {
        finish(new Error('Provider redirected to a different server; credentials were not forwarded.'));
        return;
      }
      nodeGetOnce(nextTarget, userAgent, timeoutMs, allowInsecure, redirectCount + 1, callback);
      return;
    }

    var chunks = [];
    var total = 0;
    response.setEncoding('utf8');
    response.on('data', function (chunk) {
      total += Buffer.byteLength(chunk, 'utf8');
      if (total > MAX_BODY_SIZE) {
        req.abort();
        finish(new Error('Provider response is too large.'));
        return;
      }
      chunks.push(chunk);
    });
    response.on('end', function () {
      finish(null, {
        statusCode: status,
        contentType: String(response.headers['content-type'] || ''),
        server: String(response.headers.server || ''),
        via: String(response.headers.via || ''),
        redirectCount: redirectCount,
        body: chunks.join(''),
        responseOrigin: parsed.protocol + '//' + parsed.host,
        transport: 'node',
      });
    });
    response.on('error', function (err) {
      finish(err || new Error('Provider response failed.'));
    });
  });

  req.setTimeout(timeoutMs, function () {
    req.abort();
    finish(new Error('Upstream timeout'));
  });
  req.on('error', function (err) {
    var msg = err && err.message ? err.message : String(err);
    var certFail =
      isHttps &&
      !allowInsecure &&
      (/CERT|SSL|TLS|UNABLE_TO_VERIFY|SELF_SIGNED|certificate/i.test(msg) ||
        err.code === 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' ||
        err.code === 'CERT_HAS_EXPIRED' ||
        err.code === 'DEPTH_ZERO_SELF_SIGNED_CERT');
    if (certFail) {
      nodeGetOnce(targetUrl, userAgent, timeoutMs, true, redirectCount, callback);
      return;
    }
    finish(err || new Error('Could not reach the provider.'));
  });
  req.end();
}

/**
 * Transport ladder: Node http(s) first, then curl on 511/403/451 or TLS/network failure.
 */
function upstreamGetNow(targetUrl, userAgent, timeoutMs, callback) {
  nodeGetOnce(targetUrl, userAgent, timeoutMs, false, 0, function (err, result) {
    if (!shouldFallbackToCurl(err, result)) {
      callback(err, result);
      return;
    }
    if (!curlAvailable()) {
      callback(err, result);
      return;
    }
    curlGet(targetUrl, userAgent, timeoutMs, false, function (curlErr, curlResult) {
      if (curlErr) {
        if (!result) callback(curlErr);
        else callback(null, result);
        return;
      }
      callback(null, curlResult);
    });
  });
}

function pumpUpstreamQueue(lane) {
  if (upstreamActive[lane] || !upstreamQueue[lane].length) return;
  var job = upstreamQueue[lane].shift();
  upstreamActive[lane] = true;
  upstreamGetNow(job.targetUrl, job.userAgent, job.timeoutMs, function (err, result) {
    upstreamActive[lane] = false;
    try {
      job.callback(err, result);
    } finally {
      pumpUpstreamQueue(lane);
    }
  });
}

function upstreamGet(targetUrl, userAgent, timeoutMs, wantedLane, callback) {
  var lane = LANES.indexOf(wantedLane) >= 0 ? wantedLane : 'user';
  upstreamQueue[lane].push({
    targetUrl: targetUrl,
    userAgent: userAgent,
    timeoutMs: timeoutMs,
    callback: callback,
  });
  pumpUpstreamQueue(lane);
}

function storeBody(result) {
  var id =
    String(Date.now()) +
    '-' +
    String(++nextChunkId) +
    '-' +
    String(Math.floor(Math.random() * 1000000));
  chunkStore[id] = result;
  setTimeout(function () {
    delete chunkStore[id];
  }, 180000);
  return id;
}

function sendBody(message, result) {
  var byteLen = Buffer.byteLength(result.body, 'utf8');
  if (byteLen <= INLINE_MAX) {
    respond(message, {
      returnValue: true,
      statusCode: result.statusCode,
      contentType: result.contentType,
      server: result.server,
      via: result.via,
      redirectCount: result.redirectCount,
      responseOrigin: result.responseOrigin,
      transport: result.transport,
      body: result.body,
    });
    return;
  }

  var id = storeBody(result);
  var payload = {
    returnValue: true,
    statusCode: result.statusCode,
    contentType: result.contentType,
    server: result.server,
    via: result.via,
    redirectCount: result.redirectCount,
    responseOrigin: result.responseOrigin,
    transport: result.transport,
    chunked: true,
    requestId: id,
    bodyLength: result.body.length,
    chunkSize: CHUNK_SIZE,
  };

  // Prefer loopback HTTP for large catalogs (avoids hundreds of Luna round-trips).
  if (serverStarted) {
    payload.bodyUrl = 'http://127.0.0.1:' + PORT + '/body/' + encodeURIComponent(id);
  }

  respond(message, payload);
}

/* ---------- Loopback HTTP image proxy (kept for posters) ---------- */

function pipeResponse(upstream, res) {
  setCors(res);
  var headers = {};
  Object.keys(upstream.headers || {}).forEach(function (key) {
    var lower = key.toLowerCase();
    if (lower === 'access-control-allow-origin') return;
    if (lower === 'content-encoding') return;
    if (lower === 'transfer-encoding') return;
    headers[key] = upstream.headers[key];
  });
  headers['Access-Control-Allow-Origin'] = '*';
  res.writeHead(upstream.statusCode || 502, headers);
  upstream.pipe(res);
}

function forwardTarget(targetUrl, res, userAgent, allowInsecure) {
  var parsed = url.parse(targetUrl);
  var isHttps = parsed.protocol === 'https:';
  var lib = isHttps ? https : http;
  var options = {
    protocol: parsed.protocol,
    hostname: parsed.hostname,
    port: parsed.port || (isHttps ? 443 : 80),
    path: parsed.path || '/',
    method: 'GET',
    headers: {
      'User-Agent': userAgent || DEFAULT_UA,
      Accept: '*/*',
    },
  };
  if (isHttps) {
    options.rejectUnauthorized = !allowInsecure;
  }

  var req = lib.request(options, function (upstream) {
    var status = Number(upstream.statusCode) || 0;
    var location = upstream.headers.location;
    if (status >= 300 && status < 400 && location) {
      var nextTarget = url.resolve(targetUrl, location);
      upstream.resume();
      if (!sameOrigin(targetUrl, nextTarget)) {
        sendJson(res, 502, { error: 'Cross-origin redirect blocked' });
        return;
      }
      forwardTarget(nextTarget, res, userAgent, allowInsecure);
      return;
    }
    pipeResponse(upstream, res);
  });
  req.on('error', function (err) {
    var msg = err && err.message ? err.message : String(err);
    var certFail =
      isHttps &&
      !allowInsecure &&
      (/CERT|SSL|TLS|UNABLE_TO_VERIFY|SELF_SIGNED|certificate/i.test(msg) ||
        err.code === 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' ||
        err.code === 'CERT_HAS_EXPIRED' ||
        err.code === 'DEPTH_ZERO_SELF_SIGNED_CERT');
    if (certFail) {
      forwardTarget(targetUrl, res, userAgent, true);
      return;
    }
    if (!res.headersSent) {
      sendJson(res, 502, { error: 'Proxy upstream failed', detail: msg });
    } else {
      try {
        res.end();
      } catch (e) {
        /* ignore */
      }
    }
  });
  req.setTimeout(25000, function () {
    req.abort();
    if (!res.headersSent) sendJson(res, 502, { error: 'Upstream timeout' });
  });
  req.end();
}

function handleRequest(req, res) {
  if (req.method === 'OPTIONS') {
    setCors(res);
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }

  var parsed = url.parse(req.url, true);
  var pathname = parsed.pathname || '/';
  var target =
    (req.headers && (req.headers['x-xtream-target'] || req.headers['X-Xtream-Target'])) ||
    (parsed.query && parsed.query.target) ||
    '';

  if (pathname === '/health' || pathname === '/ping') {
    sendJson(res, 200, { ok: true, service: SERVICE_ID });
    return;
  }

  // Large catalog bodies handed off from Luna `request`
  if (pathname.indexOf('/body/') === 0) {
    var bodyId = decodeURIComponent(pathname.slice('/body/'.length));
    var stored = chunkStore[bodyId];
    if (!stored || typeof stored.body !== 'string') {
      sendJson(res, 404, { error: 'Body expired or missing' });
      return;
    }
    setCors(res);
    res.writeHead(200, {
      'Content-Type': stored.contentType || 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(stored.body, 'utf8'),
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-store',
    });
    res.end(stored.body);
    return;
  }

  if (pathname === '/proxy') {
    target = (parsed.query && parsed.query.url) || target;
  }

  if (!isAllowedTarget(target)) {
    sendJson(res, 400, { error: 'Invalid or missing target URL' });
    return;
  }

  forwardTarget(target, res, DEFAULT_UA, false);
}

function startServer(callback) {
  if (serverStarted && httpServer) {
    callback(null, { already: true, port: PORT });
    return;
  }
  httpServer = http.createServer(handleRequest);
  httpServer.on('error', function (err) {
    callback(err);
  });
  httpServer.listen(PORT, '127.0.0.1', function () {
    serverStarted = true;
    callback(null, { already: false, port: PORT });
  });
}

/* ---------- Luna methods ---------- */

service.register('ping', function (message) {
  startServer(function (err, info) {
    if (err) {
      respond(message, {
        returnValue: true,
        port: PORT,
        http: false,
        curl: curlAvailable(),
        errorText: err.message || String(err),
      });
      return;
    }
    respond(message, {
      returnValue: true,
      port: info.port,
      already: !!info.already,
      http: true,
      curl: curlAvailable(),
    });
  });
});

service.register('keepAlive', function (message) {
  startServer(function (err, info) {
    respond(message, {
      returnValue: true,
      port: (info && info.port) || PORT,
      http: !err,
      curl: curlAvailable(),
      errorText: err ? err.message || String(err) : undefined,
    });
  });
});

service.register('request', function (message) {
  if (!isAllowedCaller(message)) return fail(message, 'Request is not permitted.');
  var payload = message.payload || {};
  var target;
  var timeoutMs = Math.max(1000, Math.min(Number(payload.timeoutMs) || 60000, 180000));
  var userAgent = sanitizeUserAgent(payload.userAgent);

  try {
    target = providerUrl(payload);
  } catch (error) {
    return fail(message, error.message || 'Invalid provider request.');
  }

  upstreamGet(target, userAgent, timeoutMs, payload.lane, function (error, result) {
    if (error) {
      return fail(message, error.message || 'Provider request failed.');
    }
    if (!result || result.statusCode < 200 || result.statusCode >= 300) {
      return fail(message, formatHttpError(result), {
        status: result && result.statusCode,
        statusCode: result && result.statusCode,
        server: result && result.server,
        via: result && result.via,
        transport: result && result.transport,
        redirectCount: result && result.redirectCount,
      });
    }
    sendBody(message, result);
  });
});

service.register('readChunk', function (message) {
  if (!isAllowedCaller(message)) return fail(message, 'Request is not permitted.');
  var payload = message.payload || {};
  var stored = chunkStore[String(payload.requestId || '')];
  var offset = Number(payload.offset);
  if (
    !stored ||
    !isFinite(offset) ||
    offset < 0 ||
    Math.floor(offset) !== offset ||
    offset >= stored.body.length
  ) {
    return fail(message, 'Provider response chunk is unavailable.');
  }
  respond(message, {
    returnValue: true,
    chunk: stored.body.slice(offset, offset + CHUNK_SIZE),
  });
});

service.register('release', function (message) {
  if (!isAllowedCaller(message)) return fail(message, 'Request is not permitted.');
  delete chunkStore[String((message.payload || {}).requestId || '')];
  respond(message, { returnValue: true });
});

service.register('fetchJson', function (message) {
  var target = message.payload && message.payload.url;
  if (!target) {
    fail(message, 'Missing url');
    return;
  }
  var userAgent = sanitizeUserAgent(message.payload.userAgent);
  var timeoutMs = Math.max(1000, Math.min(Number(message.payload.timeoutMs) || 60000, 180000));
  upstreamGet(target, userAgent, timeoutMs, 'user', function (err, result) {
    if (err) {
      fail(message, err.message || String(err));
      return;
    }
    if (!result || result.statusCode < 200 || result.statusCode >= 300) {
      fail(message, formatHttpError(result), {
        status: result && result.statusCode,
        transport: result && result.transport,
        server: result && result.server,
      });
      return;
    }
    try {
      var data = JSON.parse(result.body);
      respond(message, {
        returnValue: true,
        data: data,
        status: result.statusCode,
        transport: result.transport,
      });
    } catch (e) {
      fail(message, 'Invalid JSON from server');
    }
  });
});

console.log('HomeTV proxy service loaded');
