/** Shared deterministic helpers for Advisor items, hashes and ordering. */
import {
  ADVICE_CATEGORY_ORDER, ADVICE_PRIORITY_RANK, ADVICE_PRIORITY_TIER,
  type AdviceItem, type AdvisorCounts, type AdvisorConfidence, type AdvisorPriority,
} from './types';

export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((v) => stableStringify(v)).join(',')}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).filter((k) => obj[k] !== undefined).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`;
}

export function hashText(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export interface AdviceItemInput {
  id: string;
  category: AdviceItem['category'];
  priority: AdvisorPriority;
  scope: AdviceItem['scope'];
  slotIndex?: number;
  title: string;
  reason: string;
  confidence: AdvisorConfidence;
  evidence: AdviceItem['evidence'];
  actions: AdviceItem['actions'];
}

/** Compute the evidence hash used for per-build dismissals. */
export function adviceEvidenceHash(item: Omit<AdviceItem, 'evidenceHash' | 'tier'>): string {
  return hashText(stableStringify({
    id: item.id,
    category: item.category,
    priority: item.priority,
    scope: item.scope,
    slotIndex: item.slotIndex ?? null,
    title: item.title,
    reason: item.reason,
    confidence: item.confidence,
    evidence: item.evidence,
    actions: item.actions.map((a) => a.id),
  }));
}

export function makeAdviceItem(input: AdviceItemInput): AdviceItem {
  const base: Omit<AdviceItem, 'evidenceHash' | 'tier'> = { ...input };
  const evidenceHash = adviceEvidenceHash(base);
  return {
    ...input,
    tier: ADVICE_PRIORITY_TIER[input.priority],
    evidenceHash,
  };
}

const SCOPE_ORDER: Record<AdviceItem['scope'], number> = { build: 0, team: 1, slot: 2 };

export function compareAdviceItems(a: AdviceItem, b: AdviceItem): number {
  return (ADVICE_CATEGORY_ORDER.indexOf(a.category) - ADVICE_CATEGORY_ORDER.indexOf(b.category))
    || (ADVICE_PRIORITY_RANK[a.priority] - ADVICE_PRIORITY_RANK[b.priority])
    || (SCOPE_ORDER[a.scope] - SCOPE_ORDER[b.scope])
    || ((a.slotIndex ?? -1) - (b.slotIndex ?? -1))
    || a.id.localeCompare(b.id);
}

export function sortAdviceItems(items: readonly AdviceItem[]): AdviceItem[] {
  return [...items].sort(compareAdviceItems);
}

export function countAdviceItems(items: readonly AdviceItem[]): AdvisorCounts {
  const byCategory = { fix: 0, improve: 0, verify: 0 };
  const byConfidence: Record<AdvisorConfidence, number> = { rules: 0, modeled: 0, heuristic: 0, measured: 0 };
  let high = 0;
  let medium = 0;
  let low = 0;
  for (const item of items) {
    byCategory[item.category] += 1;
    byConfidence[item.confidence] += 1;
    if (item.priority === 'high') high += 1;
    else if (item.priority === 'medium') medium += 1;
    else low += 1;
  }
  return {
    total: items.length,
    fix: byCategory.fix,
    improve: byCategory.improve,
    verify: byCategory.verify,
    byCategory,
    byConfidence,
    high,
    medium,
    low,
  };
}
