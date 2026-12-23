/**
 * "Check updates" service-worker probe used by the command palette.
 * Mirrors the Settings update check so both report the same plain messages.
 */

export type UpdateCheckStatus = 'unavailable' | 'no-registration' | 'update-found' | 'up-to-date' | 'error';

export interface UpdateCheckResult {
  status: UpdateCheckStatus;
  message: string;
}

export interface ServiceWorkerRegistrationLike {
  update(): Promise<void>;
  installing?: unknown;
  waiting?: unknown;
}

export interface ServiceWorkerContainerLike {
  getRegistration(): Promise<ServiceWorkerRegistrationLike | undefined>;
}

export interface UpdateCheckDeps {
  serviceWorker?: ServiceWorkerContainerLike | null;
}

function defaultServiceWorker(): ServiceWorkerContainerLike | null {
  try {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      return (navigator as unknown as { serviceWorker?: ServiceWorkerContainerLike }).serviceWorker ?? null;
    }
  } catch {
    // navigator unavailable
  }
  return null;
}

export async function checkForUpdates(deps: UpdateCheckDeps = {}): Promise<UpdateCheckResult> {
  const sw = deps.serviceWorker === undefined ? defaultServiceWorker() : deps.serviceWorker;
  if (!sw) {
    return { status: 'unavailable', message: 'Updates are not available in this browser.' };
  }
  try {
    const registration = await sw.getRegistration();
    if (!registration) {
      return { status: 'no-registration', message: 'Offline cache is not active in this session.' };
    }
    await registration.update();
    const pending = Boolean(registration.installing || registration.waiting);
    return pending
      ? { status: 'update-found', message: 'Update found. It installs in the background.' }
      : { status: 'up-to-date', message: 'Up to date.' };
  } catch {
    return { status: 'error', message: 'Could not check for updates right now.' };
  }
}
