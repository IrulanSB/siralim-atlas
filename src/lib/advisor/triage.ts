/**
 * Pure helpers for the Advisor triage feed:
 * - deterministic Fix > Improve > Verify ordering (priority, then confidence)
 * - top-N selection with stable dedupe
 * - generic repeat grouping by advice template (category + priority + confidence + id prefix + title stem)
 * - one-line summaries / tiny row metrics
 *
 * Never invents data; every helper returns references to the original items/actions.
 */
import { adviceFactChips, adviceMetrics, type AdviceMetricChip } from './insights';
import type {
  AdviceItem, AdvisorCategory, AdvisorConfidence, AdvisorPriority,
} from './types';

export const ADVISOR_TOP_CARDS = 3;

export const ADVICE_TRIAGE_CATEGORY_RANK: Record<AdvisorCategory, number> = { fix: 0, improve: 1, verify: 2 };
export const ADVICE_TRIAGE_PRIORITY_RANK: Record<AdvisorPriority, number> = { high: 0, medium: 1, low: 2 };
export const ADVICE_TRIAGE_CONFIDENCE_RANK: Record<AdvisorConfidence, number> = {
  rules: 0, measured: 1, modeled: 2, heuristic: 3,
};
const SCOPE_RANK: Record<AdviceItem['scope'], number> = { build: 0, team: 1, slot: 2 };

/** Deterministic triage order: category (Fix → Improve → Verify), priority, confidence, scope, slot, id. */
export function compareAdviceTriage(a: AdviceItem, b: AdviceItem): number {
  return (ADVICE_TRIAGE_CATEGORY_RANK[a.category] - ADVICE_TRIAGE_CATEGORY_RANK[b.category])
    || (ADVICE_TRIAGE_PRIORITY_RANK[a.priority] - ADVICE_TRIAGE_PRIORITY_RANK[b.priority])
    || (ADVICE_TRIAGE_CONFIDENCE_RANK[a.confidence] - ADVICE_TRIAGE_CONFIDENCE_RANK[b.confidence])
    || (SCOPE_RANK[a.scope] - SCOPE_RANK[b.scope])
    || ((a.slotIndex ?? -1) - (b.slotIndex ?? -1))
    || a.id.localeCompare(b.id);
}

export interface AdvisorTemplate {
  /** Stable id family, e.g. `verify:inert`. */
  templateId: string;
  /** Human title stem before the entity-specific suffix, e.g. `Inert pick`. */
  label: string;
  /** Full grouping key: template + category + severity + confidence. */
  key: string;
}

/**
 * Derive a repeat-group template for items whose title uses the `Stem: <specific>` pattern
 * and whose id has a stable `<category>:<family>:...` prefix. Items with distinct titles
 * (no colon stem) or single-segment ids return null and stay individual rows.
 */
export function adviceTemplate(
  item: Pick<AdviceItem, 'id' | 'title' | 'category' | 'priority' | 'confidence'>,
): AdvisorTemplate | null {
  const sep = item.title.indexOf(': ');
  if (sep <= 0) return null;
  const label = item.title.slice(0, sep).trim();
  if (!label) return null;
  const parts = item.id.split(':');
  if (parts.length < 3 || !parts[0] || !parts[1]) return null;
  const templateId = `${parts[0]}:${parts[1]}`;
  return {
    templateId,
    label,
    key: `${item.category}|${item.priority}|${item.confidence}|${templateId}|${label}`,
  };
}

export interface AdvisorTriageGroup {
  kind: 'group';
  key: string;
  templateId: string;
  label: string;
  category: AdvisorCategory;
  priority: AdvisorPriority;
  confidence: AdvisorConfidence;
  /** Original items in triage order (never cloned or rewritten). */
  items: AdviceItem[];
}

export interface AdvisorTriageRow {
  kind: 'row';
  key: string;
  item: AdviceItem;
}

export type AdvisorTriageEntry = AdvisorTriageGroup | AdvisorTriageRow;

export interface AdvisorTriage {
  /** Up to topCount highest-priority individual items (default 3). */
  top: AdviceItem[];
  /** Remaining items: repeated templates grouped, distinct items as one-line rows. */
  entries: AdvisorTriageEntry[];
}

/**
 * Split items into top priority cards + grouped/individual remaining entries.
 * Duplicate ids (after sorting) are dropped so each item renders exactly once.
 */
export function buildAdvisorTriage(
  items: readonly AdviceItem[],
  topCount: number = ADVISOR_TOP_CARDS,
): AdvisorTriage {
  const seen = new Set<string>();
  const unique: AdviceItem[] = [];
  for (const item of [...items].sort(compareAdviceTriage)) {
    const dedupeKey = item.id || item.evidenceHash;
    if (dedupeKey && seen.has(dedupeKey)) continue;
    if (dedupeKey) seen.add(dedupeKey);
    unique.push(item);
  }
  const limit = Math.max(0, Math.min(unique.length, Math.trunc(topCount) || 0));
  const top = unique.slice(0, limit);
  const rest = unique.slice(limit);

  const buckets = new Map<string, { template: AdvisorTemplate; first: AdviceItem; items: AdviceItem[] }>();
  for (const item of rest) {
    const template = adviceTemplate(item);
    if (!template) continue;
    const bucket = buckets.get(template.key);
    if (bucket) bucket.items.push(item);
    else buckets.set(template.key, { template, first: item, items: [item] });
  }

  const emitted = new Set<string>();
  const entries: AdvisorTriageEntry[] = [];
  for (const item of rest) {
    const template = adviceTemplate(item);
    if (!template) {
      entries.push({ kind: 'row', key: `row:${item.id}`, item });
      continue;
    }
    const bucket = buckets.get(template.key)!;
    if (bucket.items.length < 2) {
      entries.push({ kind: 'row', key: `row:${item.id}`, item });
      continue;
    }
    if (emitted.has(template.key)) continue;
    emitted.add(template.key);
    entries.push({
      kind: 'group',
      key: `group:${template.key}`,
      templateId: template.templateId,
      label: template.label,
      category: bucket.first.category,
      priority: bucket.first.priority,
      confidence: bucket.first.confidence,
      items: bucket.items,
    });
  }
  return { top, entries };
}

/** All item ids in render order (top cards, then entries + group members) — for completeness tests. */
export function collectTriageItemIds(triage: AdvisorTriage): string[] {
  const ids = triage.top.map((item) => item.id);
  for (const entry of triage.entries) {
    if (entry.kind === 'group') {
      for (const item of entry.items) ids.push(item.id);
    } else {
      ids.push(entry.item.id);
    }
  }
  return ids;
}

/**
 * First sentence/line of an item's reason for the compact card face (full text stays in details),
 * capped at a word boundary with a clean ellipsis so the default two-line card summary never
 * clips mid-word.
 */
export const ADVICE_CARD_SUMMARY_MAX = 72;

export function briefAdviceReason(reason: string, maxLength: number = ADVICE_CARD_SUMMARY_MAX): string {
  const trimmed = (reason ?? '').trim();
  if (!trimmed) return '';
  const firstLine = (trimmed.split(/\r?\n/)[0] ?? '').replace(/\s+/g, ' ').trim();
  const match = /^(.*?[.!?])(?:\s|$)/.exec(firstLine);
  const sentence = (match?.[1] ?? firstLine).trim();
  const limit = Math.max(8, Math.floor(maxLength));
  if (sentence.length <= limit) return sentence;
  let cut = sentence.slice(0, limit - 1);
  const lastSpace = cut.lastIndexOf(' ');
  if (lastSpace > 0) cut = cut.slice(0, lastSpace);
  // Drop an unterminated parenthetical rather than ending mid-aside ("(100%…").
  const openParen = cut.lastIndexOf('(');
  if (openParen >= 0 && !cut.slice(openParen).includes(')')) cut = cut.slice(0, openParen);
  // Prefer a complete preceding clause when only a short trailing phrase would remain.
  const sep = Math.max(cut.lastIndexOf(';'), cut.lastIndexOf(','));
  if (sep > 0 && cut.slice(sep + 1).trim().length < 20) cut = cut.slice(0, sep);
  cut = cut
    .replace(/[\s,;:–—-]+$/, '')
    .replace(/\s+(?:and|or|but|so|to|of|with|for|in|on|at|by|the|a|an|is|are|that|which|as)$/i, '')
    .replace(/[\s,;:–—-]+$/, '');
  return `${cut || sentence.slice(0, limit - 1)}…`;
}

/** Single tiny metric chip for a compact row (first bounded metric, else first scalar fact). */
export function adviceRowMetric(item: Pick<AdviceItem, 'evidence'>): AdviceMetricChip | null {
  const metrics = adviceMetrics(item);
  if (metrics.length > 0) return metrics[0]!;
  const chips = adviceFactChips(item);
  return chips[0] ?? null;
}
