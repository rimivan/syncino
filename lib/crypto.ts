import { chunkString } from '@/lib/utils';

function bytesToHex(bytes: Uint8Array) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('').toUpperCase();
}

async function sha256(input: string) {
  const encoded = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return bytesToHex(new Uint8Array(digest));
}

export function normalizeSyncKey(value: string) {
  return value.replace(/[^a-z0-9]/gi, '').toUpperCase();
}

export function formatSyncKey(value: string) {
  const normalized = normalizeSyncKey(value);
  return chunkString(normalized, 4).join('-');
}

export function generateSyncKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return formatSyncKey(bytesToHex(bytes));
}

export async function deriveRoomCredentials(syncKey: string) {
  const normalized = normalizeSyncKey(syncKey);
  const roomHash = await sha256(`room:${normalized}`);
  const passwordHash = await sha256(`password:${normalized}`);

  return {
    normalizedSyncKey: formatSyncKey(normalized),
    roomId: roomHash.slice(0, 32).toLowerCase(),
    password: passwordHash.toLowerCase(),
  };
}
