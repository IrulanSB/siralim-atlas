import { describe, expect, it } from 'vitest';
import {
  checkForUpdates,
  type ServiceWorkerContainerLike,
  type ServiceWorkerRegistrationLike,
} from './updateCheck';

function container(registration: ServiceWorkerRegistrationLike | undefined): ServiceWorkerContainerLike {
  return { getRegistration: async () => registration };
}

describe('palette "Check updates" probe', () => {
  it('reports when service workers are unavailable or not registered', async () => {
    await expect(checkForUpdates({ serviceWorker: null })).resolves.toEqual({
      status: 'unavailable',
      message: 'Updates are not available in this browser.',
    });
    await expect(checkForUpdates({ serviceWorker: container(undefined) })).resolves.toEqual({
      status: 'no-registration',
      message: 'Offline cache is not active in this session.',
    });
  });

  it('reports up-to-date and update-found from the registration state', async () => {
    let updated = 0;
    const idle: ServiceWorkerRegistrationLike = { update: async () => { updated += 1; } };
    await expect(checkForUpdates({ serviceWorker: container(idle) })).resolves.toEqual({
      status: 'up-to-date',
      message: 'Up to date.',
    });
    expect(updated).toBe(1);

    const waiting: ServiceWorkerRegistrationLike = {
      update: async () => {},
      waiting: { state: 'installed' },
    };
    await expect(checkForUpdates({ serviceWorker: container(waiting) })).resolves.toEqual({
      status: 'update-found',
      message: 'Update found. It installs in the background.',
    });

    const installing: ServiceWorkerRegistrationLike = {
      update: async () => {},
      installing: { state: 'installing' },
    };
    await expect(checkForUpdates({ serviceWorker: container(installing) })).resolves.toEqual({
      status: 'update-found',
      message: 'Update found. It installs in the background.',
    });
  });

  it('reports failures from getRegistration or update as a soft error', async () => {
    const broken: ServiceWorkerContainerLike = {
      getRegistration: async () => { throw new Error('nope'); },
    };
    await expect(checkForUpdates({ serviceWorker: broken })).resolves.toEqual({
      status: 'error',
      message: 'Could not check for updates right now.',
    });

    const failingUpdate = container({ update: async () => { throw new Error('offline'); } });
    await expect(checkForUpdates({ serviceWorker: failingUpdate })).resolves.toEqual({
      status: 'error',
      message: 'Could not check for updates right now.',
    });
  });
});
