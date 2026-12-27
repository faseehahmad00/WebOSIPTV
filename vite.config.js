import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * webOS packaged apps block type=module / crossorigin scripts
 * (file://app-id origin vs file:///media/developer path). Build a
 * single classic IIFE with stable filenames for chrome53+.
 */
function webosHtmlPlugin() {
  return {
    name: 'webos-html',
    transformIndexHtml(html) {
      return html
        .replace(/\s+crossorigin co?/g, '')
        .replace(/\s+crossorigin/g, '')
        .replace(/type="module"\s*/g, '')
        .replace(/<link rel="modulepreload"[^>]*>/g, '');
    },
  };
}

export default defineConfig({
  plugins: [react(), webosHtmlPlugin()],
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    assetsDir: 'assets',
    target: 'chrome53',
    cssCodeSplit: false,
    modulePreload: false,
    sourcemap: false,
    rollupOptions: {
      output: {
        format: 'iife',
        inlineDynamicImports: true,
        entryFileNames: 'assets/app.js',
        chunkFileNames: 'assets/app.js',
        assetFileNames: (info) => {
          if (info.name && info.name.endsWith('.css')) return 'assets/app.css';
          return 'assets/[name][extname]';
        },
      },
    },
  },
  server: {
    port: 5174,
    proxy: {
      '/xtream-proxy': {
        target: 'http://localhost',
        changeOrigin: true,
        configure: (proxy) => {
          proxy.on('proxyReq', (proxyReq, req) => {
            const targetUrl = req.headers['x-xtream-target'];
            if (targetUrl) {
              try {
                const u = new URL(targetUrl);
                proxyReq.setHeader('host', u.host);
              } catch (_) {
                /* ignore */
              }
            }
          });
        },
        router: (req) => {
          const target = req.headers['x-xtream-target'];
          if (!target) return 'http://localhost';
          try {
            return new URL(target).origin;
          } catch {
            return 'http://localhost';
          }
        },
        rewrite: (path) => path.replace(/^\/xtream-proxy/, ''),
      },
    },
  },
});
