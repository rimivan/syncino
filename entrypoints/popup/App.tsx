import { startTransition, useDeferredValue, useEffect, useState, type FormEvent } from 'react';
import { browser } from 'wxt/browser';
import {
  ArrowUpRight,
  Copy,
  KeyRound,
  LoaderCircle,
  Orbit,
  RefreshCcw,
  Sparkles,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import { MESSAGE_SCOPE, POPUP_POLL_INTERVAL_MS } from '@/lib/constants';
import { formatSyncKey, normalizeSyncKey } from '@/lib/crypto';
import type { BackgroundMessage, PopupState } from '@/lib/types';

type PendingAction = 'sync' | 'generate' | 'add' | 'copy' | null;

function statusVariant(state: PopupState['cluster']['connectionState']) {
  if (state === 'connected') return 'accent' as const;
  if (state === 'error') return 'destructive' as const;
  if (state === 'connecting') return 'default' as const;
  return 'secondary' as const;
}

function statusLabel(state: PopupState['cluster']['connectionState']) {
  switch (state) {
    case 'connected':
      return 'Linked';
    case 'connecting':
      return 'Dialing';
    case 'waiting':
      return 'Waiting';
    case 'error':
      return 'Blocked';
    default:
      return 'Local';
  }
}

function formatTimestamp(timestamp: number | null) {
  if (!timestamp) return 'Never';

  return new Intl.DateTimeFormat(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(timestamp);
}

function compactHost(url: string) {
  try {
    return new URL(url).host.replace(/^www\./, '');
  } catch {
    return url;
  }
}

async function sendBackgroundMessage<T>(message: BackgroundMessage) {
  return (await browser.runtime.sendMessage(message)) as T;
}

export function App() {
  const [popupState, setPopupState] = useState<PopupState | null>(null);
  const [draftKey, setDraftKey] = useState('');
  const [pendingAction, setPendingAction] = useState<PendingAction>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  const deferredKey = useDeferredValue(draftKey);
  const formattedDraftKey = formatSyncKey(deferredKey);
  const normalizedDraftKey = normalizeSyncKey(formattedDraftKey);

  useEffect(() => {
    let disposed = false;

    const refresh = async () => {
      try {
        const nextState = await sendBackgroundMessage<PopupState>({
          scope: MESSAGE_SCOPE,
          target: 'background',
          type: 'popup/get-state',
        });

        if (disposed) return;

        startTransition(() => {
          setPopupState(nextState);
          setLocalError(null);
        });
      } catch (error) {
        if (disposed) return;
        setLocalError(error instanceof Error ? error.message : 'Unable to reach the background process.');
      }
    };

    void refresh();
    const interval = window.setInterval(() => {
      void refresh();
    }, POPUP_POLL_INTERVAL_MS);

    return () => {
      disposed = true;
      window.clearInterval(interval);
    };
  }, []);

  const snapshot = popupState?.cluster.latestSnapshot ?? null;
  const previewUrls = snapshot?.urls ?? [];

  const runAction = async (action: PendingAction, message: BackgroundMessage) => {
    setPendingAction(action);
    setLocalError(null);

    try {
      const nextState = await sendBackgroundMessage<PopupState>(message);
      startTransition(() => {
        setPopupState(nextState);
      });
      return nextState;
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : 'Action failed.');
      throw error;
    } finally {
      setPendingAction(null);
    }
  };

  const handleSyncSession = async () => {
    await runAction('sync', {
      scope: MESSAGE_SCOPE,
      target: 'background',
      type: 'popup/sync-session',
    });
  };

  const handleGenerateSyncKey = async () => {
    await runAction('generate', {
      scope: MESSAGE_SCOPE,
      target: 'background',
      type: 'popup/generate-sync-key',
    });
  };

  const handleAddSyncKey = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const nextState = await runAction('add', {
      scope: MESSAGE_SCOPE,
      target: 'background',
      type: 'popup/add-sync-key',
      syncKey: formattedDraftKey,
    });

    if (nextState?.cluster.syncKey) {
      setDraftKey('');
    }
  };

  const handleCopySyncKey = async () => {
    if (!popupState?.cluster.syncKey) return;

    setPendingAction('copy');
    try {
      await navigator.clipboard.writeText(popupState.cluster.syncKey);
    } finally {
      setPendingAction(null);
    }
  };

  return (
    <main className="paper-noise min-h-screen p-4">
      <div className="mx-auto flex min-h-[528px] max-w-[390px] flex-col gap-4">
        <Card className="overflow-hidden">
          <CardHeader className="gap-3">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-2">
                <p className="text-[11px] font-medium uppercase tracking-[0.34em] text-muted-foreground">
                  Distributed tab mirror
                </p>
                <CardTitle className="text-[34px]">Syncino</CardTitle>
              </div>
              <Badge variant={statusVariant(popupState?.cluster.connectionState ?? 'idle')}>
                {statusLabel(popupState?.cluster.connectionState ?? 'idle')}
              </Badge>
            </div>
            <CardDescription className="max-w-[28ch] text-[13px] leading-5">
              Snapshot sync for the current session. Relay discovery only, tab URLs remain peer to peer.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Button
              className="w-full justify-between rounded-[20px] px-5"
              onClick={handleSyncSession}
              disabled={pendingAction !== null}
            >
              <span className="flex items-center gap-2">
                {pendingAction === 'sync' ? (
                  <LoaderCircle className="h-4 w-4 animate-spin" />
                ) : (
                  <RefreshCcw className="h-4 w-4" />
                )}
                Sync Session
              </span>
              <ArrowUpRight className="h-4 w-4" />
            </Button>

            <div className="grid grid-cols-3 gap-2">
              <Metric
                label="Peers"
                value={String(popupState?.cluster.peerIds.length ?? 0)}
              />
              <Metric
                label="URLs"
                value={String(previewUrls.length)}
              />
              <Metric
                label="Rev"
                value={String(popupState?.cluster.latestSnapshot?.revision.counter ?? 0)}
              />
            </div>

            <Separator />

            <div className="space-y-2">
              <div className="flex items-center justify-between text-[11px] uppercase tracking-[0.28em] text-muted-foreground">
                <span>Last snapshot</span>
                <span>{formatTimestamp(snapshot?.createdAt ?? null)}</span>
              </div>
              <div className="rounded-[18px] border border-border/80 bg-white/45 p-3">
                {previewUrls.length > 0 ? (
                  <ul className="space-y-2">
                    {previewUrls.slice(0, 5).map((url, index) => (
                      <li key={`${url}-${index}`} className="flex items-center justify-between gap-3">
                        <span className="truncate font-display text-[15px]">{compactHost(url)}</span>
                        <span className="text-[11px] uppercase tracking-[0.22em] text-muted-foreground">
                          {(index + 1).toString().padStart(2, '0')}
                        </span>
                      </li>
                    ))}
                    {previewUrls.length > 5 ? (
                      <li className="text-[11px] uppercase tracking-[0.28em] text-muted-foreground">
                        +{previewUrls.length - 5} more URLs
                      </li>
                    ) : null}
                  </ul>
                ) : (
                  <div className="flex min-h-24 flex-col justify-center gap-2">
                    <p className="font-display text-lg">Nothing published yet.</p>
                    <p className="text-sm text-muted-foreground">
                      Press <span className="font-medium text-foreground">Sync Session</span> on the source browser first.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-3">
              <div>
                <CardTitle className="text-2xl">Sync key</CardTitle>
                <CardDescription>Peers must stay online while a new browser imports this key.</CardDescription>
              </div>
              <Orbit className="h-5 w-5 text-muted-foreground" />
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="rounded-[18px] border border-dashed border-border/90 bg-white/40 p-4">
              <p className="mb-2 text-[11px] uppercase tracking-[0.3em] text-muted-foreground">
                Current key
              </p>
              <p className="break-all font-display text-lg leading-6">
                {popupState?.cluster.syncKey ?? 'Not generated'}
              </p>
            </div>

            <div className="grid grid-cols-[1fr_auto] gap-2">
              <Button
                variant="outline"
                className="justify-between rounded-[18px]"
                onClick={handleGenerateSyncKey}
                disabled={pendingAction !== null}
              >
                <span className="flex items-center gap-2">
                  {pendingAction === 'generate' ? (
                    <LoaderCircle className="h-4 w-4 animate-spin" />
                  ) : (
                    <KeyRound className="h-4 w-4" />
                  )}
                  Generate / Reveal
                </span>
              </Button>
              <Button
                size="icon"
                variant="secondary"
                className="rounded-[18px]"
                onClick={handleCopySyncKey}
                disabled={!popupState?.cluster.syncKey || pendingAction !== null}
              >
                {pendingAction === 'copy' ? (
                  <LoaderCircle className="h-4 w-4 animate-spin" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
              </Button>
            </div>

            <form className="space-y-2" onSubmit={handleAddSyncKey}>
              <Input
                value={draftKey}
                onChange={(event) => setDraftKey(formatSyncKey(event.target.value))}
                placeholder="ABCD-EFGH-IJKL-MNOP"
                autoCapitalize="characters"
                spellCheck={false}
              />
              <Button
                type="submit"
                variant="secondary"
                className="w-full justify-between rounded-[18px]"
                disabled={pendingAction !== null || normalizedDraftKey.length !== 32}
              >
                <span className="flex items-center gap-2">
                  {pendingAction === 'add' ? (
                    <LoaderCircle className="h-4 w-4 animate-spin" />
                  ) : (
                    <Sparkles className="h-4 w-4" />
                  )}
                  Add Sync Key
                </span>
                <ArrowUpRight className="h-4 w-4" />
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card className="mt-auto">
          <CardContent className="grid grid-cols-2 gap-3 p-5">
            <MetaItem label="Published" value={formatTimestamp(popupState?.cluster.lastPublishedAt ?? null)} />
            <MetaItem label="Applied" value={formatTimestamp(popupState?.cluster.lastAppliedAt ?? null)} />
            <MetaItem label="Room" value={popupState?.cluster.roomId?.slice(0, 10) ?? 'Detached'} />
            <MetaItem label="Device" value={popupState?.cluster.deviceId.slice(0, 10) ?? 'Pending'} />
          </CardContent>
        </Card>

        {popupState?.cluster.lastError || localError ? (
          <p className="px-1 text-xs leading-5 text-destructive">
            {localError ?? popupState?.cluster.lastError}
          </p>
        ) : null}
      </div>
    </main>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[18px] border border-border/75 bg-white/40 px-3 py-3">
      <p className="text-[10px] uppercase tracking-[0.3em] text-muted-foreground">{label}</p>
      <p className="mt-2 font-display text-2xl">{value}</p>
    </div>
  );
}

function MetaItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="space-y-1">
      <p className="text-[10px] uppercase tracking-[0.3em] text-muted-foreground">{label}</p>
      <p className="truncate text-sm">{value}</p>
    </div>
  );
}
