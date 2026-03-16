import { browser } from 'wxt/browser';
import type { SessionSnapshot } from '@/lib/types';

function isSyncableUrl(input: string | undefined) {
  if (!input) return false;

  try {
    const url = new URL(input);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

export async function collectCurrentSessionUrls() {
  const windows = await browser.windows.getAll({
    populate: true,
    windowTypes: ['normal'],
  });

  return windows
    .slice()
    .sort((left, right) => (left.id ?? 0) - (right.id ?? 0))
    .flatMap((windowInfo) =>
      (windowInfo.tabs ?? [])
        .slice()
        .sort((left, right) => left.index - right.index)
        .filter((tab) => !tab.incognito)
        .map((tab) => tab.url)
        .filter((url): url is string => isSyncableUrl(url)),
    );
}

export async function applySnapshotToBrowser(snapshot: SessionSnapshot) {
  const urls = snapshot.urls.filter(isSyncableUrl);
  const windows = await browser.windows.getAll({
    populate: true,
    windowTypes: ['normal'],
  });

  const existingTabIds = windows.flatMap((windowInfo) =>
    (windowInfo.tabs ?? [])
      .filter((tab) => !tab.incognito && isSyncableUrl(tab.url))
      .map((tab) => tab.id)
      .filter((tabId): tabId is number => typeof tabId === 'number'),
  );

  const seedUrl = urls[0] ?? 'about:blank';
  const replacementWindow = await browser.windows.create({ url: seedUrl });
  const replacementWindowId = replacementWindow?.id;

  if (!replacementWindowId) {
    throw new Error('Unable to create a replacement window for the synced session.');
  }

  const remainingUrls = urls.slice(1);

  for (const url of remainingUrls) {
    await browser.tabs.create({
      windowId: replacementWindowId,
      url,
      active: false,
    });
  }

  if (existingTabIds.length > 0) {
    await browser.tabs.remove(existingTabIds);
  }
}
