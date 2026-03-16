import { browser } from 'wxt/browser';
import { MESSAGE_SCOPE } from '@/lib/constants';
import { createPeerRuntimeHost } from '@/lib/peer-runtime-host';
import { sendRuntimeMessageWithRetry } from '@/lib/runtime-messaging';
import type { BackgroundMessage, PeerHostMessage } from '@/lib/types';

function isPeerHostMessage(message: unknown): message is PeerHostMessage {
  return (
    typeof message === 'object' &&
    message !== null &&
    'scope' in message &&
    'target' in message &&
    (message as PeerHostMessage).scope === MESSAGE_SCOPE &&
    (message as PeerHostMessage).target === 'peer-host'
  );
}

const host = createPeerRuntimeHost({
  onStatus: (payload) => {
    const message: BackgroundMessage = {
      scope: MESSAGE_SCOPE,
      target: 'background',
      type: 'peer/status',
      payload,
    };

    void sendRuntimeMessageWithRetry(message).catch((error) => {
      console.error('Failed to relay peer status to the background.', error);
    });
  },
  onRemoteSnapshot: (snapshot, peerId) => {
    const message: BackgroundMessage = {
      scope: MESSAGE_SCOPE,
      target: 'background',
      type: 'peer/remote-snapshot',
      peerId,
      snapshot,
    };

    void sendRuntimeMessageWithRetry(message).catch((error) => {
      console.error('Failed to relay a remote snapshot to the background.', error);
    });
  },
});

browser.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!isPeerHostMessage(message)) return undefined;

  const operation = (() => {
    switch (message.type) {
      case 'peer-host/set-cluster-state':
        return host.setClusterState(message.cluster);
      case 'peer-host/publish-snapshot':
        return host.publishSnapshot(message.snapshot);
      case 'peer-host/disconnect':
        return host.disconnect();
    }
  })();

  void Promise.resolve(operation)
    .then(() => {
      sendResponse(undefined);
    })
    .catch((error) => {
      sendResponse({
        error: error instanceof Error ? error.message : 'Peer host message failed.',
      });
    });

  return true;
});
