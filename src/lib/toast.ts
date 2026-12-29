/** Tiny global toast event store for app-wide notices (save recovery, errors). */

export type GlobalToastTone = 'info' | 'error';

export interface GlobalToastMessage {
  id: number;
  message: string;
  tone: GlobalToastTone;
}

let seq = 0;
let current: GlobalToastMessage | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of [...listeners]) {
    try { listener(); } catch { /* listeners are independent */ }
  }
}

export function showGlobalToast(message: string, options: { tone?: GlobalToastTone } = {}): GlobalToastMessage {
  const text = String(message ?? '').trim();
  seq += 1;
  current = { id: seq, message: text, tone: options.tone ?? 'info' };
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

/** Test helper: clear the current toast and listeners' snapshot without touching subscribers. */
export function resetGlobalToastForTests(): void {
  current = null;
  emit();
}
