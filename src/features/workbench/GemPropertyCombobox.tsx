import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowRight, Boxes, ChevronDown, Gem, Layers, Plus, Repeat, Search, Target, TrendingUp, X, Zap } from 'lucide-react';
import type { AppData, GemPlan, GemProp } from '../../lib/types';
import {
  GEM_PROPERTY_FAMILIES, gemPropFamily, gemPropFamilyRank,
} from '../../lib/pickerUtils';
import { pickerNavTarget } from '../../lib/pickerKeys';
import { gemPropertyDescription } from '../../data/propertyDescriptions';
import { GameIcon } from '../../components/GameIcon';

export const FALLBACK_GEM_PROPERTY_TIERS = [5, 10, 15] as const;

export interface GemPropertyChoice {
  prop: GemProp;
  family: string;
  effect: string;
  jewel: string;
  god: string;
  /** Lowercase haystack for search (name, curated effect, jewel, god, family, key). */
  search: string;
}

export interface GemPropertyGroup {
  family: string;
  rows: GemPropertyChoice[];
}

/** All Spell Gem properties sorted by family then name, with resolved game effect text. */
export function gemPropertyChoices(data: AppData): GemPropertyChoice[] {
  return [...data.gemProps]
    .map((prop) => ({ prop, family: gemPropFamily(prop) }))
    .sort((a, b) => gemPropFamilyRank(a.family) - gemPropFamilyRank(b.family)
      || a.prop.name.localeCompare(b.prop.name)
      || a.prop.id.localeCompare(b.prop.id))
    .map(({ prop, family }) => {
      const effect = gemPropertyDescription(prop).text;
      const jewel = String(prop.materialName ?? '').trim() || 'Jewel not documented';
      const god = String(prop.god ?? '').trim() || 'God not documented';
      return {
        prop,
        family,
        effect,
        jewel,
        god,
        search: [prop.name, effect, prop.text, jewel, god, family, prop.key].join(' ').toLowerCase(),
      };
    });
}

/** Searchable family groups (only families with matching rows are returned). */
export function filterGemPropertyGroups(choices: readonly GemPropertyChoice[], query: string): GemPropertyGroup[] {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matching = terms.length === 0
    ? choices
    : choices.filter((choice) => terms.every((term) => choice.search.includes(term)));
  const groups: GemPropertyGroup[] = [];
  for (const family of GEM_PROPERTY_FAMILIES) {
    const rows = matching.filter((choice) => choice.family === family);
    if (rows.length > 0) groups.push({ family, rows });
  }
  const leftover = matching.filter((choice) => !GEM_PROPERTY_FAMILIES.includes(choice.family));
  if (leftover.length > 0) groups.push({ family: 'Other properties', rows: leftover });
  return groups;
}

/** First unlocked, empty property slot index (0..2), or -1 when every open slot is filled. */
export function nextOpenPropertySlot(gem: Pick<GemPlan, 'propertyIds'>, openProps: number): number {
  const limit = Math.max(0, Math.min(3, openProps));
  for (let i = 0; i < limit; i += 1) {
    if (!gem.propertyIds[i]) return i;
  }
  return -1;
}

/** Short capacity line, e.g. "Tier 10 opens slot 2" or "All 3 property slots open". */
export function gemPropertyCapacityHint(openProps: number, propertyTiers: readonly number[]): string {
  if (openProps >= 3) return 'All 3 property slots open';
  const tier = propertyTiers[openProps] ?? FALLBACK_GEM_PROPERTY_TIERS[openProps] ?? (openProps + 1) * 5;
  return `Tier ${tier} opens slot ${openProps + 1}`;
}

const FAMILY_ICONS: Readonly<Record<string, React.ReactNode>> = {
  'Extra casts & targets': <Layers size={12} aria-hidden="true" />,
  'Cast after actions': <Zap size={12} aria-hidden="true" />,
  'Follow-up actions': <ArrowRight size={12} aria-hidden="true" />,
  'Class Swap': <Repeat size={12} aria-hidden="true" />,
  'Potency scaling': <TrendingUp size={12} aria-hidden="true" />,
  'Spell power & charges': <Gem size={12} aria-hidden="true" />,
  'Targeting & utility': <Target size={12} aria-hidden="true" />,
  'Other properties': <Boxes size={12} aria-hidden="true" />,
};

const FAMILY_SLUGS: Readonly<Record<string, string>> = {
  'Extra casts & targets': 'casts',
  'Cast after actions': 'trigger',
  'Follow-up actions': 'follow',
  'Class Swap': 'swap',
  'Potency scaling': 'potency',
  'Spell power & charges': 'power',
  'Targeting & utility': 'utility',
  'Other properties': 'other',
};

export type GemPropertyComboboxMode = 'add' | 'change';

export interface GemPropertyComboboxProps {
  gem: GemPlan;
  /** Index of this gem inside the slot (for labels). */
  gi: number;
  openProps: number;
  propertyTiers: readonly number[];
  data: AppData;
  mode: GemPropertyComboboxMode;
  /** Target slot for change mode. */
  changeIndex?: number;
  /** Other gems in the same slot (shown as informational badges). */
  slotGems?: readonly GemPlan[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (propIndex: number, propId: string) => void;
  className?: string;
}

/**
 * Inline searchable multi-select for Spell Gem properties. Add mode always fills the next
 * open slot and keeps the panel open for multi-add; Change mode replaces a specific slot
 * and closes. Keyboard: ↑↓ move, Home/End jump, Enter pick, Esc close.
 */
export function GemPropertyCombobox({
  gem, gi, openProps, propertyTiers, data, mode, changeIndex, slotGems, open, onOpenChange, onPick, className = '',
}: GemPropertyComboboxProps) {
  const rawId = useId();
  const baseId = `wb-gemp-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const panelId = `${baseId}-panel`;
  const listId = `${baseId}-list`;
  const inputRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const choices = useMemo(() => gemPropertyChoices(data), [data]);
  const groups = useMemo(() => filterGemPropertyGroups(choices, query), [choices, query]);
  const flatRows = useMemo(() => groups.flatMap((group) => group.rows), [groups]);

  const addSlot = mode === 'add' ? nextOpenPropertySlot(gem, openProps) : -1;
  const targetSlot = mode === 'add' ? addSlot : (changeIndex ?? -1);
  const currentId = changeIndex != null ? gem.propertyIds[changeIndex] ?? null : null;
  const capacityHint = gemPropertyCapacityHint(openProps, propertyTiers);

  const otherGemIndexes = (propId: string): number[] => {
    if (!slotGems?.length) return [];
    const out: number[] = [];
    slotGems.forEach((g, index) => {
      if (index === gi) return;
      if (g.propertyIds.includes(propId)) out.push(index);
    });
    return out;
  };

  const disabledReasonFor = (propId: string): string | null => {
    if (gem.propertyIds.includes(propId)) return propId === currentId ? 'Current' : 'In this gem';
    if (mode === 'add' && addSlot < 0) return 'No open slot';
    return null;
  };

  const disabledList = useMemo(
    () => flatRows.map((choice) => disabledReasonFor(choice.prop.id) !== null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [flatRows, gem.propertyIds, currentId, mode, addSlot],
  );
  const firstEnabled = flatRows.findIndex((_, index) => !disabledList[index]);
  const effectiveActive = activeIndex != null && activeIndex >= 0 && activeIndex < flatRows.length && !disabledList[activeIndex]
    ? activeIndex
    : firstEnabled;
  const activeRowId = effectiveActive >= 0 && flatRows[effectiveActive]
    ? `${baseId}-opt-${flatRows[effectiveActive].prop.id.replace(/[^a-zA-Z0-9_-]/g, '-')}`
    : undefined;

  useEffect(() => {
    if (!open) return undefined;
    setQuery('');
    setActiveIndex(null);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event: PointerEvent) => {
      const root = rootRef.current;
      if (!root) return;
      if (event.target instanceof Node && root.contains(event.target)) return;
      onOpenChange(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [open, onOpenChange]);

  const closeAndRestoreFocus = () => {
    onOpenChange(false);
    triggerRef.current?.focus();
  };

  const selectChoice = (choice: GemPropertyChoice) => {
    const rowIndex = flatRows.findIndex((row) => row.prop.id === choice.prop.id);
    if (rowIndex >= 0 && disabledList[rowIndex]) return;
    if (targetSlot < 0 || targetSlot >= 3) return;
    onPick(targetSlot, choice.prop.id);
    if (mode === 'add') {
      // Multi-add: panel stays open on the next open slot; keep keyboard focus in search.
      inputRef.current?.focus();
    } else {
      closeAndRestoreFocus();
    }
  };

  const handleSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.defaultPrevented || event.nativeEvent.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      event.stopPropagation();
      if (flatRows.length === 0) return;
      const from = effectiveActive >= 0 ? effectiveActive : 0;
      const next = pickerNavTarget(event.key, from, flatRows.length, {
        isDisabled: (index) => disabledList[index],
        keepOnEdge: true,
      });
      if (next != null) setActiveIndex(next);
      return;
    }
    if (event.key === 'Enter') {
      if (event.repeat) return;
      event.preventDefault();
      event.stopPropagation();
      if (effectiveActive >= 0) {
        const choice = flatRows[effectiveActive];
        if (choice) selectChoice(choice);
      }
      return;
    }
    if (event.key === 'Escape' && !event.repeat) {
      event.preventDefault();
      event.stopPropagation();
      closeAndRestoreFocus();
    }
  };

  const triggerLabel = mode === 'add' ? 'Add property' : 'Change';
  const addDisabled = mode === 'add' && addSlot < 0;

  return (
    <div
      ref={rootRef}
      className={`wb-gemp-combo${open ? ' is-open' : ''}${className ? ` ${className}` : ''}`}
      data-gem-prop-combobox={mode}
      onKeyDown={(event) => {
        if (!open || event.key !== 'Escape' || event.defaultPrevented || event.repeat || event.nativeEvent.isComposing) return;
        event.preventDefault();
        event.stopPropagation();
        closeAndRestoreFocus();
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        className={mode === 'add' ? 'btn btn-secondary btn-sm wb-gemp-add' : 'link-btn wb-prop-change wb-gemp-change'}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={mode === 'add' ? `Add property to Gem ${gi + 1}` : `Change property ${(changeIndex ?? 0) + 1} in Gem ${gi + 1}`}
        disabled={addDisabled}
        onClick={() => onOpenChange(!open)}
      >
        {mode === 'add' ? <Plus size={13} aria-hidden="true" /> : null}
        <span>{triggerLabel}</span>
        <ChevronDown size={12} aria-hidden="true" />
      </button>

      {open ? (
        <div className="wb-gemp-panel" id={panelId} data-gem-prop-panel={mode}>
          <div className="wb-gemp-panel-head">
            <span className="wb-gemp-panel-title">Gem {gi + 1} properties</span>
            <span className="wb-gemp-panel-hint">{capacityHint}</span>
          </div>
          <label className="wb-gemp-search">
            <Search size={12} aria-hidden="true" />
            <input
              ref={inputRef}
              type="search"
              role="combobox"
              aria-expanded="true"
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={activeRowId}
              aria-label={`Search Spell Gem properties for Gem ${gi + 1}`}
              placeholder="Search name, effect, jewel or god…"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setActiveIndex(null);
              }}
              onKeyDown={handleSearchKeyDown}
              autoFocus
            />
            {query ? (
              <button
                type="button"
                className="wb-gemp-search-clear"
                aria-label="Clear property search"
                onClick={() => {
                  setQuery('');
                  setActiveIndex(null);
                  inputRef.current?.focus();
                }}
              >
                <X size={11} aria-hidden="true" />
              </button>
            ) : null}
          </label>
          <div className="wb-gemp-groups" id={listId} role="listbox" aria-label={`Spell Gem properties for Gem ${gi + 1}`}>
            {groups.length === 0 ? (
              <p className="wb-gemp-none">No properties match.</p>
            ) : groups.map((group) => (
              <div className="wb-gemp-group" key={group.family} role="group" aria-label={group.family}>
                <div className="wb-gemp-group-head">
                  <span className="wb-gemp-group-ico" aria-hidden="true">{FAMILY_ICONS[group.family] ?? <Gem size={12} />}</span>
                  <span className="wb-gemp-group-name">{group.family}</span>
                  <span className="wb-gemp-group-count">{group.rows.length}</span>
                </div>
                {group.rows.map((choice) => {
                  const rowIndex = flatRows.findIndex((row) => row.prop.id === choice.prop.id);
                  const disabledReason = disabledReasonFor(choice.prop.id);
                  const disabled = disabledReason !== null;
                  const active = effectiveActive === rowIndex && !disabled;
                  const others = otherGemIndexes(choice.prop.id);
                  const optionId = `${baseId}-opt-${choice.prop.id.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
                  const familySlug = FAMILY_SLUGS[group.family] ?? 'other';
                  return (
                    <button
                      key={choice.prop.id}
                      id={optionId}
                      type="button"
                      role="option"
                      aria-selected={choice.prop.id === currentId}
                      aria-disabled={disabled || undefined}
                      disabled={disabled}
                      className={`wb-gemp-opt${active ? ' is-active' : ''}${disabled ? ' is-disabled' : ''}${choice.prop.id === currentId ? ' is-current' : ''}`}
                      data-prop-id={choice.prop.id}
                      data-active={active ? 'true' : undefined}
                      onMouseEnter={() => {
                        if (!disabled) setActiveIndex(rowIndex);
                      }}
                      onClick={() => selectChoice(choice)}
                    >
                      <span className="wb-gemp-opt-visual" aria-hidden="true">
                        <span className={`wb-gemp-jewel is-${familySlug}`}><Gem size={13} /></span>
                        <GameIcon kind="emblem" id={choice.god} size={16} decorative />
                      </span>
                      <span className="wb-gemp-opt-main">
                        <span className="wb-gemp-opt-head">
                          <span className="wb-gemp-opt-name">{choice.prop.name}</span>
                          {choice.prop.id === currentId ? <span className="wb-gemp-tag is-current">Current</span> : null}
                          {disabledReason && disabledReason !== 'Current' ? (
                            <span className="wb-gemp-tag is-disabled">{disabledReason}</span>
                          ) : null}
                          {others.map((otherIndex) => (
                            <span className="wb-gemp-tag" key={otherIndex}>Gem {otherIndex + 1}</span>
                          ))}
                        </span>
                        <span className="wb-gemp-opt-effect">{choice.effect}</span>
                        <span className="wb-gemp-opt-meta">
                          <span className="wb-gemp-opt-jewel">{choice.jewel}</span>
                          <span className="wb-gemp-opt-dot" aria-hidden="true">·</span>
                          <span className="wb-gemp-opt-god">{choice.god}</span>
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default GemPropertyCombobox;
