# HomeTV for LG webOS

An IPTV player for LG webOS TVs. Sign in with your own **Xtream Codes** account to watch live channels, movies and series with the TV remote.

> HomeTV is only a player. It does not include, sell or link to any channels, playlists or subscriptions. You need your own account with a provider, and you are responsible for having the right to watch its content.

## Features

- Live TV, movies and series, browsed by category
- Continue Watching, with resume for movies and episodes
- Search across live channels, movies and series
- Favorites
- 10 color themes, including a light one and a high-contrast one
- Works with the Magic Remote pointer and with arrow keys
- Playback test screen and a diagnostics overlay for troubleshooting

## Requirements

- An LG TV with webOS TV 4.0 or later (Chromium 53+). Playback has been confirmed on webOS 4.4.
- Node.js 18 or later on your computer
- An LG Developer account, to install the app through Developer Mode
- Your provider's Xtream Codes server URL, username and password. Servers on `localhost` or a private network address are blocked.

## Install on your TV

### 1. Get the code

```bash
git clone <this repository's URL>
cd <the cloned folder>
npm ci
```

### 2. Turn on Developer Mode

1. Install **Developer Mode** from the LG Content Store and sign in with your LG Developer account.
2. Turn **Dev Mode** on. The TV restarts.
3. Open Developer Mode again and turn on **Key Server**. Note the TV's IP address and the passphrase.

### 3. Connect your computer to the TV

Both must be on the same network. Replace `TV_IP` with your TV's address.

```bash
npx ares-setup-device --add webostv -i "host=TV_IP" -i "port=9922" -i "username=prisoner"
npx ares-novacom --device webostv --getkey
npx ares-device --system-info --device webostv
```

Enter the passphrase exactly as the TV shows it. The last command should print your TV's model.

### 4. Build, install and launch

```bash
npm run tv
```

If you gave the TV a different device name, use `./scripts/tv-run.sh YOUR_DEVICE_NAME`.

### 5. Sign in

Enter any playlist name, then your server URL (for example `http://example.com:8080`), username and password. Your login stays saved when the TV is switched off, or when your provider can't be reached or refuses it. Only **Logout** removes it.

## Settings

- **Edit login:** change the playlist name, server URL, username or password without signing out. The new login is checked before it replaces the old one. Favorites and Continue Watching are kept.
- **Theme:** press OK on a theme to preview it, then choose **Apply** to use it in the whole app. Back or Cancel keeps your current theme.
- **Open playback test:** try sample videos and see playback events.
- **Logout & clear account data:** removes the login, favorites and Continue Watching from the TV. Your theme is kept.

## Remote control

| Button | While browsing | In the player |
| --- | --- | --- |
| Arrows / OK | Move and select | Move and select controls |
| Back | Previous page, or exit from Home | Close the player |
| Red / Green / Blue | Live TV / Movies / Search | Not used |
| Yellow | Series | Show or hide diagnostics |
| Rewind / Fast forward | Not used | Skip 30 seconds |
| Channel up / down | Not used | Change channel |

## Privacy

Your server URL, username and password are stored unencrypted in the app's local storage on the TV. They are sent only to the provider you enter, and Xtream Codes includes them in its request and stream URLs, so prefer an `https://` server if your provider has one. The diagnostics overlay and Playback Test hide your provider's address and login in stream URLs, but the Settings screen shows your server URL and username, so check screenshots before sharing them.

## Development

| Command | What it does |
| --- | --- |
| `npm run dev` | Runs the interface in a browser on port 5174. Sign-in and catalog requests may not work there. |
| `npm run build` | Builds the installable app into `dist/` |
| `npm run tv` | Builds, installs and launches on the TV |

To use the webOS TV Simulator (6.0+), build the app, open `dist/` as an app, then add `service/` as a service and start `com.hometv.webosiptv.proxy`. The Simulator plays video differently from a real TV, so check playback on hardware.

| Path | Contents |
| --- | --- |
| `src/` | The React app |
| `src/player/` | Video playback and diagnostics |
| `src/styles/themes.css` | Every color in the app, for all themes |
| `src/theme/themes.js` | The list of themes |
| `src/api/xtream.js` | Xtream Codes requests and stream URLs |
| `service/proxy.js` | On-TV service that fetches catalog data and images |
| `scripts/` | Build and install scripts |
| `docs/PLAYBACK.md` | Detailed notes on playback on real TVs |

## Troubleshooting

- **"Proxy service not running" in the Simulator:** start the service as described above.
- **A video won't play:** open Settings, then Playback Test, and try the Xtream sample. In the player, press Yellow to see playback events.
- **The app disappeared from the TV:** check that Developer Mode is still active, then install again.

Built with React and Vite. This project is not affiliated with LG or Xtream Codes.
