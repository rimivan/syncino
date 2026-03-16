import { browser } from 'wxt/browser';
import { MESSAGE_SCOPE, PEER_PAGE_PATH } from '@/lib/constants';
import { createPeerRuntimeHost } from '@/lib/peer-runtime-host';
import { sendRuntimeMessageWithRetry } from '@/lib/runtime-messaging';
import type {
  BackgroundMessage,
  ClusterState,
  PeerHostMessage,
  PeerStatusPayload,
  SessionSnapshot,
} from '@/lib/types';

interface PeerBridgeCallbacks {
  onStatus(payload: PeerStatusPayload): Promise<void>;
  onRemoteSnapshot(snapshot: SessionSnapshot, peerId: string): Promise<void>;
}

export interface PeerBridge {
  ensureReady(): Promise<void>;
  setClusterState(cluster: ClusterState): Promise<void>;
  publishSnapshot(snapshot: SessionSnapshot): Promise<void>;
  disconnect(): Promise<void>;
}

function isBackgroundMessage(message: unknown): message is BackgroundMessage {
  return (
    typeof message === 'object' &&
    message !== null &&
    'scope' in message &&
    'target' in message &&
    (message as BackgroundMessage).scope === MESSAGE_SCOPE &&
    (message as BackgroundMessage).target === 'background'
  );
}

async function sendPeerHostMessage(message: PeerHostMessage) {
  await sendRuntimeMessageWithRetry(message);
}

export function createFirefoxPeerBridge(callbacks: PeerBridgeCallbacks): PeerBridge {
  const host = createPeerRuntimeHost({
    onStatus: callbacks.onStatus,
    onRemoteSnapshot: callbacks.onRemoteSnapshot,
  });

  return {
    ensureReady: async () => undefined,
    setClusterState: async (cluster) => {
      await host.setClusterState(cluster);
    },
    publishSnapshot: async (snapshot) => {
      await host.publishSnapshot(snapshot);
    },
    disconnect: async () => {
      await host.disconnect();
    },
  };
}

export function createChromePeerBridge(): PeerBridge {
  let pendingOffscreenCreation: Promise<void> | null = null;

  async function ensureOffscreenDocument() {
    const chromeApi = (globalThis as typeof globalThis & { chrome?: any }).chrome;

    if (!chromeApi?.offscreen) {
      return;
    }

    const offscreenUrl = chromeApi.runtime.getURL(PEER_PAGE_PATH);

    if (typeof chromeApi.runtime.getContexts === 'function') {
      const contexts = await chromeApi.runtime.getContexts({
        contextTypes: ['OFFSCREEN_DOCUMENT'],
        documentUrls: [offscreenUrl],
      });

      if (contexts.length > 0) {
        return;
      }
    } else {
      const globalWithClients = globalThis as typeof globalThis & {
        clients?: {
          matchAll?: () => Promise<Array<{ url: string }>>;
        };
      };

      if (typeof globalWithClients.clients?.matchAll === 'function') {
        const controlledClients = await globalWithClients.clients.matchAll();
        const alreadyOpen = controlledClients.some((client) => client.url === offscreenUrl);

        if (alreadyOpen) {
          return;
        }
      }
    }

    if (!pendingOffscreenCreation) {
      pendingOffscreenCreation = chromeApi.offscreen
        .createDocument({
          url: PEER_PAGE_PATH,
          reasons: ['WEB_RTC'],
          justification: 'Maintain a hidden WebRTC room for peer-to-peer tab session sync.',
        })
        .finally(() => {
          pendingOffscreenCreation = null;
        });
    }

    await pendingOffscreenCreation;
  }

  return {
    ensureReady: async () => {
      await ensureOffscreenDocument();
    },
    setClusterState: async (cluster) => {
      await ensureOffscreenDocument();
      await sendPeerHostMessage({
        scope: MESSAGE_SCOPE,
        target: 'peer-host',
        type: 'peer-host/set-cluster-state',
        cluster,
      });
    },
    publishSnapshot: async (snapshot) => {
      await ensureOffscreenDocument();
      await sendPeerHostMessage({
        scope: MESSAGE_SCOPE,
        target: 'peer-host',
        type: 'peer-host/publish-snapshot',
        snapshot,
      });
    },
    disconnect: async () => {
      await sendPeerHostMessage({
        scope: MESSAGE_SCOPE,
        target: 'peer-host',
        type: 'peer-host/disconnect',
      });
    },
  };
}

export function registerBackgroundPeerRelay(callbacks: PeerBridgeCallbacks) {
  browser.runtime.onMessage.addListener((message) => {
    if (!isBackgroundMessage(message)) return undefined;

    switch (message.type) {
      case 'peer/status':
        return callbacks.onStatus(message.payload);
      case 'peer/remote-snapshot':
        return callbacks.onRemoteSnapshot(message.snapshot, message.peerId);
      default:
        return undefined;
    }
  });
}
