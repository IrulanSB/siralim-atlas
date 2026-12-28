import type { TraitSlotKind } from './types';

export interface TraitHoverTarget {
  slotIndex: number;
  kind: TraitSlotKind;
}

export interface TraitHoverStore {
  get: () => TraitHoverTarget | null;
  set: (next: TraitHoverTarget | null) => void;
  subscribe: (listener: () => void) => () => void;
}

/**
 * Tiny external store for the roster's hovered trait. Hovering a trait tile updates
 * only the Inspector preview subscriber instead of re-rendering the whole Sheet.
 */
export function createTraitHoverStore(): TraitHoverStore {
  let value: TraitHoverTarget | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set: (next) => {
      if (next === value) return;
      if (next && value && next.slotIndex === value.slotIndex && next.kind === value.kind) return;
      if (!next && !value) return;
      value = next;
      for (const listener of [...listeners]) listener();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

export const NOOP_HOVER_SUBSCRIBE = (): (() => void) => () => {};
export const NULL_HOVER_SNAPSHOT = (): TraitHoverTarget | null => null;
