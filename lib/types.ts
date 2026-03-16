export type SyncKey = string;

export type ConnectionState = 'idle' | 'connecting' | 'waiting' | 'connected' | 'error';

export interface LamportRevision {
  counter: number;
  deviceId: string;
}

export interface SessionSnapshot {
  id: string;
  urls: string[];
  createdAt: number;
  publishedBy: string;
  revision: LamportRevision;
}

export interface ClusterState {
  version: number;
  deviceId: string;
  syncKey: SyncKey | null;
  roomId: string | null;
  lamportCounter: number;
  latestSnapshot: SessionSnapshot | null;
  connectionState: ConnectionState;
  peerIds: string[];
  lastError: string | null;
  lastAppliedAt: number | null;
  lastPublishedAt: number | null;
  lastEventAt: number | null;
}

export interface PopupState {
  cluster: ClusterState;
}

export interface PeerStatusPayload {
  roomId: string | null;
  peerIds: string[];
  connectionState: Exclude<ConnectionState, 'idle'>;
  lastError: string | null;
  lastEventAt: number;
}

export type RoomMessage =
  | {
      type: 'HELLO';
      from: string;
      revision: LamportRevision | null;
    }
  | {
      type: 'SNAPSHOT_REQUEST';
      from: string;
      requestId: string;
    }
  | {
      type: 'SNAPSHOT_PUBLISH';
      from: string;
      snapshot: SessionSnapshot;
    }
  | {
      type: 'PEER_STATE';
      from: string;
      peerCount: number;
    };

export type BackgroundMessage =
  | {
      scope: 'syncino';
      target: 'background';
      type: 'popup/get-state';
    }
  | {
      scope: 'syncino';
      target: 'background';
      type: 'popup/generate-sync-key';
    }
  | {
      scope: 'syncino';
      target: 'background';
      type: 'popup/add-sync-key';
      syncKey: string;
    }
  | {
      scope: 'syncino';
      target: 'background';
      type: 'popup/sync-session';
    }
  | {
      scope: 'syncino';
      target: 'background';
      type: 'peer/status';
      payload: PeerStatusPayload;
    }
  | {
      scope: 'syncino';
      target: 'background';
      type: 'peer/remote-snapshot';
      peerId: string;
      snapshot: SessionSnapshot;
    };

export type PeerHostMessage =
  | {
      scope: 'syncino';
      target: 'peer-host';
      type: 'peer-host/set-cluster-state';
      cluster: ClusterState;
    }
  | {
      scope: 'syncino';
      target: 'peer-host';
      type: 'peer-host/publish-snapshot';
      snapshot: SessionSnapshot;
    }
  | {
      scope: 'syncino';
      target: 'peer-host';
      type: 'peer-host/disconnect';
    };
