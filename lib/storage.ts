import { browser } from 'wxt/browser';
import { STATE_VERSION, STORAGE_KEY } from '@/lib/constants';
import type { ClusterState } from '@/lib/types';

const EMPTY_STATE: ClusterState = {
  version: STATE_VERSION,
  deviceId: '',
  syncKey: null,
  roomId: null,
  lamportCounter: 0,
  latestSnapshot: null,
  connectionState: 'idle',
  peerIds: [],
  lastError: null,
  lastAppliedAt: null,
  lastPublishedAt: null,
  lastEventAt: null,
};

function randomId() {
  return crypto.randomUUID().replaceAll('-', '');
}

export function createEmptyClusterState(): ClusterState {
  return {
    ...EMPTY_STATE,
    deviceId: randomId(),
  };
}

export function normalizeClusterState(raw: unknown): ClusterState {
  const input = typeof raw === 'object' && raw ? (raw as Partial<ClusterState>) : {};

  return {
    version: STATE_VERSION,
    deviceId: input.deviceId || randomId(),
    syncKey: input.syncKey ?? null,
    roomId: input.roomId ?? null,
    lamportCounter: typeof input.lamportCounter === 'number' ? input.lamportCounter : 0,
    latestSnapshot: input.latestSnapshot ?? null,
    connectionState: input.connectionState ?? 'idle',
    peerIds: Array.isArray(input.peerIds) ? input.peerIds.filter(Boolean) : [],
    lastError: input.lastError ?? null,
    lastAppliedAt: input.lastAppliedAt ?? null,
    lastPublishedAt: input.lastPublishedAt ?? null,
    lastEventAt: input.lastEventAt ?? null,
  };
}

export async function loadClusterState() {
  const stored = await browser.storage.local.get(STORAGE_KEY);
  return normalizeClusterState(stored[STORAGE_KEY]);
}

export async function saveClusterState(state: ClusterState) {
  const normalized = normalizeClusterState(state);
  await browser.storage.local.set({
    [STORAGE_KEY]: normalized,
  });
  return normalized;
}
