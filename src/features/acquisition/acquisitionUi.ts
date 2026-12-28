/**
 * Per-build local UI state for the unified Acquisition page (never ticks — ticks live
 * on the build in `Build.acquisitionDone`). Remembers Hide done + category filter per build.
 */
import { ACQUISITION_CATEGORIES } from '../../lib/acquisition';

export interface AcquisitionUiStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface AcquisitionUiState {
  hideDone: boolean;
  category: 'all' | (typeof ACQUISITION_CATEGORIES)[number];
}

export const ACQUISITION_UI_VERSION = 1;

export function acquisitionUiKey(buildId: string): string {
  return `atlas.acquisition.ui.${encodeURIComponent(buildId)}.v1`;
}

export function defaultAcquisitionUiState(): AcquisitionUiState {
  return { hideDone: false, category: 'all' };
}

export function defaultAcquisitionUiStorage(): AcquisitionUiStorage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch {
    // Storage can be blocked (private mode / sandboxed iframe); keep UI state in memory.
  }
  return null;
}

function isCategory(value: unknown): value is AcquisitionUiState['category'] {
  return typeof value === 'string'
    && (value === 'all' || (ACQUISITION_CATEGORIES as readonly string[]).includes(value));
}

export function normalizeAcquisitionUiState(raw: unknown): AcquisitionUiState {
  const base = defaultAcquisitionUiState();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
  const src = raw as Record<string, unknown>;
  return {
    hideDone: src.hideDone === true,
    category: isCategory(src.category) ? src.category : base.category,
  };
}

export function readAcquisitionUiState(
  buildId: string,
  storage: AcquisitionUiStorage | null = defaultAcquisitionUiStorage(),
): AcquisitionUiState {
  if (!storage) return defaultAcquisitionUiState();
  try {
    const raw = storage.getItem(acquisitionUiKey(buildId));
    if (!raw) return defaultAcquisitionUiState();
    return normalizeAcquisitionUiState(JSON.parse(raw));
  } catch {
    return defaultAcquisitionUiState();
  }
}

export function writeAcquisitionUiState(
  buildId: string,
  state: AcquisitionUiState,
  storage: AcquisitionUiStorage | null = defaultAcquisitionUiStorage(),
): void {
  if (!storage) return;
  try {
    const clean = normalizeAcquisitionUiState(state);
    storage.setItem(acquisitionUiKey(buildId), JSON.stringify({ version: ACQUISITION_UI_VERSION, ...clean }));
  } catch {
    // Ignore quota / disabled storage so filters keep working in memory.
  }
}
