/**
 * Spell Picker configuration factory for Workbench spell pickers
 * (`gemSpell`, `artifactSpell`, `netherSpell`) plus reusable item mapping.
 *
 * Integration example (WorkbenchPage `describePicker`):
 *   const cfg = buildSpellPickerConfig({
 *     kind: 'gem',
 *     spells: data.spells,
 *     spellById: index.spellById,
 *     effectiveClass,
 *     swappedClass: swapped,
 *     duplicateBySpell,
 *     currentGemIndex: req.gemIndex,
 *     recommendations: slotRecommendations, // optional
 *     recentKey,
 *   });
 *   return { ...basePickerFields, ...cfg, title: ..., subtitle: ... };
 *
 * `cfg` exposes `items`, `quickMode`, `quickFilters`, `facets`, `sortOptions`,
 * `defaultSort`, `recommended` (only when recommendations were supplied) and
 * `placeholder`. Picker's built-in `Recommended` quick chip appears automatically
 * when `recommended` is present; pinned rows use reasons from `recommendations.reasons`
 * or a generated coverage/role summary.
 */
import type { PickerItem, SourceClaim, Spell } from '../../lib/types';
import {
  PICKER_RECOMMENDED,
  type PickerFacetGroup,
  type PickerFacetOption,
  type PickerQuickFilter,
  type PickerRecommendedConfig,
  type PickerRowItem,
  type PickerSortOption,
} from '../../lib/pickerUtils';
import { spellFacts, SPELL_ROLE_LABELS, type SpellFacts } from '../../lib/sim/effectTaxonomy';
import {
  SPELL_COVERAGE_OPTIONS,
  SPELL_OTHER_OPTIONS,
  SPELL_ROLE_OPTIONS,
  SPELL_SOURCE_OPTIONS,
  SPELL_TARGETING_OPTIONS,
  compareSpellFacts,
  normalizeSpellSortId,
  rankSpellRecommendations,
  spellCoverageBadge,
  spellKindBadge,
  spellRoleBadges,
  type SpellSortContext,
  type SpellSortId,
} from '../../lib/spellFilters';

function claimSearch(claims: SourceClaim[] | undefined): string {
  if (!claims?.length) return '';
  return claims.map((c) => `${c.kind} ${c.label} ${c.location ?? ''} ${c.cost ?? ''}`).join(' ');
}

function toRecord<V>(map: ReadonlyMap<string, V> | Record<string, V> | undefined): Record<string, V> {
  if (!map) return {};
  if (map instanceof Map) {
    const out: Record<string, V> = {};
    for (const [k, v] of map) out[k] = v;
    return out;
  }
  return map as Record<string, V>;
}

/** Build one spell Picker row with role/coverage badges, search tokens and sort metadata. */
export function spellPickerItem(spell: Spell, opts?: { searchSuffix?: string }): PickerRowItem {
  const facts = spellFacts(spell);
  const badges: NonNullable<PickerItem['badges']> = [];
  if (facts.isNew2_0) badges.push({ label: '2.0', tone: 'gold' });
  const kind = spellKindBadge(facts);
  if (kind) badges.push({ label: kind.label, tone: kind.tone });
  for (const role of spellRoleBadges(facts, 2)) badges.push({ label: role.label, tone: role.tone });
  const cov = spellCoverageBadge(facts);
  if (facts.coverage.tier !== 'exact') badges.push({ label: cov.label, tone: cov.tone });
  return {
    id: spell.id,
    title: spell.name,
    subtitle: `${spell.klass || 'Unknown class'} · ${spell.charges ?? '?'} charges`,
    description: spell.text,
    descriptionText: spell.text,
    costLabel: spell.charges != null ? `${spell.charges} charges` : undefined,
    badges: badges.length ? badges : undefined,
    accent: spell.klass || undefined,
    group: spell.klass || 'Other',
    claims: spell.acquisition,
    searchText: [
      spell.name,
      spell.text,
      spell.klass,
      claimSearch(spell.acquisition),
      spell.isNew2_0 ? '2.0 new' : '',
      opts?.searchSuffix ?? '',
      facts.searchText,
    ].filter(Boolean).join(' '),
    sortText: spell.name,
  };
}

export interface SpellRecommendationInput {
  /** Recommended ids, best first. */
  orderedIds?: readonly string[];
  /** Score per spell id (higher = better). Scores tie-break exact coverage before approx. */
  scores?: Record<string, number>;
  /** One-line reason per spell id. */
  reasons?: Record<string, string>;
  /** Marks recommendations as heuristic (badge in pinned header and chip). */
  heuristic?: boolean;
  /** Pinned section title (default "Recommended for this slot"). */
  title?: string;
  /** Pin count (3–5, default 4). */
  maxPinned?: number;
}

export type SpellPickerKind = 'gem' | 'artifact' | 'nether';

export interface SpellPickerContext {
  kind: SpellPickerKind;
  spells: readonly Spell[];
  /** Lookup used for class badges/matching and recommendation rows. */
  spellById?: ReadonlyMap<string, Spell>;
  /** Effective class for the slot (after fusion / Class Swap). */
  effectiveClass?: string | null;
  /** Class Swap target when a gem property swaps the spell's class. */
  swappedClass?: string | null;
  /** For gem pickers: spellId -> gem indices using it. */
  duplicateBySpell?: ReadonlyMap<string, number[]> | Record<string, number[]>;
  /** Index of the gem currently being edited (excluded from duplicate check). */
  currentGemIndex?: number;
  /** For artifact pickers: spellId -> gem indices using it. */
  gemSpellUsage?: ReadonlyMap<string, number[]> | Record<string, number[]>;
  /** For nether stone pickers: spell ids already used in other nether slots. */
  usedSpellIds?: ReadonlySet<string> | readonly string[];
  /** Id currently selected in this picker (kept eligible in duplicate quick filter). */
  currentSpellId?: string | null;
  /** Optional recommendation data (Advisor/scoring agent can pass this in). */
  recommendations?: SpellRecommendationInput;
  /** Optional preselected quick chip ids (for tests/caller customisation). */
  initialQuick?: string[];
  recentKey?: string;
  placeholder?: string;
  defaultSort?: string;
}

export interface SpellPickerConfig {
  items: PickerRowItem[];
  quickMode: 'multi';
  quickFilters: PickerQuickFilter[];
  facets: PickerFacetGroup[];
  sortOptions: PickerSortOption[];
  defaultSort: string;
  recommended?: PickerRecommendedConfig;
  recentKey?: string;
  placeholder?: string;
  initialQuick?: string[];
  /** Convenience lookup of generated rows by spell id. */
  byId: Map<string, PickerRowItem>;
}

const DEFAULT_PLACEHOLDER = 'Search spells by name, class, effect or source…';
const SPELL_PICKER_SORT_IDS: SpellSortId[] = [
  'recommended', 'name-asc', 'name-desc',
  'damage-desc', 'damage-asc',
  'charges-desc', 'charges-asc',
  'new-desc', 'new-asc',
];
const SPELL_PICKER_SORT_LABELS: Record<SpellSortId, string> = {
  recommended: 'Recommended',
  'name-asc': 'Name (A → Z)',
  'name-desc': 'Name (Z → A)',
  'damage-desc': 'Damage tier (high → low)',
  'damage-asc': 'Damage tier (low → high)',
  'charges-desc': 'Charges (high → low)',
  'charges-asc': 'Charges (low → high)',
  'new-desc': 'New in 2.0 first',
  'new-asc': 'New in 2.0 last',
};

function recommendationContext(input: SpellRecommendationInput | undefined): SpellSortContext {
  if (!input) return {};
  const ctx: SpellSortContext = {};
  if (input.orderedIds?.length) ctx.recommendedOrder = input.orderedIds;
  if (input.scores && Object.keys(input.scores).length > 0) ctx.recommendedScores = input.scores;
  return ctx;
}

function generatedReason(facts: SpellFacts): string {
  const coverage = facts.coverage.tier === 'exact' ? 'Exact' : facts.coverage.hasUnmodeled ? 'Unmodeled' : 'Approx';
  const labels = facts.roles.slice(0, 3).map((r) => SPELL_ROLE_LABELS[r]);
  const tail = labels.length ? labels.join(', ') : (facts.kind ?? (facts.charges != null ? `${facts.charges} charges` : 'Utility'));
  return `${coverage} coverage · ${tail}`;
}

function buildRecommendedConfig(
  ctx: SpellPickerContext,
  spellById: Map<string, Spell>,
  factsById: Map<string, SpellFacts>,
): PickerRecommendedConfig | undefined {
  const input = ctx.recommendations;
  if (!input) return undefined;
  if (!input.orderedIds?.length && (!input.scores || Object.keys(input.scores).length === 0)) return undefined;
  const reasons = input.reasons ?? {};
  const candidates: Array<{ spell: Spell; score: number; reason?: string; order: number }> = [];
  const seen = new Set<string>();
  if (input.orderedIds?.length) {
    input.orderedIds.forEach((id, idx) => {
      const spell = spellById.get(id);
      if (!spell || seen.has(id)) return;
      seen.add(id);
      const score = input.scores?.[id] ?? (input.orderedIds!.length - idx);
      candidates.push({ spell, score, reason: reasons[id], order: idx });
    });
    // Also include scored spells not listed in orderedIds, ranked below explicit ids.
    for (const [id, score] of Object.entries(input.scores ?? {})) {
      if (seen.has(id)) continue;
      const spell = spellById.get(id);
      if (!spell) continue;
      seen.add(id);
      candidates.push({ spell, score, reason: reasons[id], order: input.orderedIds.length });
    }
  } else {
    for (const [id, score] of Object.entries(input.scores ?? {})) {
      const spell = spellById.get(id);
      if (!spell) continue;
      candidates.push({ spell, score, reason: reasons[id], order: 0 });
    }
  }
  if (candidates.length === 0) return undefined;
  const ranked = rankSpellRecommendations(
    candidates.map((c) => ({ spell: c.spell, score: c.score, reason: c.reason })),
    { reasons },
  );
  if (ranked.length === 0) return undefined;
  const orderIndex = new Map(candidates.map((c) => [c.spell.id, c.order]));
  // Preserve explicit orderedIds order first, then ranked score order.
  const ordered = input.orderedIds?.length
    ? [...ranked].sort((a, b) => {
        const ao = orderIndex.get(a.spell.id) ?? 9999;
        const bo = orderIndex.get(b.spell.id) ?? 9999;
        if (ao !== bo) return ao - bo;
        const as = candidates.find((c) => c.spell.id === a.spell.id)?.score ?? a.score;
        const bs = candidates.find((c) => c.spell.id === b.spell.id)?.score ?? b.score;
        return bs - as || a.spell.name.localeCompare(b.spell.name);
      })
    : ranked;

  const items: PickerItem[] = [];
  const resolvedReasons: Record<string, string> = {};
  for (const rec of ordered) {
    const row = spellPickerItem(rec.spell);
    const reason = rec.reason ?? generatedReason(factsById.get(rec.spell.id) ?? spellFacts(rec.spell));
    resolvedReasons[rec.spell.id] = reason;
    items.push(row);
  }
  return {
    title: input.title ?? 'Recommended for this slot',
    items,
    reasons: resolvedReasons,
    heuristic: input.heuristic === true,
    max: Math.max(3, Math.min(5, input.maxPinned ?? 4)),
  };
}

/** Build the complete Picker data config for a Workbench spell picker. */
export function buildSpellPickerConfig(ctx: SpellPickerContext): SpellPickerConfig {
  const spellById = new Map<string, Spell>();
  if (ctx.spellById) for (const [id, spell] of ctx.spellById) spellById.set(id, spell);
  for (const spell of ctx.spells) if (!spellById.has(spell.id)) spellById.set(spell.id, spell);

  const factsById = new Map<string, SpellFacts>();
  const items: PickerRowItem[] = [];
  const seen = new Set<string>();
  for (const spell of spellById.values()) {
    if (seen.has(spell.id)) continue;
    seen.add(spell.id);
    factsById.set(spell.id, spellFacts(spell));
    items.push(spellPickerItem(spell));
  }
  // Keep data order when ctx.spells supplied (prefer its order for stable A-Z default ties).
  if (ctx.spells.length > 0) {
    const order = new Map(ctx.spells.map((s, i) => [s.id, i]));
    items.sort((a, b) => (order.get(a.id) ?? 99999) - (order.get(b.id) ?? 99999));
  }
  const byId = new Map(items.map((it) => [it.id, it]));
  const factsFor = (it: PickerItem): SpellFacts | undefined => factsById.get(it.id);

  const quickFilters: PickerQuickFilter[] = [];
  if (ctx.effectiveClass) {
    const swapped = ctx.swappedClass ?? null;
    quickFilters.push({
      id: 'class-match',
      label: 'Matching class',
      title: swapped
        ? `Spells that match ${ctx.effectiveClass} after Class Swap → ${swapped}`
        : `Spells of class ${ctx.effectiveClass}`,
      match: (it) => {
        const spell = spellById.get(it.id);
        const checked = swapped ?? spell?.klass ?? null;
        return !!checked && checked === ctx.effectiveClass;
      },
    });
  }
  quickFilters.push({
    id: 'damage',
    label: 'Damage',
    match: (it) => !!factsFor(it)?.concepts.damage,
  });
  quickFilters.push({
    id: 'all-enemies',
    label: 'All enemies',
    match: (it) => !!factsFor(it)?.targeting.allEnemies,
  });
  quickFilters.push({
    id: 'heal-support',
    label: 'Heal/Support',
    match: (it) => {
      const f = factsFor(it);
      if (!f) return false;
      return f.concepts['ally-heal'] || f.concepts.buff || f.concepts.barrier
        || f.concepts.cleanse || f.concepts.resurrect || f.concepts['stat-buff'];
    },
  });
  quickFilters.push({
    id: 'exact',
    label: 'Exact',
    title: 'Every clause has an exact model (no assumptions)',
    match: (it) => factsFor(it)?.coverage.tier === 'exact',
  });

  if (ctx.kind === 'gem' && (ctx.duplicateBySpell || ctx.currentGemIndex != null)) {
    const dup = toRecord(ctx.duplicateBySpell);
    const currentGem = ctx.currentGemIndex;
    quickFilters.push({
      id: 'not-in-other-gems',
      label: 'Not in other gems',
      match: (it) => {
        const arr = dup[it.id] ?? [];
        return !arr.some((idx) => idx !== currentGem);
      },
    });
  } else if (ctx.kind === 'artifact' && ctx.gemSpellUsage) {
    const usage = toRecord(ctx.gemSpellUsage);
    quickFilters.push({
      id: 'not-in-other-gems',
      label: 'Not in Spell Gems',
      match: (it) => !(usage[it.id]?.length),
    });
  } else if (ctx.kind === 'nether' && ctx.usedSpellIds) {
    const used = ctx.usedSpellIds instanceof Set
      ? ctx.usedSpellIds
      : new Set(Array.from(ctx.usedSpellIds));
    quickFilters.push({
      id: 'not-in-other-gems',
      label: 'Not in other Nether slots',
      match: (it) => it.id === ctx.currentSpellId || !used.has(it.id),
    });
  }

  const facetGroup = (
    id: string,
    label: string,
    options: Array<{ id: string; label: string; title?: string; match: (facts: SpellFacts) => boolean }>,
  ): PickerFacetGroup => ({
    id,
    label,
    options: options.map((opt): PickerFacetOption => ({
      id: opt.id,
      label: opt.label,
      title: opt.title,
      match: (it) => {
        const f = factsFor(it);
        return !!f && opt.match(f);
      },
    })),
  });

  const facets: PickerFacetGroup[] = [
    facetGroup('role', 'Role', SPELL_ROLE_OPTIONS),
    facetGroup('targeting', 'Targeting', SPELL_TARGETING_OPTIONS),
    facetGroup('coverage', 'Coverage', SPELL_COVERAGE_OPTIONS),
    facetGroup('source', 'Source', SPELL_SOURCE_OPTIONS),
    facetGroup('other', 'Other', SPELL_OTHER_OPTIONS),
  ];

  const sortCtx = recommendationContext(ctx.recommendations);
  const sortOptions: PickerSortOption[] = SPELL_PICKER_SORT_IDS.map((id) => ({
    id,
    label: SPELL_PICKER_SORT_LABELS[id],
    compare: (a, b) => {
      const fa = factsFor(a);
      const fb = factsFor(b);
      if (!fa || !fb) return a.title.localeCompare(b.title);
      return compareSpellFacts(fa, fb, id, sortCtx);
    },
  }));

  const recommended = buildRecommendedConfig(ctx, spellById, factsById);
  if (recommended) {
    // Annotate rows so the `why` line survives even when recommendations are rendered in the main list.
    const recIds = new Set(recommended.items.map((it) => it.id));
    for (const item of items) {
      const reason = recommended.reasons?.[item.id];
      if (reason) {
        item.why = reason;
        item.recommended = true;
      }
    }
    // Expose the Recommended view chip in the config as well (Picker dedupes its built-in chip when
    // a quick filter with the reserved id is present).
    quickFilters.unshift({
      id: PICKER_RECOMMENDED,
      label: recommended.heuristic ? 'Recommended (heuristic)' : 'Recommended',
      title: recommended.title
        ? `${recommended.title}${recommended.heuristic ? ' — heuristic recommendations' : ''}`
        : 'Recommended for this slot',
      match: (it) => recIds.has(it.id),
    });
  }

  return {
    items,
    quickMode: 'multi',
    quickFilters,
    facets,
    sortOptions,
    defaultSort: normalizeSpellSortId(ctx.defaultSort ?? 'name-asc'),
    recommended,
    recentKey: ctx.recentKey,
    placeholder: ctx.placeholder ?? DEFAULT_PLACEHOLDER,
    initialQuick: ctx.initialQuick,
    byId,
  };
}

/** Alias with a shorter name for callers that prefer `spellPickerConfig(...)`. */
export const spellPickerConfig = buildSpellPickerConfig;

/** Convenience: decorate existing `PickerItem` spell rows built by `pickerItems.ts`. */
export function decorateSpellPickerItem(spell: Spell, existing?: PickerItem): PickerRowItem {
  const fresh = spellPickerItem(spell);
  if (!existing) return fresh;
  const extra = existing as PickerRowItem;
  return {
    ...existing,
    badges: existing.badges ?? fresh.badges,
    claims: existing.claims ?? fresh.claims,
    searchText: `${existing.searchText ?? ''} ${fresh.searchText ?? ''}`.trim(),
    sortText: extra.why && extra.sortText ? extra.sortText : spell.name,
    why: extra.why,
    recommended: extra.recommended,
    sortValue: extra.sortValue,
  };
}
