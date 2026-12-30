/**
 * Cross-tab helpers for the saved-build library: Web Locks serialization (feature-detected,
 * with an injectable fake for tests) and BroadcastChannel change notifications.
 */
export const BUILDS_LOCK_NAME = 'siralim-atlas-builds';
export const BUILDS_SYNC_CHANNEL_NAME = 'siralim-atlas-builds';

export interface LockManagerLike {
  request<T>(
    name: string,
    options: { mode?: 'exclusive' | 'shared'; ifAvailable?: boolean },
    callback: () => T | Promise<T>,
  ): Promise<T>;
}

export interface BroadcastChannelLike {
  postMessage(message: unknown): void;
  close(): void;
  addEventListener?(type: 'message', listener: (event: { data: unknown }) => void): void;
  removeEventListener?(type: 'message', listener: (event: { data: unknown }) => void): void;
  onmessage?: ((event: { data: unknown }) => void) | null;
}

export type BuildsBroadcastFactory = (name: string) => BroadcastChannelLike | null;

export type BuildsSyncMessageType =
  | 'builds-changed'
  | 'builds-replaced'
  | 'builds-recovered'
  | 'snapshots-changed';

export interface BuildsSyncMessage {
  channel: typeof BUILDS_SYNC_CHANNEL_NAME;
  source: string;
  type: BuildsSyncMessageType;
  at: number;
  ids?: string[];
}

export function getDefaultLockManager(): LockManagerLike | null {
  try {
    if (typeof navigator === 'undefined') return null;
    const locks = (navigator as Navigator & { locks?: LockManagerLike }).locks;
    if (locks && typeof locks.request === 'function') return locks;
  } catch {
    // ignore hardened environments
  }
  return null;
}

/** Run `task` inside the builds Web Lock when available; otherwise run it directly. */
export async function withBuildsLock<T>(
  task: () => T | Promise<T>,
  options: { locks?: LockManagerLike | null; name?: string } = {},
): Promise<T> {
  const locks = options.locks !== undefined ? options.locks : getDefaultLockManager();
  const name = options.name ?? BUILDS_LOCK_NAME;
  if (!locks || typeof locks.request !== 'function') return task();
  return locks.request(name, { mode: 'exclusive' }, async () => task());
}

export function getDefaultBroadcastFactory(): BuildsBroadcastFactory {
  return (name: string): BroadcastChannelLike | null => {
    try {
      // Browser only: Node exposes BroadcastChannel but tests should stay deterministic.
      if (typeof window === 'undefined') return null;
      if (typeof BroadcastChannel === 'undefined') return null;
      return new BroadcastChannel(name) as unknown as BroadcastChannelLike;
    } catch {
      return null;
    }
  };
}

export function isBuildsSyncMessage(value: unknown): value is BuildsSyncMessage {
  if (!value || typeof value !== 'object') return false;
  const msg = value as Record<string, unknown>;
  if (msg.channel !== BUILDS_SYNC_CHANNEL_NAME) return false;
  if (typeof msg.source !== 'string' || !msg.source) return false;
  if (typeof msg.at !== 'number' || !Number.isFinite(msg.at)) return false;
  return msg.type === 'builds-changed' || msg.type === 'builds-replaced'
    || msg.type === 'builds-recovered' || msg.type === 'snapshots-changed';
}

export interface BuildsChannelHandle {
  post(type: BuildsSyncMessageType, ids?: readonly string[]): void;
  close(): void;
}

export function createBuildsChannel(
  source: string,
  onMessage: (message: BuildsSyncMessage) => void,
  factory: BuildsBroadcastFactory = getDefaultBroadcastFactory(),
): BuildsChannelHandle | null {
  let channel: BroadcastChannelLike | null = null;
  try {
    channel = factory(BUILDS_SYNC_CHANNEL_NAME);
  } catch {
    channel = null;
  }
  if (!channel) return null;
  const listener = (event: { data: unknown }) => {
    const data = event?.data;
    if (!isBuildsSyncMessage(data)) return;
    if (data.source === source) return;
    try { onMessage(data); } catch { /* listeners are isolated */ }
  };
  try {
    if (typeof channel.addEventListener === 'function') {
      channel.addEventListener('message', listener);
    } else {
      channel.onmessage = listener;
    }
  } catch {
    return null;
  }
  return {
    post(type, ids) {
      const message: BuildsSyncMessage = {
        channel: BUILDS_SYNC_CHANNEL_NAME,
        source,
        type,
        at: Date.now(),
        ...(ids && ids.length > 0 ? { ids: [...ids] } : {}),
      };
      try { channel?.postMessage(message); } catch { /* non-fatal */ }
    },
    close() {
      try {
        if (typeof channel?.removeEventListener === 'function') {
          channel.removeEventListener('message', listener);
        } else if (channel) {
          channel.onmessage = null;
        }
        channel?.close();
      } catch {
        // ignore
      }
    },
  };
}

/** Post a one-off notification from non-store code (e.g. Settings Delete everything). */
export function broadcastBuildsChange(type: BuildsSyncMessageType, ids?: readonly string[]): void {
  const handle = createBuildsChannel(`external_${Math.random().toString(36).slice(2, 9)}`, () => {}, getDefaultBroadcastFactory());
  if (!handle) return;
  handle.post(type, ids);
  handle.close();
}

/* --------------------------------------------------------------------------
   Lightweight app-wide event bus for snapshot/data change refreshes
   -------------------------------------------------------------------------- */

type BuildsDataEventListener = (message: BuildsSyncMessage) => void;
const dataEventListeners = new Set<BuildsDataEventListener>();

export function subscribeBuildsDataEvents(listener: BuildsDataEventListener): () => void {
  dataEventListeners.add(listener);
  return () => { dataEventListeners.delete(listener); };
}

export function emitBuildsDataEvent(message: BuildsSyncMessage): void {
  for (const listener of [...dataEventListeners]) {
    try { listener(message); } catch { /* listeners are independent */ }
  }
}

export function makeSyncSourceId(prefix = 'tab'): string {
  const rand = Math.random().toString(36).slice(2, 8);
  const stamp = Date.now().toString(36);
  return `${prefix}_${stamp}_${rand}`;
}
