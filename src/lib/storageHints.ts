/**
 * v4.8 storage hints: automatic one-time persistence request + install-app UX.
 *
 * - `maybeAutoRequestPersistence`: called once after the first saved user build (never on
 *   page load); skips when already persisted/unsupported/already asked and remembers the
 *   attempt in `siralim.atlas.storage.persistAsked`.
 * - `beforeinstallprompt` capture + `promptInstallApp()` for Chromium browsers.
 * - Safari/iOS/macOS detection + contextual install steps with the explicit "back up or
 *   sync FIRST" warning (a newly installed Safari app starts with separate empty storage).
 */

export const STORAGE_PERSIST_ASKED_KEY = 'siralim.atlas.storage.persistAsked';
export const INSTALL_HINT_DISMISSED_KEY = 'siralim.atlas.storage.installHintDismissed';

export interface HintStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

function defaultHintStorage(): HintStorage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch {
    // hardened storage
  }
  return null;
}

function safeGet(storage: HintStorage | null, key: string): string | null {
  if (!storage) return null;
  try { return storage.getItem(key); } catch { return null; }
}

function safeSet(storage: HintStorage | null, key: string, value: string): void {
  if (!storage) return;
  try { storage.setItem(key, value); } catch { /* ignore */ }
}

// ---------------------------------------------------------------------------
// Auto-protect (persist) once after first saved build
// ---------------------------------------------------------------------------

export interface PersistManagerLike {
  persisted?: () => Promise<boolean>;
  persist?: () => Promise<boolean>;
}

export type AutoPersistResult = 'skipped' | 'granted' | 'denied' | 'unsupported';

export function wasPersistAsked(storage: HintStorage | null = defaultHintStorage()): boolean {
  return readPersistAsked(storage);
}

export function markPersistAsked(storage: HintStorage | null = defaultHintStorage(), now: number = Date.now()): void {
  safeSet(storage, STORAGE_PERSIST_ASKED_KEY, JSON.stringify({ askedAt: now }));
}

/** Normalizes the stored pref (`'1'` or JSON marker) without ever throwing. */
export function readPersistAsked(storage: HintStorage | null = defaultHintStorage()): boolean {
  const raw = safeGet(storage, STORAGE_PERSIST_ASKED_KEY);
  if (!raw) return false;
  return true;
}

export function shouldAutoRequestPersistence(
  storage: HintStorage | null,
  savedBuildCount: number,
): boolean {
  if (!Number.isFinite(savedBuildCount) || savedBuildCount <= 0) return false;
  return !readPersistAsked(storage);
}

/**
 * Requests `navigator.storage.persist()` at most once per device. Marks the attempt BEFORE
 * calling persist so a dismissed Firefox prompt is not re-shown on every launch. Never throws.
 */
export async function maybeAutoRequestPersistence(options: {
  storage?: HintStorage | null;
  manager?: PersistManagerLike | null;
  now?: number;
} = {}): Promise<AutoPersistResult> {
  const storage = options.storage === undefined ? defaultHintStorage() : options.storage;
  if (readPersistAsked(storage)) return 'skipped';
  let manager = options.manager;
  if (manager === undefined) {
    try {
      const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & { storage?: PersistManagerLike }) : null;
      manager = nav?.storage ?? null;
    } catch {
      manager = null;
    }
  }
  if (!manager || typeof manager.persist !== 'function') {
    markPersistAsked(storage, options.now ?? Date.now());
    return 'unsupported';
  }
  try {
    if (typeof manager.persisted === 'function') {
      const already = await manager.persisted().catch(() => false);
      if (already) {
        markPersistAsked(storage, options.now ?? Date.now());
        return 'skipped';
      }
    }
  } catch {
    // fall through to persist attempt
  }
  markPersistAsked(storage, options.now ?? Date.now());
  try {
    const granted = await manager.persist();
    return granted ? 'granted' : 'denied';
  } catch {
    return 'denied';
  }
}

// ---------------------------------------------------------------------------
// Install prompt capture (Chromium beforeinstallprompt) + Safari/iOS hints
// ---------------------------------------------------------------------------

export interface BeforeInstallPromptEventLike extends Event {
  prompt: () => Promise<void>;
  userChoice?: Promise<{ outcome: 'accepted' | 'dismissed'; platform?: string }>;
}

export interface InstallPromptState {
  canPrompt: boolean;
  installed: boolean;
  platform: InstallPlatform;
}

export type InstallPlatform = 'ios-safari' | 'macos-safari' | 'chromium' | 'other';

export interface InstallHintContent {
  title: string;
  steps: string[];
  warning: string;
}

let deferredPrompt: BeforeInstallPromptEventLike | null = null;
let appInstalledFlag = false;
const installListeners = new Set<() => void>();
let cachedInstallSnapshot: InstallPromptState | null = null;

function notifyInstallListeners(): void {
  cachedInstallSnapshot = null;
  for (const listener of [...installListeners]) {
    try { listener(); } catch { /* independent listeners */ }
  }
}

export function subscribeInstallPrompt(listener: () => void): () => void {
  installListeners.add(listener);
  return () => { installListeners.delete(listener); };
}

/** Pure UA/platform detection for install UX (testable with explicit strings). */
export function detectInstallPlatform(input: {
  userAgent?: string;
  platform?: string;
  maxTouchPoints?: number;
}): InstallPlatform {
  const ua = input.userAgent ?? '';
  const platform = input.platform ?? '';
  const touch = input.maxTouchPoints ?? 0;
  const iOS = /iPad|iPhone|iPod/i.test(ua) || (/Macintosh/i.test(ua) && touch > 1) || (/Mac/i.test(platform) && touch > 1 && /Mobile/i.test(ua));
  const safari = /Safari/i.test(ua) && !/Chrome|CriOS|Chromium|Edg|EdgiOS|FxiOS|Firefox|Android/i.test(ua);
  if (iOS && safari) return 'ios-safari';
  const macOS = /Macintosh|Mac OS X/i.test(ua) || /^Mac/i.test(platform);
  if (macOS && safari) return 'macos-safari';
  if (/Chrome|Chromium|Edg\//i.test(ua) && !/CriOS|EdgiOS|FxiOS/i.test(ua)) return 'chromium';
  return 'other';
}

export function isStandaloneDisplayMode(): boolean {
  try {
    if (typeof window === 'undefined') return false;
    const nav = navigator as Navigator & { standalone?: boolean };
    if (nav.standalone === true) return true;
    if (typeof window.matchMedia === 'function') {
      return window.matchMedia('(display-mode: standalone)').matches || window.matchMedia('(display-mode: minimal-ui)').matches;
    }
  } catch {
    // ignore
  }
  return false;
}

export function getInstallPromptState(): InstallPromptState {
  if (cachedInstallSnapshot) return cachedInstallSnapshot;
  const platform = detectInstallPlatform({
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
    platform: typeof navigator !== 'undefined' ? (navigator as Navigator & { platform?: string }).platform ?? '' : '',
    maxTouchPoints: typeof navigator !== 'undefined' ? navigator.maxTouchPoints ?? 0 : 0,
  });
  cachedInstallSnapshot = {
    canPrompt: deferredPrompt !== null && !appInstalledFlag,
    installed: appInstalledFlag || isStandaloneDisplayMode(),
    platform,
  };
  return cachedInstallSnapshot;
}

/** Snapshot stable for useSyncExternalStore (same object until an install event fires). */
export function getInstallPromptSnapshot(): InstallPromptState {
  return getInstallPromptState();
}

export interface InstallPromptTarget {
  addEventListener(type: string, listener: (event: Event) => void): void;
  removeEventListener(type: string, listener: (event: Event) => void): void;
}

/** Captures `beforeinstallprompt` early (call at app boot) + refreshes on `appinstalled`. */
export function initInstallPromptCapture(target?: InstallPromptTarget | null): () => void {
  const host: InstallPromptTarget | null = target !== undefined
    ? target
    : (typeof window !== 'undefined' ? window : null);
  if (!host) return () => {};
  const onBeforeInstall = (event: Event) => {
    const promptEvent = event as BeforeInstallPromptEventLike;
    // Keep the event so the Storage Health button can trigger the native prompt later.
    if (typeof promptEvent.preventDefault === 'function') promptEvent.preventDefault();
    deferredPrompt = promptEvent;
    notifyInstallListeners();
  };
  const onInstalled = () => {
    deferredPrompt = null;
    appInstalledFlag = true;
    notifyInstallListeners();
  };
  host.addEventListener('beforeinstallprompt', onBeforeInstall);
  host.addEventListener('appinstalled', onInstalled);
  return () => {
    host.removeEventListener('beforeinstallprompt', onBeforeInstall);
    host.removeEventListener('appinstalled', onInstalled);
  };
}

let captureInitialized = false;

/** Registers the global `beforeinstallprompt`/`appinstalled` listeners exactly once. */
export function ensureInstallPromptCapture(): () => void {
  if (typeof window === 'undefined' || captureInitialized) return () => {};
  captureInitialized = true;
  const cleanup = initInstallPromptCapture(window);
  return () => {
    cleanup();
    captureInitialized = false;
  };
}

/** Test hook: reset the once-only capture flag. */
export function resetInstallPromptCaptureForTests(): void {
  captureInitialized = false;
}

export async function promptInstallApp(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  const event = deferredPrompt;
  if (!event) return 'unavailable';
  try {
    await event.prompt();
    const choice = await event.userChoice;
    deferredPrompt = null;
    appInstalledFlag = choice?.outcome === 'accepted';
    notifyInstallListeners();
    return choice?.outcome === 'accepted' ? 'accepted' : 'dismissed';
  } catch {
    deferredPrompt = null;
    notifyInstallListeners();
    return 'unavailable';
  }
}

export function resetInstallPromptForTests(): void {
  deferredPrompt = null;
  appInstalledFlag = false;
  notifyInstallListeners();
}

const SAFARI_BACKUP_WARNING = 'Back up or sync your builds FIRST — a newly installed Safari app starts with separate, empty storage.';

export function getInstallHintContent(platform: InstallPlatform): InstallHintContent | null {
  if (platform === 'ios-safari') {
    return {
      title: 'Install on iPhone / iPad (Safari)',
      steps: ['Tap the Share button in Safari.', 'Choose “Add to Home Screen”.', 'Tap “Add” to finish.'],
      warning: SAFARI_BACKUP_WARNING,
    };
  }
  if (platform === 'macos-safari') {
    return {
      title: 'Install on Mac (Safari)',
      steps: ['Open the File menu in Safari.', 'Choose “Add to Dock”.', 'Click “Add” to finish.'],
      warning: SAFARI_BACKUP_WARNING,
    };
  }
  return null;
}

export function isInstallHintDismissed(storage: HintStorage | null = defaultHintStorage()): boolean {
  return safeGet(storage, INSTALL_HINT_DISMISSED_KEY) !== null;
}

export function dismissInstallHint(storage: HintStorage | null = defaultHintStorage(), now: number = Date.now()): void {
  safeSet(storage, INSTALL_HINT_DISMISSED_KEY, JSON.stringify({ dismissedAt: now }));
}

/** True when the one-time Safari/iOS hint banner should be offered after the first saved build. */
export function shouldShowInstallHintBanner(
  platform: InstallPlatform,
  storage: HintStorage | null,
  savedBuildCount: number,
  installed = false,
): boolean {
  if (installed || savedBuildCount <= 0) return false;
  if (platform !== 'ios-safari' && platform !== 'macos-safari') return false;
  return !isInstallHintDismissed(storage);
}
