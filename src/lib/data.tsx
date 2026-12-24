import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { AppData, DataIndexes } from './types';
import { buildIndexes, getClaims, loadAppData } from './sim/dataCore';

export { buildIndexes, getClaims, loadAppData };

interface DataContextValue {
  data: AppData;
  index: DataIndexes;
}

const DataContext = createContext<DataContextValue | null>(null);

export function DataProvider({ children }: { children: React.ReactNode }) {
  const [data, setData] = useState<AppData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadAppData()
      .then((d) => { if (!cancelled) setData(d); })
      .catch((err) => { if (!cancelled) setError(err instanceof Error ? err.message : String(err)); });
    return () => { cancelled = true; };
  }, []);

  const index = useMemo(() => (data ? buildIndexes(data) : null), [data]);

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
  if (!data || !index) {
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
  return <DataContext.Provider value={{ data, index }}>{children}</DataContext.Provider>;
}

export function useAppData(): DataContextValue {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error('useAppData must be used inside DataProvider');
  return ctx;
}
