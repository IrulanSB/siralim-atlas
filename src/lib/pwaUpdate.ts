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
}

export interface PwaUpdateController {
  /** User gesture: activate the waiting worker (SKIP_WAITING) then reload this tab only. */
  applyUpdate(): void;
  dispose(): void;
  readonly prompted: boolean;
}

/**
 * Prompt-style service-worker update plumbing. The generated Workbox worker waits on
 * install (skipWaiting is not called automatically) and listens for a SKIP_WAITING message.
 * This helper never reloads on controllerchange alone — only after applyUpdate() arms it.
 */
export function setupPwaUpdates(options: PwaUpdateOptions): PwaUpdateController {
  const { container } = options;
  let disposed = false;
  let prompted = false;
  let reloadArmed = false;
  let reloadScheduled = false;
  let updateAlreadyActive = false;
  let registration: PwaRegistrationLike | null = null;
  let waitingWorker: PwaWorkerLike | null = null;
  let updateFoundListener: (() => void) | null = null;
  let trackedWorker: PwaWorkerLike | null = null;
  let workerStateListener: (() => void) | null = null;

  const promptOnce = () => {
    if (disposed || prompted) return;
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
        waitingWorker = registration.waiting;
        promptOnce();
      }
    };
    worker.addEventListener?.('statechange', workerStateListener);
    if (worker.state === 'installed' && registration?.waiting) {
      waitingWorker = registration.waiting;
      promptOnce();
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
      if (reg.waiting) {
        waitingWorker = reg.waiting;
        promptOnce();
      }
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
    dispose() {
      if (disposed) return;
      disposed = true;
      container?.removeEventListener?.('controllerchange', onControllerChange);
      if (registration && updateFoundListener) registration.removeEventListener?.('updatefound', updateFoundListener);
      detachTrackedWorker();
    },
  };
}
