import React from 'react';
import ReactDOM from 'react-dom/client';
import './styles/base.css';
import './styles/shell.css';
import App from './App';
import { UpdatePrompt } from './components/UpdatePrompt';
import { cleanupLegacyStorage, freeIndexedDbSpaceSafely } from './lib/storageCleanup';
import './styles/pob.css';
import './styles/motion.css';
import './styles/obsidian.css';

// Early synchronous cleanup before hydration/render: free legacy optimizer results / legacy API
// caches so an already-full localStorage can still hold fallback builds. Orphan per-build keys
// are pruned by the async build-store hydration once the authoritative build ids are known
// (IndexedDB or localStorage fallback). Never deletes builds, corrupt backup or receipts.
try {
  cleanupLegacyStorage(window.localStorage, { removeLegacy: true, removePickerMemory: false });
} catch {
  // Blocked/hardened storage: nothing to clean.
}
// Hydrate IndexedDB receipt snapshots (memory fallback in private mode; never localStorage).
void import('./lib/submissions').then((m) => m.hydrateReceiptSnapshots()).catch(() => {});
// Prune expired IndexedDB API cache entries / terminal optimizer job records asynchronously.
void freeIndexedDbSpaceSafely({ expiredCacheOnly: true });

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
    <UpdatePrompt />
  </React.StrictMode>,
);
