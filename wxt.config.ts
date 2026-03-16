import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'wxt';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const TRACKER_HOSTS = [
  '*://tracker.openwebtorrent.com/*',
  '*://tracker.btorrent.xyz/*',
  '*://tracker.webtorrent.dev/*',
];

const EXTENSION_PAGE_CSP = [
  "script-src 'self';",
  "object-src 'self';",
  "connect-src 'self' https: http: ws: wss: stun:;",
].join(' ');

const FIREFOX_CANDIDATES = [
  '/Applications/Firefox Developer Edition.app/Contents/MacOS/firefox',
  '/Applications/Firefox.app/Contents/MacOS/firefox',
];

const FIREFOX_BINARY = FIREFOX_CANDIDATES.find((candidate) => existsSync(candidate));

export default defineConfig({
  alias: {
    '@': resolve('.'),
  },
  dev: {
    server: {
      host: '127.0.0.1',
      origin: 'http://127.0.0.1:3000',
      port: 3000,
    },
  },
  webExt: FIREFOX_BINARY
    ? {
        binaries: {
          firefox: FIREFOX_BINARY,
        },
      }
    : undefined,
  vite: () => ({
    plugins: [react(), tailwindcss()],
  }),
  manifest: ({ browser, manifestVersion }) => {
    const apiPermissions = ['storage', 'tabs', ...(browser === 'firefox' ? [] : ['offscreen'])];

    return {
      name: 'Syncino',
      description: 'Silent peer-to-peer tab session sync across Chromium and Firefox.',
      permissions: manifestVersion === 2 ? [...apiPermissions, ...TRACKER_HOSTS] : apiPermissions,
      host_permissions: manifestVersion === 3 ? TRACKER_HOSTS : undefined,
      minimum_chrome_version: browser === 'firefox' ? undefined : '109',
      browser_specific_settings:
        browser === 'firefox'
          ? {
              gecko: {
                id: '{0ab9fcd9-8c39-4515-80eb-a24cab68ce13}',
                strict_min_version: '127.0',
              },
            }
          : undefined,
      content_security_policy: {
        extension_pages: EXTENSION_PAGE_CSP,
      },
    };
  },
});
