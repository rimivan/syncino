# Syncino

Peer-to-peer browser extension for Chromium and Firefox that syncs the current tab session snapshot across linked browsers.

## Stack

- WXT
- React
- Tailwind CSS
- shadcn-style UI components
- Trystero over WebRTC torrent relays

## Commands

```bash
npm install
npm run dev
npm run dev:firefox
npm run build
npm run build:firefox
```

## Load the extension

- Chromium: load the unpacked extension from `.output/chrome-mv3/`
- Firefox: load the temporary add-on from `.output/firefox-mv2/manifest.json`

## User flow

1. On the source browser, open the desired tabs and click `Sync Session`.
2. Click `Generate / Reveal` to create or show the reusable sync key.
3. On another browser, paste that key into `Add Sync Key` while the source browser is online.
4. The receiving browser requests the latest snapshot and applies it in background.
5. A later `Sync Session` on any linked browser becomes the newest session and propagates to online peers.

## Important v1 limits

- Sync is snapshot-based, not continuous tab observation.
- Only `http` and `https` tab URLs are synchronized.
- Private/incognito tabs, browser internal pages, and extension pages are excluded.
- Browsers must be online at the same time when importing a new sync key.
- WebRTC discovery uses public relay/tracker infrastructure, but tab URLs are exchanged peer to peer.
