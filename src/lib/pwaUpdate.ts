export interface PwaWorkerLike {
  state?: string;
  postMessage(message: unknown): void;
  addEventListener?(type: string, listener: () => void): void;
  removeEventListener?(type: string, listener: () => void): void;
}

export interface PwaRegistrationLike {
  waiting: PwaWorkerLike | null;
  installing: PwaWorkerLike | null;
  addEventListener(type: string, listener: () => void): void;
  removeEventListener?(type: string, listener: () => void): void;
}

export interface PwaServiceWorkerContainerLike {
  /** The active worker already controlling this page; null/undefined on a first-time install. */
  controller?: PwaWorkerLike | null;
  register(url: string): Promise<PwaRegistrationLike>;
  addEventListener(type: string, listener: () => void): void;
  removeEventListener?(type: string, listener: () => void): void;
}

export interface PwaUpdateOptions {
  container: PwaServiceWorkerContainerLike | null | undefined;
  swUrl: string;
  /** Called once when a newer service worker is installed and waiting. */
  onNeedRefresh: () => void;
  /** Only called after the user accepts the update (or when another tab already activated it). */
  reloadPage: () => void;
  /** Session-level dismissal: when true, never prompt during this page load. */
  suppressPrompt?: boolean;
  /** Called when the user dismisses the update prompt (for session-level persistence). */
  onDismiss?: () => void;
}

export interface PwaUpdateController {
  /** User gesture: activate the waiting worker (SKIP_WAITING) then reload this tab only. */
  applyUpdate(): void;
  /** User gesture: dismiss this prompt (no reload, no answer for this session). */
  dismiss(): void;
  dispose(): void;
  readonly prompted: boolean;
  readonly dismissed: boolean;
}

/**
 * Prompt-style service-worker update plumbing. The generated Workbox worker waits on
 * install (skipWaiting is not called automatically) and listens for a SKIP_WAITING message.
 * This helper never reloads on controllerchange alone — only after applyUpdate() arms it.
 *
 * First-time installs never prompt: a prompt requires an older worker already controlling
 * this page plus a newer worker waiting/installing. Dismissing suppresses the prompt for
 * the current worker (and the caller can remember it for the browser session), while a
 * genuinely new waiting worker can prompt again.
 */
export function setupPwaUpdates(options: PwaUpdateOptions): PwaUpdateController {
  const { container } = options;
  let disposed = false;
  let prompted = false;
  let dismissed = false;
  let suppressPrompt = options.suppressPrompt === true;
  let reloadArmed = false;
  let reloadScheduled = false;
  let updateAlreadyActive = false;
  let registration: PwaRegistrationLike | null = null;
  let waitingWorker: PwaWorkerLike | null = null;
  let shownWorker: PwaWorkerLike | null = null;
  let updateFoundListener: (() => void) | null = null;
  let trackedWorker: PwaWorkerLike | null = null;
  let workerStateListener: (() => void) | null = null;
  const dismissedWorkers = new WeakSet<object>();

  const hasOlderController = () => !!container?.controller;

  const maybePrompt = (worker: PwaWorkerLike | null) => {
    if (disposed || !worker || suppressPrompt || dismissedWorkers.has(worker)) return;
    // Never prompt on a first-time install: without an existing controller there is no older
    // version to update from (the installing worker is simply taking control for the first time).
    if (!hasOlderController()) return;
    if (shownWorker === worker) return;
    shownWorker = worker;
    waitingWorker = worker;
    dismissed = false;
    prompted = true;
    options.onNeedRefresh();
  };

  const reloadOnce = () => {
    if (disposed || reloadScheduled) return;
    reloadScheduled = true;
    options.reloadPage();
  };

  // A controllerchange without a click (e.g. another tab accepted the update) must not
  // reload this tab; it only means a later click can reload straight into the active worker.
  const onControllerChange = () => {
    if (reloadArmed) {
      reloadOnce();
      return;
    }
    updateAlreadyActive = true;
    waitingWorker = null;
  };

  const detachTrackedWorker = () => {
    if (trackedWorker && workerStateListener) {
      trackedWorker.removeEventListener?.('statechange', workerStateListener);
    }
    trackedWorker = null;
    workerStateListener = null;
  };

  const trackWorker = (worker: PwaWorkerLike | null) => {
    detachTrackedWorker();
    if (!worker) return;
    trackedWorker = worker;
    workerStateListener = () => {
      if (disposed) return;
      if (worker.state === 'installed' && registration?.waiting) {
        maybePrompt(registration.waiting);
      }
    };
    worker.addEventListener?.('statechange', workerStateListener);
    if (worker.state === 'installed' && registration?.waiting) {
      maybePrompt(registration.waiting);
    }
  };

  const onUpdateFound = () => {
    if (registration?.installing) trackWorker(registration.installing);
  };

  if (container) {
    container.addEventListener('controllerchange', onControllerChange);
    void container.register(options.swUrl).then((reg) => {
      if (disposed) return;
      registration = reg;
      if (reg.waiting) maybePrompt(reg.waiting);
      updateFoundListener = onUpdateFound;
      reg.addEventListener('updatefound', updateFoundListener);
      if (reg.installing && !reg.waiting) trackWorker(reg.installing);
    }).catch(() => {
      // Offline/blocked registration must never break the app.
    });
  }

  return {
    get prompted() {
      return prompted;
    },
    get dismissed() {
      return dismissed;
    },
    applyUpdate() {
      if (disposed) return;
      const target = updateAlreadyActive ? null : (waitingWorker ?? registration?.waiting ?? null);
      reloadArmed = true;
      if (!target) {
        reloadOnce();
        return;
      }
      try {
        target.postMessage({ type: 'SKIP_WAITING' });
      } catch {
        reloadOnce();
      }
    },
    dismiss() {
      if (disposed || dismissed) return;
      if (shownWorker) dismissedWorkers.add(shownWorker);
      shownWorker = null;
      dismissed = true;
      options.onDismiss?.();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      container?.removeEventListener?.('controllerchange', onControllerChange);
      if (registration && updateFoundListener) registration.removeEventListener?.('updatefound', updateFoundListener);
      detachTrackedWorker();
    },
  };
}
