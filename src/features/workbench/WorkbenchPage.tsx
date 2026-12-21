import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft, BookOpen, CheckCircle2, Copy, Dna, Download, FileQuestion, Gem, Layers, MoreHorizontal, Pencil, Plus, Redo2,
  ScrollText, Send, Share2, ShieldCheck, Sparkles, Trash2, Undo2, X, XCircle,
} from 'lucide-react';
import { useAppData } from '../../lib/data';
import { useBuild, useBuilds, useBuildSaveStatus } from '../../lib/store';
import { BuildWorkspaceNav } from '../build/BuildWorkspaceNav';
import {
  artifactTierRules, createEmptyBuild, createEmptySlot, defaultGemSlots, effectiveBaseStats, effectiveCreatureClass, gemSlotCount,
  makeEmptyArtifact, makeEmptyGem, makeEmptyNether, propSlotsForTier, summarizeIssues, syncGemSlots, validateBuild,
} from '../../lib/build';
import {
  maxArtifactTier, maxCardTargets, maxGemTiers, maxGuildTargets, maxNetherExtraGemSlots, maxNonAscensionPerks, maxRelicRanks,
  setNetherEstimateRarity, trimAnointments,
} from '../../lib/maximize';
import type { MaximizeOptionId } from '../../lib/maximize';
import { prunePerkOrderForSpec } from '../../lib/perkOrder';
import { fusionPreview } from '../../lib/fusionPlan';
import { formatNumber } from '../../lib/format';
import {
  CREATURE_THEMES, gemSwappedClass, isStatlessPickerItem, pickerItemHasTheme,
} from '../../lib/pickerUtils';
import type {
  AppData, ArtifactPlan, Build, Creature, DataIndexes, GemPlan, NetherPlan, PartySlot, PickerItem, RelicPlan, ValidationIssue,
} from '../../lib/types';
import { Picker } from '../../components/Picker';
import type {
  PickerFacetGroup, PickerQuickFilter, PickerRecommendedConfig, PickerSelectFilter, PickerSortOption,
} from '../../components/Picker';
import { ShareBuildModal } from '../../components/ShareBuildModal';
import { ClassBadge, CreatureSprite, EmptyState, Modal } from '../../components/ui';
import { InkSaveSigil, SpecSeal } from '../../components/Motion';
import { downloadBuildJson } from '../plan/export';
import { TeamPanel } from '../team/TeamPanel';
import { usePickerItemSets } from './pickerItems';
import type { PickerItemSets } from './pickerItems';
import { countIssues, IssueBadge, PartyNav } from './PartyNav';
import { SlotEditor } from './SlotEditor';
import type { SlotTools } from './SlotEditor';
import { SourcesAside } from './SourcesAside';
import type { IssueQuickAction } from './SourcesAside';
import { buildSlotSourceEntries } from './sources';
import type { ActiveSlot, AsideTab, MaxPulse, PickerRequest, SourceFocus } from './types';
import { SpecChooser } from './SpecChooser';
import { specAbbr } from './specChooserHelpers';
import { MaximizeMenu } from './MaximizeMenu';
import { FusionBoard } from './FusionBoard';
import type { FusionBoardApplyResult } from './FusionBoard';
import { FusionCandidatePreview } from './FusionCandidatePreview';
import { buildSpellPickerConfig } from './spellPicker';
import { recommendationsForPicker } from '../../lib/advisor';
import type { AdvicePickerTarget } from '../../lib/advisor';
import { AdvisorPanel, useAdvisorReport } from './AdvisorPanel';
import './workbench.css';

const NO_ITEMS: PickerItem[] = [];
const SLOT_CLIPBOARD_KEY = 'siralim.atlas.wb.slotClipboard';
const SPEC_SKIP_KEY_PREFIX = 'siralim.atlas.wb.specSkipped.';
const ROMAN = ['I', 'II', 'III', 'IV', 'V'];
const TEAM_SECTION_IDS: Record<string, string> = {
  specialization: 'team-spec-title',
  perks: 'team-perks-title',
  anointments: 'team-anoint-title',
  relic: 'team-relic-title',
  cards: 'team-cards-title',
  guilds: 'team-guilds-title',
};
const CREATURE_CLASS_ORDER = ['Chaos', 'Death', 'Life', 'Nature', 'Sorcery'];

function hasSpecSkipMarker(buildId: string): boolean {
  try {
    return window.sessionStorage.getItem(`${SPEC_SKIP_KEY_PREFIX}${buildId}`) === '1';
  } catch {
    return false;
  }
}

function setSpecSkipMarker(buildId: string): void {
  try {
    window.sessionStorage.setItem(`${SPEC_SKIP_KEY_PREFIX}${buildId}`, '1');
  } catch {
    // Session storage may be unavailable; the chooser still stays closed for this render tree.
  }
}

function clearSpecSkipMarker(buildId: string): void {
  try {
    window.sessionStorage.removeItem(`${SPEC_SKIP_KEY_PREFIX}${buildId}`);
  } catch {
    // ignore
  }
}

function isBlankBuild(b: Build): boolean {
  if (b.specializationId != null) return false;
  if ((b.notes ?? '').trim() !== '') return false;
  if (Object.values(b.perkRanks ?? {}).some((v) => (v ?? 0) > 0)) return false;
  if ((b.anointments ?? []).length > 0) return false;
  if ((b.relics ?? []).some((r) => !!r.relicId || r.bearer != null)) return false;
  if (Object.values(b.cardTargets ?? {}).some((v) => (v ?? 0) > 0)) return false;
  if (Object.values(b.guildTargets ?? {}).some((v) => (v ?? 0) > 0)) return false;
  if ((b.party ?? []).some(slotHasAnyContent)) return false;
  return true;
}

function advicePickerToRequest(target: AdvicePickerTarget): PickerRequest | null {
  const base = { slotIndex: target.slotIndex, reason: target.reason, suggestedClass: target.suggestedClass, suggestedPropId: target.suggestedPropId };
  switch (target.kind) {
    case 'creature':
    case 'fusion':
    case 'artifactTrait':
    case 'artifactSpell':
      return { ...base, kind: target.kind };
    case 'stat':
    case 'trick':
    case 'netherTrait':
    case 'netherSpell':
      return { ...base, kind: target.kind, index: target.index ?? 0 };
    case 'gemSpell':
      return { ...base, kind: 'gemSpell', gemIndex: target.gemIndex ?? 0 };
    case 'gemProp':
      return { ...base, kind: 'gemProp', gemIndex: target.gemIndex ?? 0, propIndex: target.propIndex ?? 0 };
    default:
      return null;
  }
}

interface MaxResolved {
  actionId: MaximizeOptionId;
  nextBuild: Build;
  changed: boolean;
  summary: string;
  detailLines: string[];
  costly: boolean;
  title: string;
  confirmLabel: string;
  slotIndex?: number;
}

function resolveMaxAction(actionId: MaximizeOptionId, build: Build, data: AppData, slotIndex?: number): MaxResolved {
  const base = {
    actionId,
    costly: false,
    title: 'Confirm maximize action',
    confirmLabel: 'Apply',
    slotIndex,
  };
  switch (actionId) {
    case 'max-perks': {
      const res = maxNonAscensionPerks(build, data);
      return {
        ...base,
        nextBuild: res.build,
        changed: res.changed,
        summary: res.summary,
        detailLines: [
          `+${formatNumber(res.details.addedPoints)} perk points added`,
          `${formatNumber(res.details.totalPoints)} perk points total after`,
        ],
        costly: true,
        title: 'Max normal perks?',
        confirmLabel: 'Max normal perks',
      };
    }
    case 'max-perks-ascension': {
      const res = maxNonAscensionPerks(build, data, { includeAscension: true });
      return {
        ...base,
        nextBuild: res.build,
        changed: res.changed,
        summary: res.summary,
        detailLines: [
          `+${formatNumber(res.details.addedPoints)} perk points added (includes Ascension)`,
          `${formatNumber(res.details.totalPoints)} perk points total after`,
        ],
        costly: true,
        title: 'Max all perks including Ascension?',
        confirmLabel: 'Max all perks',
      };
    }
    case 'max-relics': {
      const res = maxRelicRanks(build, data);
      return {
        ...base,
        nextBuild: res.build,
        changed: res.changed,
        summary: res.summary,
        detailLines: [
          `+${formatNumber(res.details.addedPiety)} Piety added`,
          `${formatNumber(res.details.totalPiety)} Piety total after`,
        ],
        costly: true,
        title: 'Max Relic ranks?',
        confirmLabel: 'Max relic ranks',
      };
    }
    case 'max-cards': {
      const res = maxCardTargets(build, data);
      return { ...base, nextBuild: res.build, changed: res.changed, summary: res.summary, detailLines: [] };
    }
    case 'max-guilds': {
      const res = maxGuildTargets(build, data);
      return { ...base, nextBuild: res.build, changed: res.changed, summary: res.summary, detailLines: [] };
    }
    case 'max-artifact-tiers': {
      const res = maxArtifactTier(build, data, { slotIndex });
      return {
        ...base,
        nextBuild: res.build,
        changed: res.changed,
        summary: res.summary,
        detailLines: [
          `+${formatNumber(res.details.addedBrimstone)} Brimstone added`,
          `${formatNumber(res.details.totalBrimstone)} Brimstone total after`,
        ],
        costly: true,
        title: slotIndex != null ? `Max Artifact in Slot ${pad2(slotIndex + 1)} to T50?` : 'Max Artifact tiers?',
        confirmLabel: 'Max artifact tiers',
      };
    }
    case 'max-artifact-complete': {
      const res = maxArtifactTier(build, data, { extraUpgrade: true, slotIndex });
      return {
        ...base,
        nextBuild: res.build,
        changed: res.changed,
        summary: res.summary,
        detailLines: [
          `+${formatNumber(res.details.addedBrimstone)} Brimstone added`,
          `${formatNumber(res.details.totalBrimstone)} Brimstone total after`,
        ],
        costly: true,
        title: slotIndex != null
          ? `Max Artifact in Slot ${pad2(slotIndex + 1)} to T50 + post-50?`
          : 'Max Artifact tiers + post-50 upgrade?',
        confirmLabel: slotIndex != null ? 'Apply T50 + post-50' : 'Max artifacts + upgrades',
      };
    }
    case 'max-gem-tiers': {
      const res = maxGemTiers(build, data);
      const maxTier = Math.max(1, Math.round(data.rules.spellGemRules.maxTier || 15));
      if (slotIndex != null) {
        const changes = res.details.changes.filter((c) => c.slotIndex === slotIndex);
        const targetSlot = res.build.party[slotIndex];
        if (!res.changed || changes.length === 0 || !targetSlot) {
          const slot = build.party[slotIndex];
          const hasSpellGem = !!slot?.gems.some((g) => !!g.spellId);
          return {
            ...base,
            nextBuild: build,
            changed: false,
            summary: hasSpellGem
              ? `All selected Spell Gems in Slot ${pad2(slotIndex + 1)} are already at max tier (${maxTier}).`
              : `No Spell Gems with a spell selected in Slot ${pad2(slotIndex + 1)}.`,
            detailLines: [],
          };
        }
        const nextBuild: Build = {
          ...res.build,
          party: build.party.map((s, i) => (i === slotIndex ? res.build.party[slotIndex] : s)),
        };
        return {
          ...base,
          nextBuild,
          changed: true,
          summary: `Maxed ${changes.length} Spell Gem${changes.length === 1 ? '' : 's'} to tier ${maxTier} in Slot ${pad2(slotIndex + 1)}.`,
          detailLines: [],
        };
      }
      return { ...base, nextBuild: res.build, changed: res.changed, summary: res.summary, detailLines: [] };
    }
    case 'max-nether-extra-gems': {
      const maxSlots = Math.max(0, Math.round(Number.isFinite(data.rules.netherStoneRules.estimatedMaxSpellSlots) ? data.rules.netherStoneRules.estimatedMaxSpellSlots : 8));
      if (slotIndex != null) {
        const res = maxNetherExtraGemSlots(build, data);
        const changes = res.details.changes.filter((c) => c.slotIndex === slotIndex);
        const targetSlot = res.build.party[slotIndex];
        const slot = build.party[slotIndex];
        if (!res.changed || changes.length === 0 || !targetSlot) {
          return {
            ...base,
            nextBuild: build,
            changed: false,
            summary: !slot?.nether.enabled
              ? `No enabled Nether Stone in Slot ${pad2(slotIndex + 1)}.`
              : `Nether extra Spell Gem slots in Slot ${pad2(slotIndex + 1)} are already ${maxSlots}.`,
            detailLines: [],
          };
        }
        const nextBuild: Build = {
          ...res.build,
          party: build.party.map((s, i) => (i === slotIndex ? res.build.party[slotIndex] : s)),
        };
        return {
          ...base,
          nextBuild,
          changed: true,
          summary: `Set Nether extra Spell Gem slots to ${changes[0].to} in Slot ${pad2(slotIndex + 1)}.`,
          detailLines: [],
        };
      }
      const res = maxNetherExtraGemSlots(build, data);
      return { ...base, nextBuild: res.build, changed: res.changed, summary: res.summary, detailLines: [] };
    }
    case 'estimate-nether-rarity': {
      const res = slotIndex != null
        ? setNetherEstimateRarity(build, data, slotIndex)
        : setNetherEstimateRarity(build, data);
      return { ...base, nextBuild: res.build, changed: res.changed, summary: res.summary, detailLines: [] };
    }
    case 'trim-anointments': {
      const res = trimAnointments(build, data);
      const detailLines: string[] = [];
      if (res.changed) {
        if (res.details.removedIneligibleCount) detailLines.push(`${res.details.removedIneligibleCount} ineligible removed`);
        if (res.details.removedDuplicateCount) detailLines.push(`${res.details.removedDuplicateCount} duplicate removed`);
        if (res.details.removedOverCapCount) detailLines.push(`${res.details.removedOverCapCount} over-cap removed`);
      }
      return { ...base, nextBuild: res.build, changed: res.changed, summary: res.summary, detailLines };
    }
    default:
      return { ...base, nextBuild: build, changed: false, summary: 'Nothing to do.', detailLines: [] };
  }
}

function nextUnfilledTargetSlot(party: PartySlot[], kind: 'fusion' | 'creature', current: number): number | null {
  if (party.length === 0) return null;
  for (let step = 1; step < party.length; step += 1) {
    const idx = (current + step) % party.length;
    const slot = party[idx];
    if (!slot) continue;
    if (kind === 'fusion') {
      if (!!slot.creatureId && (!slot.fusionId || slot.fusionId === slot.creatureId)) return idx;
    } else if (!slot.creatureId) {
      return idx;
    }
  }
  return null;
}

type PickerBadge = NonNullable<PickerItem['badges']>[number];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function isNarrowLayout(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(max-width: 1150px)').matches;
}

function scrollToEl(el: HTMLElement | null): void {
  el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function formatSavedTime(at: number): string {
  const d = new Date(at);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** True when a keyboard event originated in a field that owns its own undo/typing shortcuts. */
function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest('input, textarea, select')) return true;
  const editable = target.closest('[contenteditable]');
  if (editable && editable.getAttribute('contenteditable') !== 'false') return true;
  return target instanceof HTMLElement && target.isContentEditable;
}

// ---------------------------------------------------------------------------
// Slot clipboard payloads + helpers
// ---------------------------------------------------------------------------

interface GearPayload {
  artifact: ArtifactPlan;
  artifactTraitId: string | null;
  nether: NetherPlan;
  gems: GemPlan[];
}

interface SlotPayload extends GearPayload {
  creatureId: string | null;
  fusionId: string | null;
  notes: string;
}

type SlotClipboard =
  | { kind: 'gear'; gear: GearPayload; fromSlot: number; fromLabel: string; at: number }
  | { kind: 'slot'; slot: SlotPayload; fromSlot: number; fromLabel: string; at: number };

function clipboardGear(cb: SlotClipboard): GearPayload {
  return cb.kind === 'gear' ? cb.gear : cb.slot;
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function loadSlotClipboard(): SlotClipboard | null {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return null;
    const raw = window.sessionStorage.getItem(SLOT_CLIPBOARD_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SlotClipboard> | null;
    if (!parsed || typeof parsed.fromSlot !== 'number') return null;
    if (parsed.kind === 'gear' && parsed.gear) return parsed as SlotClipboard;
    if (parsed.kind === 'slot' && parsed.slot) return parsed as SlotClipboard;
    return null;
  } catch {
    return null;
  }
}

function saveSlotClipboard(next: SlotClipboard | null): void {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return;
    if (next) window.sessionStorage.setItem(SLOT_CLIPBOARD_KEY, JSON.stringify(next));
    else window.sessionStorage.removeItem(SLOT_CLIPBOARD_KEY);
  } catch {
    // Session storage may be unavailable; the in-memory clipboard still works.
  }
}

function remapRelicBearers(relics: RelicPlan[], map: (bearer: number) => number | null): RelicPlan[] {
  let changed = false;
  const next = relics.map((relic) => {
    if (relic.bearer == null) return relic;
    const mapped = map(relic.bearer);
    if (mapped === relic.bearer) return relic;
    changed = true;
    return { ...relic, bearer: mapped };
  });
  return changed ? next : relics;
}

function artifactIsEmpty(a: ArtifactPlan): boolean {
  return !a.typeId && (a.tier || 1) <= 1 && !a.extraUpgrade && !a.spellSlotId
    && !a.statSlots.some(Boolean) && !a.trickSlots.some(Boolean);
}

function netherHasEntries(n: NetherPlan): boolean {
  return n.traitIds.some(Boolean) || n.spellIds.some(Boolean) || (n.extraGemSlots || 0) > 0;
}

function slotHasGear(slot: PartySlot): boolean {
  return !artifactIsEmpty(slot.artifact)
    || !!slot.artifactTraitId
    || slot.nether.enabled
    || netherHasEntries(slot.nether)
    || slot.gems.some((g) => !!g.spellId || (g.tier || 1) > 1 || g.propertyIds.some(Boolean));
}

function slotHasAnyContent(slot: PartySlot): boolean {
  return !!slot.creatureId || !!slot.fusionId || slotHasGear(slot) || !!slot.notes;
}

function blankSlot(slot: PartySlot, baseGems: number): PartySlot {
  const fresh = createEmptySlot(Math.max(1, baseGems));
  return { ...fresh, id: slot.id };
}

// ---------------------------------------------------------------------------
// Issue destinations + labels
// ---------------------------------------------------------------------------

function issueSectionKey(issue: ValidationIssue): string {
  const field = issue.field ?? '';
  if (field.startsWith('relic:') || field === 'relics') return 'relic';
  if (field.startsWith('cards:') || field === 'cards') return 'cards';
  if (field.startsWith('guilds:') || field === 'guilds') return 'guilds';
  if (field.startsWith('perk:') || field === 'perks') return 'perks';
  if (field === 'anointments' || field === 'specialization' || field === 'party') return field;
  if (issue.scope === 'slot') return field || 'slot';
  return 'team';
}

function issueGoLabel(issue: ValidationIssue): string {
  const key = issueSectionKey(issue);
  if (issue.scope === 'team' || issue.scope === 'build') {
    switch (key) {
      case 'specialization': return 'Go to specialization';
      case 'perks': return 'Go to perk tree';
      case 'anointments': return 'Go to Anointments';
      case 'relic': return 'Go to Relics';
      case 'cards': return 'Go to card targets';
      case 'guilds': return 'Go to Guilds';
      case 'party': return 'Go to Slot 01';
      default: return 'Go to Team & rules';
    }
  }
  switch (key) {
    case 'creature': return 'Go to creature';
    case 'fusion': return 'Go to fusion';
    case 'artifact': return 'Go to Artifact';
    case 'artifactTrait': return 'Go to Artifact trait';
    case 'nether': return 'Go to Nether blueprint';
    case 'traits': return 'Go to Traits';
    case 'gems': return 'Go to Spell Gems';
    case 'notes': return 'Go to Notes';
    default: return `Go to Slot ${pad2((issue.slotIndex ?? 0) + 1)}`;
  }
}

// ---------------------------------------------------------------------------
// Picker annotations + context
// ---------------------------------------------------------------------------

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

interface PickerView {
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
}

/** Maps the open picker request to the shared Picker's props for the current slot state. */
function describePicker(req: PickerRequest, build: Build, data: AppData, index: DataIndexes, sets: PickerItemSets): PickerView | null {
  const slot = build.party[req.slotIndex];
  if (!slot) return null;
  const at = `Slot ${pad2(req.slotIndex + 1)}`;
  const tierRules = artifactTierRules(data);
  const creature = slot.creatureId ? index.creatureById.get(slot.creatureId) ?? null : null;
  const fusion = slot.fusionId ? index.creatureById.get(slot.fusionId) ?? null : null;
  const effectiveKlass = effectiveCreatureClass(slot, index);
  const recentKey = `wb-${req.kind}`;

  // Party-wide context for creature pickers.
  const slotClasses = new Set<string>();
  const slotFamilies = new Set<string>();
  const partyTraitIds = new Set<string>();
  for (const s of build.party) {
    const c = s.creatureId ? index.creatureById.get(s.creatureId) : null;
    const eff = effectiveCreatureClass(s, index);
    if (eff) slotClasses.add(eff);
    if (c) {
      slotFamilies.add(c.family);
      if (c.traitId) partyTraitIds.add(c.traitId);
    }
    const f = s.fusionId ? index.creatureById.get(s.fusionId) : null;
    if (f) {
      slotFamilies.add(f.family);
      if (f.traitId) partyTraitIds.add(f.traitId);
    }
  }
  // How every creature is already used in the party (primary / fusion partner).
  const usage = new Map<string, { primary: number[]; fusion: number[] }>();
  build.party.forEach((s, si) => {
    if (s.creatureId) {
      const u = usage.get(s.creatureId) ?? { primary: [], fusion: [] };
      u.primary.push(si);
      usage.set(s.creatureId, u);
    }
    if (s.fusionId) {
      const u = usage.get(s.fusionId) ?? { primary: [], fusion: [] };
      u.fusion.push(si);
      usage.set(s.fusionId, u);
    }
  });

  const creatureQuickFilters = (kind: 'creature' | 'fusion'): PickerQuickFilter[] => {
    const out: PickerQuickFilter[] = [];
    if (slotClasses.size > 0) {
      out.push({
        id: 'party-class',
        label: 'Party class',
        title: `Class appears in this party (${[...slotClasses].join(', ')})`,
        match: (it) => slotClasses.has(index.creatureById.get(it.id)?.klass ?? it.accent ?? ''),
      });
    }
    if (slotFamilies.size > 0) {
      out.push({
        id: 'party-family',
        label: 'Party family',
        title: 'Family appears in this party',
        match: (it) => {
          const c = index.creatureById.get(it.id);
          return !!c && slotFamilies.has(c.family);
        },
      });
    }
    if (kind === 'fusion') {
      out.push({
        id: 'unused-as-partner',
        label: 'Unused as partner',
        title: 'Not already a fusion partner in another slot',
        match: (it) => !build.party.some((s, si) => si !== req.slotIndex && s.fusionId === it.id),
      });
      out.push({
        id: 'not-in-party',
        label: 'Not in party',
        title: 'Not used as a primary or fusion partner in any slot',
        match: (it) => !usage.has(it.id),
      });
    } else {
      out.push({
        id: 'unused-in-party',
        label: 'Unused in party',
        title: 'Not used as a primary or fusion partner in any slot',
        match: (it) => !usage.has(it.id),
      });
      out.push({
        id: 'not-in-roster',
        label: 'Not in roster',
        title: 'Not currently a primary creature in any slot',
        match: (it) => !build.party.some((s) => s.creatureId === it.id),
      });
    }
    return out;
  };

  const creatureSelectFilters = (): PickerSelectFilter[] => {
    const familySet = new Set<string>();
    const classSet = new Set<string>();
    for (const c of data.creatures) {
      if (c.family) familySet.add(c.family);
      if (c.klass) classSet.add(c.klass);
    }
    const classOptions = [
      ...CREATURE_CLASS_ORDER.filter((k) => classSet.has(k)),
      ...[...classSet].filter((k) => !CREATURE_CLASS_ORDER.includes(k)).sort((a, b) => a.localeCompare(b)),
    ];
    const familyOptions = [...familySet].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }) || a.localeCompare(b));
    return [
      {
        id: 'class',
        label: 'Class',
        options: [
          { value: 'all', label: 'All classes', match: () => true },
          ...classOptions.map((klass) => ({
            value: klass,
            label: klass,
            match: (it: PickerItem) => (index.creatureById.get(it.id)?.klass ?? it.accent) === klass,
          })),
        ],
      },
      {
        id: 'family',
        label: 'Family',
        options: [
          { value: 'all', label: 'All families', match: () => true },
          ...familyOptions.map((family) => ({
            value: family,
            label: family,
            match: (it: PickerItem) => index.creatureById.get(it.id)?.family === family,
          })),
        ],
      },
      {
        id: 'theme',
        label: 'Theme',
        options: [
          { value: 'all', label: 'All themes', match: () => true },
          ...CREATURE_THEMES.map((t) => ({
            value: t.id,
            label: t.label,
            match: (it: PickerItem) => pickerItemHasTheme(it, t.id),
          })),
        ],
      },
    ];
  };

  const creatureSortOptions = (): PickerSortOption[] => {
    const metric = (pick: (c: Creature) => number | null, direction: 'asc' | 'desc') => (a: PickerItem, b: PickerItem) => {
      const ca = index.creatureById.get(a.id);
      const cb = index.creatureById.get(b.id);
      const av = ca ? pick(ca) : null;
      const bv = cb ? pick(cb) : null;
      if (av == null && bv == null) return 0;
      if (av == null) return 1;
      if (bv == null) return -1;
      return direction === 'desc' ? bv - av : av - bv;
    };
    return [
      { id: 'name-asc', label: 'Name (A–Z)' },
      { id: 'total-stats', label: 'Total stats (high → low)', compare: metric((c) => c.baseStats?.total ?? null, 'desc') },
      { id: 'hp', label: 'HP (high → low)', compare: metric((c) => c.baseStats?.health ?? null, 'desc') },
      {
        id: 'realm-depth',
        label: 'Realm Depth (early → deep)',
        compare: metric((c) => (typeof c.realmDepth === 'number' && Number.isFinite(c.realmDepth) ? c.realmDepth : null), 'asc'),
      },
    ];
  };

  switch (req.kind) {
    case 'creature': {
      const items = sets.creatures.map((it) => {
        const u = usage.get(it.id);
        const badges: PickerBadge[] = [];
        if (u) {
          if (u.primary.length) badges.push({ label: `Slot ${u.primary.map((n) => pad2(n + 1)).join(', ')}`, tone: 'info' });
          if (u.fusion.length) badges.push({ label: `Fusion ${u.fusion.map((n) => pad2(n + 1)).join(', ')}`, tone: 'violet' });
        }
        if (slot.fusionId && it.id === slot.fusionId && slot.creatureId !== it.id) {
          badges.push({ label: 'Current partner · swaps roles', tone: 'warning' });
        }
        return badges.length ? withBadges(it, badges) : it;
      });
      return {
        title: 'Choose a creature',
        subtitle: `${at} · the primary creature for this slot — ${formatNumber(data.creatures.length)} creatures in this snapshot`,
        placeholder: 'Search by name, class, family, trait, material or source…',
        items,
        selectedId: slot.creatureId,
        quickMode: 'multi',
        quickFilters: creatureQuickFilters('creature'),
        selectFilters: creatureSelectFilters(),
        sortOptions: creatureSortOptions(),
        defaultSort: 'name-asc',
        defaultHidden: { label: 'statless', match: isStatlessPickerItem },
        recentKey,
        variant: 'wide',
        hideGroups: true,
        compact: true,
        useNext: true,
      };
    }
    case 'fusion': {
      const items = sets.creatures.map((it) => {
        const badges: PickerBadge[] = [];
        if (slot.creatureId && it.id === slot.creatureId) badges.push({ label: 'Same as primary', tone: 'red' });
        const u = usage.get(it.id);
        if (u) {
          const primOther = u.primary.filter((n) => n !== req.slotIndex);
          const fusOther = u.fusion.filter((n) => n !== req.slotIndex);
          if (primOther.length) badges.push({ label: `Primary in Slot ${primOther.map((n) => pad2(n + 1)).join(', ')}`, tone: 'info' });
          if (fusOther.length) badges.push({ label: `Fusion in Slot ${fusOther.map((n) => pad2(n + 1)).join(', ')}`, tone: 'violet' });
        }
        return badges.length ? withBadges(it, badges) : it;
      });
      return {
        title: 'Choose a fusion partner',
        subtitle: `${at} · its innate trait becomes ${creature ? creature.name : 'the creature'}’s Fused trait`,
        placeholder: 'Search by name, class, family, trait, material or source…',
        items,
        selectedId: slot.fusionId,
        quickMode: 'multi',
        quickFilters: creatureQuickFilters('fusion'),
        selectFilters: creatureSelectFilters(),
        sortOptions: creatureSortOptions(),
        defaultSort: 'name-asc',
        defaultHidden: { label: 'statless', match: isStatlessPickerItem },
        isDisabled: (it) => !!slot.creatureId && it.id === slot.creatureId,
        recentKey,
        variant: 'wide',
        hideGroups: true,
        compact: true,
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
      quickFilters.push({ id: 'not-on-creature', label: 'Not on creature', match: (it) => !activeMap.has(it.id) });
      return {
        title: `Nether Stone · Trait ${req.index + 1} (random roll)`,
        subtitle: `${at} · records a target for a random Nether Stone roll — not a guaranteed pick`,
        placeholder: 'Search traits by name, class, creature, material or source…',
        items,
        selectedId: slot.nether.traitIds[req.index] ?? null,
        quickFilters,
        recentKey,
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
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

interface Notice {
  text: string;
  undo?: boolean;
  id: number;
}

function openCollapsedDetailsFor(el: HTMLElement | null): void {
  if (!el) return;
  // A collapsed block can itself be the jump target (e.g. the Nether blueprint <details>).
  if (el instanceof HTMLDetailsElement && !el.open) el.open = true;
  // Open any closed <details> ancestor (e.g. jump target inside a collapsed section).
  let parent = el.parentElement;
  while (parent) {
    const details = parent.closest('details');
    if (!details) break;
    if (!details.open) details.open = true;
    parent = details.parentElement;
  }
  // If the target is a collapsible section wrapper, open its own inner details.
  el.querySelectorAll<HTMLDetailsElement>('details.wb-collapsible-details').forEach((child) => {
    if (!child.open) child.open = true;
  });
}

export function WorkbenchPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const routeState = (location.state ?? null) as { chooseSpec?: boolean; openAdvisor?: boolean } | null;
  const { data, index } = useAppData();
  const {
    updateBuild, patchBuild, duplicateBuild, undoBuild, redoBuild, canUndo, canRedo,
  } = useBuilds();
  const build = useBuild(id);
  const buildId = build?.id;
  const undoAvailable = buildId ? canUndo(buildId) : false;
  const redoAvailable = buildId ? canRedo(buildId) : false;
  const saveStatus = useBuildSaveStatus(buildId);

  const [activeSlot, setActiveSlot] = useState<ActiveSlot>(0);
  const [asideTab, setAsideTab] = useState<AsideTab>('sources');
  const [sourceFocus, setSourceFocus] = useState<SourceFocus | null>(null);
  const [picker, setPicker] = useState<PickerRequest | null>(null);
  const [pickerActiveId, setPickerActiveId] = useState<string | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [slotClipboard, setSlotClipboardState] = useState<SlotClipboard | null>(() => loadSlotClipboard());
  const [mobileSlotsOpen, setMobileSlotsOpen] = useState(false);
  const [mobileFocus, setMobileFocus] = useState<'editor' | 'aside'>('editor');
  const [specChooserOpen, setSpecChooserOpen] = useState(false);
  const [fusionBoardOpen, setFusionBoardOpen] = useState(false);
  const [maxConfirm, setMaxConfirm] = useState<MaxResolved | null>(null);
  const [bulkPulse, setBulkPulse] = useState<MaxPulse | null>(null);
  const [specSealKey, setSpecSealKey] = useState(0);

  const lastSlotRef = useRef(0);
  /** True while the Checks tab was chosen automatically because Team & rules was opened. */
  const autoTeamTabRef = useRef(false);
  const prevTabRef = useRef<AsideTab>('sources');

  const rootRef = useRef<HTMLDivElement>(null);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const asideRef = useRef<HTMLElement>(null);
  const actionsRef = useRef<HTMLDivElement>(null);
  const noticeSeqRef = useRef(0);
  const toolSeqRef = useRef(0);
  const bulkSeqRef = useRef(0);
  const specChooserAutoRef = useRef(true);
  const jumpTimerRef = useRef<number | null>(null);
  const flashRef = useRef<{ el: HTMLElement; timer: number } | null>(null);

  const pickerSets = usePickerItemSets(data, index);
  const [fallbackAdvisorBuild] = useState(() => createEmptyBuild(data.meta.snapshot, 'advisor-preview'));
  const advisorHook = useAdvisorReport({ build: build ?? fallbackAdvisorBuild, data, index });
  const advisorCount = build ? advisorHook.counts.total : 0;
  const blankBuild = useMemo(() => (build ? isBlankBuild(build) : false), [build]);

  const issues = useMemo(() => (build ? validateBuild(build, data, index) : []), [build, data, index]);
  const sum = useMemo(() => summarizeIssues(issues), [issues]);
  const pickerView = useMemo(
    () => (picker && build ? describePicker(picker, build, data, index, pickerSets) : null),
    [picker, build, data, index, pickerSets],
  );
  const sourcesAvailable = useMemo(() => {
    if (sourceFocus) return true;
    if (!build || typeof activeSlot !== 'number') return false;
    const slot = build.party[activeSlot];
    if (!slot) return false;
    return buildSlotSourceEntries(slot, data, index).length > 0;
  }, [sourceFocus, build, activeSlot, data, index]);

  const showNotice = useCallback((text: string, opts?: { undo?: boolean }) => {
    noticeSeqRef.current += 1;
    setNotice({ text, undo: !!opts?.undo, id: noticeSeqRef.current });
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), notice.undo ? 5200 : 2800);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!actionsOpen) return;
    const onPointerDown = (ev: PointerEvent) => {
      if (actionsRef.current && !actionsRef.current.contains(ev.target as Node)) setActionsOpen(false);
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setActionsOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [actionsOpen]);

  // Ctrl/Cmd+Z undo, Ctrl/Cmd+Shift+Z or Ctrl/Cmd+Y redo — only outside text fields and dialogs.
  useEffect(() => {
    if (!buildId) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (shareOpen || picker) return;
      if (mobileSlotsOpen) return;
      if (ev.defaultPrevented || ev.isComposing || ev.altKey) return;
      if (!(ev.metaKey || ev.ctrlKey)) return;
      const target = ev.target instanceof Element ? ev.target : document.activeElement;
      if (isTypingTarget(target)) return;
      if (target instanceof Element && target.closest('[role="dialog"]')) return;
      const key = ev.key.toLowerCase();
      const isRedo = key === 'y' || (key === 'z' && ev.shiftKey);
      const isUndo = key === 'z' && !ev.shiftKey;
      if (isUndo) {
        if (!undoAvailable) return;
        ev.preventDefault();
        undoBuild(buildId);
      } else if (isRedo) {
        if (!redoAvailable) return;
        ev.preventDefault();
        redoBuild(buildId);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [buildId, shareOpen, picker, mobileSlotsOpen, undoAvailable, redoAvailable, undoBuild, redoBuild]);

  // Opening a different build starts fresh at slot 01 with the Sources tab.
  useEffect(() => {
    lastSlotRef.current = 0;
    autoTeamTabRef.current = false;
    setActiveSlot(0);
    setAsideTab('sources');
    setSourceFocus(null);
    setPicker(null);
    setPickerActiveId(null);
    setShareOpen(false);
    setActionsOpen(false);
    setNotice(null);
    setMobileSlotsOpen(false);
    setMobileFocus('editor');
    setSpecChooserOpen(false);
    setFusionBoardOpen(false);
    setMaxConfirm(null);
    setBulkPulse(null);
    setSpecSealKey(0);
    specChooserAutoRef.current = true;
  }, [id]);

  // Specialization-first flow: new-build navigation state OR a completely blank build,
  // unless the user already skipped the chooser for this build in this tab.
  useEffect(() => {
    if (!build) return;
    if (routeState?.chooseSpec) {
      specChooserAutoRef.current = true;
      setSpecChooserOpen(true);
      return;
    }
    if (blankBuild && !hasSpecSkipMarker(build.id)) {
      specChooserAutoRef.current = true;
      setSpecChooserOpen(true);
    }
  }, [build?.id, blankBuild, routeState?.chooseSpec]);

  // Apply route navigation intents (New build → chooseSpec, Numbers/Optimize → openAdvisor), then clear state.
  useEffect(() => {
    if (!build || !routeState) return;
    const wantsChoose = routeState.chooseSpec === true;
    const wantsAdvisor = routeState.openAdvisor === true;
    if (!wantsChoose && !wantsAdvisor) return;
    if (wantsChoose) {
      specChooserAutoRef.current = true;
      setSpecChooserOpen(true);
    }
    if (wantsAdvisor) {
      autoTeamTabRef.current = false;
      setAsideTab('advisor');
      setMobileFocus('aside');
      if (isNarrowLayout()) window.setTimeout(() => scrollToEl(asideRef.current), 40);
    }
    navigate(`${location.pathname}${location.search}${location.hash}`, { replace: true, state: null });
  }, [routeState, build?.id, navigate, location.pathname, location.search, location.hash]);

  // Mobile slots sheet: Escape closes it and the page behind it stops scrolling.
  useEffect(() => {
    if (!mobileSlotsOpen) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setMobileSlotsOpen(false);
    };
    document.addEventListener('keydown', onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [mobileSlotsOpen]);

  // Clean up any pending highlight/timer on unmount.
  useEffect(() => () => {
    if (flashRef.current) window.clearTimeout(flashRef.current.timer);
    if (jumpTimerRef.current != null) window.clearTimeout(jumpTimerRef.current);
  }, []);

  // On narrow layouts the bottom bar highlights whichever panel (editor or aside) is on screen.
  const syncMobileFocus = useCallback(() => {
    if (!isNarrowLayout()) return;
    if (mobileSlotsOpen) return;
    const aside = asideRef.current;
    if (!aside) return;
    const rect = aside.getBoundingClientRect();
    const vh = window.innerHeight || 0;
    const asideVisible = rect.top <= vh * 0.5 && rect.bottom > vh * 0.18;
    setMobileFocus(asideVisible ? 'aside' : 'editor');
  }, [mobileSlotsOpen]);

  useEffect(() => {
    const onScroll = () => {
      if (!isNarrowLayout()) return;
      syncMobileFocus();
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [syncMobileFocus]);

  const selectSlot = useCallback((slotIndex: number) => {
    lastSlotRef.current = slotIndex;
    setActiveSlot(slotIndex);
    setSourceFocus(null);
    setPicker(null);
    setMobileFocus('editor');
    if (autoTeamTabRef.current) {
      autoTeamTabRef.current = false;
      setAsideTab(prevTabRef.current);
    }
  }, []);

  const selectTeam = useCallback(() => {
    if (typeof activeSlot === 'number') lastSlotRef.current = activeSlot;
    setActiveSlot('team');
    setSourceFocus(null);
    setPicker(null);
    setPickerActiveId(null);
    setMobileFocus('editor');
    // Advisor is treated like Checks: opening Team & rules does not override the reader's right-rail tab.
    if (asideTab !== 'checks' && asideTab !== 'advisor') {
      prevTabRef.current = asideTab;
      autoTeamTabRef.current = true;
      setAsideTab('checks');
    }
  }, [activeSlot, asideTab]);

  const handleTabChange = useCallback((next: AsideTab) => {
    autoTeamTabRef.current = false;
    setAsideTab(next);
  }, []);

  const openChecks = useCallback(() => {
    autoTeamTabRef.current = false;
    setAsideTab('checks');
    setMobileFocus('aside');
    if (isNarrowLayout()) window.setTimeout(() => scrollToEl(asideRef.current), 30);
  }, []);

  const openAdvisor = useCallback(() => {
    autoTeamTabRef.current = false;
    setAsideTab('advisor');
    setMobileFocus('aside');
    if (isNarrowLayout()) window.setTimeout(() => scrollToEl(asideRef.current), 40);
  }, []);

  const clearRouteState = useCallback(() => {
    if (!routeState) return;
    navigate(`${location.pathname}${location.search}${location.hash}`, { replace: true, state: null });
  }, [routeState, navigate, location.pathname, location.search, location.hash]);

  const openSources = useCallback((focus: SourceFocus) => {
    autoTeamTabRef.current = false;
    setAsideTab('sources');
    setSourceFocus(focus);
    setMobileFocus('aside');
    if (isNarrowLayout()) window.setTimeout(() => scrollToEl(asideRef.current), 40);
  }, []);

  const clearFocus = useCallback(() => setSourceFocus(null), []);

  const goToSlot = useCallback((slotIndex: number) => {
    selectSlot(slotIndex);
    setMobileFocus('editor');
    if (isNarrowLayout()) window.setTimeout(() => scrollToEl(workspaceRef.current), 30);
  }, [selectSlot]);

  const goToTeam = useCallback(() => {
    selectTeam();
    setMobileFocus('editor');
    if (isNarrowLayout()) window.setTimeout(() => scrollToEl(workspaceRef.current), 30);
  }, [selectTeam]);

  const openSpecChooser = useCallback(() => {
    specChooserAutoRef.current = false;
    setSpecChooserOpen(true);
  }, []);

  const handleSpecChoose = (specId: string) => {
    if (!buildId) return;
    const specName = index.specById.get(specId)?.name ?? 'Specialization';
    toolSeqRef.current += 1;
    updateBuild(buildId, (b) => prunePerkOrderForSpec({ ...b, specializationId: specId }, data), {
      coalesceKey: `wb-tool-${toolSeqRef.current}`,
    });
    clearSpecSkipMarker(buildId);
    specChooserAutoRef.current = false;
    setSpecChooserOpen(false);
    setSpecSealKey((n) => n + 1);
    clearRouteState();
    selectTeam();
    setMobileFocus('editor');
    if (isNarrowLayout()) window.setTimeout(() => scrollToEl(workspaceRef.current), 30);
    showNotice(`${specName} selected — its perk tree and Anointments are ready in Team & rules.`, { undo: true });
  };

  const handleSpecSkip = () => {
    if (buildId) setSpecSkipMarker(buildId);
    specChooserAutoRef.current = false;
    setSpecChooserOpen(false);
    clearRouteState();
    goToSlot(0);
    setMobileFocus('editor');
    showNotice('Any specialization is legal — choose one anytime from the header, Team & rules, or the slot CTA.');
  };

  const handleSpecChooserClose = () => {
    if (specChooserAutoRef.current) {
      handleSpecSkip();
      return;
    }
    setSpecChooserOpen(false);
    clearRouteState();
  };

  const openFusionBoard = useCallback(() => setFusionBoardOpen(true), []);

  const handleOpenPicker = useCallback((req: PickerRequest) => {
    setPickerActiveId(null);
    setPicker(req);
  }, []);

  const patchSlot = useCallback((slotIndex: number, updater: (slot: PartySlot) => PartySlot) => {
    if (!buildId) return;
    updateBuild(buildId, (b) => ({
      ...b,
      // preserveOverflow: never silently discard planned gems when a slot bonus is lowered; Checks flags the overflow.
      party: b.party.map((s, i) => (i === slotIndex ? syncGemSlots(updater(s), data, index, true) : s)),
    }));
  }, [buildId, updateBuild, data, index]);

  const applyPickerValue = (req: PickerRequest, value: string | null): { slot: PartySlot; message: string | null } | null => {
    if (!buildId || !build) return null;
    const slot = build.party[req.slotIndex];
    if (!slot) return null;
    let nextSlot: PartySlot = slot;
    let message: string | null = null;
    const nameOf = (cid: string | null | undefined): string => (cid ? index.creatureById.get(cid)?.name ?? cid : '');
    const relicWarningForPrimaryChange = (oldPrimary: string | null | undefined): string | null => {
      if (!oldPrimary) return null;
      const bound = build.relics.filter((r) => r.bearer === req.slotIndex && !!r.relicId);
      if (bound.length === 0) return null;
      const names = bound.map((r) => index.relicById.get(r.relicId!)?.name ?? r.relicId).join(', ');
      return `Relic ${names} stays bound to Slot ${pad2(req.slotIndex + 1)}${nextSlot.creatureId ? ` with ${nameOf(nextSlot.creatureId)} as its bearer` : ' with no creature'}.`;
    };
    switch (req.kind) {
      case 'creature': {
        if (value === slot.creatureId) return { slot, message: null };
        if (value && value === slot.fusionId) {
          // Never self-fuse: selecting the current fusion partner as primary swaps the pair's roles.
          const oldPrimary = slot.creatureId === value ? null : slot.creatureId;
          const newName = nameOf(value);
          const oldName = nameOf(oldPrimary);
          message = oldPrimary
            ? `Swapped roles: ${newName} is now primary and ${oldName} is the fusion partner in Slot ${pad2(req.slotIndex + 1)}.`
            : `${newName} is now the primary creature in Slot ${pad2(req.slotIndex + 1)}.`;
          nextSlot = { ...slot, creatureId: value, fusionId: oldPrimary };
        } else {
          nextSlot = { ...slot, creatureId: value };
          if (slot.creatureId && slot.creatureId !== value) {
            const base = value
              ? `Replaced ${nameOf(slot.creatureId)} with ${nameOf(value)} in Slot ${pad2(req.slotIndex + 1)}.`
              : `Cleared the primary creature in Slot ${pad2(req.slotIndex + 1)}.`;
            const relicNote = relicWarningForPrimaryChange(slot.creatureId);
            message = relicNote ? `${base} ${relicNote}` : null;
          }
        }
        break;
      }
      case 'fusion': {
        if (value && value === slot.creatureId) return null; // never self-fuse
        if (value === slot.fusionId) return { slot, message: null };
        nextSlot = { ...slot, fusionId: value };
        break;
      }
      case 'artifactTrait': {
        if (value === slot.artifactTraitId) return { slot, message: null };
        nextSlot = { ...slot, artifactTraitId: value };
        break;
      }
      case 'stat': {
        const i = req.index;
        if ((slot.artifact.statSlots[i] ?? null) === value) return { slot, message: null };
        nextSlot = { ...slot, artifact: { ...slot.artifact, statSlots: slot.artifact.statSlots.map((v, k) => (k === i ? value : v)) } };
        break;
      }
      case 'trick': {
        const i = req.index;
        if ((slot.artifact.trickSlots[i] ?? null) === value) return { slot, message: null };
        nextSlot = { ...slot, artifact: { ...slot.artifact, trickSlots: slot.artifact.trickSlots.map((v, k) => (k === i ? value : v)) } };
        break;
      }
      case 'artifactSpell': {
        if (slot.artifact.spellSlotId === value) return { slot, message: null };
        nextSlot = { ...slot, artifact: { ...slot.artifact, spellSlotId: value } };
        break;
      }
      case 'gemSpell': {
        const g = req.gemIndex;
        const gem = slot.gems[g];
        if (!gem || gem.spellId === value) return { slot, message: null };
        nextSlot = { ...slot, gems: slot.gems.map((entry, k) => (k === g ? { ...entry, spellId: value } : entry)) };
        break;
      }
      case 'gemProp': {
        const g = req.gemIndex;
        const p = req.propIndex;
        const gem = slot.gems[g];
        if (!gem || (gem.propertyIds[p] ?? null) === value) return { slot, message: null };
        nextSlot = {
          ...slot,
          gems: slot.gems.map((entry, k) => (k === g
            ? { ...entry, propertyIds: [0, 1, 2].map((pi) => (pi === p ? value : (entry.propertyIds[pi] ?? null))) }
            : entry)),
        };
        break;
      }
      case 'netherTrait': {
        const i = req.index;
        if ((slot.nether.traitIds[i] ?? null) === value) return { slot, message: null };
        nextSlot = { ...slot, nether: { ...slot.nether, traitIds: slot.nether.traitIds.map((v, k) => (k === i ? value : v)) } };
        break;
      }
      case 'netherSpell': {
        const i = req.index;
        if ((slot.nether.spellIds[i] ?? null) === value) return { slot, message: null };
        nextSlot = { ...slot, nether: { ...slot.nether, spellIds: slot.nether.spellIds.map((v, k) => (k === i ? value : v)) } };
        break;
      }
      default:
        return { slot, message: null };
    }
    const synced = nextSlot === slot ? slot : syncGemSlots(nextSlot, data, index, true);
    if (synced === slot) return { slot, message: null };
    toolSeqRef.current += 1;
    updateBuild(buildId, (b) => ({
      ...b,
      party: b.party.map((s, i) => (i === req.slotIndex ? synced : s)),
    }), { coalesceKey: `wb-pick-${toolSeqRef.current}` });
    if (message) showNotice(message, { undo: true });
    return { slot: synced, message };
  };

  const handlePickerSelect = (value: string) => {
    const req = picker;
    if (!req || !build) return;
    if (req.kind === 'fusion') {
      const slot = build.party[req.slotIndex];
      if (slot && slot.creatureId === value) return; // never self-fuse
    }
    setPicker(null);
    setPickerActiveId(null);
    setSourceFocus(null);
    applyPickerValue(req, value);
  };

  const handlePickerClear = () => {
    const req = picker;
    if (!req) return;
    setPicker(null);
    setPickerActiveId(null);
    setSourceFocus(null);
    applyPickerValue(req, null);
  };

  const handlePickerUseNext = (value: string) => {
    const req = picker;
    if (!req || !build || (req.kind !== 'fusion' && req.kind !== 'creature')) return;
    if (req.kind === 'fusion') {
      const slot = build.party[req.slotIndex];
      if (slot && slot.creatureId === value) return; // never self-fuse
    }
    const applied = applyPickerValue(req, value);
    if (!applied) return;
    const party = build.party.map((s, i) => (i === req.slotIndex ? applied.slot : s));
    const nextIdx = nextUnfilledTargetSlot(party, req.kind, req.slotIndex);
    if (nextIdx != null) {
      setPicker((prev) => (prev && prev.kind === req.kind ? { ...prev, slotIndex: nextIdx } : prev));
    } else if (!applied.message) {
      showNotice(`Applied to Slot ${pad2(req.slotIndex + 1)} — no unfilled ${req.kind === 'fusion' ? 'fusion partner' : 'creature'} slots remain.`);
    }
  };

  const closePicker = useCallback(() => {
    setPicker(null);
    setPickerActiveId(null);
  }, []);

  // --- All slot/gear operations run through updateBuild so the header Undo/Redo covers them. ---
  const runToolUpdate = (updater: (b: Build) => Build, message?: string) => {
    if (!buildId) return;
    toolSeqRef.current += 1;
    // A fresh coalesce key per explicit tool action keeps every click its own undo step.
    updateBuild(buildId, updater, { coalesceKey: `wb-tool-${toolSeqRef.current}` });
    if (message) showNotice(message, { undo: true });
  };

  const applyMaxResolved = (resolved: MaxResolved) => {
    if (!buildId) return;
    toolSeqRef.current += 1;
    updateBuild(buildId, () => resolved.nextBuild, { coalesceKey: `wb-max-${toolSeqRef.current}` });
    bulkSeqRef.current += 1;
    setBulkPulse({ actionId: resolved.actionId, seq: bulkSeqRef.current, slotIndex: resolved.slotIndex });
    showNotice(resolved.summary, { undo: true });
  };

  const runMaxAction = (actionId: MaximizeOptionId, slotIndex?: number) => {
    if (!build) return;
    const resolved = resolveMaxAction(actionId, build, data, slotIndex);
    if (!resolved.changed) {
      showNotice(resolved.summary);
      return;
    }
    if (resolved.costly) {
      setMaxConfirm(resolved);
      return;
    }
    applyMaxResolved(resolved);
  };

  const confirmMaxAction = () => {
    if (!maxConfirm) return;
    const pending = maxConfirm;
    setMaxConfirm(null);
    applyMaxResolved(pending);
  };

  const handleFusionBoardApply = (result: FusionBoardApplyResult) => {
    if (!buildId || result.changedCount <= 0) return;
    updateBuild(buildId, () => result.build, { coalesceKey: 'fusion-board' });
    const base = `Applied ${result.changedCount} fusion change${result.changedCount === 1 ? '' : 's'}`;
    const warningsText = result.warnings.length > 0
      ? ` · ${result.warnings.length} warning${result.warnings.length === 1 ? '' : 's'}: ${result.warnings[0]}`
      : '';
    showNotice(`${base}${warningsText}`, { undo: true });
  };

  const swapFusionRoles = (slotIndex: number) => {
    if (!build) return;
    const slot = build.party[slotIndex];
    if (!slot?.creatureId || !slot.fusionId || slot.creatureId === slot.fusionId) return;
    const oldPrimaryName = index.creatureById.get(slot.creatureId)?.name ?? 'Primary';
    const oldPartnerName = index.creatureById.get(slot.fusionId)?.name ?? 'Partner';
    runToolUpdate((b) => ({
      ...b,
      party: b.party.map((s, i) => (i === slotIndex ? { ...s, creatureId: s.fusionId, fusionId: s.creatureId } : s)),
    }), `Swapped roles in Slot ${pad2(slotIndex + 1)}: ${oldPartnerName} is now primary and ${oldPrimaryName} is the fusion partner.`);
  };

  const setSlotClipboard = (next: SlotClipboard | null) => {
    setSlotClipboardState(next);
    saveSlotClipboard(next);
  };

  const slotLabelOf = (b: Build, i: number): string => {
    const c = b.party[i]?.creatureId ? index.creatureById.get(b.party[i].creatureId!) ?? null : null;
    return `Slot ${pad2(i + 1)}${c ? ` (${c.name})` : ''}`;
  };

  const copyGear = (i: number) => {
    if (!build) return;
    const slot = build.party[i];
    if (!slot) return;
    const gear: GearPayload = cloneJson({
      artifact: slot.artifact, artifactTraitId: slot.artifactTraitId, nether: slot.nether, gems: slot.gems,
    });
    setSlotClipboard({ kind: 'gear', gear, fromSlot: i, fromLabel: slotLabelOf(build, i), at: Date.now() });
    showNotice(`Copied Artifact, Nether blueprint and ${gear.gems.length} Spell Gem${gear.gems.length === 1 ? '' : 's'} from Slot ${pad2(i + 1)}.`);
  };

  const copySlot = (i: number) => {
    if (!build) return;
    const slot = build.party[i];
    if (!slot) return;
    const payload: SlotPayload = cloneJson({
      creatureId: slot.creatureId, fusionId: slot.fusionId, notes: slot.notes,
      artifact: slot.artifact, artifactTraitId: slot.artifactTraitId, nether: slot.nether, gems: slot.gems,
    });
    setSlotClipboard({ kind: 'slot', slot: payload, fromSlot: i, fromLabel: slotLabelOf(build, i), at: Date.now() });
    showNotice(`Copied ${slotLabelOf(build, i)}.`);
  };

  const pasteGear = (i: number) => {
    if (!slotClipboard || !build) return;
    const gear = clipboardGear(slotClipboard);
    const from = slotClipboard.fromSlot;
    const fromName = slotClipboard.fromLabel;
    runToolUpdate((b) => ({
      ...b,
      party: b.party.map((s, k) => {
        if (k !== i) return s;
        const next: PartySlot = {
          ...s,
          artifact: cloneJson(gear.artifact),
          artifactTraitId: gear.artifactTraitId,
          nether: cloneJson(gear.nether),
          gems: cloneJson(gear.gems),
        };
        return syncGemSlots(next, data, index, true);
      }),
    }), `Pasted gear from ${fromName} into Slot ${pad2(i + 1)}${from === i ? '' : ''}.`);
  };

  const pasteSlot = (i: number) => {
    if (!slotClipboard || slotClipboard.kind !== 'slot' || !build) return;
    const src = slotClipboard.slot;
    const from = slotClipboard.fromSlot;
    const fromName = slotClipboard.fromLabel;
    runToolUpdate((b) => {
      const party = b.party.map((s, k) => {
        if (k !== i) return s;
        const next: PartySlot = {
          ...s,
          creatureId: src.creatureId,
          fusionId: src.fusionId,
          notes: src.notes,
          artifact: cloneJson(src.artifact),
          artifactTraitId: src.artifactTraitId,
          nether: cloneJson(src.nether),
          gems: cloneJson(src.gems),
        };
        return syncGemSlots(next, data, index, false);
      });
      // The destination's old creature is gone; a Relic attuned to that slot loses its bearer.
      const relics = i === from ? b.relics : remapRelicBearers(b.relics, (bearer) => (bearer === i ? null : bearer));
      return { ...b, party, relics };
    }, `Pasted ${fromName} into Slot ${pad2(i + 1)}.`);
  };

  const swapSlots = (a: number, bIdx: number) => {
    if (a === bIdx || !build) return;
    runToolUpdate((b) => {
      const sa = b.party[a];
      const sb = b.party[bIdx];
      if (!sa || !sb) return b;
      const party = b.party.slice();
      party[a] = { ...sb, id: sa.id };
      party[bIdx] = { ...sa, id: sb.id };
      // Relic bearer indices move with the creatures they are attuned to.
      const relics = remapRelicBearers(b.relics, (bearer) => (bearer === a ? bIdx : bearer === bIdx ? a : bearer));
      return { ...b, party, relics };
    }, `Swapped Slot ${pad2(a + 1)} with Slot ${pad2(bIdx + 1)}.`);
  };

  const duplicateSlot = (from: number, to: number) => {
    if (from === to || !build) return;
    runToolUpdate((b) => {
      const src = b.party[from];
      const dest = b.party[to];
      if (!src || !dest) return b;
      const copy: PartySlot = { ...cloneJson(src), id: dest.id };
      const party = b.party.map((s, k) => (k === to ? syncGemSlots(copy, data, index, false) : s));
      // Relic bearers are slot indices; the duplicate keeps from's Relics on from and to's Relics on to.
      return { ...b, party };
    }, `Duplicated Slot ${pad2(from + 1)} into Slot ${pad2(to + 1)}.`);
  };

  const moveSlot = (from: number, to: number) => {
    if (from === to || !build) return;
    runToolUpdate((b) => {
      const src = b.party[from];
      const dest = b.party[to];
      if (!src || !dest) return b;
      const baseGems = defaultGemSlots(data);
      const party = b.party.map((s, k) => {
        if (k === to) return { ...src, id: dest.id };
        if (k === from) return blankSlot(src, baseGems);
        return s;
      });
      // Carriers move from -> to; the old creature at `to` is overwritten, so its Relic loses its bearer.
      const relics = remapRelicBearers(b.relics, (bearer) => {
        if (bearer === from) return to;
        if (bearer === to) return null;
        return bearer;
      });
      return { ...b, party, relics };
    }, `Moved Slot ${pad2(from + 1)} to Slot ${pad2(to + 1)}.`);
  };

  const clearSlot = (i: number) => {
    if (!build) return;
    const baseGems = defaultGemSlots(data);
    runToolUpdate((b) => ({
      ...b,
      party: b.party.map((s, k) => (k === i ? blankSlot(s, baseGems) : s)),
      relics: remapRelicBearers(b.relics, (bearer) => (bearer === i ? null : bearer)),
    }), `Cleared Slot ${pad2(i + 1)}.`);
  };

  const copyGearToSlot = (from: number, to: number) => {
    if (from === to || !build) return;
    const slot = build.party[from];
    const dest = build.party[to];
    if (!slot || !dest) return;
    const gear = clipboardGear({
      kind: 'gear', fromSlot: from, fromLabel: slotLabelOf(build, from), at: 0,
      gear: cloneJson({ artifact: slot.artifact, artifactTraitId: slot.artifactTraitId, nether: slot.nether, gems: slot.gems }),
    });
    runToolUpdate((b) => ({
      ...b,
      party: b.party.map((s, k) => {
        if (k !== to) return s;
        const next: PartySlot = {
          ...s,
          artifact: cloneJson(gear.artifact),
          artifactTraitId: gear.artifactTraitId,
          nether: cloneJson(gear.nether),
          gems: cloneJson(gear.gems),
        };
        return syncGemSlots(next, data, index, true);
      }),
    }), `Copied Artifact, Nether blueprint and Spell Gems from Slot ${pad2(from + 1)} to Slot ${pad2(to + 1)}.`);
  };

  const swapGear = (a: number, bIdx: number) => {
    if (a === bIdx || !build) return;
    runToolUpdate((b) => {
      const ga = b.party[a];
      const gb = b.party[bIdx];
      if (!ga || !gb) return b;
      const party = b.party.map((s, k) => {
        if (k === a) return { ...s, artifact: gb.artifact, artifactTraitId: gb.artifactTraitId, nether: gb.nether, gems: gb.gems };
        if (k === bIdx) return { ...s, artifact: ga.artifact, artifactTraitId: ga.artifactTraitId, nether: ga.nether, gems: ga.gems };
        return s;
      });
      return { ...b, party };
    }, `Swapped gear of Slot ${pad2(a + 1)} and Slot ${pad2(bIdx + 1)}.`);
  };

  const clearGear = (i: number) => {
    if (!build) return;
    runToolUpdate((b) => ({
      ...b,
      party: b.party.map((s, k) => {
        if (k !== i) return s;
        const next: PartySlot = {
          ...s,
          artifact: makeEmptyArtifact(),
          artifactTraitId: null,
          nether: makeEmptyNether(),
          gems: [],
        };
        return syncGemSlots(next, data, index, false);
      }),
    }), `Cleared Artifact, Nether blueprint and Spell Gems in Slot ${pad2(i + 1)}.`);
  };

  const applyArtifactToEmpty = (from: number) => {
    if (!build) return;
    const src = build.party[from];
    if (!src) return;
    const targets: number[] = [];
    build.party.forEach((s, k) => {
      if (k !== from && artifactIsEmpty(s.artifact) && !s.artifactTraitId) targets.push(k);
    });
    if (targets.length === 0) {
      showNotice('No other slot has an empty Artifact plan.');
      return;
    }
    const artifact = cloneJson(src.artifact);
    const artifactTraitId = src.artifactTraitId;
    runToolUpdate((b) => ({
      ...b,
      party: b.party.map((s, k) => {
        if (!targets.includes(k)) return s;
        return syncGemSlots({ ...s, artifact: cloneJson(artifact), artifactTraitId }, data, index, true);
      }),
    }), `Applied the Artifact from Slot ${pad2(from + 1)} to ${targets.length} empty slot${targets.length === 1 ? '' : 's'}.`);
  };

  const resetGems = (i: number) => {
    if (!build) return;
    runToolUpdate((b) => ({
      ...b,
      party: b.party.map((s, k) => {
        if (k !== i) return s;
        const count = gemSlotCount(s, data, index);
        return { ...s, gems: Array.from({ length: count }, makeEmptyGem) };
      }),
    }), `Reset Spell Gems in Slot ${pad2(i + 1)}.`);
  };

  const duplicateGem = (slotIndex: number, gi: number) => {
    if (!build) return;
    const slot = build.party[slotIndex];
    const gem = slot?.gems[gi];
    if (!slot || !gem) return;
    const allowed = gemSlotCount(slot, data, index);
    const copy = cloneJson(gem);
    const nextCount = slot.gems.length + 1;
    runToolUpdate((b) => ({
      ...b,
      party: b.party.map((s, k) => (k === slotIndex ? { ...s, gems: [...s.gems, cloneJson(copy)] } : s)),
    }), nextCount > allowed
      ? `Duplicated Gem ${gi + 1} — Slot ${pad2(slotIndex + 1)} now lists ${nextCount} gems for ${allowed} slot${allowed === 1 ? '' : 's'}; Checks flags the overflow.`
      : `Duplicated Gem ${gi + 1} into Spell Gem slot ${nextCount} in Slot ${pad2(slotIndex + 1)}.`);
  };

  const resetGem = (slotIndex: number, gi: number) => {
    if (!build) return;
    runToolUpdate((b) => ({
      ...b,
      party: b.party.map((s, k) => (k === slotIndex
        ? { ...s, gems: s.gems.map((g, j) => (j === gi ? makeEmptyGem() : g)) }
        : s)),
    }), `Reset Gem ${gi + 1} in Slot ${pad2(slotIndex + 1)}.`);
  };

  // --- Checks: jump to the exact section + unambiguous quick fixes ---
  const flashAndScroll = (el: HTMLElement | null, fallback: HTMLElement | null, openSelectors?: string[]) => {
    const target = el ?? fallback;
    if (!target) return;
    if (flashRef.current) {
      flashRef.current.el.classList.remove('is-field-flash');
      window.clearTimeout(flashRef.current.timer);
      flashRef.current = null;
    }
    openCollapsedDetailsFor(target);
    if (openSelectors && openSelectors.length > 0) {
      target.querySelectorAll<HTMLDetailsElement>(openSelectors.join(',')).forEach((child) => {
        if (!child.open) child.open = true;
      });
    }
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    target.classList.remove('is-field-flash');
    target.getBoundingClientRect();
    target.classList.add('is-field-flash');
    const timer = window.setTimeout(() => {
      target.classList.remove('is-field-flash');
      if (flashRef.current?.el === target) flashRef.current = null;
    }, 1900);
    flashRef.current = { el: target, timer };
  };

  const scrollSlotField = (field: string | undefined) => {
    const root = document.querySelector<HTMLElement>('.wb-slot-editor');
    if (!root) return;
    let el: HTMLElement | null = null;
    if (field) {
      el = root.matches(`[data-wb-anchor="${field}"]`) ? root : root.querySelector<HTMLElement>(`[data-wb-anchor="${field}"]`);
    }
    if (!el) el = root.querySelector<HTMLElement>('[data-wb-anchor="slot"]') ?? root;
    // Section-level jumps expand the sub-block that holds the offending field.
    const openSelectors = field === 'artifact'
      ? ['details.wb-artslots-details']
      : field === 'gems'
        ? ['details.wb-gem-props-details']
        : field === 'nether'
          ? ['details.wb-nether']
          : undefined;
    flashAndScroll(el, root, openSelectors);
  };

  const scrollTeamSection = (key: string) => {
    const headingId = TEAM_SECTION_IDS[key];
    const heading = headingId ? document.getElementById(headingId) : null;
    const section = heading?.closest<HTMLElement>('.team-section') ?? heading ?? null;
    if (section) openCollapsedDetailsFor(section);
    flashAndScroll(section, workspaceRef.current);
  };

  const jumpToIssue = (issue: ValidationIssue) => {
    autoTeamTabRef.current = false;
    setMobileFocus('editor');
    if (jumpTimerRef.current != null) {
      window.clearTimeout(jumpTimerRef.current);
      jumpTimerRef.current = null;
    }
    const key = issueSectionKey(issue);
    const isTeam = issue.scope === 'team' || issue.scope === 'build';
    if (isTeam && key === 'party') {
      selectSlot(0);
      jumpTimerRef.current = window.setTimeout(() => scrollSlotField('creature'), 90);
      return;
    }
    if (isTeam) {
      selectTeam();
      jumpTimerRef.current = window.setTimeout(() => scrollTeamSection(key), 90);
      return;
    }
    const si = issue.slotIndex ?? (typeof activeSlot === 'number' ? activeSlot : 0);
    selectSlot(si);
    jumpTimerRef.current = window.setTimeout(() => scrollSlotField(key), 90);
  };

  const goToSlotAnchor = (slotIndex: number, anchor?: string) => {
    autoTeamTabRef.current = false;
    selectSlot(slotIndex);
    setMobileFocus('editor');
    if (jumpTimerRef.current != null) window.clearTimeout(jumpTimerRef.current);
    if (isNarrowLayout()) window.setTimeout(() => scrollToEl(workspaceRef.current), 30);
    jumpTimerRef.current = window.setTimeout(() => scrollSlotField(anchor), 90);
  };

  const goToTeamSection = (section?: string) => {
    autoTeamTabRef.current = false;
    selectTeam();
    setMobileFocus('editor');
    if (jumpTimerRef.current != null) window.clearTimeout(jumpTimerRef.current);
    const key = section === 'relics' ? 'relic' : section;
    jumpTimerRef.current = window.setTimeout(() => {
      if (key && TEAM_SECTION_IDS[key]) scrollTeamSection(key);
      else scrollToEl(workspaceRef.current);
    }, 90);
  };

  const handleAdvisorPicker = (target: AdvicePickerTarget) => {
    const req = advicePickerToRequest(target);
    if (!req) return;
    autoTeamTabRef.current = false;
    selectSlot(req.slotIndex);
    setMobileFocus('editor');
    setPickerActiveId(null);
    setPicker(req);
  };

  const handleAdvisorApplyBuild = (nextBuild: Build, message: string) => {
    if (!buildId) return;
    toolSeqRef.current += 1;
    updateBuild(buildId, () => nextBuild, { coalesceKey: `wb-tool-${toolSeqRef.current}` });
    showNotice(message, { undo: true });
  };

  const navigateBuildTab = (tab: 'numbers' | 'optimize', notice?: string) => {
    if (!buildId) return;
    navigate(`/build/${buildId}/${tab}`, notice ? { state: { notice } } : undefined);
  };

  const quickActionsForIssue = (issue: ValidationIssue): IssueQuickAction[] => {
    if (!build) return [];
    // Team/build issues use the section-aware "Go to …" button (and the card itself) to jump; no extra quick fix.
    if (issue.scope === 'team' || issue.scope === 'build') return [];
    if (issue.scope !== 'slot' || issue.slotIndex == null) return [];
    const slot = build.party[issue.slotIndex];
    if (!slot) return [];
    const match = /^slot-\d+-(.*)$/.exec(issue.id);
    const suffix = match ? match[1] : issue.id;
    const tierRules = artifactTierRules(data);
    const actions: IssueQuickAction[] = [];
    const raiseTo = (tier: number): IssueQuickAction => ({ id: `raise-tier:${tier}`, label: `Raise to tier ${tier}`, primary: true });

    if (suffix === 'artifact-extra-early') {
      actions.push(raiseTo(tierRules.netherTier), { id: 'artifact-extra-off', label: 'Turn off post-50 upgrade' });
    } else if (suffix === 'nether-locked') {
      const art = slot.artifact;
      const needTier = art.tier < tierRules.netherTier;
      const needUp = tierRules.netherRequiresExtraUpgrade && !art.extraUpgrade;
      const label = needTier && needUp
        ? `Set T${tierRules.netherTier} + post-50 upgrade`
        : needTier ? `Raise to tier ${tierRules.netherTier}` : 'Turn on post-50 upgrade';
      actions.push({ id: 'nether-unlock', label, primary: true });
      actions.push({ id: 'nether-clear', label: slot.nether.enabled || netherHasEntries(slot.nether) ? 'Turn off & clear blueprint' : 'Turn off blueprint' });
    } else if (suffix === 'nether-disabled') {
      actions.push({ id: 'nether-enable', label: 'Enable blueprint', primary: true }, { id: 'nether-clear', label: 'Clear Nether entries' });
    } else if (suffix === 'artifact-trait-locked') {
      actions.push(raiseTo(tierRules.artifactTraitTier), { id: 'artifact-trait-clear', label: 'Clear artifact trait' });
    } else if (suffix === 'artifact-spell-locked') {
      actions.push(raiseTo(tierRules.artifactSpellTier), { id: 'artifact-spell-clear', label: 'Clear Artifact spell' });
    } else if (suffix.startsWith('stat-locked-')) {
      const i = Number(suffix.slice('stat-locked-'.length));
      const tier = tierRules.statSlotTiers[i];
      if (tier != null) actions.push(raiseTo(tier));
      actions.push({ id: `stat-clear:${i}`, label: 'Clear stat slot' });
    } else if (suffix.startsWith('trick-locked-')) {
      const i = Number(suffix.slice('trick-locked-'.length));
      const tier = tierRules.trickSlotTiers[i];
      if (tier != null) actions.push(raiseTo(tier));
      actions.push({ id: `trick-clear:${i}`, label: 'Clear trick slot' });
    } else if (suffix === 'fusion-self' || suffix === 'fusion-bad') {
      actions.push({ id: 'fusion-clear', label: 'Clear fusion', primary: true });
      actions.push({ id: 'fusion-choose', label: 'Choose fusion partner' });
    } else if (suffix === 'creature-bad') {
      actions.push({ id: 'creature-choose', label: 'Choose creature', primary: true }, { id: 'creature-clear', label: 'Clear creature' });
    } else if (suffix === 'artifact-tier') {
      actions.push({ id: 'artifact-tier-reset', label: 'Reset tier to 1', primary: true });
    } else if (suffix === 'artifact-type-bad') {
      actions.push({ id: 'artifact-reset', label: 'Reset Artifact', primary: true });
    } else if (suffix === 'artifact-trait-bad') {
      actions.push({ id: 'artifact-trait-clear', label: 'Clear artifact trait', primary: true });
    } else if (suffix === 'artifact-spell-bad') {
      actions.push({ id: 'artifact-spell-clear', label: 'Clear Artifact spell', primary: true });
    } else if (suffix === 'gems-overflow') {
      const allowed = gemSlotCount(slot, data, index);
      actions.push({ id: 'gems-trim', label: `Trim to ${allowed} gem${allowed === 1 ? '' : 's'}`, primary: true });
    } else if (suffix === 'nether-traits-cap') {
      actions.push({ id: 'nether-traits-trim', label: `Keep first ${data.rules.netherStoneRules.maxTraits} traits`, primary: true });
    } else if (suffix === 'nether-spells-cap') {
      actions.push({ id: 'nether-spells-trim', label: `Keep first ${data.rules.netherStoneRules.maxSpells} spells`, primary: true });
    } else if (suffix === 'nether-rarity') {
      actions.push({ id: 'nether-rarity-zero', label: 'Reset rarity to 0', primary: true });
    } else if (suffix === 'nether-trait-bad') {
      actions.push({ id: 'nether-traits-clean', label: 'Clear unknown Nether traits', primary: true });
    } else if (suffix === 'nether-spell-bad') {
      actions.push({ id: 'nether-spells-clean', label: 'Clear unknown Nether spells', primary: true });
    } else if (suffix === 'nether-slots') {
      actions.push({ id: 'nether-slots-clamp', label: 'Clamp extra gem slots', primary: true });
    } else {
      const gemTier = /^gem-tier-(\d+)$/.exec(suffix);
      const gemProps = /^gem-props-(\d+)$/.exec(suffix);
      const gemDup = /^gem-prop-dup-(\d+)$/.exec(suffix);
      const gemBad = /^gem-(?:prop-bad|spell-bad)-(\d+)$/.exec(suffix);
      const gemNoSpell = /^gem-nospell-(\d+)$/.exec(suffix);
      const gemDupSpell = /^gem-duplicate-(\d+)$/.exec(suffix);
      if (gemTier) {
        const gi = Number(gemTier[1]);
        actions.push({ id: `gem-reset:${gi}`, label: `Reset Gem ${gi + 1}`, primary: true });
      } else if (gemProps) {
        const gi = Number(gemProps[1]);
        const gem = slot.gems[gi];
        if (gem) {
          const count = gem.propertyIds.filter(Boolean).length;
          const tiers = data.rules.spellGemRules.propertyTiers?.length ? data.rules.spellGemRules.propertyTiers : [5, 10, 15];
          const targetTier = Math.min(data.rules.spellGemRules.maxTier || 15, tiers[Math.max(0, Math.min(tiers.length - 1, count - 1))] ?? 15);
          actions.push({ id: `gem-raise:${gi}:${targetTier}`, label: `Raise Gem ${gi + 1} to tier ${targetTier}`, primary: true });
          actions.push({ id: `gem-prune:${gi}`, label: 'Clear extra properties' });
        }
      } else if (gemDup) {
        const gi = Number(gemDup[1]);
        actions.push({ id: `gem-dedupe:${gi}`, label: `Remove duplicate properties`, primary: true });
      } else if (gemBad) {
        const gi = Number(gemBad[1]);
        actions.push({ id: `gem-clear:${gi}`, label: `Clear Gem ${gi + 1}`, primary: true });
      } else if (gemNoSpell) {
        const gi = Number(gemNoSpell[1]);
        actions.push({ id: `gem-props-clear:${gi}`, label: `Clear Gem ${gi + 1} properties`, primary: true });
      } else if (gemDupSpell) {
        const gi = Number(gemDupSpell[1]);
        actions.push({ id: `gem-clear:${gi}`, label: `Clear Gem ${gi + 1}`, primary: true });
      }
    }
    return actions;
  };

  const runIssueQuickAction = (issue: ValidationIssue, actionId: string) => {
    if (!build) return;
    if (actionId.startsWith('goto-team-') || actionId === 'goto-slot-01') {
      jumpToIssue(issue);
      return;
    }
    const si = issue.slotIndex;
    if (si == null) return;
    const slot = build.party[si];
    if (!slot) return;
    const slotName = `Slot ${pad2(si + 1)}`;
    if (actionId === 'creature-choose') {
      selectSlot(si);
      setPicker({ kind: 'creature', slotIndex: si });
      return;
    }
    if (actionId === 'fusion-choose') {
      selectSlot(si);
      setPicker({ kind: 'fusion', slotIndex: si });
      return;
    }
    const patchWith = (message: string, updater: (s: PartySlot) => PartySlot) => {
      runToolUpdate((b) => ({ ...b, party: b.party.map((s, k) => (k === si ? updater(s) : s)) }), message);
    };
    const [action, ...rest] = actionId.split(':');
    const n = (idx: number) => (rest[idx] != null ? Number(rest[idx]) : NaN);
    const tierRules = artifactTierRules(data);

    switch (action) {
      case 'raise-tier': {
        const target = Math.max(1, Math.min(tierRules.maxTier, n(0)));
        if (!Number.isFinite(target)) return;
        patchWith(`Raised Artifact to tier ${target} in ${slotName}.`, (s) => ({
          ...s, artifact: { ...s.artifact, tier: Math.max(s.artifact.tier, target) },
        }));
        return;
      }
      case 'artifact-extra-off':
        patchWith(`Turned off the post-50 upgrade in ${slotName}.`, (s) => ({ ...s, artifact: { ...s.artifact, extraUpgrade: false } }));
        return;
      case 'nether-unlock': {
        const requireUpgrade = tierRules.netherRequiresExtraUpgrade;
        patchWith(`Set the Nether requirement (T${tierRules.netherTier}${requireUpgrade ? ' + post-50 upgrade' : ''}) in ${slotName}.`, (s) => ({
          ...s,
          artifact: {
            ...s.artifact,
            tier: Math.max(s.artifact.tier, tierRules.netherTier),
            extraUpgrade: requireUpgrade ? true : s.artifact.extraUpgrade,
          },
        }));
        return;
      }
      case 'nether-clear':
        patchWith(`Turned off and cleared the Nether blueprint in ${slotName}.`, (s) => ({ ...s, nether: makeEmptyNether() }));
        return;
      case 'nether-enable':
        patchWith(`Enabled the Nether blueprint in ${slotName}.`, (s) => ({ ...s, nether: { ...s.nether, enabled: true } }));
        return;
      case 'artifact-trait-clear':
        patchWith(`Cleared the Artifact trait in ${slotName}.`, (s) => ({ ...s, artifactTraitId: null }));
        return;
      case 'artifact-spell-clear':
        patchWith(`Cleared the Artifact Spell Slot in ${slotName}.`, (s) => ({ ...s, artifact: { ...s.artifact, spellSlotId: null } }));
        return;
      case 'artifact-tier-reset':
        patchWith(`Reset Artifact tier to 1 in ${slotName}.`, (s) => ({ ...s, artifact: { ...s.artifact, tier: 1 } }));
        return;
      case 'artifact-reset':
        patchWith(`Reset the Artifact in ${slotName}.`, (s) => ({ ...s, artifact: makeEmptyArtifact(), artifactTraitId: null }));
        return;
      case 'stat-clear': {
        const i = n(0);
        if (!Number.isFinite(i)) return;
        patchWith(`Cleared Stat Slot ${ROMAN[i] ?? i + 1} in ${slotName}.`, (s) => ({
          ...s, artifact: { ...s.artifact, statSlots: s.artifact.statSlots.map((v, k) => (k === i ? null : v)) },
        }));
        return;
      }
      case 'trick-clear': {
        const i = n(0);
        if (!Number.isFinite(i)) return;
        patchWith(`Cleared Trick Slot ${ROMAN[i] ?? i + 1} in ${slotName}.`, (s) => ({
          ...s, artifact: { ...s.artifact, trickSlots: s.artifact.trickSlots.map((v, k) => (k === i ? null : v)) },
        }));
        return;
      }
      case 'fusion-clear':
        patchWith(`Cleared the fusion partner in ${slotName}.`, (s) => ({ ...s, fusionId: null }));
        return;
      case 'creature-clear':
        patchWith(`Cleared the creature in ${slotName}.`, (s) => ({ ...s, creatureId: null, fusionId: null }));
        return;
      case 'gems-trim': {
        const allowed = gemSlotCount(slot, data, index);
        patchWith(`Trimmed ${slotName} to ${allowed} Spell Gem${allowed === 1 ? '' : 's'}.`, (s) => ({ ...s, gems: s.gems.slice(0, allowed) }));
        return;
      }
      case 'gem-reset':
      case 'gem-clear': {
        const gi = n(0);
        if (!Number.isFinite(gi)) return;
        patchWith(`Cleared Gem ${gi + 1} in ${slotName}.`, (s) => ({
          ...s, gems: s.gems.map((g, k) => (k === gi ? makeEmptyGem() : g)),
        }));
        return;
      }
      case 'gem-raise': {
        const gi = n(0);
        const tier = n(1);
        if (!Number.isFinite(gi) || !Number.isFinite(tier)) return;
        patchWith(`Raised Gem ${gi + 1} to tier ${tier} in ${slotName}.`, (s) => ({
          ...s, gems: s.gems.map((g, k) => (k === gi ? { ...g, tier } : g)),
        }));
        return;
      }
      case 'gem-prune': {
        const gi = n(0);
        if (!Number.isFinite(gi)) return;
        patchWith(`Cleared extra properties on Gem ${gi + 1} in ${slotName}.`, (s) => ({
          ...s,
          gems: s.gems.map((g, k) => {
            if (k !== gi) return g;
            const open = propSlotsForTier(g.tier);
            return { ...g, propertyIds: [0, 1, 2].map((pi) => (pi < open ? g.propertyIds[pi] ?? null : null)) };
          }),
        }));
        return;
      }
      case 'gem-dedupe': {
        const gi = n(0);
        if (!Number.isFinite(gi)) return;
        patchWith(`Removed duplicate properties on Gem ${gi + 1} in ${slotName}.`, (s) => ({
          ...s,
          gems: s.gems.map((g, k) => {
            if (k !== gi) return g;
            const seen = new Set<string>();
            return {
              ...g,
              propertyIds: g.propertyIds.map((pid) => {
                if (!pid) return null;
                if (seen.has(pid)) return null;
                seen.add(pid);
                return pid;
              }),
            };
          }),
        }));
        return;
      }
      case 'gem-props-clear': {
        const gi = n(0);
        if (!Number.isFinite(gi)) return;
        patchWith(`Cleared properties on Gem ${gi + 1} in ${slotName}.`, (s) => ({
          ...s, gems: s.gems.map((g, k) => (k === gi ? { ...g, propertyIds: [null, null, null] } : g)),
        }));
        return;
      }
      case 'nether-traits-trim': {
        const max = data.rules.netherStoneRules.maxTraits;
        patchWith(`Kept the first ${max} Nether traits in ${slotName}.`, (s) => ({
          ...s, nether: { ...s.nether, traitIds: s.nether.traitIds.map((v, k) => (k < max ? v : null)) },
        }));
        return;
      }
      case 'nether-spells-trim': {
        const max = data.rules.netherStoneRules.maxSpells;
        patchWith(`Kept the first ${max} Nether spells in ${slotName}.`, (s) => ({
          ...s, nether: { ...s.nether, spellIds: s.nether.spellIds.map((v, k) => (k < max ? v : null)) },
        }));
        return;
      }
      case 'nether-rarity-zero':
        patchWith(`Reset Nether rarity to 0 in ${slotName}.`, (s) => ({ ...s, nether: { ...s.nether, rarity: 0 } }));
        return;
      case 'nether-traits-clean':
        patchWith(`Cleared unknown Nether traits in ${slotName}.`, (s) => ({
          ...s, nether: { ...s.nether, traitIds: s.nether.traitIds.map((v) => (v && index.traitById.has(v) ? v : null)) },
        }));
        return;
      case 'nether-spells-clean':
        patchWith(`Cleared unknown Nether spells in ${slotName}.`, (s) => ({
          ...s, nether: { ...s.nether, spellIds: s.nether.spellIds.map((v) => (v && index.spellById.has(v) ? v : null)) },
        }));
        return;
      case 'nether-slots-clamp': {
        const maxExtra = Math.max(0, Math.min(8, data.rules.netherStoneRules.estimatedMaxSpellSlots || 8));
        patchWith(`Clamped Nether extra Spell Gem slots in ${slotName}.`, (s) => ({
          ...s, nether: { ...s.nether, extraGemSlots: Math.max(0, Math.min(maxExtra, s.nether.extraGemSlots || 0)) },
        }));
        return;
      }
      default:
        return;
    }
  };

  // --- Mobile action bar ---
  const closeMobileSlots = useCallback(() => {
    setMobileSlotsOpen(false);
    window.setTimeout(() => syncMobileFocus(), 0);
  }, [syncMobileFocus]);

  const barSlots = () => {
    setMobileFocus('editor');
    setMobileSlotsOpen(true);
  };
  const barTeam = () => {
    selectTeam();
    setMobileFocus('editor');
    window.setTimeout(() => scrollToEl(workspaceRef.current), 30);
  };
  const scrollToAside = () => {
    if (isNarrowLayout()) window.setTimeout(() => scrollToEl(asideRef.current), 30);
  };
  const barSources = () => {
    if (!sourcesAvailable) return;
    autoTeamTabRef.current = false;
    setAsideTab('sources');
    setMobileFocus('aside');
    scrollToAside();
  };
  const barChecks = () => {
    autoTeamTabRef.current = false;
    setAsideTab('checks');
    setMobileFocus('aside');
    scrollToAside();
  };

  // --- Not found ---
  if (!build) {
    return (
      <div className="wb wb-missing">
        <div className="wb-missing-panel">
          <EmptyState
            icon={<FileQuestion size={20} />}
            title="Build not found"
            action={(
              <Link to="/" className="btn btn-primary">
                <ArrowLeft size={15} aria-hidden="true" /> Back to builds
              </Link>
            )}
          >
            This build isn’t in Saved builds. It may have been removed, or saved on another device.
          </EmptyState>
        </div>
      </div>
    );
  }

  const spec = build.specializationId ? index.specById.get(build.specializationId) ?? null : null;
  const activeIsTeam = activeSlot === 'team';
  const safeSlotIndex = typeof activeSlot === 'number'
    ? Math.max(0, Math.min(Math.max(0, build.party.length - 1), activeSlot))
    : null;
  const activeSlotData = safeSlotIndex != null ? build.party[safeSlotIndex] ?? null : null;
  const slotIssues = safeSlotIndex != null
    ? issues.filter((i) => i.scope === 'slot' && i.slotIndex === safeSlotIndex)
    : [];
  const showTeam = activeIsTeam || !activeSlotData;
  const barBadgeClass = sum.error > 0 ? '' : sum.warning > 0 ? ' is-warn' : ' is-ok';
  const savedLabel = saveStatus.state === 'saving'
    ? 'Saving…'
    : saveStatus.state === 'error'
      ? 'Save failed — export JSON'
      : saveStatus.at
        ? `Saved ${formatSavedTime(saveStatus.at)}`
        : 'Saved';
  const saveStatusTitle = saveStatus.state === 'error'
    ? `Changes could not be saved to this device${saveStatus.error ? `: ${saveStatus.error}` : ''}. Export the build as JSON to preserve it.`
    : saveStatus.state === 'saving'
      ? 'Saving changes to this device…'
      : 'Changes save automatically on this device.';
  const submitHref = `/submit?build=${encodeURIComponent(build.id)}`;
  const fusionCount = build.party.filter((s) => !!s.creatureId && !!s.fusionId && s.creatureId !== s.fusionId).length;

  const sourceTabShown: AsideTab = asideTab === 'sources' && sourcesAvailable
    ? 'sources'
    : asideTab === 'advisor'
      ? 'advisor'
      : 'checks';
  const barActive: 'slots' | 'team' | 'sources' | 'checks' = mobileFocus === 'aside'
    ? (sourceTabShown === 'sources' ? 'sources' : 'checks')
    : (activeIsTeam ? 'team' : 'slots');

  const handleExport = () => {
    setActionsOpen(false);
    downloadBuildJson(build);
    showNotice('Build exported as JSON.');
  };
  const handleDuplicate = () => {
    setActionsOpen(false);
    const copy = duplicateBuild(build.id);
    if (copy) navigate(`/build/${copy.id}`);
  };

  // --- Slot tools passed to the editor ---
  const partyLen = build.party.length || 6;
  const currentSlotIndex = safeSlotIndex ?? Math.max(0, Math.min(partyLen - 1, lastSlotRef.current));
  const tools: SlotTools = {
    clipboard: { slot: !!slotClipboard, gear: !!slotClipboard },
    clipboardLabel: slotClipboard
      ? `${slotClipboard.kind === 'slot' ? 'Slot copy' : 'Gear copy'} · ${slotClipboard.fromLabel}`
      : null,
    prevSlot: () => goToSlot((currentSlotIndex - 1 + partyLen) % partyLen),
    nextSlot: () => goToSlot((currentSlotIndex + 1) % partyLen),
    copySlot,
    pasteSlot,
    duplicateSlot,
    moveSlot,
    swapSlots,
    clearSlot,
    copyGear,
    pasteGear,
    copyGearToSlot,
    swapGear,
    clearGear,
    applyArtifactToEmpty,
    resetGems,
    duplicateGem,
    resetGem,
    swapFusionRoles,
    jumpField: (field: string) => scrollSlotField(field),
  };

  const teamCounts = countIssues(issues, (i) => i.scope === 'team' || i.scope === 'build');
  const specPerkCount = Object.keys(build.perkRanks || {}).filter((k) => (build.perkRanks[k] ?? 0) > 0).length;
  const relicCount = build.relics.filter((r) => !!r.relicId).length;

  // --- Wide picker helpers (fusion + creature pickers) ---
  const pickerTargetBar = picker && (picker.kind === 'fusion' || picker.kind === 'creature') ? (
    <div className="wb-pick-targets" role="group" aria-label="Target slot">
      {build.party.map((s, i) => {
        const hasPrimary = !!s.creatureId;
        const fused = hasPrimary && !!s.fusionId && s.fusionId !== s.creatureId;
        let status: string;
        if (fused) status = '✓ fused';
        else if (picker.kind === 'fusion') status = hasPrimary ? '● needs partner' : '○ no primary';
        else status = hasPrimary ? '● current' : '○ needs creature';
        const isCurrent = picker.slotIndex === i;
        return (
          <button
            key={s.id}
            type="button"
            className={`chip wb-pick-target${isCurrent ? ' is-active' : ''}${fused ? ' is-fused' : ''}`}
            aria-pressed={isCurrent}
            title={`Edit Slot ${pad2(i + 1)} — ${status}`}
            onClick={() => {
              if (isCurrent) return;
              setPicker((prev) => (prev && (prev.kind === 'fusion' || prev.kind === 'creature') ? { ...prev, slotIndex: i } : prev));
            }}
          >
            <span className="wb-pick-target-no">{pad2(i + 1)}</span>
            <span className="wb-pick-target-state">{status}</span>
          </button>
        );
      })}
    </div>
  ) : undefined;

  const renderPickerSidePanel = (activeItem: PickerItem | null): ReactNode => {
    if (!picker || (picker.kind !== 'fusion' && picker.kind !== 'creature')) return null;
    const slot = build.party[picker.slotIndex];
    if (!slot) return null;
    const activeId = activeItem?.id ?? null;
    let primaryId: string | null;
    let partnerId: string | null;
    if (picker.kind === 'fusion') {
      primaryId = slot.creatureId ?? null;
      partnerId = activeId && activeId !== slot.creatureId ? activeId : (slot.fusionId ?? null);
    } else if (!activeId) {
      primaryId = slot.creatureId ?? null;
      partnerId = slot.fusionId ?? null;
    } else if (activeId === slot.fusionId) {
      // Choosing the current fusion partner as primary swaps roles in one step.
      primaryId = activeId;
      partnerId = slot.creatureId && slot.creatureId !== activeId ? slot.creatureId : null;
    } else {
      primaryId = activeId;
      partnerId = slot.fusionId && slot.fusionId !== activeId ? slot.fusionId : null;
    }
    const preview = fusionPreview(primaryId, partnerId, slot, index, data, {
      build,
      slotIndex: picker.slotIndex,
    });
    return (
      <div className="wb-picker-preview" data-active-id={pickerActiveId ?? undefined}>
        <FusionCandidatePreview preview={preview} index={index} compact />
      </div>
    );
  };

  const pickerBanner = pickerView
    ? (picker?.reason ? (
      <>
        <div className="wb-pick-context wb-pick-reason">
          <span><strong>Advisor:</strong> {picker.reason}</span>
        </div>
        {pickerView.contextBanner}
      </>
    ) : pickerView.contextBanner)
    : undefined;

  return (
    <div className="wb" ref={rootRef}>
      <BuildWorkspaceNav
        build={build}
        renderBar={(tabs) => (
          <header className="wb-head">
            <Link to="/" className="wb-back" title="Back to all builds" aria-label="Back to all builds">
              <ArrowLeft size={15} aria-hidden="true" /><span>Builds</span>
            </Link>

            <div className="wb-name-field">
              <input
                className="wb-name-input"
                type="text"
                value={build.name}
                onChange={(e) => patchBuild(build.id, { name: e.target.value })}
                onBlur={(e) => { if (!e.currentTarget.value.trim()) patchBuild(build.id, { name: 'Untitled build' }); }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); }
                  else if (e.key === 'Escape') { e.preventDefault(); e.currentTarget.blur(); }
                }}
                placeholder="Untitled build"
                maxLength={80}
                aria-label="Build name"
                spellCheck={false}
              />
              <Pencil size={13} className="wb-name-icon" aria-hidden="true" />
            </div>

            <button
              type="button"
              className={`wb-spec-chip motion-press${spec ? '' : ' is-empty'}${spec?.isChallenge ? ' is-challenge' : ''}`}
              onClick={spec ? goToTeam : openSpecChooser}
              title={spec ? `${spec.name} — edit Team & rules` : 'Choose a specialization (any specialization is legal)'}
            >
              {spec ? (
                <span className="wb-spec-seal" aria-hidden="true">
                  <SpecSeal abbr={specAbbr(spec)} name={spec.name} size={20} active animateKey={`${spec.id}:${specSealKey}`} />
                </span>
              ) : (
                <Sparkles size={13} aria-hidden="true" />
              )}
              <span className="wb-spec-chip-label">{spec ? spec.name : 'Choose specialization'}</span>
            </button>

            {tabs}

            <div className="wb-head-undo" role="group" aria-label="Edit history">
            <button
              type="button"
              className="wb-icon-btn"
              onClick={() => undoBuild(build.id)}
              disabled={!undoAvailable}
              aria-label="Undo last change"
              title={undoAvailable ? 'Undo (Ctrl+Z)' : 'Nothing to undo'}
            >
              <Undo2 size={15} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="wb-icon-btn"
              onClick={() => redoBuild(build.id)}
              disabled={!redoAvailable}
              aria-label="Redo last undone change"
              title={redoAvailable ? 'Redo (Ctrl+Shift+Z or Ctrl+Y)' : 'Nothing to redo'}
            >
              <Redo2 size={15} aria-hidden="true" />
            </button>
          </div>

          <div className={`wb-saved is-${saveStatus.state}`} title={saveStatusTitle}>
            <InkSaveSigil
              state={saveStatus.state === 'saving' ? 'saving' : saveStatus.state === 'error' ? 'error' : 'saved'}
              size={18}
              aria-hidden
            />
            {saveStatus.state === 'error' ? (
              <button
                type="button"
                className="wb-saved-text wb-saved-export"
                onClick={handleExport}
                title={`${saveStatusTitle} Click to export this build as JSON.`}
              >
                {savedLabel}
              </button>
            ) : (
              <span className="wb-saved-text" role="status" aria-live="polite">{savedLabel}</span>
            )}
          </div>

            <div className="wb-head-checks" role="group" aria-label="Legality check summary">
              <button
                type="button"
                className={`wb-count wb-status-pill${sum.error > 0 ? ' is-error' : sum.warning > 0 ? ' is-warn' : ' is-ok'}`}
                onClick={openChecks}
                aria-label={`${sum.error} error${sum.error === 1 ? '' : 's'}, ${sum.warning} warning${sum.warning === 1 ? '' : 's'} — open Checks`}
                title={`${sum.error} error${sum.error === 1 ? '' : 's'}, ${sum.warning} warning${sum.warning === 1 ? '' : 's'} — open Checks`}
              >
                {sum.error > 0
                  ? <XCircle size={14} aria-hidden="true" />
                  : <CheckCircle2 size={14} aria-hidden="true" />}
                {sum.error > 0 ? (
                  <span className="wb-status-text">
                    <strong key={`err-${sum.error}`} className="motion-count-settle">{sum.error}</strong>{' '}
                    <span className="wb-count-word">error{sum.error === 1 ? '' : 's'}</span>
                    {sum.warning > 0 ? (
                      <> · <strong key={`warn-${sum.warning}`} className="motion-count-settle">{sum.warning}</strong>{' '}
                        <span className="wb-count-word">warning{sum.warning === 1 ? '' : 's'}</span></>
                    ) : null}
                  </span>
                ) : (
                  <span className="wb-status-text">
                    Legal
                    {sum.warning > 0 ? (
                      <span className="wb-status-warn">
                        {' '}· <strong key={`warn-${sum.warning}`} className="motion-count-settle">{sum.warning}</strong>{' '}
                        <span className="wb-count-word">warning{sum.warning === 1 ? '' : 's'}</span>
                      </span>
                    ) : null}
                  </span>
                )}
                <span className="sr-only">{sum.error} errors, {sum.warning} warnings</span>
              </button>
            </div>

            <div className="wb-head-actions" role="group" aria-label="Build actions">
              <MaximizeMenu build={build} data={data} onRun={(optionId) => runMaxAction(optionId)} className="wb-head-maximize" />
              <button
                type="button"
                className="wb-icon-btn wb-head-share"
                onClick={() => setShareOpen(true)}
                aria-label="Share build"
                title="Share build link or code"
              >
                <Share2 size={15} aria-hidden="true" />
              </button>
            </div>

            <div className="wb-head-more" ref={actionsRef}>
              <button
                type="button"
                className="wb-icon-btn wb-head-more-btn"
                aria-label="More build actions"
                aria-haspopup="menu"
                aria-expanded={actionsOpen}
                onClick={() => setActionsOpen((v) => !v)}
                title="More build actions"
              >
                <MoreHorizontal size={16} aria-hidden="true" />
              </button>
              {actionsOpen && (
                <div className="wb-head-more-pop" role="menu" aria-label="More build actions">
                  <div className="wb-head-more-maximize">
                    <MaximizeMenu
                      build={build}
                      data={data}
                      onRun={(optionId) => { setActionsOpen(false); runMaxAction(optionId); }}
                    />
                  </div>
                  <button
                    type="button"
                    role="menuitem"
                    className="wb-head-more-item"
                    onClick={() => { setActionsOpen(false); openFusionBoard(); }}
                  >
                    <Dna size={14} aria-hidden="true" /><span>Fusion Board · {fusionCount}/6</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="wb-head-more-item"
                    onClick={() => { setActionsOpen(false); openSpecChooser(); }}
                  >
                    <Sparkles size={14} aria-hidden="true" /><span>{spec ? 'Change specialization' : 'Choose specialization'}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="wb-head-more-item"
                    onClick={() => { setActionsOpen(false); openAdvisor(); }}
                  >
                    <Sparkles size={14} aria-hidden="true" /><span>Advisor · {advisorCount} item{advisorCount === 1 ? '' : 's'}</span>
                  </button>
                  <div className="wb-head-more-sep" role="separator" />
                  <button
                    type="button"
                    role="menuitem"
                    className="wb-head-more-item"
                    onClick={() => { setActionsOpen(false); setShareOpen(true); }}
                  >
                    <Share2 size={14} aria-hidden="true" /><span>Share</span>
                  </button>
                  <button type="button" role="menuitem" className="wb-head-more-item" onClick={handleExport}>
                    <Download size={14} aria-hidden="true" /><span>Export JSON</span>
                  </button>
                  <button type="button" role="menuitem" className="wb-head-more-item" onClick={handleDuplicate}>
                    <Copy size={14} aria-hidden="true" /><span>Duplicate build</span>
                  </button>
                  <Link role="menuitem" to={submitHref} className="wb-head-more-item" onClick={() => setActionsOpen(false)}>
                    <Send size={14} aria-hidden="true" /><span>Submit for review</span>
                  </Link>
                  <div className="wb-head-more-sep" role="separator" />
                  <button
                    type="button"
                    role="menuitem"
                    className="wb-head-more-item"
                    disabled={!undoAvailable}
                    onClick={() => { setActionsOpen(false); undoBuild(build.id); }}
                  >
                    <Undo2 size={14} aria-hidden="true" /><span>Undo</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="wb-head-more-item"
                    disabled={!redoAvailable}
                    onClick={() => { setActionsOpen(false); redoBuild(build.id); }}
                  >
                    <Redo2 size={14} aria-hidden="true" /><span>Redo</span>
                  </button>
                </div>
              )}
            </div>
          </header>
        )}
      />
      <h1 className="sr-only">{build.name} — build workbench</h1>

      <div className="wb-main">
        <div className="wb-workspace wb-scroll-anchor" ref={workspaceRef}>
          <PartyNav
            variant="strip"
            build={build}
            activeSlot={activeSlot}
            issues={issues}
            data={data}
            index={index}
            onSelectSlot={goToSlot}
            onSelectTeam={goToTeam}
            onOpenFusionBoard={openFusionBoard}
          />

          <div className="wb-grid">
            <div className="wb-rail-wrap">
              <PartyNav
                variant="rail"
                build={build}
                activeSlot={activeSlot}
                issues={issues}
                data={data}
                index={index}
                onSelectSlot={selectSlot}
                onSelectTeam={goToTeam}
                onOpenFusionBoard={openFusionBoard}
              />
            </div>

            <div className="wb-editor">
              {showTeam ? (
                <TeamPanel
                  build={build}
                  onRunMax={(actionId) => runMaxAction(actionId)}
                  maxPulse={bulkPulse}
                />
              ) : activeSlotData && safeSlotIndex != null ? (
                <SlotEditor
                  key={activeSlotData.id}
                  slot={activeSlotData}
                  slotIndex={safeSlotIndex}
                  slotCount={build.party.length}
                  data={data}
                  index={index}
                  issues={slotIssues}
                  patchSlot={patchSlot}
                  openPicker={handleOpenPicker}
                  openSources={openSources}
                  onOpenChecks={openChecks}
                  onClearFocus={clearFocus}
                  tools={tools}
                  hasSpec={!!spec}
                  onChooseSpec={openSpecChooser}
                  onOpenFusionBoard={openFusionBoard}
                  onRunMax={runMaxAction}
                  maxPulse={bulkPulse}
                />
              ) : null}
            </div>

            <SourcesAside
              asideRef={asideRef}
              build={build}
              data={data}
              index={index}
              activeSlot={activeSlot}
              tab={asideTab}
              onTabChange={handleTabChange}
              sourceFocus={sourceFocus}
              onClearFocus={clearFocus}
              issues={issues}
              onGoToIssue={jumpToIssue}
              issueQuickActions={quickActionsForIssue}
              onIssueQuickAction={runIssueQuickAction}
              issueGoLabel={issueGoLabel}
              advisorCount={advisorCount}
              advisorView={(
                <AdvisorPanel
                  build={build}
                  data={data}
                  index={index}
                  activeSlot={safeSlotIndex}
                  onApplyBuild={handleAdvisorApplyBuild}
                  onGoToSlot={goToSlotAnchor}
                  onGoToTeam={goToTeamSection}
                  onOpenPicker={handleAdvisorPicker}
                  onOpenCoverage={() => navigateBuildTab('numbers', 'Coverage and unmodeled clauses are listed on the Numbers tab below.')}
                  onOpenOptimizer={() => navigateBuildTab('optimize')}
                  onOpenNumbers={() => navigateBuildTab('numbers')}
                  onUndo={() => undoBuild(build.id)}
                />
              )}
            />
          </div>
        </div>
      </div>

      {/* Mobile action bar (shown at <= 1150px) */}
      <nav className="wb-mobilebar" aria-label="Workbench quick actions">
        <button
          type="button"
          className={`wb-mobilebar-btn${barActive === 'slots' ? ' is-active' : ''}`}
          onClick={barSlots}
          aria-haspopup="dialog"
          aria-expanded={mobileSlotsOpen}
        >
          <Layers size={19} aria-hidden="true" /><span>Slots</span>
        </button>
        <button type="button" className={`wb-mobilebar-btn${barActive === 'team' ? ' is-active' : ''}`} onClick={barTeam}>
          <ScrollText size={19} aria-hidden="true" /><span>Team</span>
        </button>
        <button
          type="button"
          className={`wb-mobilebar-btn${barActive === 'sources' ? ' is-active' : ''}`}
          onClick={barSources}
          disabled={!sourcesAvailable}
          title={sourcesAvailable ? 'Open collected sources' : 'No collected sources for this slot'}
        >
          <BookOpen size={19} aria-hidden="true" /><span>Sources</span>
        </button>
        <button type="button" className={`wb-mobilebar-btn${barActive === 'checks' ? ' is-active' : ''}`} onClick={barChecks}>
          <ShieldCheck size={19} aria-hidden="true" /><span>Checks</span>
          <span className={`wb-mobilebar-badge${barBadgeClass}`}>{issues.length}</span>
        </button>
      </nav>

      {/* Mobile party sheet (Slots button) */}
      {mobileSlotsOpen && (
        <div
          className="wb-sheet-layer"
          role="presentation"
          onMouseDown={(e) => { if (e.target === e.currentTarget) closeMobileSlots(); }}
        >
          <div className="wb-sheet" role="dialog" aria-modal="true" aria-label="Party slots">
            <header className="wb-sheet-head">
              <div>
                <div className="eyebrow">The party</div>
                <h2 className="wb-sheet-title">Slots</h2>
              </div>
              <div className="wb-sheet-head-actions">
                <button
                  type="button"
                  className="btn btn-sm btn-secondary wb-sheet-fusion-btn motion-press"
                  onClick={() => { closeMobileSlots(); openFusionBoard(); }}
                >
                  <Dna size={13} aria-hidden="true" /> Fusions {fusionCount}/6 · Plan
                </button>
                <button type="button" className="icon-btn wb-sheet-close" onClick={closeMobileSlots} aria-label="Close slots">
                  <X size={18} aria-hidden="true" />
                </button>
              </div>
            </header>
            <div className="wb-sheet-body">
              <button
                type="button"
                className={`wb-sheetslot-main wb-sheet-team${activeIsTeam ? ' is-active' : ''}`}
                onClick={() => { closeMobileSlots(); goToTeam(); }}
              >
                <span className="wb-sheet-media wb-sheet-team-icon" aria-hidden="true"><ScrollText size={17} /></span>
                <span className="wb-sheet-slot-info">
                  <span className="wb-sheet-slot-title">Team &amp; rules</span>
                  <span className="wb-sheet-slot-meta">{spec ? spec.name : 'Choose specialization'} · {specPerkCount} perk{specPerkCount === 1 ? '' : 's'} · {relicCount} relic{relicCount === 1 ? '' : 's'}</span>
                </span>
                <IssueBadge errors={teamCounts.errors} warnings={teamCounts.warnings} />
              </button>

              {build.party.map((slot, idx) => {
                const number = pad2(idx + 1);
                const cr = slot.creatureId ? index.creatureById.get(slot.creatureId) ?? null : null;
                const partner = slot.fusionId ? index.creatureById.get(slot.fusionId) ?? null : null;
                const partnerName = partner?.name ?? (slot.fusionId ? 'Unknown partner' : null);
                const effClass = effectiveCreatureClass(slot, index) ?? '';
                const artType = slot.artifact.typeId ? index.artifactTypeById.get(slot.artifact.typeId) ?? null : null;
                const totalGems = gemSlotCount(slot, data, index);
                const filledGems = slot.gems.filter((g) => !!g.spellId).length;
                const counts = countIssues(issues, (i) => i.scope === 'slot' && i.slotIndex === idx);
                const hasGear = slotHasGear(slot);
                const selected = activeSlot === idx;
                return (
                  <div key={slot.id} className={`wb-sheetslot${selected ? ' is-active' : ''}${cr ? '' : ' is-empty'}`}>
                    <button
                      type="button"
                      className="wb-sheetslot-main"
                      onClick={() => { closeMobileSlots(); goToSlot(idx); }}
                      aria-label={`Edit Slot ${number}${cr ? `: ${cr.name}` : ' (empty)'}`}
                    >
                      <span className="wb-sheet-media" aria-hidden="true">
                        {cr ? (
                          <CreatureSprite name={cr.name} sprite={cr.sprite} klass={cr.klass} size="sm" />
                        ) : (
                          <span className="wb-sheet-empty-no">{number}</span>
                        )}
                        {cr ? <span className="wb-sheet-no">{number}</span> : null}
                      </span>
                      <span className="wb-sheet-slot-info">
                        <span className="wb-sheet-slot-title">{cr ? cr.name : 'Empty slot'}</span>
                        {cr ? (
                          <span className="wb-sheet-slot-meta">
                            <ClassBadge klass={effClass || undefined} />
                            <span>{artType ? `${artType.name} · T${slot.artifact.tier}` : 'No artifact'}</span>
                            <span><Gem size={11} aria-hidden="true" /> {filledGems}/{totalGems} gems</span>
                            <span className={`wb-fusionchip${partnerName ? '' : ' is-none'}`} title={partnerName ? `Fused: ${partnerName}` : 'No fusion partner yet'}>
                              {partnerName ? `Fused: ${partnerName}` : 'No partner'}
                            </span>
                          </span>
                        ) : (
                          <span className="wb-sheet-slot-meta">No creature yet — quick add opens the creature picker</span>
                        )}
                      </span>
                      <IssueBadge errors={counts.errors} warnings={counts.warnings} ok={!!cr} />
                    </button>
                    <div className="wb-sheet-slot-actions">
                      {!cr ? (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => { closeMobileSlots(); selectSlot(idx); setPicker({ kind: 'creature', slotIndex: idx }); }}
                        >
                          <Plus size={13} aria-hidden="true" /> Add creature
                        </button>
                      ) : null}
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => copySlot(idx)}>
                        <Copy size={13} aria-hidden="true" /> Copy slot
                      </button>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => copyGear(idx)}>
                        <Copy size={13} aria-hidden="true" /> Copy gear
                      </button>
                      {slotClipboard ? (
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => pasteGear(idx)}>
                          Paste gear
                        </button>
                      ) : null}
                      {cr || hasGear || slot.notes ? (
                        <button type="button" className="btn btn-ghost btn-sm wb-danger-text" onClick={() => clearSlot(idx)}>
                          <Trash2 size={13} aria-hidden="true" /> Clear
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* One shared Picker modal for every field on the page */}
      <Picker
        open={!!picker && !!pickerView}
        onClose={closePicker}
        title={pickerView?.title ?? ''}
        subtitle={pickerView?.subtitle}
        items={pickerView?.items ?? NO_ITEMS}
        onSelect={handlePickerSelect}
        selectedId={pickerView?.selectedId ?? null}
        allowClear={!!pickerView?.selectedId}
        onClear={handlePickerClear}
        placeholder={pickerView?.placeholder}
        groupFilterLabel="All"
        quickMode={pickerView?.quickMode}
        initialQuick={pickerView?.initialQuick}
        quickFilters={pickerView?.quickFilters}
        selectFilters={pickerView?.selectFilters}
        facets={pickerView?.facets}
        sortOptions={pickerView?.sortOptions}
        defaultSort={pickerView?.defaultSort}
        recommended={pickerView?.recommended}
        contextBanner={pickerBanner}
        targetBar={pickerView?.variant === 'wide' ? pickerTargetBar : undefined}
        variant={pickerView?.variant}
        sidePanel={pickerView?.variant === 'wide' ? renderPickerSidePanel : undefined}
        onActiveChange={(item) => setPickerActiveId(item?.id ?? null)}
        hideGroups={pickerView?.hideGroups}
        compact={pickerView?.compact}
        onUseNext={pickerView?.useNext ? handlePickerUseNext : undefined}
        defaultHidden={pickerView?.defaultHidden}
        recentKey={pickerView?.recentKey}
        isDisabled={pickerView?.isDisabled}
      />

      <SpecChooser
        open={specChooserOpen}
        build={build}
        data={data}
        onChoose={handleSpecChoose}
        onSkip={handleSpecSkip}
        onClose={handleSpecChooserClose}
      />

      <FusionBoard
        open={fusionBoardOpen}
        build={build}
        data={data}
        index={index}
        onClose={() => setFusionBoardOpen(false)}
        onApply={handleFusionBoardApply}
      />

      <Modal
        open={!!maxConfirm}
        onClose={() => setMaxConfirm(null)}
        title={maxConfirm?.title ?? 'Confirm maximize action'}
        size="sm"
        footer={(
          <div className="wb-confirm-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setMaxConfirm(null)}>Cancel</button>
            <button type="button" className="btn btn-primary motion-press" onClick={confirmMaxAction}>
              {maxConfirm?.confirmLabel ?? 'Apply'}
            </button>
          </div>
        )}
      >
        {maxConfirm ? (
          <div className="wb-confirm-body">
            <p className="wb-confirm-summary">{maxConfirm.summary}</p>
            {maxConfirm.detailLines.length > 0 ? (
              <ul className="wb-confirm-details">
                {maxConfirm.detailLines.map((line) => <li key={line}>{line}</li>)}
              </ul>
            ) : null}
            <p className="wb-confirm-note">
              Applies as a single change with Undo. Costs are estimates from the documented rules.
            </p>
          </div>
        ) : null}
      </Modal>

      <ShareBuildModal build={build} open={shareOpen} onClose={() => setShareOpen(false)} />

      {notice && (
        <div className="toast wb-toast" role="status">
          <CheckCircle2 size={14} aria-hidden="true" />
          <span>{notice.text}</span>
          {notice.undo && (
            <button
              type="button"
              className="wb-toast-undo"
              onClick={() => { undoBuild(build.id); setNotice(null); }}
            >
              <Undo2 size={13} aria-hidden="true" /> Undo
            </button>
          )}
        </div>
      )}
    </div>
  );
}
