import {
  ASSUMPTIONS,
  assumptionById,
  assumptionHeadlines,
  type AssumptionCategory,
  type AssumptionConfidence,
  type AssumptionEntry,
} from '../../lib/sim/assumptionRegistry';
import { ASSUMPTION_LINES } from '../../lib/sim/assumptions';
import type { SimResult } from '../../lib/sim/types';

/**
 * Playbook assumptions are built from the simulator's assumption registry and the same
 * `ASSUMPTION_LINES` list the engine exposes — never from legacy regex filtering over stale copy.
 */

export type PlaybookAssumptionDepth = 'summary' | 'full' | 'none';

export interface PlaybookAssumptionSummary {
  summary: string[];
  full: {
    category: AssumptionCategory;
    label: string;
    entries: {
      id: string;
      headline?: string;
      text: string;
      confidence: AssumptionConfidence;
      source: string;
    }[];
  }[];
  warnings: string[];
  unmodeled: string[];
  extras: string[];
  totalCount: number;
}

export const ASSUMPTION_CATEGORY_ORDER: AssumptionCategory[] = [
  'combat',
  'dodge',
  'crit',
  'status',
  'control',
  'healing',
  'stats',
  'actions',
  'timeline',
  'specialization',
  'parser',
];

/** Merge closely-related registry categories in the appendix headings. */
const CATEGORY_GROUP: Partial<Record<AssumptionCategory, AssumptionCategory>> = {
  resurrection: 'healing',
  minions: 'timeline',
};

export const ASSUMPTION_CATEGORY_LABELS: Record<AssumptionCategory, string> = {
  combat: 'Combat basics',
  dodge: 'Dodge',
  crit: 'Critical hits',
  status: 'Status effects',
  control: 'Control & targeting',
  healing: 'Healing & resurrection',
  resurrection: 'Healing & resurrection',
  stats: 'Stats & scaling',
  actions: 'Action limits',
  timeline: 'Timeline & minions',
  minions: 'Timeline & minions',
  specialization: 'Specializations & named interactions',
  parser: 'Parser & coverage contract',
};

export const ASSUMPTION_CONFIDENCE_LABELS: Record<AssumptionConfidence, string> = {
  'source-backed': 'Source-backed',
  'community-formula': 'Community formula',
  'explicit-assumption': 'Explicit assumption',
  'source-conflict': 'Source conflict',
};

function oneLine(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

/** Trim overly long assumption text at a sentence/word boundary while keeping it readable. */
export function conciseAssumptionLine(value: string, max = 230): string {
  const text = oneLine(value);
  if (text.length <= max) return text;
  const firstSentence = text.match(/^.*?[.!?](\s|$)/)?.[0]?.trim() ?? '';
  if (firstSentence.length >= 48 && firstSentence.length <= max) return firstSentence;
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.55 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

const REGISTRY_HEADLINE_SET = new Set(assumptionHeadlines().map(oneLine));

/** Base (hand-written formula) lines from ASSUMPTION_LINES, excluding registry-generated headlines. */
const BASE_ASSUMPTION_LINES: string[] = (() => {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of ASSUMPTION_LINES) {
    const line = oneLine(raw);
    if (!line || REGISTRY_HEADLINE_SET.has(line) || seen.has(line)) continue;
    seen.add(line);
    out.push(line);
  }
  return out;
})();

function entryText(entry: AssumptionEntry | undefined): string {
  if (!entry) return '';
  return oneLine(entry.headline || entry.text);
}

/**
 * Concise 5–7 line summary sourced from the deterministic formulas in ASSUMPTION_LINES
 * plus named registry entries for crit, dodge and damage-over-time modeling.
 */
export function buildAssumptionSummaryLines(): string[] {
  const lines: string[] = [];
  const seen = new Set<string>();
  const push = (value: string | undefined, max = 230) => {
    if (!value) return;
    const text = conciseAssumptionLine(value, max);
    if (!text || seen.has(text)) return;
    seen.add(text);
    lines.push(text);
  };

  // Core published formulas (base ASSUMPTION_LINES order): damage, spell potency, level stats.
  push(BASE_ASSUMPTION_LINES[0], 250);
  push(BASE_ASSUMPTION_LINES[1], 230);
  // Registry-backed modeling rules that replace the superseded legacy critical-hit note.
  push(entryText(assumptionById('crit.formula')), 230);
  push(entryText(assumptionById('dodge.formula')), 230);
  push(assumptionById('status.dot.potency')?.text, 220);
  push(BASE_ASSUMPTION_LINES[3], 220);

  // If any core line is missing in a future engine revision, fill from registry headlines.
  if (lines.length < 5) {
    for (const entry of ASSUMPTIONS) {
      if (lines.length >= 6) break;
      if (!entry.headline) continue;
      push(entry.headline, 220);
    }
  }
  if (lines.length < 5) {
    for (const base of BASE_ASSUMPTION_LINES.slice(2)) {
      if (lines.length >= 6) break;
      push(base, 230);
    }
  }
  return lines.slice(0, 7);
}

function buildFullCategories(): PlaybookAssumptionSummary['full'] {
  const byCategory = new Map<AssumptionCategory, AssumptionEntry[]>();
  for (const entry of ASSUMPTIONS) {
    const cat = CATEGORY_GROUP[entry.category] ?? entry.category;
    const list = byCategory.get(cat) ?? [];
    list.push(entry);
    byCategory.set(cat, list);
  }
  const seenCategories = new Set<AssumptionCategory>();
  const ordered: AssumptionCategory[] = [];
  for (const category of ASSUMPTION_CATEGORY_ORDER) {
    if (byCategory.has(category) && !seenCategories.has(category)) {
      seenCategories.add(category);
      ordered.push(category);
    }
  }
  for (const category of byCategory.keys()) {
    if (!seenCategories.has(category)) ordered.push(category);
  }
  return ordered.map((category) => ({
    category,
    label: ASSUMPTION_CATEGORY_LABELS[category] ?? category,
    entries: (byCategory.get(category) ?? []).map((entry) => ({
      id: entry.id,
      headline: entry.headline,
      text: entry.text,
      confidence: entry.confidence,
      source: entry.source,
    })),
  }));
}

function knownAssumptionLines(): Set<string> {
  const known = new Set<string>();
  for (const line of ASSUMPTION_LINES) known.add(oneLine(line));
  for (const entry of ASSUMPTIONS) {
    if (entry.headline) known.add(oneLine(entry.headline));
    known.add(oneLine(entry.text));
  }
  return known;
}

export function buildPlaybookAssumptions(simResult?: SimResult | null): PlaybookAssumptionSummary {
  const full = buildFullCategories();
  const summary = buildAssumptionSummaryLines();
  const known = knownAssumptionLines();
  const warnings: string[] = [];
  const unmodeled: string[] = [];
  const extras: string[] = [];
  const seenW = new Set<string>();
  const seenU = new Set<string>();
  const seenE = new Set<string>();
  const rawAssumptions = Array.isArray(simResult?.assumptions) ? simResult.assumptions : [];
  for (const raw of rawAssumptions) {
    if (typeof raw !== 'string') continue;
    const line = oneLine(raw);
    if (!line) continue;
    if (line.startsWith('Warning: ')) {
      const text = line.slice('Warning: '.length).trim();
      if (text && !seenW.has(text)) {
        seenW.add(text);
        warnings.push(text);
      }
      continue;
    }
    if (line.startsWith('Unmodeled: ')) {
      const text = line.slice('Unmodeled: '.length).trim();
      if (text && !seenU.has(text)) {
        seenU.add(text);
        unmodeled.push(text);
      }
      continue;
    }
    if (known.has(line)) continue;
    if (!seenE.has(line)) {
      seenE.add(line);
      extras.push(line);
    }
  }
  const entryCount = full.reduce((sum, cat) => sum + cat.entries.length, 0);
  return {
    summary,
    full,
    warnings,
    unmodeled,
    extras,
    totalCount: entryCount + extras.length,
  };
}
