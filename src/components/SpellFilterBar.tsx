import { useId, useState } from 'react';
import { ChevronDown, SlidersHorizontal } from 'lucide-react';
import {
  SPELL_FACET_GROUPS,
  SPELL_SORT_OPTIONS,
  normalizeSpellSortId,
  type SpellFacetGroupId,
  type SpellFacetSelection,
  type SpellSortId,
  type SpellSortOptionDef,
} from '../lib/spellFilters';
import './spellFilters.css';

export { SPELL_SORT_OPTIONS, normalizeSpellSortId } from '../lib/spellFilters';

export const ALL_SPELL_FACET_GROUPS: readonly SpellFacetGroupId[] = [
  'role', 'targeting', 'coverage', 'source', 'charges', 'other',
];

/** Every spell sort column in both directions (asc + desc); shared with Codex via SPELL_SORT_OPTIONS. */
export const SPELL_PICKER_SORT_IDS: readonly SpellSortId[] = [
  'name-asc', 'name-desc',
  'damage-desc', 'damage-asc',
  'charges-desc', 'charges-asc',
  'new-desc', 'new-asc',
];

/** Ready-to-render sort choices (id + direction label) in canonical picker order. */
export const SPELL_SORT_CHOICES: readonly SpellSortOptionDef[] = SPELL_PICKER_SORT_IDS
  .map((id) => SPELL_SORT_OPTIONS.find((o) => o.id === id))
  .filter((o): o is SpellSortOptionDef => !!o);

export function countSpellFacetSelection(selection: SpellFacetSelection | undefined): number {
  if (!selection) return 0;
  let n = 0;
  for (const group of SPELL_FACET_GROUPS) {
    const selected = selection[group.id];
    if (!selected) continue;
    n += selected.filter((id) => group.options.some((o) => o.id === id)).length;
  }
  return n;
}

export function toggleSpellFacetOption(
  selection: SpellFacetSelection,
  groupId: SpellFacetGroupId,
  optionId: string,
): SpellFacetSelection {
  const current = selection[groupId] ?? [];
  const next = current.includes(optionId)
    ? current.filter((id) => id !== optionId)
    : [...current, optionId];
  return { ...selection, [groupId]: next };
}

export interface SpellFacetChipsProps {
  selection: SpellFacetSelection;
  onSelectionChange: (next: SpellFacetSelection) => void;
  counts?: Record<SpellFacetGroupId, Record<string, number>> | null;
  groupIds?: readonly SpellFacetGroupId[];
  className?: string;
}

/** Grouped multi-select spell facet chips (OR within a group, AND across groups). */
export function SpellFacetChips({
  selection,
  onSelectionChange,
  counts,
  groupIds = ALL_SPELL_FACET_GROUPS,
  className = '',
}: SpellFacetChipsProps) {
  const groups = SPELL_FACET_GROUPS.filter((g) => groupIds.includes(g.id));
  return (
    <div className={`spell-facet-panel${className ? ` ${className}` : ''}`} role="group" aria-label="Spell filters">
      {groups.map((group) => {
        const selected = selection[group.id] ?? [];
        return (
          <div className="spell-facet-group" key={group.id} role="group" aria-label={group.label}>
            <span className="spell-facet-label">{group.label}</span>
            <div className="spell-facet-options">
              {group.options.map((option) => {
                const active = selected.includes(option.id);
                const count = counts?.[group.id]?.[option.id];
                return (
                  <button
                    key={option.id}
                    type="button"
                    className={`chip spell-facet-chip${active ? ' is-active' : ''}`}
                    aria-pressed={active}
                    data-facet-group={group.id}
                    data-facet-option={option.id}
                    onClick={() => onSelectionChange(toggleSpellFacetOption(selection, group.id, option.id))}
                  >
                    {option.label}
                    {typeof count === 'number' && <span className="chip-count">{count}</span>}
                    {option.title ? <span className="sr-only"> — {option.title}</span> : null}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export interface SpellFilterBarProps {
  selection: SpellFacetSelection;
  onSelectionChange: (next: SpellFacetSelection) => void;
  groupIds?: readonly SpellFacetGroupId[];
  counts?: Record<SpellFacetGroupId, Record<string, number>> | null;
  sort?: SpellSortId;
  onSortChange?: (sort: SpellSortId) => void;
  sortOptions?: readonly SpellSortId[];
  /** Show role chips inline before the More filters panel. */
  showQuickRoles?: boolean;
  quickRoleIds?: readonly string[];
  /** Start with the More filters panel expanded. */
  defaultMoreOpen?: boolean;
  /** Hide the More filters toggle and always render the facet panel. */
  alwaysOpen?: boolean;
  className?: string;
  ariaLabel?: string;
}

/**
 * Shared spell filter controls: quick role chips, collapsible More filters
 * facet panel and sort select. Reused by EncounterBuilder and CandidatePoolModal
 * (Codex uses `SpellFacetChips` directly inside its own `.codex-more-panel`).
 */
export function SpellFilterBar({
  selection,
  onSelectionChange,
  groupIds = ALL_SPELL_FACET_GROUPS,
  counts,
  sort,
  onSortChange,
  sortOptions = SPELL_PICKER_SORT_IDS,
  showQuickRoles = false,
  quickRoleIds,
  defaultMoreOpen = false,
  alwaysOpen = false,
  className = '',
  ariaLabel = 'Spell filters',
}: SpellFilterBarProps) {
  const [moreOpen, setMoreOpen] = useState(defaultMoreOpen || alwaysOpen);
  const panelId = useId();
  const activeCount = countSpellFacetSelection(selection);
  const panelGroups = showQuickRoles
    ? groupIds.filter((id) => id !== 'role')
    : groupIds;
  const roleOptions = SPELL_FACET_GROUPS.find((g) => g.id === 'role')?.options ?? [];
  const selectedRoles = selection.role ?? [];
  const sortDefs = sortOptions
    .map((id) => {
      const normalized = normalizeSpellSortId(id);
      return SPELL_SORT_OPTIONS.find((o) => o.id === normalized);
    })
    .filter((o): o is SpellSortOptionDef => !!o)
    .filter((o, i, arr) => arr.findIndex((other) => other.id === o.id) === i);
  const selectedSort = normalizeSpellSortId(sort, sortDefs[0]?.id ?? 'name-asc');

  return (
    <div
      className={`spell-filter-bar${className ? ` ${className}` : ''}`}
      role="group"
      aria-label={ariaLabel}
      data-active-filters={activeCount}
    >
      {showQuickRoles && (
        <div className="chip-row spell-filter-quick" role="group" aria-label="Role quick filters">
          {roleOptions
            .filter((opt) => !quickRoleIds || quickRoleIds.includes(opt.id))
            .map((option) => {
              const active = selectedRoles.includes(option.id);
              const count = counts?.role?.[option.id];
              return (
                <button
                  key={option.id}
                  type="button"
                  className={`chip spell-quick-chip${active ? ' is-active' : ''}`}
                  aria-pressed={active}
                  data-role={option.id}
                  onClick={() => onSelectionChange(toggleSpellFacetOption(selection, 'role', option.id))}
                >
                  {option.label}
                  {typeof count === 'number' && <span className="chip-count">{count}</span>}
                  {option.title ? <span className="sr-only"> — {option.title}</span> : null}
                </button>
              );
            })}
        </div>
      )}

      <div className="spell-filter-tools">
        {!alwaysOpen && (
          <button
            type="button"
            className={`chip spell-filter-more${moreOpen ? ' is-active' : ''}`}
            aria-expanded={moreOpen}
            aria-controls={panelId}
            onClick={() => setMoreOpen((v) => !v)}
          >
            <SlidersHorizontal size={12} aria-hidden="true" />
            More filters{activeCount > 0 ? ` (${activeCount})` : ''}
            <ChevronDown size={12} aria-hidden="true" className={moreOpen ? 'is-open' : undefined} />
          </button>
        )}
        {activeCount > 0 && (
          <button
            type="button"
            className="chip spell-filter-clear"
            onClick={() => onSelectionChange({})}
            aria-label={`Clear ${activeCount} active spell filter${activeCount === 1 ? '' : 's'}`}
          >
            Clear filters
          </button>
        )}
        {sort && onSortChange && sortDefs.length > 0 && (
          <label className="spell-filter-sort">
            <span className="spell-filter-sort-label">Sort</span>
            <select
              className="select select-sm"
              value={selectedSort}
              aria-label="Sort spells"
              onChange={(e) => onSortChange(normalizeSpellSortId(e.target.value))}
            >
              {sortDefs.map((option) => (
                <option key={option.id} value={option.id}>{option.label}</option>
              ))}
            </select>
          </label>
        )}
      </div>

      {(alwaysOpen || moreOpen) && (
        <div id={panelId} className="spell-filter-panel">
          <SpellFacetChips
            selection={selection}
            onSelectionChange={onSelectionChange}
            counts={counts}
            groupIds={panelGroups}
          />
        </div>
      )}
    </div>
  );
}
