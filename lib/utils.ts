import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import type { LamportRevision, SessionSnapshot } from '@/lib/types';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function chunkString(input: string, size: number) {
  const chunks: string[] = [];

  for (let index = 0; index < input.length; index += size) {
    chunks.push(input.slice(index, index + size));
  }

  return chunks;
}

export function compareRevisions(left: LamportRevision | null, right: LamportRevision | null) {
  if (!left && !right) return 0;
  if (!left) return -1;
  if (!right) return 1;
  if (left.counter !== right.counter) return left.counter - right.counter;
  return left.deviceId.localeCompare(right.deviceId);
}

export function isIncomingSnapshotNewer(
  current: SessionSnapshot | null,
  incoming: SessionSnapshot,
) {
  return compareRevisions(current?.revision ?? null, incoming.revision) < 0;
}

export function createSnapshotId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function createRequestId() {
  return `${Math.random().toString(36).slice(2, 8)}-${Date.now().toString(36)}`;
}
