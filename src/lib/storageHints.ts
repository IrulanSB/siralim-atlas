/**
 * Storage hints: automatic persistent-storage requests + install-app UX.
 *
 * Auto-persist (always on, no user toggle):
 * - `ensureAutoPersistenceBoot()` runs once per app load (app boot and Settings storage init
 *   share one module-level promise). It checks `navigator.storage.persisted()` and asks
 *   `navigator.storage.persist()` automatically when protection is not granted yet.
 * - `retryAutoPersistence('interaction' | 'save')` automatically retries after the first user
 *   interaction and after the first saved build while still not protected, capped per app load
 *   (one attempt per trigger, at most `AUTO_PERSIST_MAX_ATTEMPTS_PER_LOAD` total) so retries
 *   stay limited and non-spam. Browsers that deny, silently return false, require engagement,
 *   or do not support persistence are handled honestly; failures are never fatal.
 * - `siralim.atlas.storage.persistAsked` is still written (and remains readable) for
 *   backwards compatibility/diagnostics, but it no longer blocks automatic boot attempts.
 * - `beforeinstallprompt` capture + `promptInstallApp()` for Chromium browsers.
 * - Safari/iOS/macOS detection + contextual install steps with the explicit "back up or
 *   sync FIRST" warning (a newly installed Safari app starts with separate empty storage).
 */

export const STORAGE_PERSIST_ASKED_KEY = 'siralim.atlas.storage.persistAsked';
export const INSTALL_HINT_DISMISSED_KEY = 'siralim.atlas.storage.installHintDismissed';

/** Maximum automatic persistence attempts per app load (boot + first interaction + first save). */
export const AUTO_PERSIST_MAX_ATTEMPTS_PER_LOAD = 3;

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
// Automatic persistent storage (boot + limited retries, no user toggle)
// ---------------------------------------------------------------------------

export interface PersistManagerLike {
  persisted?: () => Promise<boolean>;
  persist?: () => Promise<boolean>;
}

export type AutoPersistResult = 'skipped' | 'granted' | 'denied' | 'unsupported';
export type PersistAutoStatus = 'protected' | 'unprotected' | 'unsupported';

export interface AutoPersistSnapshot {
  /** Latest honest browser status; `unknown` only before the first check resolves. */
  status: 'unknown' | PersistAutoStatus;
  inFlight: boolean;
  /** Coordinated automatic attempts started this app load. */
  attempts: number;
  /** Actual `navigator.storage.persist()` calls made this app load. */
  persistCalls: number;
  lastResult: AutoPersistResult | null;
}

export interface AutoPersistenceOptions {
  storage?: HintStorage | null;
  manager?: PersistManagerLike | null;
  now?: () => number;
}

export function wasPersistAsked(storage: HintStorage | null = defaultHintStorage()): boolean {
  return readPersistAsked(storage);
}

/** Writes the compatibility marker (always includes `askedAt`) before/after an attempt. */
export function markPersistAsked(
  storage: HintStorage | null = defaultHintStorage(),
  now: number = Date.now(),
  result?: string,
): void {
  const payload: { askedAt: number; result?: string } = { askedAt: now };
  if (result) payload.result = result;
  safeSet(storage, STORAGE_PERSIST_ASKED_KEY, JSON.stringify(payload));
}

/** Reads the persisted marker (`'1'` or JSON) without ever throwing. */
export function readPersistAsked(storage: HintStorage | null = defaultHintStorage()): boolean {
  const raw = safeGet(storage, STORAGE_PERSIST_ASKED_KEY);
  if (!raw) return false;
  return true;
}

function resolvePersistManager(manager: PersistManagerLike | null | undefined): PersistManagerLike | null {
  if (manager !== undefined) return manager;
  try {
    const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & { storage?: PersistManagerLike }) : null;
    return nav?.storage ?? null;
  } catch {
    return null;
  }
}

interface PersistAttemptOutcome {
  result: AutoPersistResult;
  status: PersistAutoStatus;
  calledPersist: boolean;
}

async function runPersistenceAttempt(options: {
  storage: HintStorage | null;
  manager: PersistManagerLike | null;
  now: number;
  skipPersistedCheck?: boolean;
}): Promise<PersistAttemptOutcome> {
  const { storage, manager, now } = options;
  const hasPersisted = !!manager && typeof manager.persisted === 'function';
  const hasPersist = !!manager && typeof manager.persist === 'function';
  if (!manager || (!hasPersisted && !hasPersist)) {
    markPersistAsked(storage, now, 'unsupported');
    return { result: 'unsupported', status: 'unsupported', calledPersist: false };
  }
  if (!options.skipPersistedCheck && hasPersisted) {
    try {
      if (await manager.persisted!()) {
        markPersistAsked(storage, now, 'protected');
        return { result: 'skipped', status: 'protected', calledPersist: false };
      }
    } catch {
      // Fall through to persist(): the browser is the source of truth for the final status.
    }
  }
  if (!hasPersist) {
    markPersistAsked(storage, now, 'unsupported');
    return {
      result: 'unsupported',
      status: hasPersisted ? 'unprotected' : 'unsupported',
      calledPersist: false,
    };
  }
  // Mark BEFORE calling persist() so a dismissed Firefox prompt is still recorded.
  markPersistAsked(storage, now, 'requested');
  try {
    const granted = await manager.persist!();
    const result: AutoPersistResult = granted ? 'granted' : 'denied';
    markPersistAsked(storage, now, result);
    return { result, status: granted ? 'protected' : 'unprotected', calledPersist: true };
  } catch {
    markPersistAsked(storage, now, 'denied');
    return { result: 'denied', status: 'unprotected', calledPersist: true };
  }
}

/**
 * Performs one automatic check-and-request (no legacy marker gate, no cross-load state).
 * Never throws. Returns `'skipped'` when the browser already reports persistent storage.
 */
export async function maybeAutoRequestPersistence(options: {
  storage?: HintStorage | null;
  manager?: PersistManagerLike | null;
  now?: number;
  /** Skip the initial `persisted()` re-check (used for gesture retries when known unprotected). */
  skipPersistedCheck?: boolean;
} = {}): Promise<AutoPersistResult> {
  const storage = options.storage === undefined ? defaultHintStorage() : options.storage;
  const manager = resolvePersistManager(options.manager);
  const now = options.now ?? Date.now();
  const outcome = await runPersistenceAttempt({
    storage,
    manager,
    now,
    skipPersistedCheck: options.skipPersistedCheck,
  });
  return outcome.result;
}

let autoSnapshot: AutoPersistSnapshot = {
  status: 'unknown',
  inFlight: false,
  attempts: 0,
  persistCalls: 0,
  lastResult: null,
};
let bootPromise: Promise<AutoPersistResult> | null = null;
let bootOptions: AutoPersistenceOptions = {};
let activeAttempt: Promise<AutoPersistResult> | null = null;
let triggersUsed: { interaction: boolean; save: boolean } = { interaction: false, save: false };
let interactionArmed = false;
let interactionCleanup: (() => void) | null = null;
const autoPersistListeners = new Set<() => void>();

function updateAutoSnapshot(patch: Partial<AutoPersistSnapshot>): void {
  const next = { ...autoSnapshot, ...patch };
  if (next.status === autoSnapshot.status
    && next.inFlight === autoSnapshot.inFlight
    && next.attempts === autoSnapshot.attempts
    && next.persistCalls === autoSnapshot.persistCalls
    && next.lastResult === autoSnapshot.lastResult) {
    return;
  }
  autoSnapshot = next;
  for (const listener of [...autoPersistListeners]) {
    try { listener(); } catch { /* independent listeners */ }
  }
}

export function getAutoPersistSnapshot(): AutoPersistSnapshot {
  return autoSnapshot;
}

export function subscribeAutoPersist(listener: () => void): () => void {
  autoPersistListeners.add(listener);
  return () => { autoPersistListeners.delete(listener); };
}

function startCoordinatedAttempt(
  options: AutoPersistenceOptions,
  skipPersistedCheck: boolean,
): Promise<AutoPersistResult> {
  const storage = options.storage === undefined ? defaultHintStorage() : options.storage;
  const manager = resolvePersistManager(options.manager);
  const now = options.now ? options.now() : Date.now();
  updateAutoSnapshot({ inFlight: true, attempts: autoSnapshot.attempts + 1 });
  const attempt = (async (): Promise<AutoPersistResult> => {
    try {
      const outcome = await runPersistenceAttempt({ storage, manager, now, skipPersistedCheck });
      updateAutoSnapshot({
        status: outcome.status,
        lastResult: outcome.result,
        persistCalls: autoSnapshot.persistCalls + (outcome.calledPersist ? 1 : 0),
        inFlight: false,
      });
      return outcome.result;
    } catch {
      // runPersistenceAttempt never throws; keep the coordinator non-fatal regardless.
      updateAutoSnapshot({ inFlight: false, lastResult: 'denied' });
      return 'denied';
    }
  })();
  activeAttempt = attempt;
  void attempt.finally(() => {
    if (activeAttempt === attempt) activeAttempt = null;
  });
  return attempt;
}

function cleanupInteractionRetry(): void {
  if (interactionCleanup) {
    try { interactionCleanup(); } catch { /* ignore */ }
    interactionCleanup = null;
  }
}

function armInteractionRetry(): void {
  if (interactionArmed) return;
  try {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
  } catch {
    return;
  }
  interactionArmed = true;
  const host = window;
  const events: Array<'pointerdown' | 'keydown' | 'touchstart'> = ['pointerdown', 'keydown', 'touchstart'];
  const onFirstInteraction = () => {
    cleanupInteractionRetry();
    void retryAutoPersistence('interaction');
  };
  const addOptions: AddEventListenerOptions = { capture: true, passive: true, once: true };
  const removeOptions: EventListenerOptions = { capture: true };
  for (const type of events) host.addEventListener(type, onFirstInteraction, addOptions);
  interactionCleanup = () => {
    for (const type of events) host.removeEventListener(type, onFirstInteraction, removeOptions);
  };
}

/**
 * Requests persistent storage automatically on app boot — once per app load. Safe to call
 * from multiple mounts (always returns the same promise); never throws.
 */
export function ensureAutoPersistenceBoot(options: AutoPersistenceOptions = {}): Promise<AutoPersistResult> {
  if (!bootPromise) {
    bootOptions = { ...options };
    if (autoSnapshot.status === 'unknown' && !activeAttempt) {
      bootPromise = startCoordinatedAttempt(bootOptions, false);
    } else {
      bootPromise = Promise.resolve(autoSnapshot.lastResult ?? 'skipped');
    }
    armInteractionRetry();
  }
  return bootPromise;
}

/**
 * Automatic retry after the first user interaction or first saved build while the browser
 * still has not granted persistence. Limited to one attempt per trigger and
 * `AUTO_PERSIST_MAX_ATTEMPTS_PER_LOAD` total per app load. Never throws.
 */
export async function retryAutoPersistence(
  reason: 'interaction' | 'save',
  options: AutoPersistenceOptions = {},
): Promise<AutoPersistResult> {
  if (!bootPromise) ensureAutoPersistenceBoot(options);
  try { await bootPromise; } catch { /* non-fatal */ }
  const opts = bootOptions;
  if (autoSnapshot.status !== 'unprotected') return 'skipped';
  if (triggersUsed[reason]) return 'skipped';
  if (autoSnapshot.attempts >= AUTO_PERSIST_MAX_ATTEMPTS_PER_LOAD) return 'skipped';
  if (activeAttempt) return 'skipped';
  triggersUsed = { ...triggersUsed, [reason]: true };
  // Gesture retries call persist() synchronously (before any await) when already known
  // unprotected so browsers that require user engagement get the best chance to grant it.
  const skipPersistedCheck = reason === 'interaction';
  return startCoordinatedAttempt(opts, skipPersistedCheck);
}

/** Test hook: resets the per-app-load boot/retry coordinator and listeners. */
export function resetAutoPersistenceForTests(): void {
  cleanupInteractionRetry();
  interactionArmed = false;
  triggersUsed = { interaction: false, save: false };
  bootPromise = null;
  bootOptions = {};
  activeAttempt = null;
  autoSnapshot = { status: 'unknown', inFlight: false, attempts: 0, persistCalls: 0, lastResult: null };
  autoPersistListeners.clear();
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
