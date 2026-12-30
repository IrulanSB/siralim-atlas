/** Tiny global toast event store for app-wide notices (save recovery, errors, undo actions). */

export type GlobalToastTone = 'info' | 'error';

export interface GlobalToastAction {
  /** Visible button label (short verb, e.g. "Undo"). */
  label: string;
  /** Accessible label; defaults to `label`. */
  ariaLabel?: string;
  /** Runs after dismissing the toast when the action button is clicked. */
  onClick: () => void;
}

export interface GlobalToastMessage {
  id: number;
  message: string;
  tone: GlobalToastTone;
  action?: GlobalToastAction;
  /** Optional auto-dismiss duration (ms). */
  durationMs?: number;
}

export interface GlobalToastOptions {
  tone?: GlobalToastTone;
  action?: GlobalToastAction;
  durationMs?: number;
}

let seq = 0;
let current: GlobalToastMessage | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of [...listeners]) {
    try { listener(); } catch { /* listeners are independent */ }
  }
}

export function showGlobalToast(message: string, options: GlobalToastOptions = {}): GlobalToastMessage {
  const text = String(message ?? '').trim();
  seq += 1;
  current = {
    id: seq,
    message: text,
    tone: options.tone ?? 'info',
    ...(options.action ? { action: options.action } : {}),
    ...(typeof options.durationMs === 'number' && Number.isFinite(options.durationMs)
      ? { durationMs: options.durationMs }
      : {}),
  };
  emit();
  return current;
}

export function dismissGlobalToast(id?: number): void {
  if (!current) return;
  if (id !== undefined && current.id !== id) return;
  current = null;
  emit();
}

export function getGlobalToastSnapshot(): GlobalToastMessage | null {
  return current;
}

export function subscribeGlobalToast(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Auto-dismiss duration for a toast (explicit duration, else 8s errors/actions, 6s info). */
export function globalToastDurationMs(toast: GlobalToastMessage): number {
  if (typeof toast.durationMs === 'number' && Number.isFinite(toast.durationMs) && toast.durationMs > 0) {
    return toast.durationMs;
  }
  if (toast.tone === 'error' || toast.action) return 8000;
  return 6000;
}

/** Test helper: clear the current toast and listeners' snapshot without touching subscribers. */
export function resetGlobalToastForTests(): void {
  current = null;
  emit();
}
