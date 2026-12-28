import type { ReactNode } from 'react';
import { artifactTierRules, effectiveCreatureClass, propSlotsForTier } from '../../lib/build';
import { formatNumber } from '../../lib/format';
import { gemSwappedClass } from '../../lib/pickerUtils';
import type {
  AppData, Build, DataIndexes, PartySlot, PickerItem,
} from '../../lib/types';
import type {
  PickerFacetGroup, PickerQuickFilter, PickerRecommendedConfig, PickerSelectFilter, PickerSortOption,
} from '../../lib/pickerUtils';
import { buildSpellPickerConfig } from './spellPicker';
import { recommendationsForPicker } from '../../lib/advisor';
import type { PickerItemSets } from './pickerItems';
import type { PickerRequest } from './types';

type PickerBadge = NonNullable<PickerItem['badges']>[number];
const ROMAN = ['I', 'II', 'III', 'IV', 'V'];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function withBadges(item: PickerItem, extra: PickerBadge[]): PickerItem {
  if (extra.length === 0) return item;
  return { ...item, badges: [...(item.badges ?? []), ...extra] };
}

function annotateTraitItems(
  items: PickerItem[],
  slot: PartySlot,
  index: DataIndexes,
  variant: 'artifact' | 'nether',
): { items: PickerItem[]; activeMap: Map<string, string[]> } {
  const activeMap = new Map<string, string[]>();
  const add = (traitId: string | null | undefined, label: string) => {
    if (!traitId) return;
    const arr = activeMap.get(traitId) ?? [];
    if (!arr.includes(label)) arr.push(label);
    activeMap.set(traitId, arr);
  };
  const creature = slot.creatureId ? index.creatureById.get(slot.creatureId) ?? null : null;
  const fusion = slot.fusionId ? index.creatureById.get(slot.fusionId) ?? null : null;
  add(creature?.traitId, 'Innate');
  add(fusion?.traitId, 'Fused');
  if (variant === 'nether') add(slot.artifactTraitId, 'Artifact trait');
  if (variant === 'artifact' && slot.nether.enabled) slot.nether.traitIds.forEach((tid) => add(tid, 'Nether'));

  const annotated = items.map((it) => {
    const active = activeMap.get(it.id) ?? [];
    const trait = index.traitById.get(it.id);
    const badges: PickerBadge[] = [];
    if (variant === 'artifact' && it.id === slot.artifactTraitId) badges.push({ label: 'Current', tone: 'gold' });
    if (variant === 'nether' && slot.nether.traitIds.includes(it.id)) badges.push({ label: 'In blueprint', tone: 'gold' });
    if (active.length > 0) {
      const repeated = active.length > 1 || active.some((a) => a === 'Nether' || a === 'Artifact trait');
      badges.push({
        label: `${repeated ? 'Already active' : 'On creature'} · ${active.join(' + ')}`,
        tone: trait?.doesNotStack ? 'warning' : 'info',
      });
    }
    return withBadges(it, badges);
  });
  return { items: annotated, activeMap };
}

export interface PickerView {
  title: string;
  subtitle: string;
  placeholder: string;
  items: PickerItem[];
  selectedId: string | null;
  quickMode?: 'single' | 'multi';
  initialQuick?: string[];
  quickFilters?: PickerQuickFilter[];
  selectFilters?: PickerSelectFilter[];
  facets?: PickerFacetGroup[];
  sortOptions?: PickerSortOption[];
  defaultSort?: string;
  recommended?: PickerRecommendedConfig;
  contextBanner?: ReactNode;
  defaultHidden?: { label: string; match: (item: PickerItem) => boolean };
  recentKey?: string;
  isDisabled?: (item: PickerItem) => boolean;
  variant?: 'default' | 'wide';
  hideGroups?: boolean;
  compact?: boolean;
  useNext?: boolean;
  /** Creature/fusion pickers use the fast indexed creature path in the docked picker. */
  creatureKind?: 'creature' | 'fusion';
  /** Show a Clear selection button in the picker footer when a value is set. */
  allowClear?: boolean;
}

/** Maps the open picker request to the shared Picker's props for the current slot state. */
export function describePicker(req: PickerRequest, build: Build, data: AppData, index: DataIndexes, sets: PickerItemSets): PickerView | null {
  const slot = build.party[req.slotIndex];
  if (!slot) return null;
  const at = `Slot ${pad2(req.slotIndex + 1)}`;
  const tierRules = artifactTierRules(data);
  const creature = slot.creatureId ? index.creatureById.get(slot.creatureId) ?? null : null;
  const fusion = slot.fusionId ? index.creatureById.get(slot.fusionId) ?? null : null;
  const effectiveKlass = effectiveCreatureClass(slot, index);
  const recentKey = `wb-${req.kind}`;

  // Party-wide traits (used by trait/nether pickers for the "Party traits" quick chip).
  const partyTraitIds = new Set<string>();
  for (const s of build.party) {
    const c = s.creatureId ? index.creatureById.get(s.creatureId) : null;
    if (c?.traitId) partyTraitIds.add(c.traitId);
    const f = s.fusionId ? index.creatureById.get(s.fusionId) : null;
    if (f?.traitId) partyTraitIds.add(f.traitId);
  }

  switch (req.kind) {
    case 'creature': {
      return {
        title: slot.creatureId ? `Replace ${creature?.name ?? 'creature'}` : 'Choose creature',
        subtitle: `${at} · the primary creature for this slot — ${formatNumber(data.creatures.length)} creatures indexed`,
        placeholder: 'Search by name, class, family, race, trait, material or source…',
        items: [],
        selectedId: slot.creatureId,
        recentKey,
        creatureKind: 'creature',
        allowClear: !!slot.creatureId,
        useNext: true,
      };
    }
    case 'fusion': {
      return {
        title: creature ? `Fusion partner for ${creature.name}` : 'Choose a fusion partner',
        subtitle: `${at} · its innate trait becomes ${creature ? creature.name : 'the creature'}’s Fused trait`,
        placeholder: 'Search by name, class, family, race, trait, material or source…',
        items: [],
        selectedId: slot.fusionId && slot.fusionId !== slot.creatureId ? slot.fusionId : null,
        isDisabled: (it) => !!slot.creatureId && it.id === slot.creatureId,
        recentKey,
        creatureKind: 'fusion',
        allowClear: !!slot.fusionId,
        useNext: true,
      };
    }
    case 'artifactTrait': {
      const artType = slot.artifact.typeId ? index.artifactTypeById.get(slot.artifact.typeId) ?? null : null;
      const { items, activeMap } = annotateTraitItems(sets.traits, slot, index, 'artifact');
      const unlocked = slot.artifact.tier >= tierRules.artifactTraitTier;
      const quickFilters: PickerQuickFilter[] = [];
      if (partyTraitIds.size > 0) {
        quickFilters.push({ id: 'party-traits', label: 'Party traits', title: 'Innate or fused traits of creatures in this party', match: (it) => partyTraitIds.has(it.id) });
      }
      quickFilters.push({
        id: 'not-active',
        label: 'Not on creature',
        match: (it) => !activeMap.has(it.id) && it.id !== slot.artifactTraitId,
      });
      return {
        title: 'Artifact Trait Slot — choose a trait',
        subtitle: `${at} · ${artType ? `${artType.name} · ` : ''}tier ${slot.artifact.tier} — unlocks at Artifact tier ${tierRules.artifactTraitTier}`,
        placeholder: 'Search traits by name, class, creature, material or source…',
        items,
        selectedId: slot.artifactTraitId,
        quickFilters,
        recentKey,
        allowClear: true,
        useNext: true,
        contextBanner: (
          <div className="wb-pick-context">
            <span>
              <strong>Artifact Trait Slot</strong> · {unlocked ? 'Unlocked' : `Locked — needs Artifact tier ${tierRules.artifactTraitTier}`}
              {' '}· selected: <strong>{slot.artifactTraitId ? index.traitById.get(slot.artifactTraitId)?.name ?? 'Unknown trait' : 'none'}</strong>
            </span>
            <span className="wb-pick-context-note">The socketed trait material adds one extra trait. Planning ahead is allowed; Checks flags a locked choice.</span>
          </div>
        ),
      };
    }
    case 'stat': {
      const rule = data.rules.artifactSlots.filter((r) => r.type === 'stat')[req.index];
      const used = new Map<string, number[]>();
      slot.artifact.statSlots.forEach((id, i) => {
        if (!id || i === req.index) return;
        const arr = used.get(id) ?? [];
        arr.push(i);
        used.set(id, arr);
      });
      const items = sets.statMods.map((it) => {
        const others = used.get(it.id);
        if (!others) return it;
        return withBadges(it, [{ label: `Also in Stat Slot ${others.map((i) => ROMAN[i] ?? i + 1).join(', ')}`, tone: 'info' }]);
      });
      const unlocked = slot.artifact.tier >= (rule?.tier ?? tierRules.statSlotTiers[req.index] ?? 3);
      return {
        title: `${rule?.label ?? `Stat Slot ${ROMAN[req.index] ?? req.index + 1}`} — choose a stat material`,
        subtitle: `${at} · unlocks at Artifact tier ${rule?.tier ?? tierRules.statSlotTiers[req.index] ?? 3}`,
        placeholder: 'Search stat materials by name, stat or source…',
        items,
        selectedId: slot.artifact.statSlots[req.index] ?? null,
        recentKey,
        allowClear: true,
        contextBanner: (
          <div className="wb-pick-context">
            <span><strong>{rule?.label ?? `Stat Slot ${ROMAN[req.index] ?? req.index + 1}`}</strong> · {unlocked ? 'Unlocked' : `Locked — needs Artifact tier ${rule?.tier ?? tierRules.statSlotTiers[req.index] ?? 3}`}</span>
            <span className="wb-pick-context-note">Stat Amber materials slot into Stat Slots; the same material can appear in more than one slot.</span>
          </div>
        ),
      };
    }
    case 'trick': {
      const rule = data.rules.artifactSlots.filter((r) => r.type === 'trick')[req.index];
      const used = new Map<string, number[]>();
      slot.artifact.trickSlots.forEach((id, i) => {
        if (!id || i === req.index) return;
        const arr = used.get(id) ?? [];
        arr.push(i);
        used.set(id, arr);
      });
      const items = sets.trickMods.map((it) => {
        const others = used.get(it.id);
        if (!others) return it;
        return withBadges(it, [{ label: `Also in Trick Slot ${others.map((i) => ROMAN[i] ?? i + 1).join(', ')}`, tone: 'info' }]);
      });
      const unlocked = slot.artifact.tier >= (rule?.tier ?? tierRules.trickSlotTiers[req.index] ?? 5);
      return {
        title: `${rule?.label ?? `Trick Slot ${ROMAN[req.index] ?? req.index + 1}`} — choose a trick material`,
        subtitle: `${at} · unlocks at Artifact tier ${rule?.tier ?? tierRules.trickSlotTiers[req.index] ?? 5}`,
        placeholder: 'Search trick materials by effect, material or source…',
        items,
        selectedId: slot.artifact.trickSlots[req.index] ?? null,
        recentKey,
        allowClear: true,
        contextBanner: (
          <div className="wb-pick-context">
            <span><strong>{rule?.label ?? `Trick Slot ${ROMAN[req.index] ?? req.index + 1}`}</strong> · {unlocked ? 'Unlocked' : `Locked — needs Artifact tier ${rule?.tier ?? tierRules.trickSlotTiers[req.index] ?? 5}`}</span>
            <span className="wb-pick-context-note">“Spell Gem Slots” trick materials each add +1 Spell Gem slot to this creature.</span>
          </div>
        ),
      };
    }
    case 'artifactSpell': {
      const artType = slot.artifact.typeId ? index.artifactTypeById.get(slot.artifact.typeId) ?? null : null;
      const gemUsage = new Map<string, number[]>();
      slot.gems.forEach((g, gi) => {
        if (!g.spellId) return;
        const arr = gemUsage.get(g.spellId) ?? [];
        arr.push(gi);
        gemUsage.set(g.spellId, arr);
      });
      const recommendations = recommendationsForPicker('artifact', req.slotIndex, build, data, index, {
        effectiveClass: effectiveKlass,
        gemSpellUsage: gemUsage,
        currentSpellId: slot.artifact.spellSlotId,
      });
      const cfg = buildSpellPickerConfig({
        kind: 'artifact',
        spells: data.spells,
        spellById: index.spellById,
        effectiveClass: effectiveKlass,
        gemSpellUsage: gemUsage,
        currentSpellId: slot.artifact.spellSlotId,
        recommendations,
        recentKey,
      });
      const extras = new Map<string, PickerBadge[]>();
      for (const it of sets.spells) {
        const spell = index.spellById.get(it.id);
        const badges: PickerBadge[] = [];
        const gemsUsing = gemUsage.get(it.id) ?? [];
        if (gemsUsing.length) badges.push({ label: `In Gem ${gemsUsing.map((g) => g + 1).join(', ')}`, tone: 'info' });
        if (spell?.klass && effectiveKlass && spell.klass !== effectiveKlass) {
          badges.push({ label: `Off-class · ${spell.klass}`, tone: 'neutral' });
        }
        if (badges.length) extras.set(it.id, badges);
      }
      const items = cfg.items.map((it) => {
        const extra = extras.get(it.id);
        return extra ? withBadges(it, extra) : it;
      });
      return {
        title: 'Spell Slot — choose a spell',
        subtitle: `${at} · auto-casts on the Artifact’s trigger; gem tier and properties are ignored here`,
        placeholder: cfg.placeholder ?? 'Search spells by name, class, effect or source…',
        items,
        selectedId: slot.artifact.spellSlotId,
        allowClear: true,
        quickMode: cfg.quickMode,
        quickFilters: cfg.quickFilters,
        facets: cfg.facets,
        sortOptions: cfg.sortOptions,
        defaultSort: cfg.defaultSort,
        recommended: cfg.recommended,
        recentKey: cfg.recentKey ?? recentKey,
        contextBanner: (
          <div className="wb-pick-context">
            <span>
              <strong>Artifact Spell Slot</strong> · {artType ? `${artType.proc}% chance to cast after ${artType.trigger.toLowerCase()}` : 'choose an Artifact type to define the trigger'}
            </span>
            <span className="wb-pick-context-note">Class and duplicate badges are informational only — this slot ignores class, gem tier and gem properties.</span>
          </div>
        ),
      };
    }
    case 'gemSpell': {
      const gem = slot.gems[req.gemIndex];
      if (!gem) return null;
      const swapped = gemSwappedClass(gem, index.gemPropById);
      const duplicateBySpell = new Map<string, number[]>();
      slot.gems.forEach((g, gi) => {
        if (!g.spellId) return;
        const arr = duplicateBySpell.get(g.spellId) ?? [];
        arr.push(gi);
        duplicateBySpell.set(g.spellId, arr);
      });
      const recommendations = recommendationsForPicker('gem', req.slotIndex, build, data, index, {
        effectiveClass: effectiveKlass,
        swappedClass: swapped,
        currentGemIndex: req.gemIndex,
        currentSpellId: gem.spellId,
        duplicateBySpell,
      });
      const cfg = buildSpellPickerConfig({
        kind: 'gem',
        spells: data.spells,
        spellById: index.spellById,
        effectiveClass: effectiveKlass,
        swappedClass: swapped,
        duplicateBySpell,
        currentGemIndex: req.gemIndex,
        currentSpellId: gem.spellId,
        recommendations,
        recentKey,
      });
      const extras = new Map<string, PickerBadge[]>();
      for (const it of sets.spells) {
        const spell = index.spellById.get(it.id);
        const badges: PickerBadge[] = [];
        const others = (duplicateBySpell.get(it.id) ?? []).filter((i) => i !== req.gemIndex);
        if (others.length) badges.push({ label: `Duplicate · Gem ${others.map((i) => i + 1).join(', ')}`, tone: 'warning' });
        const checkedClass = swapped ?? spell?.klass ?? null;
        if (checkedClass && effectiveKlass && checkedClass !== effectiveKlass) {
          badges.push({ label: swapped ? `Off-class · Swap → ${swapped}` : `Off-class · ${spell?.klass}`, tone: 'warning' });
        } else if (swapped && checkedClass === effectiveKlass) {
          badges.push({ label: `Class Swap → ${swapped}`, tone: 'info' });
        }
        if (badges.length) extras.set(it.id, badges);
      }
      const items = cfg.items.map((it) => {
        const extra = extras.get(it.id);
        return extra ? withBadges(it, extra) : it;
      });
      const openProps = propSlotsForTier(gem.tier);
      return {
        title: `Gem ${req.gemIndex + 1} — choose a spell`,
        subtitle: `${at} · off-class spells and duplicates are allowed; Checks flags them`,
        placeholder: cfg.placeholder ?? 'Search spells by name, class, effect or source…',
        items,
        selectedId: gem.spellId,
        allowClear: true,
        quickMode: cfg.quickMode,
        quickFilters: cfg.quickFilters,
        facets: cfg.facets,
        sortOptions: cfg.sortOptions,
        defaultSort: cfg.defaultSort,
        recommended: cfg.recommended,
        recentKey: cfg.recentKey ?? recentKey,
        contextBanner: (
          <div className="wb-pick-context">
            <span>
              <strong>Gem {req.gemIndex + 1}</strong> · tier {gem.tier} · {openProps}/3 properties open · effective class{' '}
              <strong>{effectiveKlass || 'unknown'}</strong>
              {swapped ? ` (Class Swap → ${swapped})` : fusion ? ` (from ${fusion.name})` : creature ? ` (${creature.name})` : ''}
            </span>
            <span className="wb-pick-context-note">
              {effectiveKlass ? `Spells of class ${effectiveKlass} are a clean match. ` : ''}Off-class and duplicate picks are saved and flagged in Checks.
            </span>
          </div>
        ),
      };
    }
    case 'gemProp': {
      const gem = slot.gems[req.gemIndex];
      if (!gem) return null;
      const propTiers = data.rules.spellGemRules.propertyTiers?.length ? data.rules.spellGemRules.propertyTiers : [5, 10, 15];
      const unlockTier = propTiers[req.propIndex] ?? (req.propIndex + 1) * 5;
      const openProps = propSlotsForTier(gem.tier);
      const items = sets.gemProps.map((it) => {
        const badges: PickerBadge[] = [];
        gem.propertyIds.forEach((pid, pi) => {
          if (pid === it.id && pi !== req.propIndex) badges.push({ label: `Duplicate in this gem · P${pi + 1}`, tone: 'warning' });
        });
        const otherGems: number[] = [];
        slot.gems.forEach((g, gi) => {
          if (gi !== req.gemIndex && g.propertyIds.includes(it.id)) otherGems.push(gi);
        });
        if (otherGems.length) badges.push({ label: `In Gem ${otherGems.map((g) => g + 1).join(', ')}`, tone: 'info' });
        if (it.id === gem.propertyIds[req.propIndex]) badges.push({ label: 'Current', tone: 'gold' });
        return withBadges(it, badges);
      });
      const inGem = new Set(gem.propertyIds.filter((pid, pi): pid is string => !!pid && pi !== req.propIndex));
      return {
        title: `Gem ${req.gemIndex + 1} · Property ${req.propIndex + 1}`,
        subtitle: `${at} · ${openProps} of 3 property slots open at gem tier ${gem.tier}`,
        placeholder: 'Search properties by effect, jewel, god or source…',
        items,
        selectedId: gem.propertyIds[req.propIndex] ?? null,
        quickFilters: [{ id: 'not-in-gem', label: 'Not in this gem', match: (it) => !inGem.has(it.id) }],
        recentKey,
        allowClear: true,
        contextBanner: (
          <div className="wb-pick-context">
            <span>
              <strong>P{req.propIndex + 1} of Gem {req.gemIndex + 1}</strong> ·{' '}
              {req.propIndex < openProps ? 'Open' : `Locked — opens at gem tier ${unlockTier}`} · grouped by property family
            </span>
            <span className="wb-pick-context-note">Effect text is the base roll and scales with gem tier; jewel and god are shown on every row. The same property cannot be chosen twice in one gem.</span>
          </div>
        ),
      };
    }
    case 'netherTrait': {
      const { items, activeMap } = annotateTraitItems(sets.traits, slot, index, 'nether');
      const quickFilters: PickerQuickFilter[] = [];
      if (partyTraitIds.size > 0) {
        quickFilters.push({ id: 'party-traits', label: 'Party traits', title: 'Innate or fused traits of creatures in this party', match: (it) => partyTraitIds.has(it.id) });
      }
      const otherNetherTraits = new Set<string>();
      build.party.forEach((s, si) => {
        if (!s.nether?.enabled) return;
        s.nether.traitIds.forEach((tid, k) => {
          if (!tid) return;
          if (si === req.slotIndex && k === req.index) return;
          otherNetherTraits.add(tid);
        });
      });
      quickFilters.push({
        id: 'not-in-other-nether',
        label: 'Not in other Nether slots',
        title: 'Traits not already listed in another Nether Stone slot',
        match: (it) => !otherNetherTraits.has(it.id),
      });
      quickFilters.push({ id: 'not-on-creature', label: 'Not on creature', match: (it) => !activeMap.has(it.id) });
      return {
        title: `Nether Stone · Trait ${req.index + 1} (random roll)`,
        subtitle: `${at} · records a target for a random Nether Stone roll — not a guaranteed pick`,
        placeholder: 'Search traits by name, class, creature, material or source…',
        items,
        selectedId: slot.nether.traitIds[req.index] ?? null,
        quickFilters,
        recentKey,
        allowClear: true,
        contextBanner: (
          <div className="wb-pick-context">
            <span><strong>Nether Stone trait roll {req.index + 1}</strong> · random target, not a guarantee</span>
            <span className="wb-pick-context-note">Trait rolls can duplicate; flags in Checks cover no-stack duplicates with the creature’s other traits while the blueprint is on.</span>
          </div>
        ),
      };
    }
    case 'netherSpell': {
      const currentSpellId = slot.nether.spellIds[req.index] ?? null;
      const usedSpellIds = new Set<string>();
      build.party.forEach((s, si) => {
        if (!s.nether?.enabled) return;
        s.nether.spellIds.forEach((sid, k) => {
          if (!sid) return;
          if (si === req.slotIndex && k === req.index) return;
          usedSpellIds.add(sid);
        });
      });
      const recommendations = recommendationsForPicker('nether', req.slotIndex, build, data, index, {
        currentSpellId,
        usedSpellIds,
      });
      const cfg = buildSpellPickerConfig({
        kind: 'nether',
        spells: data.spells,
        spellById: index.spellById,
        currentSpellId,
        usedSpellIds,
        recommendations,
        recentKey,
      });
      return {
        title: `Nether Stone · Spell ${req.index + 1} (random trigger)`,
        subtitle: `${at} · the trigger is rolled randomly; the bearer is treated as the caster`,
        placeholder: cfg.placeholder ?? 'Search spells by name, class, effect or source…',
        items: cfg.items,
        selectedId: currentSpellId,
        allowClear: true,
        quickMode: cfg.quickMode,
        quickFilters: cfg.quickFilters,
        facets: cfg.facets,
        sortOptions: cfg.sortOptions,
        defaultSort: cfg.defaultSort,
        recommended: cfg.recommended,
        recentKey: cfg.recentKey ?? recentKey,
        contextBanner: (
          <div className="wb-pick-context">
            <span><strong>Nether Stone spell roll {req.index + 1}</strong> · random trigger — not a guaranteed pick</span>
            <span className="wb-pick-context-note">The bearer is treated as the caster; class restrictions are not checked for Nether Stone spells.</span>
          </div>
        ),
      };
    }
    case 'teamRelic': {
      const usedRelics = new Set(build.relics.filter((r) => r.relicId && r.id !== req.planId).map((r) => r.relicId!));
      const currentPlan = req.planId ? build.relics.find((r) => r.id === req.planId) ?? null : null;
      const relicRules = data.rules.relicRules;
      const items: PickerItem[] = data.relics.map((r) => {
        const sorted = [...r.ranks].sort((a, b) => a.rank - b.rank);
        const badges: PickerBadge[] = [{ label: `${r.ranks.length} effects`, tone: 'gold' }];
        if (usedRelics.has(r.id)) badges.push({ label: 'Already attuned', tone: 'warning' });
        return {
          id: r.id,
          title: r.name,
          subtitle: `${r.title} · ${r.god} · ${r.statBonus}`,
          description: sorted.slice(0, 3).map((x) => `Rank ${x.rank}: ${x.text}`).join(' · '),
          badges,
          meta: `+${relicRules.statBonusPerRankPct}% ${r.statBonus}/rank`,
          searchText: `${r.name} ${r.title} ${r.god} ${r.statBonus} ${r.ranks.map((x) => x.text).join(' ')}`,
        };
      });
      return {
        title: currentPlan ? 'Change Relic' : 'Add Relic',
        subtitle: `${data.relics.length} relics · awaken ${formatNumber(relicRules.unlockCostPiety)} Piety`,
        placeholder: 'Search relics by name, god, stat or effect…',
        items,
        selectedId: currentPlan?.relicId ?? null,
        recentKey: 'wb-team-relic',
        allowClear: true,
      };
    }
    case 'teamCard': {
      const items: PickerItem[] = data.cards.map((c) => {
        const tiers = [...c.tiers].sort((a, b) => a.tier - b.tier);
        const target = build.cardTargets[c.id] ?? 0;
        const badges: PickerBadge[] = [{ label: `${tiers.length} tiers`, tone: 'neutral' }];
        if (target > 0) badges.push({ label: `Target Tier ${target}`, tone: 'gold' });
        return {
          id: c.id,
          title: `${c.family} cards`,
          subtitle: tiers.every((t) => t.required > 0)
            ? `Tiers at ${tiers.map((t) => t.required).join(' / ')} cards`
            : `Tier counts: ${tiers.map((t) => (t.required > 0 ? t.required : 'unlisted')).join(' / ')}`,
          description: tiers.map((t) => `Tier ${t.tier}: ${t.text}`).join(' · '),
          badges,
          meta: target > 0 ? `Tier ${target}` : undefined,
          searchText: `${c.family} cards ${tiers.map((t) => t.text).join(' ')}`,
        };
      });
      return {
        title: 'Add Card',
        subtitle: `${data.cards.length} card sets · selecting a set targets Tier I`,
        placeholder: 'Search card sets by family or effect…',
        items,
        selectedId: null,
        recentKey: 'wb-team-card',
        allowClear: true,
      };
    }
    default:
      return null;
  }
}

/** Usage maps for the creature/fusion picker rows and usage filter. */
export function buildCreatureUsageContext(build: Build, slotIndex: number): import('../../lib/pickerUtils').CreatureUsageContext {
  const primarySlots = new Map<string, number[]>();
  const fusionSlots = new Map<string, number[]>();
  const usedAsPartnerOther = new Set<string>();
  const inPartyIds = new Set<string>();
  const rosterIds = new Set<string>();
  build.party.forEach((s, si) => {
    if (s.creatureId) {
      rosterIds.add(s.creatureId);
      inPartyIds.add(s.creatureId);
      const arr = primarySlots.get(s.creatureId) ?? [];
      arr.push(si);
      primarySlots.set(s.creatureId, arr);
    }
    if (s.fusionId) {
      inPartyIds.add(s.fusionId);
      const arr = fusionSlots.get(s.fusionId) ?? [];
      arr.push(si);
      fusionSlots.set(s.fusionId, arr);
      if (si !== slotIndex) usedAsPartnerOther.add(s.fusionId);
    }
  });
  return { primarySlots, fusionSlots, usedAsPartnerOther, inPartyIds, rosterIds };
}
