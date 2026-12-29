import React from 'react';
import ReactDOM from 'react-dom/client';
import './styles/base.css';
import './styles/shell.css';
import App from './App';
import { UpdatePrompt } from './components/UpdatePrompt';
import { runStartupStorageCleanup, freeIndexedDbSpaceSafely } from './lib/storageCleanup';
import './styles/pob.css';
import './styles/motion.css';
import './styles/obsidian.css';

// Early synchronous cleanup: free legacy optimizer results / legacy API caches before render
// so an already-full localStorage can save builds again. Never deletes builds or receipts.
try {
  runStartupStorageCleanup(window.localStorage);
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
