import { browser } from 'wxt/browser';
import { MESSAGE_SCOPE } from '@/lib/constants';
import { deriveRoomCredentials, formatSyncKey, generateSyncKey, normalizeSyncKey } from '@/lib/crypto';
import type {
  BackgroundMessage,
  ClusterState,
  PeerStatusPayload,
  PopupState,
  SessionSnapshot,
} from '@/lib/types';
import { applySnapshotToBrowser, collectCurrentSessionUrls } from '@/lib/tab-session';
import { createEmptyClusterState, loadClusterState, saveClusterState } from '@/lib/storage';
import type { PeerBridge } from '@/lib/background-peer-bridge';
import { createSnapshotId, isIncomingSnapshotNewer } from '@/lib/utils';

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

export class BackgroundController {
  private state: ClusterState = createEmptyClusterState();
  private initPromise: Promise<void> | null = null;
  private mutationChain: Promise<unknown> = Promise.resolve();

  constructor(private readonly peerBridge: PeerBridge) {}

  register() {
    browser.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (!isBackgroundMessage(message)) return undefined;

      void this.handleMessage(message)
        .then((response) => {
          sendResponse(response);
        })
        .catch((error) => {
          sendResponse({
            cluster: {
              ...this.state,
              syncKey: this.state.syncKey ? formatSyncKey(this.state.syncKey) : null,
              lastError: error instanceof Error ? error.message : 'Unexpected Syncino error.',
            },
          } satisfies PopupState);
        });

      return true;
    });
  }

  async init() {
    if (this.initPromise) {
      return this.initPromise;
    }

    this.initPromise = this.enqueue(async () => {
      const loadedState = await loadClusterState();

      this.state =
        loadedState.deviceId.trim().length > 0 ? loadedState : createEmptyClusterState();

      if (this.state.syncKey) {
        this.state = await this.commitState({
          ...this.state,
          peerIds: [],
          connectionState: 'connecting',
          lastError: null,
        });
        await this.peerBridge.ensureReady();
        await this.peerBridge.setClusterState(this.state);
      } else {
        this.state = await this.commitState(this.state);
      }
    });

    return this.initPromise;
  }

  async handlePeerStatus(payload: PeerStatusPayload) {
    await this.init();

    return this.enqueue(async () => {
      const connectionState = this.state.syncKey ? payload.connectionState : 'idle';

      this.state = await this.commitState({
        ...this.state,
        roomId: payload.roomId ?? this.state.roomId,
        peerIds: payload.peerIds,
        connectionState,
        lastError: payload.lastError,
        lastEventAt: payload.lastEventAt,
      });
    });
  }

  async handleRemoteSnapshot(snapshot: SessionSnapshot) {
    await this.init();

    return this.enqueue(async () => {
      const nextLamportCounter = Math.max(this.state.lamportCounter, snapshot.revision.counter);

      if (!isIncomingSnapshotNewer(this.state.latestSnapshot, snapshot)) {
        this.state = await this.commitState({
          ...this.state,
          lamportCounter: nextLamportCounter,
        });
        return;
      }

      try {
        await applySnapshotToBrowser(snapshot);

        this.state = await this.commitState({
          ...this.state,
          latestSnapshot: snapshot,
          lamportCounter: nextLamportCounter,
          lastAppliedAt: Date.now(),
          lastError: null,
        });
        await this.peerBridge.setClusterState(this.state);
      } catch (error) {
        this.state = await this.commitState({
          ...this.state,
          lamportCounter: nextLamportCounter,
          lastError: error instanceof Error ? error.message : 'Unable to apply remote snapshot.',
          connectionState: this.state.syncKey ? 'error' : 'idle',
        });
      }
    });
  }

  private async handleMessage(message: BackgroundMessage) {
    await this.init();

    switch (message.type) {
      case 'popup/get-state':
        return this.getPopupState();
      case 'popup/generate-sync-key':
        return this.withErrorBoundary(async () => this.generateSyncKey());
      case 'popup/add-sync-key':
        return this.withErrorBoundary(async () => this.addSyncKey(message.syncKey));
      case 'popup/sync-session':
        return this.withErrorBoundary(async () => this.syncSession());
      case 'peer/status':
        await this.handlePeerStatus(message.payload);
        return undefined;
      case 'peer/remote-snapshot':
        await this.handleRemoteSnapshot(message.snapshot);
        return undefined;
    }
  }

  private async withErrorBoundary(operation: () => Promise<PopupState>) {
    try {
      return await operation();
    } catch (error) {
      this.state = await this.commitState({
        ...this.state,
        lastError: error instanceof Error ? error.message : 'Unexpected Syncino error.',
        connectionState: this.state.syncKey ? 'error' : 'idle',
      });

      return this.getPopupState();
    }
  }

  private async generateSyncKey() {
    return this.enqueue(async () => {
      const currentKey = this.state.syncKey ?? generateSyncKey();
      const { normalizedSyncKey, roomId } = await deriveRoomCredentials(currentKey);

      this.state = await this.commitState({
        ...this.state,
        syncKey: normalizedSyncKey,
        roomId,
        peerIds: [],
        connectionState: 'connecting',
        lastError: null,
      });

      await this.peerBridge.ensureReady();
      await this.peerBridge.setClusterState(this.state);

      return this.getPopupState();
    });
  }

  private async addSyncKey(input: string) {
    return this.enqueue(async () => {
      const normalizedInput = normalizeSyncKey(input);

      if (normalizedInput.length !== 32) {
        throw new Error('Sync key must contain 32 hexadecimal characters.');
      }

      const { normalizedSyncKey, roomId } = await deriveRoomCredentials(normalizedInput);
      const isSameCluster = normalizedSyncKey === this.state.syncKey;

      this.state = await this.commitState({
        ...this.state,
        syncKey: normalizedSyncKey,
        roomId,
        lamportCounter: isSameCluster ? this.state.lamportCounter : 0,
        latestSnapshot: isSameCluster ? this.state.latestSnapshot : null,
        peerIds: [],
        connectionState: 'connecting',
        lastError: null,
        lastAppliedAt: isSameCluster ? this.state.lastAppliedAt : null,
        lastPublishedAt: isSameCluster ? this.state.lastPublishedAt : null,
      });

      await this.peerBridge.ensureReady();
      await this.peerBridge.setClusterState(this.state);

      return this.getPopupState();
    });
  }

  private async syncSession() {
    return this.enqueue(async () => {
      const urls = await collectCurrentSessionUrls();
      const createdAt = Date.now();
      const revisionCounter = this.state.lamportCounter + 1;

      const snapshot: SessionSnapshot = {
        id: createSnapshotId(),
        urls,
        createdAt,
        publishedBy: this.state.deviceId,
        revision: {
          counter: revisionCounter,
          deviceId: this.state.deviceId,
        },
      };

      this.state = await this.commitState({
        ...this.state,
        latestSnapshot: snapshot,
        lamportCounter: revisionCounter,
        lastPublishedAt: createdAt,
        lastError: null,
      });

      if (this.state.syncKey) {
        await this.peerBridge.ensureReady();
        await this.peerBridge.setClusterState(this.state);
        await this.peerBridge.publishSnapshot(snapshot);
      }

      return this.getPopupState();
    });
  }

  private getPopupState(): PopupState {
    return {
      cluster: {
        ...this.state,
        syncKey: this.state.syncKey ? formatSyncKey(this.state.syncKey) : null,
      },
    };
  }

  private commitState(nextState: ClusterState) {
    return saveClusterState(nextState);
  }

  private enqueue<T>(task: () => Promise<T>) {
    const nextTask = this.mutationChain.then(task, task);
    this.mutationChain = nextTask.then(
      () => undefined,
      () => undefined,
    );
    return nextTask;
  }
}
