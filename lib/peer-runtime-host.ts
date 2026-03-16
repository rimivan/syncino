import { joinRoom } from 'trystero/torrent';
import { APP_ID, PEER_ACTION_ID, PUBLIC_TRACKERS, RTC_CONFIGURATION } from '@/lib/constants';
import { deriveRoomCredentials } from '@/lib/crypto';
import type { ClusterState, PeerStatusPayload, RoomMessage, SessionSnapshot } from '@/lib/types';
import { compareRevisions, createRequestId } from '@/lib/utils';

interface PeerRuntimeCallbacks {
  onStatus(payload: PeerStatusPayload): Promise<void> | void;
  onRemoteSnapshot(snapshot: SessionSnapshot, peerId: string): Promise<void> | void;
}

export interface PeerRuntimeHost {
  setClusterState(cluster: ClusterState): Promise<void>;
  publishSnapshot(snapshot: SessionSnapshot): Promise<void>;
  disconnect(): Promise<void>;
}

type SendRoomMessage = (
  data: RoomMessage,
  targetPeers?: string | string[] | null,
) => Promise<void> | void;

type ReceiveRoomMessage = (callback: (data: RoomMessage, peerId: string) => void) => void;

class InternalPeerRuntimeHost implements PeerRuntimeHost {
  private clusterState: ClusterState | null = null;
  private room: ReturnType<typeof joinRoom> | null = null;
  private sendRoomMessage: SendRoomMessage | null = null;
  private currentRoomId: string | null = null;
  private peerIds = new Set<string>();

  constructor(private readonly callbacks: PeerRuntimeCallbacks) {}

  async setClusterState(cluster: ClusterState) {
    this.clusterState = cluster;

    if (!cluster.syncKey) {
      await this.disconnect();
      return;
    }

    const { roomId, password } = await deriveRoomCredentials(cluster.syncKey);

    if (this.currentRoomId !== roomId || !this.room) {
      await this.connect(roomId, password);
    } else {
      await this.emitStatus(this.peerIds.size > 0 ? 'connected' : 'waiting');
    }

    if (!cluster.latestSnapshot) {
      await this.requestLatestSnapshot();
    }
  }

  async publishSnapshot(snapshot: SessionSnapshot) {
    if (!this.clusterState) return;

    this.clusterState = {
      ...this.clusterState,
      latestSnapshot: snapshot,
      lamportCounter: Math.max(this.clusterState.lamportCounter, snapshot.revision.counter),
    };

    await this.broadcast({
      type: 'SNAPSHOT_PUBLISH',
      from: this.clusterState.deviceId,
      snapshot,
    });
  }

  async disconnect() {
    this.peerIds.clear();
    this.sendRoomMessage = null;
    this.currentRoomId = null;

    if (this.room) {
      this.room.leave();
      this.room = null;
    }

    this.dispatchStatus({
      roomId: null,
      peerIds: [],
      connectionState: 'waiting',
      lastError: null,
      lastEventAt: Date.now(),
    });
  }

  private async connect(roomId: string, password: string) {
    if (this.room) {
      this.room.leave();
      this.room = null;
    }

    this.peerIds.clear();
    this.currentRoomId = roomId;

    let room: ReturnType<typeof joinRoom>;

    try {
      room = joinRoom(
        {
          appId: APP_ID,
          password,
          relayUrls: PUBLIC_TRACKERS,
          rtcConfig: RTC_CONFIGURATION,
        },
        roomId,
      );
    } catch (error) {
      this.emitStatus('error', error instanceof Error ? error.message : 'Unable to join room.');
      throw error;
    }

    const [sendRoomMessage, receiveRoomMessage] = room.makeAction(
      PEER_ACTION_ID,
    ) as unknown as [SendRoomMessage, ReceiveRoomMessage, unknown];

    this.room = room;
    this.sendRoomMessage = sendRoomMessage;

    receiveRoomMessage((data, peerId) => {
      void this.handleRoomMessage(data, peerId);
    });

    room.onPeerJoin((peerId) => {
      this.peerIds.add(peerId);
      void this.handlePeerJoin(peerId);
    });

    room.onPeerLeave((peerId) => {
      this.peerIds.delete(peerId);
      void this.emitStatus(this.peerIds.size > 0 ? 'connected' : 'waiting');
    });

    await this.emitStatus('connecting');
  }

  private async handlePeerJoin(peerId: string) {
    await this.emitStatus('connected');

    if (!this.clusterState) return;

    await this.sendToPeer(
      {
        type: 'HELLO',
        from: this.clusterState.deviceId,
        revision: this.clusterState.latestSnapshot?.revision ?? null,
      },
      peerId,
    );

    await this.sendToPeer(
      {
        type: 'PEER_STATE',
        from: this.clusterState.deviceId,
        peerCount: this.peerIds.size,
      },
      peerId,
    );

    if (this.clusterState.latestSnapshot) {
      await this.sendToPeer(
        {
          type: 'SNAPSHOT_PUBLISH',
          from: this.clusterState.deviceId,
          snapshot: this.clusterState.latestSnapshot,
        },
        peerId,
      );
    } else {
      await this.sendToPeer(
        {
          type: 'SNAPSHOT_REQUEST',
          from: this.clusterState.deviceId,
          requestId: createRequestId(),
        },
        peerId,
      );
    }
  }

  private async handleRoomMessage(message: RoomMessage, peerId: string) {
    if (!this.clusterState) return;

    switch (message.type) {
      case 'HELLO': {
        const localRevision = this.clusterState.latestSnapshot?.revision ?? null;
        const comparison = compareRevisions(localRevision, message.revision);

        if (comparison < 0) {
          await this.sendToPeer(
            {
              type: 'SNAPSHOT_REQUEST',
              from: this.clusterState.deviceId,
              requestId: createRequestId(),
            },
            peerId,
          );
        } else if (comparison > 0 && this.clusterState.latestSnapshot) {
          await this.sendToPeer(
            {
              type: 'SNAPSHOT_PUBLISH',
              from: this.clusterState.deviceId,
              snapshot: this.clusterState.latestSnapshot,
            },
            peerId,
          );
        }

        break;
      }
      case 'SNAPSHOT_REQUEST': {
        if (this.clusterState.latestSnapshot) {
          await this.sendToPeer(
            {
              type: 'SNAPSHOT_PUBLISH',
              from: this.clusterState.deviceId,
              snapshot: this.clusterState.latestSnapshot,
            },
            peerId,
          );
        }

        break;
      }
      case 'SNAPSHOT_PUBLISH': {
        this.dispatchRemoteSnapshot(message.snapshot, peerId);
        break;
      }
      case 'PEER_STATE': {
        if (!this.clusterState.latestSnapshot) {
          await this.requestLatestSnapshot(peerId);
        }

        await this.emitStatus(this.peerIds.size > 0 ? 'connected' : 'waiting');
        break;
      }
    }
  }

  private async requestLatestSnapshot(targetPeers?: string | string[] | null) {
    if (!this.clusterState) return;

    await this.sendRoomMessage?.(
      {
        type: 'SNAPSHOT_REQUEST',
        from: this.clusterState.deviceId,
        requestId: createRequestId(),
      },
      targetPeers,
    );
  }

  private async broadcast(message: RoomMessage) {
    if (!this.sendRoomMessage) return;
    await this.sendRoomMessage(message, null);
  }

  private async sendToPeer(message: RoomMessage, peerId: string) {
    if (!this.sendRoomMessage) return;
    await this.sendRoomMessage(message, peerId);
  }

  private async emitStatus(
    connectionState: PeerStatusPayload['connectionState'],
    lastError: string | null = null,
  ) {
    this.dispatchStatus({
      roomId: this.currentRoomId,
      peerIds: [...this.peerIds],
      connectionState,
      lastError,
      lastEventAt: Date.now(),
    });
  }

  private dispatchStatus(payload: PeerStatusPayload) {
    void Promise.resolve(this.callbacks.onStatus(payload)).catch(() => undefined);
  }

  private dispatchRemoteSnapshot(snapshot: SessionSnapshot, peerId: string) {
    void Promise.resolve(this.callbacks.onRemoteSnapshot(snapshot, peerId)).catch(() => undefined);
  }
}

export function createPeerRuntimeHost(callbacks: PeerRuntimeCallbacks): PeerRuntimeHost {
  return new InternalPeerRuntimeHost(callbacks);
}
