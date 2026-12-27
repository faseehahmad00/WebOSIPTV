# Playback on webOS hardware

This is the part that matters. The working TV is an **LG 43UK6400PVC, webOS 4.4 (Chromium 53)**, firmware `5.50.70`. That firmware string is **not** webOS 5.

Proven on that set: **Live TV, movies, and series all play when the native `<video>` element is given the Xtream URL directly.** Extra playback layers (CDN preflight, loopback media proxy, ffmpeg remux) made movies/series buffer forever.

## Two different stacks

| Layer | Real TV | Simulator / desktop |
| --- | --- | --- |
| Detection | `isWebOS() && !isSimulator()` in `src/platform.js` | Simulator is `PalmSystem`/`webOS` on Mac/Win/Electron |
| Player | Native HTML5 `<source>` + LG `mediaOption` (`src/player/html5.js` `openNativeTv`) | `hls.js` for `.m3u8`, plain `video.src` for MP4 |
| API/catalog | Luna JS service + curl (`service/proxy.js`) | Vite `/xtream-proxy` or Simulator service |

Catalog, login, and posters go through the JS service. **Media does not.** The TV media pipeline fetches the stream URL itself.

## How a title is opened

`src/components/Player.jsx` uses one path for Live, movies, and series:

1. Build `urlList` from Xtream candidates.
2. `controller.open(url, { live, startAt, hls: url ends with .m3u8 })`.
3. On device, `openNativeTv()` appends a `<source src="…">` and `video.load()`.
4. If that URL times out, try the next candidate. Live stays on this path; VOD now does too.

Playback Test (`Settings` → Playback Test) is the isolated version of the same `open()`. On the UK6400:

- Public sample **MP4** and **TS** failed.
- Public sample **HLS** played.
- **Xtream VOD** (first movie candidate, opened natively) played.

Do not treat generic internet MP4/TS samples as proof of Xtream VOD behaviour.

## Live TV

URL order on device (`liveUrlCandidates`):

1. `/live/{user}/{pass}/{id}.m3u8`
2. `.ts`
3. bare (no extension)

Native open for HLS:

```text
type = application/vnd.apple.mpegurl;mediaOption=<JSON>
```

`mediaOption` uses HLS transport + `adaptiveStreaming` (same pattern LG documents for HLS). Live never pre-resolves redirects, never remuxes, never points `<video>` at `127.0.0.1`.

## Movies and series

URL order on device (`movieUrlCandidates` / `seriesUrlCandidates`):

1. Xtream `container_extension` (often `mp4`, sometimes `mkv`)
2. `.mp4`
3. `.m3u8`

Open is identical to Live: give the **provider URL** to `openNativeTv`.

- If the candidate ends in `.m3u8` (or `hls: true`), use the Live HLS `mediaOption`.
- Otherwise use `type="video/mp4"` (optional `playTime.start` only when resuming). Do **not** attach `adaptiveStreaming` to progressive files.

Xtream `/movie/` and `/series/` URLs often 302 to a CDN. The native player follows that. Do not HEAD/curl-resolve first and then open the Location — that was a failure mode.

## What not to do (failed on this TV)

These were tried and caused endless `waiting` / open timeout (“Buffering…” then retry 1/3). The spinner is not the bug; `open()` never reached `playing`.

- Loopback stream proxy (`/stream`, `/hls`, `/v/http|https/host/path`) for VOD. Cross-host 302s and query-style URLs confuse LG’s HLS/MP4 detector; the media stack is not the same as curl.
- `resolveMedia` HEAD hops before open. Live does not do this; VOD should not either.
- ffmpeg remux to `http://127.0.0.1:18443/vod/*.mp4`. DNS inside the service jail failed; curl|ffmpeg started but the local fMP4 still did not play reliably.
- Forcing every VOD URL through HLS `mediaOption` because the path ends in `.m3u8` when the body is actually a file/container wrapper.
- Using Simulator/`hls.js` success as evidence that hardware native playback works.

Keep the JS service for **API JSON and images only**.

## Diagnostics

In the player, **Yellow** toggles an overlay (`localStorage` key `hometv.debugPlayback=1`). Events: `loadstart`, `loadedmetadata`, `loadeddata`, `canplay`, `canplaythrough`, `play`, `playing`, `waiting`, `stalled`, `suspend`, `progress`, `pause`, `ended`, `abort`, `error`. Usernames/passwords in URLs are redacted.

Settings → **Playback Test** opens public MP4 / TS / HLS plus one Xtream VOD URL with no catalog retry/remux. Use it to isolate player vs app logic. On hardware, trust the Xtream VOD button more than the public MP4/TS buttons.

## Key files

| File | Role |
| --- | --- |
| `src/platform.js` | TV vs Simulator |
| `src/api/xtream.js` | Catalog via Luna; Live/VOD URL candidates |
| `src/player/html5.js` | Native `mediaOption` open vs `hls.js` |
| `src/components/Player.jsx` | One `tryOpen` loop for Live and VOD |
| `src/screens/PlaybackTest.jsx` | Isolated native open |
| `service/proxy.js` | Catalog/image proxy only — not media |
