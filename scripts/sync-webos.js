#!/usr/bin/env node
/**
 * Sync Vite dist into a packable webOS app:
 *   index.html, js/main.js, js/compat.js, css/style.css,
 *   appinfo.json, icons, webOSTV.js
 */
import { cpSync, mkdirSync, writeFileSync, existsSync, copyFileSync, rmSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const jsDir = join(dist, 'js');
const cssDir = join(dist, 'css');

if (!existsSync(join(dist, 'assets', 'app.js'))) {
  console.error('dist/assets/app.js missing — run vite build first');
  process.exit(1);
}

mkdirSync(jsDir, { recursive: true });
mkdirSync(cssDir, { recursive: true });

cpSync(join(dist, 'assets', 'app.js'), join(jsDir, 'main.js'));
if (existsSync(join(dist, 'assets', 'app.css'))) {
  cpSync(join(dist, 'assets', 'app.css'), join(cssDir, 'style.css'));
} else {
  writeFileSync(join(cssDir, 'style.css'), '/* empty */\n');
}

copyFileSync(join(root, 'js', 'compat.js'), join(jsDir, 'compat.js'));
copyFileSync(join(root, 'webOSTV.js'), join(dist, 'webOSTV.js'));
copyFileSync(join(root, 'appinfo.json'), join(dist, 'appinfo.json'));
copyFileSync(join(root, 'icon.png'), join(dist, 'icon.png'));
copyFileSync(join(root, 'largeIcon.png'), join(dist, 'largeIcon.png'));

const buildStamp = String(Date.now());
const html = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
    <meta name="description" content="HomeTV - Xtream Codes player for webOS" />
    <title>HomeTV</title>
    <script>
      // Show the saved theme before the first paint; src/theme/themes.js validates it
      try {
        var t = localStorage.getItem('hometv_theme');
        if (t) document.documentElement.setAttribute('data-theme', t);
      } catch (e) {}
    </script>
    <link rel="stylesheet" href="css/style.css" />
  </head>
  <body>
    <div id="root"></div>
    <script>
      (function () {
        var ua = navigator.userAgent || '';
        var m = ua.match(/Chrome\\/(\\d+)/);
        var major = m ? parseInt(m[1], 10) : 0;
        if (major > 0 && major < 53) {
          document.getElementById('root').innerHTML =
            '<div class="too-old">' +
            'This TV is too old for HomeTV (needs webOS 4 / Chrome 53+).' +
            '</div>';
          window.__HOMETV_TOO_OLD__ = true;
        }
      })();
    </script>
    <script src="js/compat.js"></script>
    <script src="webOSTV.js"></script>
    <script>
      if (!window.__HOMETV_TOO_OLD__) {
        var s = document.createElement('script');
        s.src = 'js/main.js?v=${buildStamp}';
        document.body.appendChild(s);
      }
    </script>
  </body>
</html>
`;

writeFileSync(join(dist, 'index.html'), html);

// Keep project-root classic paths for reference
mkdirSync(join(root, 'js'), { recursive: true });
mkdirSync(join(root, 'css'), { recursive: true });
cpSync(join(jsDir, 'main.js'), join(root, 'js', 'main.js'));
cpSync(join(cssDir, 'style.css'), join(root, 'css', 'style.css'));
writeFileSync(join(root, 'index.html'), html);

// Drop Vite intermediate assets so ares-package only ships classic paths
try {
  rmSync(join(dist, 'assets'), { recursive: true, force: true });
} catch (_) {
  /* ignore */
}

console.log('Synced build → dist/ (webOS package root) + js/main.js, css/style.css');
