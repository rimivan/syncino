export const STORAGE_KEY = 'syncino.cluster-state';

export const APP_ID = 'syncino.session.cluster';

export const PUBLIC_TRACKERS = [
  'wss://tracker.openwebtorrent.com',
  'wss://tracker.btorrent.xyz',
  'wss://tracker.webtorrent.dev',
];

export const RTC_CONFIGURATION: RTCConfiguration = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
};

export const PEER_PAGE_PATH = 'peer.html';

export const MESSAGE_SCOPE = 'syncino';

export const PEER_ACTION_ID = 'syncino-msg';

export const STATE_VERSION = 1;

export const POPUP_POLL_INTERVAL_MS = 3_000;
