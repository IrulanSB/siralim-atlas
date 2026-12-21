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
          <div className="boot-mark">A</div>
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
