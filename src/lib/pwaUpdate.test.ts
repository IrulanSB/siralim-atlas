import { describe, expect, it, vi } from 'vitest';
import { setupPwaUpdates, type PwaServiceWorkerContainerLike, type PwaWorkerLike } from './pwaUpdate';

function makeWorker(state: string) {
  const listeners = new Map<string, Set<() => void>>();
  const worker = {
    state,
    messages: [] as unknown[],
    postMessage(message: unknown) {
      worker.messages.push(message);
    },
    addEventListener(type: string, listener: () => void) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(listener);
    },
    removeEventListener(type: string, listener: () => void) {
      listeners.get(type)?.delete(listener);
    },
    emit(type: string) {
      for (const listener of [...(listeners.get(type) ?? [])]) listener();
    },
  };
  return worker;
}

function makeContainer(opts: { controller?: PwaWorkerLike | null } = {}) {
  const containerListeners = new Map<string, Set<() => void>>();
  const regListeners = new Map<string, Set<() => void>>();
  const registration = {
    waiting: null as PwaWorkerLike | null,
    installing: null as PwaWorkerLike | null,
    addEventListener(type: string, listener: () => void) {
      if (!regListeners.has(type)) regListeners.set(type, new Set());
      regListeners.get(type)!.add(listener);
    },
    removeEventListener(type: string, listener: () => void) {
      regListeners.get(type)?.delete(listener);
    },
    emit(type: string) {
      for (const listener of [...(regListeners.get(type) ?? [])]) listener();
    },
  };
  const registered: string[] = [];
  const container: PwaServiceWorkerContainerLike = {
    controller: opts.controller === undefined ? makeWorker('activated') : opts.controller,
    async register(url) {
      registered.push(url);
      return registration;
    },
    addEventListener(type, listener) {
      if (!containerListeners.has(type)) containerListeners.set(type, new Set());
      containerListeners.get(type)!.add(listener);
    },
    removeEventListener(type, listener) {
      containerListeners.get(type)?.delete(listener);
    },
  };
  const emitControllerChange = () => {
    for (const listener of [...(containerListeners.get('controllerchange') ?? [])]) listener();
  };
  return { container, registration, registered, emitControllerChange };
}

describe('prompt-style PWA updates', () => {
  it('prompts for a waiting update and places SKIP_WAITING only from applyUpdate', async () => {
    const { container, registration, registered, emitControllerChange } = makeContainer();
    const onNeedRefresh = vi.fn();
    const reloadPage = vi.fn();
    const controller = setupPwaUpdates({
      container,
      swUrl: 'https://example.test/sw.js',
      onNeedRefresh,
      reloadPage,
    });
    await Promise.resolve();
    expect(registered).toEqual(['https://example.test/sw.js']);
    expect(onNeedRefresh).not.toHaveBeenCalled();
    expect(controller.prompted).toBe(false);

    const installing = makeWorker('installing');
    registration.installing = installing;
    registration.emit('updatefound');
    const waiting = makeWorker('installed');
    registration.waiting = waiting;
    installing.state = 'installed';
    installing.emit('statechange');
    expect(onNeedRefresh).toHaveBeenCalledTimes(1);
    expect(controller.prompted).toBe(true);
    expect(waiting.messages).toEqual([]);
    expect(reloadPage).not.toHaveBeenCalled();

    // A controllerchange from another tab activating the worker must not reload this tab.
    emitControllerChange();
    expect(reloadPage).not.toHaveBeenCalled();

    // Clicking Reload after the update is already active just reloads on the user gesture.
    controller.applyUpdate();
    expect(waiting.messages).toEqual([]);
    expect(reloadPage).toHaveBeenCalledTimes(1);
  });

  it('reloads only after the user click activates a waiting worker via controllerchange', async () => {
    const { container, registration, emitControllerChange } = makeContainer();
    const waiting = makeWorker('installed');
    registration.waiting = waiting;
    const onNeedRefresh = vi.fn();
    const reloadPage = vi.fn();
    const controller = setupPwaUpdates({
      container,
      swUrl: 'https://example.test/sw.js',
      onNeedRefresh,
      reloadPage,
    });
    await Promise.resolve();
    expect(onNeedRefresh).toHaveBeenCalledTimes(1);
    emitControllerChange();
    expect(reloadPage).not.toHaveBeenCalled();

    controller.applyUpdate();
    expect(waiting.messages).toEqual([]);
    expect(reloadPage).toHaveBeenCalledTimes(1);
  });

  it('sends SKIP_WAITING on click and reloads on the resulting controllerchange once', async () => {
    const { container, registration, emitControllerChange } = makeContainer();
    const waiting = makeWorker('installed');
    registration.waiting = waiting;
    const onNeedRefresh = vi.fn();
    const reloadPage = vi.fn();
    const controller = setupPwaUpdates({
      container,
      swUrl: 'https://example.test/sw.js',
      onNeedRefresh,
      reloadPage,
    });
    await Promise.resolve();
    expect(onNeedRefresh).toHaveBeenCalledTimes(1);
    expect(reloadPage).not.toHaveBeenCalled();

    controller.applyUpdate();
    expect(waiting.messages).toEqual([{ type: 'SKIP_WAITING' }]);
    expect(reloadPage).not.toHaveBeenCalled();
    emitControllerChange();
    expect(reloadPage).toHaveBeenCalledTimes(1);
    // Repeated controllerchange events must not schedule more reloads.
    emitControllerChange();
    expect(reloadPage).toHaveBeenCalledTimes(1);
  });

  it('never prompts on a first-time install when no older worker controls the page', async () => {
    const { container, registration } = makeContainer({ controller: null });
    const onNeedRefresh = vi.fn();
    const reloadPage = vi.fn();
    const controller = setupPwaUpdates({
      container,
      swUrl: 'https://example.test/sw.js',
      onNeedRefresh,
      reloadPage,
    });
    await Promise.resolve();
    const installing = makeWorker('installing');
    registration.installing = installing;
    registration.emit('updatefound');
    // Even if the registration reports a waiting slot during a first install, there is no
    // older controller to update from, so no prompt may appear.
    const waiting = makeWorker('installed');
    registration.waiting = waiting;
    installing.state = 'installed';
    installing.emit('statechange');
    expect(onNeedRefresh).not.toHaveBeenCalled();
    expect(controller.prompted).toBe(false);
    expect(reloadPage).not.toHaveBeenCalled();

    // A waiting worker present at registration time on a first install must also stay silent.
    const firstWaiting = makeContainer({ controller: null });
    const firstWaitingRefresh = vi.fn();
    firstWaiting.registration.waiting = makeWorker('installed');
    setupPwaUpdates({
      container: firstWaiting.container,
      swUrl: 'https://example.test/sw.js',
      onNeedRefresh: firstWaitingRefresh,
      reloadPage: vi.fn(),
    });
    await Promise.resolve();
    expect(firstWaitingRefresh).not.toHaveBeenCalled();
  });

  it('dismisses for the current worker/session without re-prompting, but a newer worker can prompt again', async () => {
    const { container, registration } = makeContainer();
    const onNeedRefresh = vi.fn();
    const onDismiss = vi.fn();
    const controller = setupPwaUpdates({
      container,
      swUrl: 'https://example.test/sw.js',
      onNeedRefresh,
      onDismiss,
      reloadPage: vi.fn(),
    });
    await Promise.resolve();
    const waiting = makeWorker('installed');
    registration.waiting = waiting;
    registration.emit('updatefound');
    registration.installing = makeWorker('installed');
    registration.emit('updatefound');
    expect(onNeedRefresh).toHaveBeenCalledTimes(1);
    expect(controller.dismissed).toBe(false);

    controller.dismiss();
    expect(controller.dismissed).toBe(true);
    expect(onDismiss).toHaveBeenCalledTimes(1);
    controller.dismiss();
    expect(onDismiss).toHaveBeenCalledTimes(1);

    // The same dismissed worker re-announcing must not nag again.
    registration.emit('updatefound');
    expect(onNeedRefresh).toHaveBeenCalledTimes(1);

    // A new incoming worker (new version) can still prompt after the earlier dismissal.
    const next = makeWorker('installed');
    registration.waiting = next;
    const nextInstalling = makeWorker('installing');
    registration.installing = nextInstalling;
    registration.emit('updatefound');
    nextInstalling.state = 'installed';
    nextInstalling.emit('statechange');
    expect(onNeedRefresh).toHaveBeenCalledTimes(2);
    expect(controller.dismissed).toBe(false);
  });

  it('suppresses prompts for the rest of the page load when already dismissed this session', async () => {
    const { container, registration } = makeContainer();
    const onNeedRefresh = vi.fn();
    registration.waiting = makeWorker('installed');
    const controller = setupPwaUpdates({
      container,
      swUrl: 'https://example.test/sw.js',
      onNeedRefresh,
      suppressPrompt: true,
      reloadPage: vi.fn(),
    });
    await Promise.resolve();
    expect(onNeedRefresh).not.toHaveBeenCalled();
    expect(controller.prompted).toBe(false);
  });

  it('does nothing without a service worker container and disposes listeners cleanly', async () => {
    const noop = setupPwaUpdates({
      container: null,
      swUrl: 'https://example.test/sw.js',
      onNeedRefresh: vi.fn(),
      reloadPage: vi.fn(),
    });
    expect(() => noop.applyUpdate()).not.toThrow();
    expect(noop.prompted).toBe(false);

    const { container, registration, emitControllerChange } = makeContainer();
    const onNeedRefresh = vi.fn();
    const reloadPage = vi.fn();
    const controller = setupPwaUpdates({
      container,
      swUrl: 'https://example.test/sw.js',
      onNeedRefresh,
      reloadPage,
    });
    controller.dispose();
    await Promise.resolve();
    const waiting = makeWorker('installed');
    registration.waiting = waiting;
    registration.emit('updatefound');
    emitControllerChange();
    expect(onNeedRefresh).not.toHaveBeenCalled();
    expect(reloadPage).not.toHaveBeenCalled();
  });
});
