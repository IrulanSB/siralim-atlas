import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { AppData, DataIndexes } from './types';
import {
  buildIndexes, getClaims, loadAppData, loadCoreAppData, loadDeferredShard, mergeDeferredShard,
  CORE_SHARDS, DEFERRED_SHARDS, type DeferredShard,
} from './sim/dataCore';

export { buildIndexes, getClaims, loadAppData, loadCoreAppData, loadDeferredShard, mergeDeferredShard, CORE_SHARDS, DEFERRED_SHARDS };
export type { DeferredShard };

interface DataContextValue {
  data: AppData;
  index: DataIndexes;
}

interface ShardState {
  loaded: Partial<Record<DeferredShard, boolean>>;
  loading: Partial<Record<DeferredShard, boolean>>;
  errors: Partial<Record<DeferredShard, string>>;
  version: number;
}

interface ShardContextValue {
  state: ShardState;
  ensureShards: (names: readonly DeferredShard[]) => void;
  retryShards: (names: readonly DeferredShard[]) => void;
}

const DataContext = createContext<DataContextValue | null>(null);
const ShardContext = createContext<ShardContextValue | null>(null);

const INITIAL_SHARD_STATE: ShardState = { loaded: {}, loading: {}, errors: {}, version: 0 };

function withoutError(
  errors: Partial<Record<DeferredShard, string>>,
  name: DeferredShard,
): Partial<Record<DeferredShard, string>> {
  if (!(name in errors)) return errors;
  const next = { ...errors };
  delete next[name];
  return next;
}

export function DataProvider({ children }: { children: React.ReactNode }) {
  const [loaded, setLoaded] = useState<DataContextValue | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [shardState, setShardState] = useState<ShardState>(INITIAL_SHARD_STATE);

  const loadedRef = useRef<DataContextValue | null>(null);
  const shardStateRef = useRef<ShardState>(INITIAL_SHARD_STATE);
  const inFlightRef = useRef<Map<DeferredShard, Promise<void>>>(new Map());
  const mountedRef = useRef(true);

  const commitShardState = useCallback((updater: (prev: ShardState) => ShardState) => {
    const prev = shardStateRef.current;
    const next = updater(prev);
    if (next === prev) return;
    shardStateRef.current = next;
    setShardState(next);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    loadCoreAppData()
      .then((data) => {
        if (cancelled) return;
        const index = buildIndexes(data);
        const value: DataContextValue = { data, index };
        loadedRef.current = value;
        setLoaded(value);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      });
    return () => { cancelled = true; };
  }, []);

  const ensureShards = useCallback((names: readonly DeferredShard[]) => {
    const pending = names.filter((name) => !shardStateRef.current.loaded[name]);
    const toStart = pending.filter((name) => !inFlightRef.current.has(name));
    if (toStart.length === 0) return;

    commitShardState((prev) => {
      let changed = false;
      const loading = { ...prev.loading };
      for (const name of toStart) {
        if (!loading[name]) {
          loading[name] = true;
          changed = true;
        }
      }
      return changed ? { ...prev, loading } : prev;
    });

    for (const name of toStart) {
      const task = loadDeferredShard(name)
        .then((value) => {
          inFlightRef.current.delete(name);
          if (!mountedRef.current) return;
          const current = loadedRef.current;
          if (!current) return;
          const patch: Partial<Pick<AppData, DeferredShard>> = name === 'materials'
            ? { materials: value as AppData['materials'] }
            : { scenarios: value as AppData['scenarios'] };
          mergeDeferredShard(current.data, current.index, patch);
          commitShardState((prev) => ({
            loaded: { ...prev.loaded, [name]: true },
            loading: { ...prev.loading, [name]: false },
            errors: withoutError(prev.errors, name),
            version: prev.version + 1,
          }));
        })
        .catch((err) => {
          inFlightRef.current.delete(name);
          if (!mountedRef.current) return;
          const message = err instanceof Error ? err.message : String(err);
          commitShardState((prev) => ({
            ...prev,
            loading: { ...prev.loading, [name]: false },
            errors: { ...prev.errors, [name]: message },
          }));
        });
      inFlightRef.current.set(name, task);
    }
  }, [commitShardState]);

  const retryShards = useCallback((names: readonly DeferredShard[]) => {
    commitShardState((prev) => {
      let changed = false;
      const errors = { ...prev.errors };
      for (const name of names) {
        if (name in errors) {
          delete errors[name];
          changed = true;
        }
      }
      return changed ? { ...prev, errors } : prev;
    });
    ensureShards(names);
  }, [commitShardState, ensureShards]);

  const shardValue = useMemo<ShardContextValue>(() => ({
    state: shardState,
    ensureShards,
    retryShards,
  }), [shardState, ensureShards, retryShards]);

  if (error) {
    return (
      <div className="boot-screen">
        <div className="boot-card">
          <div className="eyebrow">Data load failed</div>
          <h1>The archive could not be opened.</h1>
          <p>{error}</p>
          <p className="muted">Try reloading. If this is a local file, serve the app through Vite or a static server.</p>
        </div>
      </div>
    );
  }
  if (!loaded) {
    return (
      <div className="boot-screen">
        <div className="boot-card boot-loading">
          <div className="boot-mark">
            <svg viewBox="0 0 64 64" width="32" height="32" aria-hidden="true" focusable="false">
              <rect width="64" height="64" rx="6" fill="#101310" />
              <rect x="1.5" y="1.5" width="61" height="61" rx="4.5" fill="none" stroke="#3a3d2c" strokeWidth="2" />
              <path d="M32 6 54.5 19v26L32 58 9.5 45V19Z" fill="#1b211c" stroke="#e2c47a" strokeWidth="3.2" strokeLinejoin="miter" />
              <path d="M32 12.5 48.5 22v20L32 51.5 15.5 42V22Z" fill="none" stroke="#766a3d" strokeWidth="1.6" />
              <path d="M32 13.5 41 31H23Z" fill="#e2c47a" />
              <path d="M32 50.5 23 33H41Z" fill="#c0a25c" />
              <path d="M32 25.5 38.5 32 32 38.5 25.5 32Z" fill="#f0e0b8" />
              <path d="M32 29.5 34.5 32 32 34.5 29.5 32Z" fill="#101310" />
              <path d="M29.4 3.6h5.2v5.2h-5.2zM29.4 55.2h5.2v5.2h-5.2zM3.6 29.4h5.2v5.2H3.6zM55.2 29.4h5.2v5.2h-5.2z" fill="#f0e0b8" />
            </svg>
          </div>
          <div>
            <div className="eyebrow">Siralim Atlas</div>
            <h1>Opening the archive…</h1>
            <p className="muted">Loading the 2.0 build data and source registry.</p>
          </div>
        </div>
      </div>
    );
  }
  return (
    <DataContext.Provider value={loaded}>
      <ShardContext.Provider value={shardValue}>{children}</ShardContext.Provider>
    </DataContext.Provider>
  );
}

export function useAppData(): DataContextValue {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error('useAppData must be used inside DataProvider');
  return ctx;
}

/** Optional variant for shared cards rendered in isolated SSR/tests without DataProvider. */
export function useOptionalAppData(): DataContextValue | null {
  return useContext(DataContext);
}

export interface EnsureAppDataShardsResult {
  /** All requested lazy shards are merged into `data`/`index`. */
  ready: boolean;
  loading: boolean;
  error: string | null;
  /** Increments whenever a deferred shard finishes loading (useful as a memo dependency). */
  version: number;
  retry: () => void;
}

/**
 * Requests lazy data shards on mount/change and reports their status. Callers must not read
 * deferred shards (`materials`, `scenarios`) until `ready` is true.
 */
export function useEnsureAppDataShards(required: readonly DeferredShard[]): EnsureAppDataShardsResult {
  const ctx = useContext(ShardContext);
  const key = required.join(',');
  const requiredRef = useRef(required);
  requiredRef.current = required;
  const ensure = ctx?.ensureShards;
  const retryShards = ctx?.retryShards;

  useEffect(() => {
    if (key && ensure) ensure(requiredRef.current);
  }, [ensure, key]);

  const retry = useCallback(() => {
    if (retryShards) retryShards(requiredRef.current);
  }, [retryShards]);

  // Allow isolated SSR/tests to render data panels without the provider; callers pass full data.
  if (!ctx) return { ready: true, loading: false, error: null, version: 0, retry };

  let error: string | null = null;
  for (const name of required) {
    const message = ctx.state.errors[name];
    if (message) {
      error = message;
      break;
    }
  }
  const ready = required.length === 0 || required.every((name) => !!ctx.state.loaded[name]);
  const loading = !ready && !error;

  return { ready, loading, error, version: ctx.state.version, retry };
}
