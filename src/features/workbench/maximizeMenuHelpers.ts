import type { MaximizeOptionCost, MaximizeOptionId, MaximizeOptionSummary, MaximizeOptionsSummary } from '../../lib/maximize';
import { formatNumber } from '../../lib/format';

export interface MaximizeMenuGroupDef {
  id: string;
  label: string;
  optionIds: readonly MaximizeOptionId[];
}

/**
 * Menu grouping / ordering for the header Maximize menu. Every id produced by
 * `maximizeOptions` is listed here; unknown future ids fall into a trailing "Other" group.
 */
export const MAXIMIZE_MENU_GROUPS: readonly MaximizeMenuGroupDef[] = [
  { id: 'perks', label: 'Perks', optionIds: ['max-perks', 'max-perks-ascension'] },
  { id: 'relics', label: 'Relics', optionIds: ['max-relics'] },
  { id: 'cards-guilds', label: 'Cards & Guilds', optionIds: ['max-cards', 'max-guilds'] },
  {
    id: 'artifacts-gems',
    label: 'Artifacts & Spell Gems',
    optionIds: ['max-artifact-tiers', 'max-artifact-complete', 'max-gem-tiers'],
  },
  { id: 'nether', label: 'Nether Stone', optionIds: ['max-nether-extra-gems', 'estimate-nether-rarity'] },
  { id: 'anointments', label: 'Anointments', optionIds: ['trim-anointments'] },
];

export const MAXIMIZE_MENU_OPTION_IDS: readonly MaximizeOptionId[] = MAXIMIZE_MENU_GROUPS
  .flatMap((group) => [...group.optionIds]);

export const MAXIMIZE_EMPTY_NOTE = 'Nothing to maximize — every target is already maxed or nothing is planned yet.';

export interface MaximizeMenuGroupView {
  id: string;
  label: string;
  options: MaximizeOptionSummary[];
}

/** Group `maximizeOptions` results in menu order, preserving any unknown ids at the end. */
export function groupMaximizeOptions(summary: MaximizeOptionsSummary): MaximizeMenuGroupView[] {
  const byId = new Map(summary.options.map((option) => [option.id, option]));
  const used = new Set<MaximizeOptionId>();
  const groups: MaximizeMenuGroupView[] = [];
  for (const def of MAXIMIZE_MENU_GROUPS) {
    const options: MaximizeOptionSummary[] = [];
    for (const id of def.optionIds) {
      const option = byId.get(id);
      if (!option) continue;
      options.push(option);
      used.add(id);
    }
    if (options.length > 0) groups.push({ id: def.id, label: def.label, options });
  }
  const rest = summary.options.filter((option) => !used.has(option.id));
  if (rest.length > 0) groups.push({ id: 'other', label: 'Other', options: rest });
  return groups;
}

/** Cost chip text, e.g. "+150 Piety" for available options or "1,250 Piety total" when no delta. */
export function formatMaximizeCost(cost: MaximizeOptionCost | undefined | null): string | null {
  if (!cost) return null;
  if (cost.added > 0) return `+${formatNumber(cost.added)} ${cost.currency}`;
  return `${formatNumber(cost.total)} ${cost.currency} total`;
}

export function maximizeCostTitle(cost: MaximizeOptionCost | undefined | null): string | undefined {
  if (!cost) return undefined;
  return `Total after: ${formatNumber(cost.total)} ${cost.currency}`;
}

/** Count badge text such as "×3"; null when nothing changes. */
export function formatMaximizeCount(option: Pick<MaximizeOptionSummary, 'changedCount'>): string | null {
  if (!option.changedCount || option.changedCount <= 0) return null;
  return `×${formatNumber(option.changedCount)}`;
}

/** Trigger description used for title/aria-label. */
export function maximizeTriggerTitle(disabled: boolean, summary: MaximizeOptionsSummary): string {
  if (disabled) return 'Maximize is unavailable right now';
  if (!summary.anyAvailable) return 'Nothing to maximize right now';
  return `Maximize build targets (${summary.availableCount} available)`;
}
