/**
 * Shared "last backup export" timestamp used by Settings and the Command Palette reminder.
 */
export const LAST_EXPORT_KEY = 'siralim.atlas.settings.lastExport';

export interface LastExportStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function safeGet(storage: LastExportStorage | null | undefined, key: string): string | null {
  if (!storage) return null;
  try { return storage.getItem(key); } catch { return null; }
}

export function readLastExport(storage: LastExportStorage | null | undefined): string | null {
  const raw = safeGet(storage, LAST_EXPORT_KEY);
  if (!raw) return null;
  return Number.isFinite(Date.parse(raw)) ? raw : null;
}

export function writeLastExport(
  storage: LastExportStorage | null | undefined,
  when: Date | string = new Date(),
): string | null {
  const iso = typeof when === 'string' ? when : when.toISOString();
  if (!Number.isFinite(Date.parse(iso))) return null;
  if (storage) {
    try { storage.setItem(LAST_EXPORT_KEY, iso); } catch { /* ignore */ }
  }
  return iso;
}
