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

function makeContainer() {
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
