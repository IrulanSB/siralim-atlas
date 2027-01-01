import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowLeft, CheckCircle2, Copy, FileQuestion,
  MoreHorizontal, PanelRightOpen, Pencil, Share2, Send, Sparkles, Trash2, Undo2, X,
} from 'lucide-react';
import { useAppData } from '../../lib/data';
import { useBuild, useBuilds, useBuildSaveStatus } from '../../lib/store';
import { buildSemanticFingerprint } from '../../lib/buildFingerprint';
import { createTraitHoverStore } from './traitHover';
import { BuildWorkspaceNav } from '../build/BuildWorkspaceNav';
import {
  artifactTierRules, createEmptyBuild, createEmptySlot, defaultGemSlots, effectiveCreatureClass, gemSlotCount,
  makeEmptyArtifact, makeEmptyGem, makeEmptyNether, propSlotsForTier, summarizeIssues, syncGemSlots, validateBuild,
} from '../../lib/build';
import {
  maxArtifactTier, maxCardTargets, maxGemTiers, maxGuildTargets, maxNetherExtraGemSlots, maxNonAscensionPerks, maxRelicRanks,
  setNetherEstimateRarity, trimAnointments,
} from '../../lib/maximize';
import type { MaximizeOptionId } from '../../lib/maximize';
import { prunePerkOrderForSpec } from '../../lib/perkOrder';
import { formatNumber } from '../../lib/format';
import type {
  AppData, ArtifactPlan, Build, DataIndexes, GemPlan, NetherPlan, PartySlot, PickerItem, RelicPlan, ValidationIssue,
} from '../../lib/types';
import { ShareBuildModal } from '../../components/ShareBuildModal';
import { InfoTip } from '../../components/InfoTip';
import { EmptyState, Modal } from '../../components/ui';
import { GameIcon } from '../../components/GameIcon';
import { useCreatureSearchIndex, usePickerItemSets } from './pickerItems';
import {
  RELIC_DEFAULT_RANK, defaultRelicBearer, describePicker, planRelicAdd, relicBearerLabel,
} from './pickerConfig';
import { Roster } from './Roster';
import type { RosterContextAction, RosterFlash } from './Roster';
import { nextFillTarget, supportsUseNext } from '../../lib/pickerFlow';
import {
  getTopmostModalDialog, hasOpenMenu, isEscapeKeyEvent, isTypingTarget,
} from '../../lib/hotkeys';
import type { SlotTools } from './SlotMore';
import { InspectorPanel } from './InspectorPanel';
import type { InspectorMotionCue } from './InspectorPanel';
import { useIsoLayoutEffect } from './motionPack';
import { DockPicker } from './DockPicker';
import { saveSetupDraft } from './SetupWorkspace';
import { applySignatureCreature, setupDraftChanged, signatureCreatureNotice } from './setupHelpers';
import type { SetupDraft, SignatureCreatureOutcome } from './setupHelpers';
import { TeamWorkspace } from './TeamWorkspace';
import { AdvisorPanelView, useAdvisorReport } from './AdvisorPanel';
import {
  applyPartyReorder, createTraitSwapLookup, matchWorkbenchShortcut, parseSlotParam, reorderPartySlots, swapTraitSlots,
} from './workbenchHelpers';
import type { TraitSlotRef } from './workbenchHelpers';
import type { AdvicePickerTarget } from '../../lib/advisor';
import { setItemNote } from '../../lib/itemNotes';
import type { AsideTab, BoxFocus, BoxKind, GearTab, MaxPulse, PickerRequest, TeamTab, TraitSlotKind } from './types';
import { readRememberedBox, writeTeamTab } from './teamTabMemory';
import { BoxInspector } from './BoxInspector';
import { useAcquisitionCopyPrompt } from '../acquisition/copyPrompt';
import type { IssueQuickAction } from './ChecksBody';
import './workbench.css';
import './dockPicker.css';

const NO_ITEMS: PickerItem[] = [];
const SLOT_CLIPBOARD_KEY = 'siralim.atlas.wb.slotClipboard';
const DOCK_COLLAPSED_KEY = 'siralim.atlas.wb.dockCollapsed';
const SPEC_SKIP_KEY_PREFIX = 'siralim.atlas.wb.specSkipped.';
const ROMAN = ['I', 'II', 'III', 'IV', 'V'];
const TEAM_SECTION_TABS: Record<string, BoxKind> = {
  relic: 'relics',
  relics: 'relics',
  cards: 'cards',
  guilds: 'guilds',
  macros: 'macros',
  notes: 'notes',
  perks: 'spec',
  anointments: 'spec',
  specialization: 'spec',
  spec: 'spec',
  gear: 'artifact',
  artifact: 'artifact',
  artifactTrait: 'artifact',
  traits: 'artifact',
  nether: 'nether',
  gems: 'gems',
  slotNotes: 'slot',
  slotnotes: 'slot',
  slot: 'slot',
  creature: 'slot',
};
const GEAR_FIELD_TABS: Record<string, GearTab> = {
  artifact: 'artifact',
  artifactTrait: 'artifact',
  traits: 'artifact',
  nether: 'nether',
  gems: 'gems',
  notes: 'notes',
};
const GEAR_TO_BOX: Record<GearTab, BoxKind> = {
  artifact: 'artifact',
  nether: 'nether',
  gems: 'gems',
  notes: 'slot',
};
const GEAR_ANCHOR: Record<string, string> = {
  artifact: 'artifact',
  artifactTrait: 'artifactTrait',
  traits: 'artifactTrait',
  nether: 'nether',
  gems: 'gems',
  notes: 'slot',
};

// ---------------------------------------------------------------------------
// Session storage markers
// ---------------------------------------------------------------------------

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
  if ((b.macros ?? []).length > 0) return false;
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

// ---------------------------------------------------------------------------
// Maximize action resolution (single snapshot, Undo toast)
// ---------------------------------------------------------------------------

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

function pad2(n: number): string {
  return String(n).padStart(2, '0');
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
  personality?: string | null;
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
  return !!slot.creatureId || !!slot.fusionId || slotHasGear(slot) || !!slot.notes || !!slot.personality;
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
      default: return 'Go to build';
    }
  }
  switch (key) {
    case 'creature': return 'Go to creature';
    case 'fusion': return 'Go to fusion picker';
    case 'artifact': return 'Go to Artifact';
    case 'artifactTrait': return 'Go to Artifact trait';
    case 'nether': return 'Go to Nether blueprint';
    case 'traits': return 'Go to traits';
    case 'gems': return 'Go to Spell Gems';
    case 'notes': return 'Go to Notes';
    default: return `Go to Slot ${pad2((issue.slotIndex ?? 0) + 1)}`;
  }
}

interface Notice {
  text: string;
  undo?: boolean;
  id: number;
}

function isNarrowDock(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(max-width: 1023px)').matches;
}

function readDockCollapsed(): boolean {
  try {
    return typeof window !== 'undefined' && window.localStorage.getItem(DOCK_COLLAPSED_KEY) === '1';
  } catch {
    return false;
  }
}

function writeDockCollapsed(collapsed: boolean): void {
  try {
    if (typeof window !== 'undefined') window.localStorage.setItem(DOCK_COLLAPSED_KEY, collapsed ? '1' : '0');
  } catch {
    // Storage may be unavailable; collapse state still works in memory.
  }
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function WorkbenchPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const routeState = (location.state ?? null) as { chooseSpec?: boolean; openAdvisor?: boolean } | null;
  const { data, index } = useAppData();
  const {
    updateBuild, patchBuild, duplicateBuild, deleteBuildWithUndo, undoBuild, redoBuild, canUndo, canRedo,
  } = useBuilds();
  const copyPrompt = useAcquisitionCopyPrompt();
  const buildRef = useRef<Build | null>(null);
  const prevPartyRef = useRef<PartySlot[] | null>(null);
  const build = useBuild(id);
  buildRef.current = build;
  const buildId = build?.id;
  const undoAvailable = buildId ? canUndo(buildId) : false;
  const redoAvailable = buildId ? canRedo(buildId) : false;
  const saveStatus = useBuildSaveStatus(buildId);

  // --- Layout state ---
  // Legacy `?mode=team` deep links canonicalize to the single Sheet (roster + categories panel).
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.get('mode') !== 'team') return;
    params.delete('mode');
    const qs = params.toString();
    navigate(`${location.pathname}${qs ? `?${qs}` : ''}${location.hash}`, { replace: true, state: location.state ?? null });
  }, [location.search, location.pathname, location.hash, location.state, navigate]);
  const [activeSlot, setActiveSlot] = useState(0);
  const [activeTrait, setActiveTrait] = useState<TraitSlotKind>('innate');
  const traitHoverStoreRef = useRef<ReturnType<typeof createTraitHoverStore> | null>(null);
  if (!traitHoverStoreRef.current) traitHoverStoreRef.current = createTraitHoverStore();
  const traitHoverStore = traitHoverStoreRef.current;
  const clearHoverTrait = useCallback(() => { traitHoverStore.set(null); }, [traitHoverStore]);
  const handleHoverTrait = useCallback((slotIndex: number, kind: TraitSlotKind | null) => {
    traitHoverStore.set(kind ? { slotIndex, kind } : null);
  }, [traitHoverStore]);
  // Last selected visual box is remembered across creature selection, reloads and builds (localStorage).
  const [boxFocus, setBoxFocusState] = useState<BoxFocus | null>(() => {
    const remembered = readRememberedBox();
    return remembered && remembered !== 'slot' ? { box: remembered, slotIndex: 0 } : null;
  });
  const setBoxFocus = useCallback((next: BoxFocus | null) => {
    setBoxFocusState(next);
    if (next) writeTeamTab(next.box);
  }, []);
  const activeSlotRef = useRef(0);
  activeSlotRef.current = activeSlot;
  const [dockCollapsed, setDockCollapsed] = useState<boolean>(() => readDockCollapsed());
  const [mobileDockOpen, setMobileDockOpen] = useState(false);
  const [narrowViewport, setNarrowViewport] = useState<boolean>(() => isNarrowDock());
  const [flash, setFlash] = useState<RosterFlash | null>(null);
  const [asideTab, setAsideTab] = useState<AsideTab>('inspector');
  const [picker, setPicker] = useState<PickerRequest | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [slotClipboard, setSlotClipboardState] = useState<SlotClipboard | null>(() => loadSlotClipboard());
  const [setupFirstRun, setSetupFirstRun] = useState(false);
  /** Live read-only Spec & Perks draft preview for the Sheet box; cleared on Save/Discard/close. */
  const [setupPreview, setSetupPreview] = useState<Build | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [slotConfirm, setSlotConfirm] = useState<{ op: 'slot' | 'gear' | 'gems'; slotIndex: number } | null>(null);
  const [maxConfirm, setMaxConfirm] = useState<MaxResolved | null>(null);
  const [bulkPulse, setBulkPulse] = useState<MaxPulse | null>(null);
  const [specSealKey, setSpecSealKey] = useState(0);

  const lastSlotRef = useRef(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const actionsRef = useRef<HTMLDivElement>(null);
  const dockRef = useRef<HTMLElement>(null);
  const sheetReturnFocusRef = useRef<HTMLElement | null>(null);
  const sheetOpenPrevRef = useRef(false);
  const sheetContentPrevRef = useRef('');
  const dockModalRef = useRef(false);
  const noticeSeqRef = useRef(0);
  const toolSeqRef = useRef(0);
  const bulkSeqRef = useRef(0);
  const flashSeqRef = useRef(0);
  const flashTimerRef = useRef<number | null>(null);
  const fieldFlashRef = useRef<{ el: HTMLElement; timer: number } | null>(null);
  const jumpTimerRef = useRef<number | null>(null);
  const pickerRef = useRef<PickerRequest | null>(null);
  pickerRef.current = picker;
  const pickerReturnFocusRef = useRef<HTMLElement | null>(null);
  const pickerActivePrevRef = useRef(false);
  const dockCollapsedRef = useRef(dockCollapsed);
  dockCollapsedRef.current = dockCollapsed;
  /** Remembers whether the rail was collapsed before the picker took it over, so Back restores it. */
  const dockRestoreRef = useRef<{ collapsed: boolean } | null>(null);

  const noteDockBeforePicker = useCallback(() => {
    if (!pickerRef.current) dockRestoreRef.current = { collapsed: dockCollapsedRef.current };
  }, []);

  const pickerRequested = !!picker && !!build;
  const pickerSets = usePickerItemSets(data, index, pickerRequested);
  const creatureIndex = useCreatureSearchIndex(data, index, pickerRequested);
  const [fallbackAdvisorBuild] = useState(() => createEmptyBuild(data.meta.snapshot, 'advisor-preview'));
  const advisorHook = useAdvisorReport({
    build: build ?? fallbackAdvisorBuild,
    data,
    index,
    defer: true,
    visible: asideTab === 'advisor' && !picker,
  });
  const advisorCount = build && !advisorHook.pending ? advisorHook.counts.total : 0;
  const blankBuild = useMemo(() => (build ? isBlankBuild(build) : false), [build]);

  const validationFingerprint = useMemo(
    () => (build ? buildSemanticFingerprint(build, data) : ''),
    [build, data],
  );
  const issues = useMemo(
    () => (build ? validateBuild(build, data, index) : []),
    // Semantic fingerprint gate: display-only name/notes/timestamp edits reuse the same issues.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [validationFingerprint, data, index],
  );
  const safeSlotIndex = Math.max(0, Math.min(Math.max(0, (build?.party.length ?? 1) - 1), activeSlot));
  // Pre-change snapshot of the active slot for Inspector stat count-up / trait stamping.
  // Computed during the render that carries the new build so it survives the picker
  // replacing (and unmounting) the InspectorPanel; cleared on the next render.
  const activeSlotForMotion = build?.party[safeSlotIndex] ?? null;
  const prevActiveSlotForMotion = prevPartyRef.current && activeSlotForMotion
    ? prevPartyRef.current.find((s) => s.id === activeSlotForMotion.id) ?? null
    : null;
  const inspectorMotionCue: InspectorMotionCue | null = prevActiveSlotForMotion && activeSlotForMotion && (
    prevActiveSlotForMotion.creatureId !== activeSlotForMotion.creatureId
    || prevActiveSlotForMotion.fusionId !== activeSlotForMotion.fusionId
    || prevActiveSlotForMotion.artifactTraitId !== activeSlotForMotion.artifactTraitId
  )
    ? { slotIndex: safeSlotIndex, slotId: activeSlotForMotion.id, prevSlot: prevActiveSlotForMotion }
    : null;
  useIsoLayoutEffect(() => {
    prevPartyRef.current = build ? build.party : null;
  }, [build?.party]);
  const prevIssuesRef = useRef<ValidationIssue[] | null>(null);
  const prevIssues = prevIssuesRef.current;
  const checksMotionFrom = prevIssues && prevIssues !== issues
    ? (() => {
      const prevSum = summarizeIssues(prevIssues);
      return { total: prevIssues.length, error: prevSum.error, warning: prevSum.warning, info: prevSum.info };
    })()
    : null;
  useIsoLayoutEffect(() => {
    prevIssuesRef.current = issues;
  }, [issues]);
  const slotIssues = useMemo(
    () => issues.filter((i) => i.scope === 'slot' && i.slotIndex === safeSlotIndex),
    [issues, safeSlotIndex],
  );
  const pickerView = useMemo(
    () => (picker && build ? describePicker(picker, build, data, index, pickerSets, safeSlotIndex) : null),
    [picker, build, data, index, pickerSets, safeSlotIndex],
  );
  const pickerActive = !!(picker && pickerView);
  const dockModal = mobileDockOpen && narrowViewport;
  dockModalRef.current = dockModal;

  // Track the ≤1023px sheet breakpoint so dialog semantics apply only while the bottom sheet is modal.
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 1023px)');
    const sync = () => setNarrowViewport(mq.matches);
    sync();
    if (typeof mq.addEventListener === 'function') mq.addEventListener('change', sync);
    else if (typeof mq.addListener === 'function') mq.addListener(sync);
    return () => {
      if (typeof mq.removeEventListener === 'function') mq.removeEventListener('change', sync);
      else if (typeof mq.removeListener === 'function') mq.removeListener(sync);
    };
  }, []);
  const slotParam = useMemo(() => parseSlotParam(location.search, build?.party.length ?? 6), [location.search, build?.party.length]);
  const traitSwapLookup = useMemo(() => createTraitSwapLookup(data, index), [data, index]);

  const showNotice = useCallback((text: string, opts?: { undo?: boolean }) => {
    noticeSeqRef.current += 1;
    setNotice({ text, undo: !!opts?.undo, id: noticeSeqRef.current });
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), notice.undo ? 12000 : 2800);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!actionsOpen) return;
    const onPointerDown = (ev: PointerEvent) => {
      if (actionsRef.current && !actionsRef.current.contains(ev.target as Node)) setActionsOpen(false);
    };
    const onKey = (ev: KeyboardEvent) => {
      if (isEscapeKeyEvent(ev)) setActionsOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [actionsOpen]);

  useEffect(() => { writeDockCollapsed(dockCollapsed); }, [dockCollapsed]);

  // Lock the page behind the mobile bottom sheet (inspector / picker) while it is open.
  useEffect(() => {
    if (!mobileDockOpen || typeof document === 'undefined') return;
    const narrow = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      && window.matchMedia('(max-width: 1023px)').matches;
    if (!narrow) return;
    const root = document.documentElement;
    root.classList.add('wb-dock-sheet-open');
    return () => root.classList.remove('wb-dock-sheet-open');
  }, [mobileDockOpen]);

  // Wheel anywhere over the build workspace scrolls the active content:
  // native scrolling handles any scrollable panel under the pointer; wheel over headers,
  // gaps or non-scrolling panels forwards to the roster / categories panel / picker scroller
  // instead of doing nothing.
  useEffect(() => {
    const root = rootRef.current;
    if (!root || typeof window === 'undefined') return;
    const isScrollableY = (el: HTMLElement): boolean => {
      if (el.scrollHeight <= el.clientHeight + 1) return false;
      const overflowY = window.getComputedStyle(el).overflowY;
      return overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay';
    };
    const canScroll = (el: HTMLElement, dy: number): boolean => (
      dy > 0 ? el.scrollTop + el.clientHeight < el.scrollHeight - 1 : el.scrollTop > 0
    );
    const findNativeScroller = (target: EventTarget | null, dy: number): HTMLElement | null => {
      let el: HTMLElement | null = target instanceof HTMLElement ? target : null;
      while (el && el !== root) {
        // Keep walking past panels that are already at their limit so a scrollable ancestor
        // (e.g. a nested list inside the categories panel) can still take the wheel.
        if (isScrollableY(el) && canScroll(el, dy)) return el;
        el = el.parentElement;
      }
      return null;
    };
    const forwardScroller = (target: HTMLElement | null, dy: number): HTMLElement | null => {
      const inDock = !!target?.closest('.wb-dock');
      if (inDock) {
        const picker = root.querySelector<HTMLElement>('.wb-dock > .wb-dock-picker.dp');
        if (picker && isScrollableY(picker) && canScroll(picker, dy)) return picker;
        const inspector = root.querySelector<HTMLElement>('.wb-dock > .wb-dock-panel .wb-dock-body');
        if (inspector && isScrollableY(inspector) && canScroll(inspector, dy)) return inspector;
        // Never fall through from the dock (inspector/picker) to roster/team panels.
        return null;
      }
      const panelCandidates = root.querySelectorAll<HTMLElement>(
        '.wb-team-panel .teamw > .teamw-panel, .wb-team-panel .teamw .setup-perk-list, .wb-team-panel .teamw .setup-detail, .wb-team-panel .teamw .setup-list',
      );
      for (const el of panelCandidates) {
        if (el.offsetParent !== null && isScrollableY(el) && canScroll(el, dy)) return el;
      }
      return null;
    };
    const onWheel = (ev: WheelEvent) => {
      if (ev.defaultPrevented || ev.ctrlKey || ev.metaKey) return;
      if (ev.deltaY === 0 || Math.abs(ev.deltaX) > Math.abs(ev.deltaY)) return;
      const dy = ev.deltaY * (ev.deltaMode === 1 ? 16 : ev.deltaMode === 2 ? window.innerHeight : 1);
      const target = ev.target instanceof HTMLElement ? ev.target : null;
      // Scroll the nearest scrollable panel under the pointer ourselves: Chromium does not chain
      // wheel scrolling past overflow:hidden wrappers (cards/rows), so native scrolling inside the
      // sheet silently failed unless the pointer hovered the background.
      const scroller = findNativeScroller(target, dy) ?? forwardScroller(target, dy);
      if (!scroller) return;
      ev.preventDefault();
      scroller.scrollTop += dy;
    };
    root.addEventListener('wheel', onWheel, { passive: false });
    return () => root.removeEventListener('wheel', onWheel);
  }, [buildId]);

  // Opening a different build starts fresh at Slot 01; the remembered box stays as selected.
  useEffect(() => {
    lastSlotRef.current = 0;
    setActiveSlot(0);
    setActiveTrait('innate');
    clearHoverTrait();
    setMobileDockOpen(false);
    setFlash(null);
    setAsideTab('inspector');
    const remembered = readRememberedBox();
    setBoxFocusState(remembered && remembered !== 'slot' ? { box: remembered, slotIndex: 0 } : null);
    setPicker(null);
    setShareOpen(false);
    setActionsOpen(false);
    setNotice(null);
    setDeleteOpen(false);
    setSlotConfirm(null);
    setSetupFirstRun(false);
    setSetupPreview(null);
    setMaxConfirm(null);
    setBulkPulse(null);
    setSpecSealKey(0);
  }, [id]);

  // Specialization-first flow: a completely blank build marks setup as active so Spec & Perks
  // opens in the categories panel (the remembered category is not overwritten on revisit).
  useEffect(() => {
    if (!build) return;
    if (routeState?.chooseSpec || routeState?.openAdvisor) return;
    if (blankBuild && !hasSpecSkipMarker(build.id)) {
      setSetupFirstRun(true);
      setBoxFocusState((prev) => prev ?? { box: 'spec', slotIndex: 0 });
      setAsideTab('inspector');
      setDockCollapsed(false);
      setPicker((prev) => (prev ? null : prev));
    }
  }, [build?.id, blankBuild, routeState?.chooseSpec, routeState?.openAdvisor]);

  // Apply route navigation intents (New build → Spec & Perks, Numbers/Optimize → openAdvisor), then clear state.
  useEffect(() => {
    if (!build || !routeState) return;
    const wantsChoose = routeState.chooseSpec === true;
    const wantsAdvisor = routeState.openAdvisor === true;
    if (!wantsChoose && !wantsAdvisor) return;
    if (wantsChoose) {
      setSetupFirstRun(true);
      setBoxFocus({ box: 'spec', slotIndex: 0 });
      setAsideTab('inspector');
      setPicker(null);
      setDockCollapsed(false);
      if (isNarrowDock()) setMobileDockOpen(true);
    }
    if (wantsAdvisor) {
      setPicker(null);
      setAsideTab('advisor');
    }
    navigate(`${location.pathname}${location.search}${location.hash}`, { replace: true, state: null });
  }, [routeState, build?.id, navigate, location.pathname, location.search, location.hash, setBoxFocus]);

  // Legacy deep links: `/build/:id/fusion?slot=N` redirects here; `?slot=N` selects that slot on the Sheet.
  useEffect(() => {
    if (!build || slotParam == null) return;
    lastSlotRef.current = slotParam;
    setActiveSlot(slotParam);
    clearHoverTrait();
    setBoxFocusState((prev) => (prev ? { ...prev, slotIndex: slotParam } : prev));
    navigate(location.pathname, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slotParam, build?.id]);

  // Legacy Acquisition category deep links canonicalize to the top-rail route.
  useEffect(() => {
    if (!id) return;
    const params = new URLSearchParams(location.search);
    if (params.get('tab') !== 'acquisition' && params.get('category') !== 'acquisition') return;
    params.delete('tab');
    params.delete('category');
    const qs = params.toString();
    navigate(`/build/${id}/acquisition${qs ? `?${qs}` : ''}${location.hash}`, { replace: true, state: location.state ?? null });
  }, [id, location.search, location.pathname, location.hash, location.state, navigate]);

  // Clean up any pending highlight/timer on unmount.
  useEffect(() => () => {
    if (fieldFlashRef.current) window.clearTimeout(fieldFlashRef.current.timer);
    if (flashTimerRef.current != null) window.clearTimeout(flashTimerRef.current);
    if (jumpTimerRef.current != null) window.clearTimeout(jumpTimerRef.current);
  }, []);

  const selectSlot = useCallback((slotIndex: number, kind?: TraitSlotKind) => {
    lastSlotRef.current = slotIndex;
    setActiveSlot(slotIndex);
    clearHoverTrait();
    if (kind) setActiveTrait(kind);
    setPicker(null);
    setBoxFocus(null);
  }, [setBoxFocus, clearHoverTrait]);

  /** Select a slot without opening the mobile Inspector sheet (keyboard slot cycling, category jumps). */
  const selectGearSlot = useCallback((slotIndex: number) => {
    lastSlotRef.current = slotIndex;
    setActiveSlot(slotIndex);
    clearHoverTrait();
    setPicker(null);
    setBoxFocusState((prev) => (prev ? { ...prev, slotIndex, itemId: null } : prev));
    setMobileDockOpen(false);
  }, [clearHoverTrait]);

  const selectTrait = useCallback((kind: TraitSlotKind) => {
    setActiveTrait(kind);
    clearHoverTrait();
  }, [clearHoverTrait]);
  void selectTrait;

  const rememberPickerOpener = useCallback(() => {
    if (pickerRef.current) return;
    const active = typeof document !== 'undefined' ? document.activeElement : null;
    pickerReturnFocusRef.current = active instanceof HTMLElement && active !== document.body ? active : null;
  }, []);

  const handleOpenPicker = useCallback((req: PickerRequest) => {
    rememberPickerOpener();
    noteDockBeforePicker();
    if (req.kind === 'teamRelic') {
      // Relic planning is build-wide (slotIndex 0): keep the selected slot as the smart default bearer.
      lastSlotRef.current = activeSlotRef.current;
    } else {
      lastSlotRef.current = req.slotIndex;
      setActiveSlot(req.slotIndex);
    }
    clearHoverTrait();
    setDockCollapsed(false);
    setPicker(req);
    if (isNarrowDock()) setMobileDockOpen(true);
  }, [noteDockBeforePicker, clearHoverTrait, rememberPickerOpener]);

  const clearRouteState = useCallback(() => {
    if (!routeState) return;
    navigate(`${location.pathname}${location.search}${location.hash}`, { replace: true, state: null });
  }, [routeState, navigate, location.pathname, location.search, location.hash]);

  const triggerFlash = useCallback((slotIndex: number, kind: TraitSlotKind) => {
    flashSeqRef.current += 1;
    setFlash({ slotIndex, kind, key: `flash-${kind}-${flashSeqRef.current}` });
    if (flashTimerRef.current != null) window.clearTimeout(flashTimerRef.current);
    flashTimerRef.current = window.setTimeout(() => {
      setFlash(null);
      flashTimerRef.current = null;
    }, 900);
  }, []);

  // --- Categories panel navigation (single Sheet; no separate mode) ---
  const focusCategories = useCallback(() => {
    setPicker(null);
    clearHoverTrait();
    setMobileDockOpen(false);
  }, [clearHoverTrait]);

  const scrollToCategories = useCallback(() => {
    const panel = rootRef.current?.querySelector<HTMLElement>('.wb-team-panel');
    if (panel && typeof panel.scrollIntoView === 'function') {
      panel.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
    }
  }, []);

  /** Open a visual box's detail/editor in the right-rail Inspector (item-focus mode). */
  const focusBox = useCallback((box: BoxKind, itemId: string | null = null, slotIndexOverride?: number) => {
    const slotIndex = Math.max(0, Math.min(Math.max(0, (buildRef.current?.party.length ?? 1) - 1), slotIndexOverride ?? activeSlotRef.current));
    // Legacy slot-note links now land on the creature Inspector, where Slot note lives.
    if (box === 'slot') {
      lastSlotRef.current = slotIndex;
      setActiveSlot(slotIndex);
      setBoxFocus(null);
    } else {
      setBoxFocus({ box, slotIndex, itemId });
    }
    setAsideTab('inspector');
    setPicker(null);
    clearHoverTrait();
    setDockCollapsed(false);
    if (isNarrowDock()) setMobileDockOpen(true);
  }, [setBoxFocus, clearHoverTrait]);

  const openTeamSpec = useCallback(() => {
    setSetupFirstRun(false);
    focusBox('spec');
    if (isNarrowDock()) scrollToCategories();
  }, [focusBox, scrollToCategories]);

  const openChecks = useCallback(() => {
    setPicker(null);
    setAsideTab('checks');
    setDockCollapsed(false);
    if (isNarrowDock()) setMobileDockOpen(true);
  }, []);

  const openAdvisor = useCallback(() => {
    setPicker(null);
    setAsideTab('advisor');
    setDockCollapsed(false);
    if (isNarrowDock()) setMobileDockOpen(true);
  }, []);

  /** Open the Inspector panel (desktop: re-expand a collapsed dock; mobile: open the sheet). */
  const openInspector = useCallback(() => {
    setPicker(null);
    setAsideTab('inspector');
    setDockCollapsed(false);
    if (isNarrowDock()) setMobileDockOpen(true);
  }, []);

  /**
   * Roster click semantics: creature names and square trait tiles focus the matching Inspector
   * content (never open the replace picker); explicit named buttons own picker changes.
   */
  const revealInspector = useCallback((slotIndex: number, kind?: TraitSlotKind) => {
    lastSlotRef.current = slotIndex;
    setActiveSlot(slotIndex);
    clearHoverTrait();
    if (kind) setActiveTrait(kind);
    setPicker(null);
    setBoxFocus(null);
    setAsideTab('inspector');
    setDockCollapsed(false);
    if (isNarrowDock()) setMobileDockOpen(true);
    if (jumpTimerRef.current != null) window.clearTimeout(jumpTimerRef.current);
    jumpTimerRef.current = window.setTimeout(() => {
      jumpTimerRef.current = null;
      const root = rootRef.current;
      if (!root) return;
      const selector = kind ? `[data-insp-trait-block="${kind}"]` : '.wb-dock .wb-insp-head';
      const target = root.querySelector<HTMLElement>(selector);
      if (target) flashAndScroll(target, null);
    }, 120);
  }, [setBoxFocus, clearHoverTrait]);

  // --- Spec & Perks workspace flow ---
  /** Save valid setup picks; a spec switch to a signature spec auto-inserts its unique creature in the same build update. */
  const saveSetup = (draft: SetupDraft): { changed: boolean; nextBuild: Build | null; signature: SignatureCreatureOutcome | null } => {
    const currentBuild = buildRef.current;
    if (!buildId || !currentBuild) return { changed: false, nextBuild: null, signature: null };
    const changed = setupDraftChanged(currentBuild, draft);
    const signature = applySignatureCreature(currentBuild, draft, data);
    const base = changed ? saveSetupDraft(currentBuild, draft, data, index) : currentBuild;
    const next = signature.changed ? { ...base, party: signature.party } : base;
    const didChange = changed || signature.changed;
    if (didChange) {
      toolSeqRef.current += 1;
      updateBuild(buildId, (b) => ({ ...next, name: b.name, createdAt: b.createdAt }), { coalesceKey: `wb-setup-${toolSeqRef.current}` });
    }
    if (draft.specId) clearSpecSkipMarker(buildId);
    setSpecSealKey((n) => n + 1);
    setSetupFirstRun(false);
    setSetupPreview(null);
    clearRouteState();
    return { changed: didChange, nextBuild: next, signature };
  };

  const handleSetupDraftChange = useCallback((preview: Build | null) => {
    setSetupPreview(preview);
  }, []);

  const handleSetupConfirm = (draft: SetupDraft) => {
    const currentBuild = buildRef.current;
    if (!buildId || !currentBuild) return;
    const specName = draft.specId ? index.specById.get(draft.specId)?.name ?? 'Specialization' : 'Specialization';
    const saved = saveSetup(draft);
    const nextBuild = saved.nextBuild ?? currentBuild;
    const signatureNotice = signatureCreatureNotice(saved.signature);
    const signatureSlot = saved.signature?.changed && saved.signature.slotIndex != null ? saved.signature.slotIndex : null;
    // The Slot 01 picker opens only when Slot 01 is still empty after any signature-creature auto-insert.
    const slotOneEmpty = !nextBuild.party[0]?.creatureId;
    const message = signatureNotice ?? (slotOneEmpty
      ? `${specName} saved — choose the Slot 01 creature to get started.`
      : `${specName} saved — Slot 01 selected on the Sheet.`);
    showNotice(message, { undo: saved.changed });
    clearHoverTrait();
    setBoxFocus(null);
    const targetSlot = signatureSlot ?? 0;
    lastSlotRef.current = targetSlot;
    setActiveSlot(targetSlot);
    setActiveTrait('innate');
    setAsideTab('inspector');
    setDockCollapsed(false);
    if (slotOneEmpty) {
      rememberPickerOpener();
      noteDockBeforePicker();
      setPicker({ kind: 'creature', slotIndex: 0 });
      if (isNarrowDock()) setMobileDockOpen(true);
    } else {
      setPicker(null);
      setMobileDockOpen(false);
    }
  };

  const handleSetupSaveExit = (draft: SetupDraft) => {
    const currentBuild = buildRef.current;
    if (!buildId || !currentBuild) return;
    if (!draft.specId && !currentBuild.specializationId) setSpecSkipMarker(buildId);
    const saved = saveSetup(draft);
    setPicker(null);
    setBoxFocus(null);
    setAsideTab('inspector');
    setMobileDockOpen(false);
    if (saved.changed) {
      const specName = draft.specId ? index.specById.get(draft.specId)?.name ?? 'Specialization' : 'Specialization';
      showNotice(signatureCreatureNotice(saved.signature) ?? `${specName} spec & perks saved.`, { undo: true });
    }
  };

  const handleSetupSkip = () => {
    const hadSpec = !!buildRef.current?.specializationId;
    if ((setupFirstRun || !hadSpec) && buildId) setSpecSkipMarker(buildId);
    setSetupFirstRun(false);
    setSetupPreview(null);
    setPicker(null);
    setBoxFocus(null);
    setAsideTab('inspector');
    setMobileDockOpen(false);
    clearRouteState();
    showNotice(hadSpec
      ? 'Discarded changes — saved build left unchanged.'
      : 'Skipped specialization — choose a creature for Slot 01; any specialization is legal later.');
  };

  // --- Slot patching + picker apply ---
  const patchSlot = useCallback((slotIndex: number, updater: (slot: PartySlot) => PartySlot) => {
    if (!buildId) return;
    updateBuild(buildId, (b) => ({
      ...b,
      // preserveOverflow: never silently discard planned gems when a slot bonus is lowered; Checks flags the overflow.
      party: b.party.map((s, i) => (i === slotIndex ? syncGemSlots(updater(s), data, index, true, b, i) : s)),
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
            // Explicit personality belongs to the replaced/cleared primary creature.
            const { personality: _drop, ...withoutPersonality } = nextSlot;
            nextSlot = withoutPersonality;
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
    const nextBuildForCap: Build = { ...build, party: build.party.map((s, i) => (i === req.slotIndex ? nextSlot : s)) };
    const synced = nextSlot === slot ? slot : syncGemSlots(nextSlot, data, index, true, nextBuildForCap, req.slotIndex);
    if (synced === slot) return { slot, message: null };
    toolSeqRef.current += 1;
    updateBuild(buildId, (b) => ({
      ...b,
      party: b.party.map((s, i) => (i === req.slotIndex ? synced : s)),
    }), { coalesceKey: `wb-pick-${toolSeqRef.current}` });
    if (message) showNotice(message, { undo: true });
    return { slot: synced, message };
  };

  const flashForPicker = (req: PickerRequest, changed: boolean) => {
    if (!changed) return;
    if (req.kind === 'fusion') triggerFlash(req.slotIndex, 'fused');
    else if (req.kind === 'creature') triggerFlash(req.slotIndex, 'innate');
    else if (req.kind === 'artifactTrait') triggerFlash(req.slotIndex, 'artifact');
  };

  const handlePickerSelect = (value: string) => {
    const req = picker;
    if (!req || !build || !buildId) return;
    if (req.kind === 'teamRelic') {
      const relic = index.relicById.get(value) ?? null;
      if (req.planId) {
        runToolUpdate((b) => ({
          ...b,
          relics: b.relics.map((r) => (r.id === req.planId ? { ...r, relicId: value } : r)),
        }), `Changed Relic to ${relic?.name ?? 'Relic'}.`);
      } else {
        const bearer = defaultRelicBearer(build, activeSlotRef.current);
        const bearerNote = bearer == null
          ? 'Unattuned'
          : relicBearerLabel(build, index, bearer);
        runToolUpdate((b) => ({
          ...b,
          relics: [...b.relics, {
            id: `relic_plan_${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36).slice(-3)}`,
            relicId: value,
            bearer,
            rank: RELIC_DEFAULT_RANK,
          }],
        }), `Added Relic ${relic?.name ?? 'Relic'} — ${bearerNote}.`);
      }
      setPicker(null);
      setMobileDockOpen(false);
      setAsideTab('inspector');
      setDockCollapsed(false);
      setBoxFocus({ box: 'relics', slotIndex: activeSlotRef.current, itemId: value });
      return;
    }
    if (req.kind === 'teamCard') {
      const set = index.cardById.get(value) ?? null;
      runToolUpdate((b) => ({
        ...b,
        cardTargets: { ...b.cardTargets, [value]: (b.cardTargets[value] ?? 0) > 0 ? b.cardTargets[value] : 1 },
      }), `Added ${set?.family ?? 'card set'} cards — target Tier I.`);
      setPicker(null);
      setMobileDockOpen(false);
      setAsideTab('inspector');
      setDockCollapsed(false);
      setBoxFocus({ box: 'cards', slotIndex: activeSlotRef.current, itemId: value });
      return;
    }
    if (req.kind === 'fusion') {
      const slot = build.party[req.slotIndex];
      if (slot && slot.creatureId === value) return; // never self-fuse
    }
    const before = build.party[req.slotIndex];
    const changed = req.kind === 'creature' ? before?.creatureId !== value
      : req.kind === 'fusion' ? before?.fusionId !== value
        : req.kind === 'artifactTrait' ? before?.artifactTraitId !== value
          : true;
    const applied = applyPickerValue(req, value);
    setPicker(null);
    setMobileDockOpen(false);
    flashForPicker(req, changed && !!applied);
  };

  const handlePickerClear = () => {
    const req = picker;
    if (!req) return;
    if (req.kind === 'teamRelic') {
      if (req.planId) {
        runToolUpdate((b) => ({
          ...b,
          relics: b.relics.map((r) => (r.id === req.planId ? { ...r, relicId: null } : r)),
        }), 'Cleared the Relic choice.');
      }
      setPicker(null);
      setMobileDockOpen(false);
      setAsideTab('inspector');
      setBoxFocus({ box: 'relics', slotIndex: activeSlotRef.current, itemId: null });
      return;
    }
    if (req.kind === 'teamCard') {
      setPicker(null);
      setMobileDockOpen(false);
      setAsideTab('inspector');
      setBoxFocus({ box: 'cards', slotIndex: activeSlotRef.current, itemId: null });
      return;
    }
    applyPickerValue(req, null);
    setPicker(null);
    setMobileDockOpen(false);
  };

  /**
   * Use & next fill sequence: finish the current slot sideways
   * (creature → fusion partner → artifact trait), then advance to the next unfilled slot
   * and repeat, skipping filled slots; close when nothing remains. One Undo step per apply.
   */
  const handlePickerUseNext = (value: string) => {
    const req = picker;
    if (!req || !build || !buildId) return;
    if (req.kind === 'teamRelic') {
      // Multi-add for free slots: add to the smart default bearer, then advance to the next free slot
      // and keep the picker open with its banner updated. One Undo step per added Relic.
      if (req.planId) return;
      const addPlan = planRelicAdd(build, activeSlotRef.current);
      if (addPlan.nextSlot == null) return;
      const relic = index.relicById.get(value) ?? null;
      const bearer = addPlan.bearer;
      const bearerNote = bearer == null ? 'Unattuned' : relicBearerLabel(build, index, bearer);
      const nextSlot = addPlan.nextSlot;
      runToolUpdate((b) => ({
        ...b,
        relics: [...b.relics, {
          id: `relic_plan_${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36).slice(-3)}`,
          relicId: value,
          bearer,
          rank: RELIC_DEFAULT_RANK,
        }],
      }), `Added Relic ${relic?.name ?? 'Relic'} — ${bearerNote}. Next: ${relicBearerLabel(build, index, nextSlot)}.`);
      lastSlotRef.current = nextSlot;
      setActiveSlot(nextSlot);
      setBoxFocus({ box: 'relics', slotIndex: nextSlot, itemId: value });
      if (isNarrowDock()) setMobileDockOpen(true);
      return;
    }
    if (!supportsUseNext(req.kind)) return;
    if (req.kind === 'fusion') {
      const slot = build.party[req.slotIndex];
      if (slot && slot.creatureId === value) return; // never self-fuse
    }
    const applied = applyPickerValue(req, value);
    if (!applied) return;
    flashForPicker(req, true);
    const party = build.party.map((s, i) => (i === req.slotIndex ? applied.slot : s));
    const next = nextFillTarget(party, { slotIndex: req.slotIndex, kind: req.kind });
    if (next) {
      lastSlotRef.current = next.slotIndex;
      setActiveSlot(next.slotIndex);
      setActiveTrait(next.kind === 'creature' ? 'innate' : next.kind === 'fusion' ? 'fused' : 'artifact');
      const nextReq: PickerRequest = next.kind === 'creature'
        ? { kind: 'creature', slotIndex: next.slotIndex }
        : next.kind === 'fusion'
          ? { kind: 'fusion', slotIndex: next.slotIndex }
          : { kind: 'artifactTrait', slotIndex: next.slotIndex };
      setPicker(nextReq);
      if (isNarrowDock()) setMobileDockOpen(true);
    } else {
      setPicker(null);
      setMobileDockOpen(false);
      if (!applied.message) {
        showNotice(`Applied to Slot ${pad2(req.slotIndex + 1)} — no unfilled slots remain.`);
      }
    }
  };

  const closePicker = useCallback(() => {
    const restore = dockRestoreRef.current;
    dockRestoreRef.current = null;
    setPicker(null);
    setMobileDockOpen(false);
    if (restore?.collapsed && !isNarrowDock()) setDockCollapsed(true);
  }, []);

  useEffect(() => {
    if (!picker) dockRestoreRef.current = null;
  }, [picker]);

  // Restore focus to the picker opener (or the active roster/box) when the picker closes,
  // unless another surface already took focus.
  useEffect(() => {
    const wasActive = pickerActivePrevRef.current;
    pickerActivePrevRef.current = pickerActive;
    if (!wasActive || pickerActive) {
      if (!pickerActive) pickerReturnFocusRef.current = null;
      return undefined;
    }
    const target = pickerReturnFocusRef.current;
    pickerReturnFocusRef.current = null;
    const timer = window.setTimeout(() => {
      const active = document.activeElement;
      const focusLost = active == null || active === document.body
        || (active instanceof HTMLElement && !document.documentElement.contains(active));
      if (!focusLost) return;
      let next: HTMLElement | null = null;
      if (target && target.isConnected && target.getClientRects().length > 0) next = target;
      if (!next) {
        next = rootRef.current?.querySelector<HTMLElement>(
          '.wb-row.is-selected .wb-row-creature, .wb-box.is-selected .wb-box-main',
        ) ?? null;
      }
      next?.focus({ preventScroll: true });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [pickerActive]);

  // Mobile bottom sheet focus contract: dialog semantics only while open on a narrow viewport,
  // initial focus inside, restore to the opener when it closes, and Esc closes the sheet.
  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const dock = dockRef.current;
    const wasOpen = sheetOpenPrevRef.current;
    const prevContent = sheetContentPrevRef.current;
    const contentKey = pickerActive ? 'picker' : 'inspector';
    sheetOpenPrevRef.current = dockModal;
    sheetContentPrevRef.current = dockModal ? contentKey : '';
    const focusables = (): HTMLElement[] => (dock
      ? Array.from(dock.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )).filter((el) => el.getClientRects().length > 0 && !el.closest('[hidden]'))
      : []);
    if (dockModal && !wasOpen) {
      const active = document.activeElement;
      sheetReturnFocusRef.current = active instanceof HTMLElement && !dock?.contains(active) ? active : null;
    }
    if (dockModal && (!wasOpen || prevContent !== contentKey)) {
      const timer = window.setTimeout(() => {
        if (!dock || !dockModalRef.current) return;
        if (dock.contains(document.activeElement)) return;
        const items = focusables();
        const preferred = dock.querySelector<HTMLElement>(
          '[aria-selected="true"].wb-dock-tab, .wb-dock-picker .dp-head .dp-back',
        );
        (preferred ?? items[0] ?? dock).focus({ preventScroll: true });
      }, 0);
      return () => window.clearTimeout(timer);
    }
    if (!dockModal && wasOpen) {
      const target = sheetReturnFocusRef.current;
      sheetReturnFocusRef.current = null;
      const timer = window.setTimeout(() => {
        if (target && target.isConnected && target.getClientRects().length > 0) {
          target.focus({ preventScroll: true });
          return;
        }
        document.querySelector<HTMLElement>('.wb-insp-open')?.focus({ preventScroll: true });
      }, 0);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [dockModal, pickerActive]);

  useEffect(() => {
    if (!dockModal || typeof document === 'undefined') return undefined;
    const dock = dockRef.current;
    if (!dock) return undefined;
    const focusables = (): HTMLElement[] => Array.from(dock.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    )).filter((el) => el.getClientRects().length > 0 && !el.closest('[hidden]'));
    const onKey = (e: KeyboardEvent) => {
      const topModal = getTopmostModalDialog();
      if (isEscapeKeyEvent(e)) {
        if (hasOpenMenu() || topModal !== dock) return;
        e.preventDefault();
        if (pickerActive) closePicker();
        else setMobileDockOpen(false);
        return;
      }
      if (e.key !== 'Tab' || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      if (topModal !== dock || hasOpenMenu()) return;
      const items = focusables();
      if (items.length === 0) {
        e.preventDefault();
        dock.focus({ preventScroll: true });
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement as HTMLElement | null;
      const inside = !!active && dock.contains(active);
      if (e.shiftKey) {
        if (!inside || active === first || active === dock) {
          e.preventDefault();
          last.focus({ preventScroll: true });
        }
      } else if (!inside || active === last) {
        e.preventDefault();
        first.focus({ preventScroll: true });
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [dockModal, pickerActive, closePicker]);

  // --- Slot/gear operations (Undo/Redo covers all of them) ---
  const runToolUpdate = useCallback((updater: (b: Build) => Build, message?: string, coalesceKey?: string) => {
    if (!buildId) return;
    toolSeqRef.current += 1;
    updateBuild(buildId, updater, { coalesceKey: coalesceKey ?? `wb-tool-${toolSeqRef.current}` });
    if (message) showNotice(message, { undo: true });
  }, [buildId, updateBuild, showNotice]);

  /** Sheet trait drag & drop (or Alt+Arrow): swap/move same-kind traits with Undo. */
  /** Sheet trait drag & drop / Alt+Arrow / Inspector "Swap with": validation-driven cross-slot swap or move with Undo. */
  const swapTraits = useCallback((from: TraitSlotRef, to: TraitSlotRef) => {
    const current = buildRef.current;
    if (!current) return;
    const result = swapTraitSlots(current, from, to, traitSwapLookup);
    if (!result.changed) {
      if (result.rejected && result.message) showNotice(result.message);
      return;
    }
    runToolUpdate(() => result.build, result.message);
    triggerFlash(to.slotIndex, to.kind);
  }, [traitSwapLookup, runToolUpdate, showNotice, triggerFlash]);

  /** Drag-over affordance: whether dropping `from` on `to` would produce a valid change. */
  const canSwapTraits = useCallback((from: TraitSlotRef, to: TraitSlotRef): boolean => {
    const current = buildRef.current;
    return !!current && swapTraitSlots(current, from, to, traitSwapLookup).changed;
  }, [traitSwapLookup]);

  const applyMaxResolved = (resolved: MaxResolved) => {
    if (!buildId) return;
    toolSeqRef.current += 1;
    updateBuild(buildId, (b) => (
      b.name === resolved.nextBuild.name && b.createdAt === resolved.nextBuild.createdAt
        ? resolved.nextBuild
        : { ...resolved.nextBuild, name: b.name, createdAt: b.createdAt }
    ), { coalesceKey: `wb-max-${toolSeqRef.current}` });
    bulkSeqRef.current += 1;
    setBulkPulse({ actionId: resolved.actionId, seq: bulkSeqRef.current, slotIndex: resolved.slotIndex });
    showNotice(resolved.summary, { undo: true });
  };

  const runMaxAction = (actionId: MaximizeOptionId, slotIndex?: number) => {
    const current = buildRef.current;
    if (!current) return;
    const resolved = resolveMaxAction(actionId, current, data, slotIndex);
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
      ...(slot.personality ? { personality: slot.personality } : {}),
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
        return syncGemSlots(next, data, index, true, b, k);
      }),
    }), `Pasted gear from ${fromName} into Slot ${pad2(i + 1)}${from === i ? '' : ''}.`);
  };

  const pasteSlot = (i: number) => {
    if (!slotClipboard || slotClipboard.kind !== 'slot' || !build) return;
    const src = slotClipboard.slot;
    const from = slotClipboard.fromSlot;
    const fromName = slotClipboard.fromLabel;
    runToolUpdate((b) => {
      const prev = b.party[i];
      if (!prev) return b;
      const next: PartySlot = {
        ...prev,
        creatureId: src.creatureId,
        fusionId: src.fusionId,
        notes: src.notes,
        artifact: cloneJson(src.artifact),
        artifactTraitId: src.artifactTraitId,
        nether: cloneJson(src.nether),
        gems: cloneJson(src.gems),
      };
      delete next.personality;
      if (src.personality) next.personality = src.personality;
      const preParty = b.party.map((s, k) => (k === i ? next : s));
      const synced = syncGemSlots(next, data, index, false, { ...b, party: preParty }, i);
      const party = preParty.map((s, k) => (k === i ? synced : s));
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
      const party = b.party.map((s, k) => (k === to ? copy : s));
      party[to] = syncGemSlots(copy, data, index, false, { ...b, party }, to);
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
      const relics = remapRelicBearers(b.relics, (bearer) => {
        if (bearer === from) return to;
        if (bearer === to) return null;
        return bearer;
      });
      return { ...b, party, relics };
    }, `Moved Slot ${pad2(from + 1)} to Slot ${pad2(to + 1)}.`);
  };

  /** Drag-reorder slots: content shifts between positions, Relic bearers follow their slots. */
  const reorderSlot = useCallback((from: number, to: number) => {
    const current = buildRef.current;
    if (!current || from === to) return;
    const { indexMap } = reorderPartySlots(current.party, from, to);
    runToolUpdate((b) => applyPartyReorder(b, from, to), `Moved Slot ${pad2(from + 1)} to Slot ${pad2(to + 1)}.`);
    const currentActive = activeSlotRef.current;
    if (indexMap[currentActive] != null) {
      const nextActive = indexMap[currentActive];
      lastSlotRef.current = nextActive;
      setActiveSlot(nextActive);
    }
  }, [runToolUpdate]);

  const clearSlot = (i: number) => {
    if (!build) return;
    const baseGems = defaultGemSlots(data);
    runToolUpdate((b) => ({
      ...b,
      party: b.party.map((s, k) => (k === i ? blankSlot(s, baseGems) : s)),
      relics: remapRelicBearers(b.relics, (bearer) => (bearer === i ? null : bearer)),
    }), `Cleared Slot ${pad2(i + 1)}.`);
  };

  /** Clear one trait tile from its context menu (innate clear also removes the dependent fusion; Undo restores). */
  const clearTrait = (slotIndex: number, kind: TraitSlotKind) => {
    if (!build) return;
    const slotName = `Slot ${pad2(slotIndex + 1)}`;
    if (kind === 'innate') {
      runToolUpdate((b) => ({
        ...b,
        party: b.party.map((s, k) => (k === slotIndex ? { ...s, creatureId: null, fusionId: null } : s)),
      }), `Cleared the creature in ${slotName}.`);
    } else if (kind === 'fused') {
      runToolUpdate((b) => ({
        ...b,
        party: b.party.map((s, k) => (k === slotIndex ? { ...s, fusionId: null } : s)),
      }), `Cleared the fusion partner in ${slotName}.`);
    } else {
      runToolUpdate((b) => ({
        ...b,
        party: b.party.map((s, k) => (k === slotIndex ? { ...s, artifactTraitId: null } : s)),
      }), `Cleared the artifact trait in ${slotName}.`);
    }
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
        return syncGemSlots(next, data, index, true, b, k);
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
        return syncGemSlots(next, data, index, false, b, k);
      }),
    }), `Cleared Artifact, Nether blueprint and Spell Gems in Slot ${pad2(i + 1)}.`);
  };

  // Roster context-menu actions (stable dispatcher for the memoized Roster; latest handlers via ref).
  const rosterActionRef = useRef<(action: RosterContextAction) => void>(() => {});
  rosterActionRef.current = (action) => {
    switch (action.type) {
      case 'copy-slot': copySlot(action.slotIndex); break;
      case 'paste-slot': pasteSlot(action.slotIndex); break;
      case 'copy-gear': copyGear(action.slotIndex); break;
      case 'paste-gear': pasteGear(action.slotIndex); break;
      case 'copy-gear-to': copyGearToSlot(action.from, action.to); break;
      case 'swap-gear': swapGear(action.from, action.to); break;
      case 'duplicate-slot': duplicateSlot(action.from, action.to); break;
      case 'move-slot': moveSlot(action.from, action.to); break;
      case 'swap-slot': swapSlots(action.from, action.to); break;
      case 'apply-artifact-empty': applyArtifactToEmpty(action.slotIndex); break;
      case 'reset-gems': setSlotConfirm({ op: 'gems', slotIndex: action.slotIndex }); break;
      case 'clear-gear': setSlotConfirm({ op: 'gear', slotIndex: action.slotIndex }); break;
      case 'clear-slot': setSlotConfirm({ op: 'slot', slotIndex: action.slotIndex }); break;
      case 'clear-trait': clearTrait(action.slotIndex, action.kind); break;
      default: break;
    }
  };
  const handleRosterAction = useCallback((action: RosterContextAction) => {
    rosterActionRef.current(action);
  }, []);
  const confirmSlotOp = () => {
    if (!slotConfirm) return;
    const { op, slotIndex } = slotConfirm;
    setSlotConfirm(null);
    if (op === 'slot') clearSlot(slotIndex);
    else if (op === 'gear') clearGear(slotIndex);
    else resetGems(slotIndex);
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
        return syncGemSlots({ ...s, artifact: cloneJson(artifact), artifactTraitId }, data, index, true, b, k);
      }),
    }), `Applied the Artifact from Slot ${pad2(from + 1)} to ${targets.length} empty slot${targets.length === 1 ? '' : 's'}.`);
  };

  const resetGems = (i: number) => {
    if (!build) return;
    runToolUpdate((b) => ({
      ...b,
      party: b.party.map((s, k) => {
        if (k !== i) return s;
        const count = gemSlotCount(s, data, index, b, k);
        return { ...s, gems: Array.from({ length: count }, makeEmptyGem) };
      }),
    }), `Reset Spell Gems in Slot ${pad2(i + 1)}.`);
  };

  const duplicateGem = (slotIndex: number, gi: number) => {
    if (!build) return;
    const slot = build.party[slotIndex];
    const gem = slot?.gems[gi];
    if (!slot || !gem) return;
    const allowed = gemSlotCount(slot, data, index, build, slotIndex);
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

  /** Quick-delete one Spell Gem from a slot (works on overflow duplicates too); Undo restores it. */
  const removeGem = (slotIndex: number, gi: number) => {
    if (!build) return;
    const slot = build.party[slotIndex];
    if (!slot || gi < 0 || gi >= slot.gems.length) return;
    toolSeqRef.current += 1;
    updateBuild(buildId!, (b) => ({
      ...b,
      party: b.party.map((s, k) => {
        if (k !== slotIndex) return s;
        const nextGems = s.gems.filter((_, j) => j !== gi);
        // Pad back to the legal capacity with empty slots; keep overflow entries so Checks still flags them.
        const cap = gemSlotCount(s, data, index, b, k);
        while (nextGems.length < cap) nextGems.push(makeEmptyGem());
        return { ...s, gems: nextGems };
      }),
    }), { coalesceKey: `wb-tool-${toolSeqRef.current}` });
    showNotice(`Removed Gem ${gi + 1} from Slot ${pad2(slotIndex + 1)}.`, { undo: true });
  };

  /** Quick-remove every Spell Gem past the slot's capacity; Undo restores the full list. */
  const removeExtraGems = (slotIndex: number) => {
    if (!build) return;
    const slot = build.party[slotIndex];
    if (!slot) return;
    const allowed = gemSlotCount(slot, data, index, build, slotIndex);
    const extra = slot.gems.length - allowed;
    if (extra <= 0) return;
    toolSeqRef.current += 1;
    updateBuild(buildId!, (b) => ({
      ...b,
      party: b.party.map((s, k) => {
        if (k !== slotIndex) return s;
        return { ...s, gems: s.gems.slice(0, allowed) };
      }),
    }), { coalesceKey: `wb-tool-${toolSeqRef.current}` });
    showNotice(`Removed ${extra} extra Spell Gem${extra === 1 ? '' : 's'} from Slot ${pad2(slotIndex + 1)}.`, { undo: true });
  };

  // --- Checks: jump to the exact field (Team → Gear or the Sheet picker) + quick fixes ---
  function flashAndScroll(el: HTMLElement | null, fallback: HTMLElement | null) {
    const target = el ?? fallback;
    if (!target) return;
    if (fieldFlashRef.current) {
      fieldFlashRef.current.el.classList.remove('is-field-flash');
      window.clearTimeout(fieldFlashRef.current.timer);
      fieldFlashRef.current = null;
    }
    const reduce = prefersReducedMotion();
    target.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
    target.classList.remove('is-field-flash');
    target.getBoundingClientRect();
    target.classList.add('is-field-flash');
    const timer = window.setTimeout(() => {
      target.classList.remove('is-field-flash');
      if (fieldFlashRef.current?.el === target) fieldFlashRef.current = null;
    }, 1900);
    fieldFlashRef.current = { el: target, timer };
  }

  const scheduleRowFlash = (slotIndex: number, selector?: string) => {
    if (jumpTimerRef.current != null) window.clearTimeout(jumpTimerRef.current);
    jumpTimerRef.current = window.setTimeout(() => {
      jumpTimerRef.current = null;
      const row = rootRef.current?.querySelector<HTMLElement>(`[data-slot-index="${slotIndex}"]`);
      if (!row) return;
      const anchor = selector ? row.querySelector<HTMLElement>(selector) : null;
      flashAndScroll(anchor, row);
    }, 90);
  };

  const scheduleGearFlash = (anchor: string) => {
    if (jumpTimerRef.current != null) window.clearTimeout(jumpTimerRef.current);
    jumpTimerRef.current = window.setTimeout(() => {
      jumpTimerRef.current = null;
      const root = rootRef.current;
      const target = root?.querySelector<HTMLElement>(`[data-wb-anchor="${anchor}"]`);
      const fallback = root?.querySelector<HTMLElement>('.wb-team-panel');
      flashAndScroll(target ?? null, fallback ?? null);
    }, 150);
  };

  /** Select a slot and open one of its visual boxes in the Inspector (optionally flash an anchor). */
  const openBoxAt = (slotIndex: number, box: BoxKind, anchor?: string) => {
    const slot = build?.party[slotIndex];
    if (!slot) return;
    lastSlotRef.current = slotIndex;
    setActiveSlot(slotIndex);
    focusBox(box, null, slotIndex);
    if (anchor) scheduleGearFlash(anchor);
    if (isNarrowDock() && !anchor) scrollToCategories();
  };

  const openGearAt = (slotIndex: number, tab: GearTab, anchor?: string) => {
    openBoxAt(slotIndex, GEAR_TO_BOX[tab], anchor);
  };

  const boxForIssueKey = (key: string): BoxKind | null => TEAM_SECTION_TABS[key] ?? null;
  const currentSlotClamped = () => Math.max(0, Math.min(Math.max(0, (build?.party.length ?? 1) - 1), activeSlotRef.current));

  const jumpToIssue = (issue: ValidationIssue) => {
    if (jumpTimerRef.current != null) {
      window.clearTimeout(jumpTimerRef.current);
      jumpTimerRef.current = null;
    }
    const key = issueSectionKey(issue);
    const isTeam = issue.scope === 'team' || issue.scope === 'build';
    if (isTeam && key === 'party') {
      selectSlot(0);
      scheduleRowFlash(0, '.wb-row-creature');
      return;
    }
    if (isTeam) {
      const targetBox = boxForIssueKey(key);
      if (targetBox === 'spec') openTeamSpec();
      else {
        const box = targetBox ?? 'notes';
        setActiveSlot(currentSlotClamped());
        lastSlotRef.current = currentSlotClamped();
        focusBox(box, null, currentSlotClamped());
        if (isNarrowDock()) scrollToCategories();
      }
      return;
    }
    const si = issue.slotIndex ?? activeSlotRef.current;
    if (key === 'fusion') {
      setActiveTrait('fused');
      handleOpenPicker({ kind: 'fusion', slotIndex: si });
      return;
    }
    const gearTab = GEAR_FIELD_TABS[key];
    if (gearTab) {
      openGearAt(si, gearTab, key === 'traits' ? 'artifactTrait' : GEAR_ANCHOR[key]);
      return;
    }
    selectSlot(si, key === 'creature' ? 'innate' : activeTrait);
    scheduleRowFlash(si, key === 'creature' ? '.wb-row-creature' : undefined);
  };

  const goToSlotAnchor = (slotIndex: number, anchor?: string) => {
    if (anchor === 'fusion') {
      setActiveTrait('fused');
      handleOpenPicker({ kind: 'fusion', slotIndex });
      return;
    }
    const gearTab = anchor ? GEAR_FIELD_TABS[anchor] : undefined;
    if (gearTab && anchor) {
      openGearAt(slotIndex, gearTab, anchor === 'traits' ? 'artifactTrait' : GEAR_ANCHOR[anchor]);
      return;
    }
    selectSlot(slotIndex);
    scheduleRowFlash(slotIndex);
  };

  const goToTeamSection = (section?: string) => {
    const key = section === 'relics' ? 'relic' : section;
    const targetBox = key ? boxForIssueKey(key) : null;
    if (targetBox === 'spec') openTeamSpec();
    else {
      const box = targetBox ?? 'notes';
      focusBox(box, null, currentSlotClamped());
      if (isNarrowDock()) scrollToCategories();
    }
  };

  const handleAdvisorPicker = (target: AdvicePickerTarget) => {
    const req = advicePickerToRequest(target);
    if (!req) return;
    lastSlotRef.current = req.slotIndex;
    noteDockBeforePicker();
    setActiveSlot(req.slotIndex);
    setDockCollapsed(false);
    setPicker(req);
    if (isNarrowDock()) setMobileDockOpen(true);
    if (req.kind === 'fusion' || req.kind === 'artifactTrait') setActiveTrait(req.kind === 'fusion' ? 'fused' : 'artifact');
  };

  const handleAdvisorApplyBuild = (nextBuild: Build, message: string) => {
    if (!buildId) return;
    toolSeqRef.current += 1;
    // Advisors may hold a build snapshot from before a display-only rename; keep the latest
    // name/timestamps while applying the fix to current semantic content.
    updateBuild(buildId, (b) => (
      b.name === nextBuild.name && b.createdAt === nextBuild.createdAt
        ? nextBuild
        : { ...nextBuild, name: b.name, createdAt: b.createdAt }
    ), { coalesceKey: `wb-tool-${toolSeqRef.current}` });
    showNotice(message, { undo: true });
  };

  const navigateBuildTab = (tab: 'numbers' | 'optimize', noticeText?: string) => {
    if (!buildId) return;
    const path = tab === 'optimize' ? `/build/${buildId}/numbers?tab=optimize` : `/build/${buildId}/numbers`;
    navigate(path, noticeText ? { state: { notice: noticeText } } : undefined);
  };

  const quickActionsForIssue = (issue: ValidationIssue): IssueQuickAction[] => {
    if (!build) return [];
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
      const allowed = gemSlotCount(slot, data, index, build, issue.slotIndex ?? 0);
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
        actions.push({ id: `gem-dedupe:${gi}`, label: 'Remove duplicate properties', primary: true });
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
      setActiveTrait('innate');
      handleOpenPicker({ kind: 'creature', slotIndex: si });
      return;
    }
    if (actionId === 'fusion-choose') {
      setActiveTrait('fused');
      handleOpenPicker({ kind: 'fusion', slotIndex: si });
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
        const allowed = gemSlotCount(slot, data, index, build, si);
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

  // --- Global keyboard shortcuts (ignored while typing or while a modal/menu/picker/input is open) ---
  useEffect(() => {
    if (!buildId) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (picker || shareOpen || maxConfirm || deleteOpen || slotConfirm != null) return;
      if (getTopmostModalDialog() || hasOpenMenu()) return;
      const shortcut = matchWorkbenchShortcut(ev);
      if (!shortcut) return;
      const target = ev.target instanceof Element ? ev.target : document.activeElement;
      if (isTypingTarget(target)) return;
      if (target instanceof Element && target.closest('[role="dialog"]')) return;
      const len = build?.party.length || 6;
      const current = Math.max(0, Math.min(len - 1, lastSlotRef.current));
      if (shortcut === 'prev-slot' || shortcut === 'next-slot') {
        ev.preventDefault();
        const dir = shortcut === 'prev-slot' ? -1 : 1;
        const next = (current + dir + len) % len;
        selectGearSlot(next);
      } else if (shortcut === 'copy-gear') {
        ev.preventDefault();
        copyGear(current);
      } else if (shortcut === 'paste-gear') {
        ev.preventDefault();
        if (slotClipboard) pasteGear(current);
        else showNotice('Copy gear first (Alt+C).');
      } else if (shortcut === 'undo') {
        if (!undoAvailable) return;
        ev.preventDefault();
        undoBuild(buildId);
      } else if (shortcut === 'redo') {
        if (!redoAvailable) return;
        ev.preventDefault();
        redoBuild(buildId);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [
    buildId, picker, shareOpen, maxConfirm, deleteOpen, slotConfirm, build, slotClipboard,
    undoAvailable, redoAvailable, undoBuild, redoBuild, selectSlot, selectGearSlot, copyGear, pasteGear, showNotice,
  ]);

  // Inline notes write to the shared itemNotes model (mirrors legacy slot/nether notes) and
  // build.notes; coalesced so typing stays a single Undo step per note field.
  const handleItemNoteChange = useCallback((key: string, value: string) => {
    if (!buildId) return;
    updateBuild(buildId, (b) => setItemNote(b, key, value), { coalesceKey: `wb-note-${key}` });
  }, [buildId, updateBuild]);

  const handleBuildNotesChange = useCallback((value: string) => {
    if (!buildId) return;
    updateBuild(buildId, (b) => ({ ...b, notes: value }), { coalesceKey: 'wb-build-notes' });
  }, [buildId, updateBuild]);

  const handleRunToolUpdate = useCallback(
    (updater: (b: Build) => Build, message?: string, coalesceKey?: string) => runToolUpdate(updater, message, coalesceKey),
    [runToolUpdate],
  );

  // --- Not found ---
  if (!build) {
    return (
      <div className="wb wb-missing">
        <div className="wb-missing-panel">
          <EmptyState
            icon={<FileQuestion size={20} />}
            title="Build not found"
            action={(
              <Link to="/builds" className="btn btn-primary">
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
  const submitHref = `/build/${encodeURIComponent(build.id)}/submit`;

  const handleDuplicate = () => {
    setActionsOpen(false);
    copyPrompt.requestCopy(build, (choice) => {
      const copy = duplicateBuild(build.id, { resetAcquisitionProgress: choice === 'reset' });
      if (copy) navigate(`/build/${copy.id}`);
    });
  };
  const handleDelete = () => {
    setDeleteOpen(false);
    void deleteBuildWithUndo(build.id);
    navigate('/builds');
  };

  // --- Slot tools passed to the Team → Gear panel ---
  const tools: SlotTools = {
    clipboard: { slot: !!slotClipboard, gear: !!slotClipboard },
    clipboardLabel: slotClipboard
      ? `${slotClipboard.kind === 'slot' ? 'Slot copy' : 'Gear copy'} — ${slotClipboard.fromLabel}`
      : null,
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
    removeGem,
    removeExtraGems,
  };

  const boxDetail = boxFocus ? (
    <BoxInspector
      build={build}
      data={data}
      index={index}
      boxFocus={boxFocus}
      activeSlot={safeSlotIndex}
      issues={issues}
      patchSlot={patchSlot}
      openPicker={handleOpenPicker}
      onOpenChecks={openChecks}
      tools={tools}
      onUpdate={handleRunToolUpdate}
      onItemNoteChange={handleItemNoteChange}
      onBuildNotesChange={handleBuildNotesChange}
      onRunMax={(actionId, slotIndex) => runMaxAction(actionId, slotIndex)}
      maxPulse={bulkPulse}
      onFocusBox={(box, itemId) => focusBox(box, itemId)}
      setupFirstRun={setupFirstRun}
      onSetupConfirm={handleSetupConfirm}
      onSetupSaveExit={handleSetupSaveExit}
      onSetupSkip={handleSetupSkip}
      onSetupDraftChange={handleSetupDraftChange}
    />
  ) : null;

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

  const pickerSupportsUseNext = !!picker && pickerView?.useNext === true
    && (supportsUseNext(picker.kind) || picker.kind === 'teamRelic');
  const slotConfirmCopy = slotConfirm
    ? (() => {
      const slotLabel = `Slot ${pad2(slotConfirm.slotIndex + 1)}`;
      if (slotConfirm.op === 'slot') {
        return {
          title: 'Clear whole slot?',
          summary: `${slotLabel}: clears the creature, fusion partner, gear and notes in this slot.`,
          note: 'Bound Relics become unattuned. Undo restores the slot.',
          confirm: 'Clear slot',
        };
      }
      if (slotConfirm.op === 'gear') {
        return {
          title: 'Clear gear?',
          summary: `${slotLabel}: clears the Artifact, Artifact trait, Nether blueprint and Spell Gems.`,
          note: 'Creature and notes stay. Undo restores the gear.',
          confirm: 'Clear gear',
        };
      }
      return {
        title: 'Reset Spell Gems?',
        summary: `${slotLabel}: every Spell Gem returns to empty.`,
        note: 'Spell, tier and properties are cleared. Undo restores them.',
        confirm: 'Reset gems',
      };
    })()
    : null;
  const dockPanelLabel = picker && pickerView
    ? (picker.kind === 'teamRelic' || picker.kind === 'teamCard' ? 'Relic and card picker' : 'Picker')
    : 'Inspector';

  return (
    <div className="wb" ref={rootRef}>
      <BuildWorkspaceNav
        build={build}
        renderBar={(tabs) => (
          <header className="wb-head">
            <Link to="/builds" className="wb-back" aria-label="All builds">
              <ArrowLeft size={14} aria-hidden="true" />
            </Link>

            <div className="wb-name-field">
              <input
                className="wb-name-input"
                type="text"
                value={build.name}
                onChange={(e) => patchBuild(build.id, { name: e.target.value })}
                onBlur={(e) => { if (!e.currentTarget.value.trim()) patchBuild(build.id, { name: 'Untitled build' }); }}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return;
                  if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); e.currentTarget.blur(); }
                }}
                placeholder="Untitled build"
                maxLength={80}
                aria-label="Build name"
                spellCheck={false}
              />
              <Pencil size={12} className="wb-name-icon" aria-hidden="true" />
            </div>

            <button
              type="button"
              className={`wb-spec-chip${spec ? '' : ' is-empty'}${spec?.isChallenge ? ' is-challenge' : ''}`}
              onClick={openTeamSpec}
              aria-label={spec ? `${spec.name} — open Spec & Perks` : 'Choose a specialization (any specialization is legal)'}
            >
              {spec ? (
                <span className="wb-spec-ico" key={`${spec.id}:${specSealKey}`} aria-hidden="true">
                  <GameIcon kind="spec" id={spec.id} size={16} label={spec.name} decorative />
                </span>
              ) : (
                <Sparkles size={13} aria-hidden="true" />
              )}
              <span className="wb-spec-chip-label">{spec ? spec.name : 'Choose specialization'}</span>
            </button>

            {tabs}

            {dockCollapsed || narrowViewport ? (
              <InfoTip asChild content="Open inspector" placement="bottom">
                <button
                  type="button"
                  className="icon-btn wb-insp-open"
                  onClick={openInspector}
                  aria-label="Open inspector"
                >
                  <PanelRightOpen size={14} aria-hidden="true" />
                </button>
              </InfoTip>
            ) : null}

            <div className="wb-head-more" ref={actionsRef}>
              <button
                type="button"
                className="icon-btn wb-head-more-btn"
                aria-label="Build actions"
                aria-haspopup="menu"
                aria-expanded={actionsOpen}
                onClick={() => setActionsOpen((v) => !v)}
              >
                <MoreHorizontal size={15} aria-hidden="true" />
              </button>
              {actionsOpen ? (
                <>
                  <button type="button" className="wb-menu-backdrop" aria-label="Close build actions" onClick={() => setActionsOpen(false)} />
                  <div className="wb-head-more-pop" role="menu" aria-label="Build actions">
                    <div className="wb-sheet-handle" aria-hidden="true" />
                    <button
                      type="button"
                      role="menuitem"
                      className="wb-head-more-item"
                      onClick={() => { setActionsOpen(false); setShareOpen(true); }}
                    >
                      <Share2 size={13} aria-hidden="true" /><span>Share…</span>
                    </button>
                    <button type="button" role="menuitem" className="wb-head-more-item" onClick={handleDuplicate}>
                      <Copy size={13} aria-hidden="true" /><span>Duplicate build</span>
                    </button>
                    <Link role="menuitem" to={submitHref} className="wb-head-more-item" onClick={() => setActionsOpen(false)}>
                      <Send size={13} aria-hidden="true" /><span>Submit build…</span>
                    </Link>
                    <div className="wb-head-more-sep" role="separator" />
                    <button
                      type="button"
                      role="menuitem"
                      className="wb-head-more-item is-danger"
                      onClick={() => { setActionsOpen(false); setDeleteOpen(true); }}
                    >
                      <Trash2 size={13} aria-hidden="true" /><span>Delete build…</span>
                    </button>
                  </div>
                </>
              ) : null}
            </div>
          </header>
        )}
      />
      <h1 className="sr-only">{build.name} — build workbench</h1>

      {saveStatus.state === 'error' ? (
        <div className="wb-save-banner" role="alert">
          <AlertTriangle size={14} aria-hidden="true" />
          <span>
            <strong>Save failed.</strong> Changes aren&apos;t saved{saveStatus.error ? ` (${saveStatus.error.replace(/\.+$/, '')})` : ''}.
          </span>
        </div>
      ) : null}

      <div className="wb-shell" ref={workspaceRef}>
        <div className={`wb-sheet${dockCollapsed ? ' is-dock-collapsed' : ''}${mobileDockOpen ? ' is-mobile-dock-open' : ''}`}>
          <div className="wb-roster-col">
            <Roster
              build={build}
              data={data}
              index={index}
              issues={issues}
              activeSlot={safeSlotIndex}
              activeTrait={activeTrait}
              flash={flash}
              onSelectSlot={selectSlot}
              onInspectCreature={revealInspector}
              onInspectTrait={revealInspector}
              onHoverTrait={handleHoverTrait}
              onOpenPicker={handleOpenPicker}
              onReorderSlot={reorderSlot}
              onSwapTrait={swapTraits}
              canSwapTrait={canSwapTraits}
              onChooseSpec={openTeamSpec}
              hasSpec={!!spec}
              onRosterAction={handleRosterAction}
              clipboard={{ slot: slotClipboard?.kind === 'slot', gear: !!slotClipboard }}
            />
            <div className="wb-team-panel" aria-label="Selected creature categories">
              <TeamWorkspace
                build={build}
                data={data}
                index={index}
                issues={issues}
                onUpdate={handleRunToolUpdate}
                onOpenPicker={handleOpenPicker}
                onOpenChecks={openChecks}
                patchSlot={patchSlot}
                tools={tools}
                activeSlot={safeSlotIndex}
                specPreview={setupPreview}
                selectedBox={boxFocus}
                onFocusBox={(box, itemId) => focusBox(box, itemId)}
                onRunMax={(actionId, slotIndex) => runMaxAction(actionId, slotIndex)}
                maxPulse={bulkPulse}
              />
            </div>
          </div>
          {mobileDockOpen ? (
            <button
              type="button"
              className="wb-dock-backdrop"
              aria-label={picker && pickerView ? 'Close picker' : 'Close inspector'}
              onClick={() => {
                if (picker && pickerView) closePicker();
                else setMobileDockOpen(false);
              }}
            />
          ) : null}
          <aside
            ref={dockRef}
            className={`wb-dock${picker && pickerView ? ' is-picking' : ''}${mobileDockOpen ? ' is-mobile-open' : ''}`}
            aria-label={picker && pickerView ? (picker.kind === 'teamRelic' || picker.kind === 'teamCard' ? 'Relic and card picker' : 'Docked picker') : 'Inspector'}
            role={dockModal ? 'dialog' : undefined}
            aria-modal={dockModal ? true : undefined}
            tabIndex={dockModal ? -1 : undefined}
          >
            <div className="wb-dock-mobile-bar">
              <span>{picker && pickerView ? 'Picker' : 'Inspector'}</span>
              <button
                type="button"
                className="icon-btn"
                onClick={() => { setMobileDockOpen(false); if (picker) setPicker(null); }}
                aria-label="Close panel"
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>
            {picker && pickerView ? (
              <DockPicker
                request={picker}
                view={pickerView}
                build={build}
                data={data}
                index={index}
                creatureIndex={creatureIndex}
                banner={pickerBanner}
                onSelect={handlePickerSelect}
                onClear={handlePickerClear}
                onClose={closePicker}
                onUseNext={pickerSupportsUseNext ? handlePickerUseNext : undefined}
              />
            ) : (
              <InspectorPanel
                build={build}
                data={data}
                index={index}
                activeSlot={safeSlotIndex}
                activeTrait={activeTrait}
                motionCue={inspectorMotionCue}
                motionChecksFrom={checksMotionFrom}
                hoverTrait={picker ? null : undefined}
                hoverStore={traitHoverStore}
                tab={asideTab}
                onTabChange={setAsideTab}
                onOpenPicker={handleOpenPicker}
                onItemNoteChange={handleItemNoteChange}
                patchSlot={patchSlot}
                issues={issues}
                slotIssues={slotIssues}
                onGoToIssue={jumpToIssue}
                issueQuickActions={quickActionsForIssue}
                onIssueQuickAction={runIssueQuickAction}
                issueGoLabel={issueGoLabel}
                advisorCount={advisorCount}
                advisorHook={advisorHook}
                onAdvisorApplyBuild={handleAdvisorApplyBuild}
                onGoToSlot={goToSlotAnchor}
                onGoToTeam={goToTeamSection}
                onOpenAdvisorPicker={handleAdvisorPicker}
                onOpenCoverage={() => navigateBuildTab('numbers', 'Coverage and unmodeled clauses are listed on the Numbers tab.')}
                onOpenOptimizer={() => navigateBuildTab('optimize')}
                onOpenNumbers={() => navigateBuildTab('numbers')}
                onUndo={() => undoBuild(build.id)}
                onChooseSpec={openTeamSpec}
                hasSpec={!!spec}
                onCollapse={() => setDockCollapsed(true)}
                boxFocus={boxFocus}
                boxDetail={boxDetail}
                boxSetupFirstRun={setupFirstRun}
                boxPulse={bulkPulse}
                onExitBoxFocus={() => setBoxFocus(null)}
              />
            )}
          </aside>
        </div>
      </div>

      <Modal
        open={!!maxConfirm}
        onClose={() => setMaxConfirm(null)}
        title={maxConfirm?.title ?? 'Confirm maximize action'}
        size="sm"
        footer={(
          <div className="wb-confirm-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setMaxConfirm(null)}>Cancel</button>
            <button type="button" className="btn btn-primary" onClick={confirmMaxAction}>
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

      <Modal
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title="Delete this build?"
        size="sm"
        footer={(
          <div className="wb-confirm-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setDeleteOpen(false)}>Cancel</button>
            <button type="button" className="btn btn-danger" onClick={handleDelete}>
              <Trash2 size={13} aria-hidden="true" /> Delete build
            </button>
          </div>
        )}
      >
        <div className="wb-confirm-body">
          <p className="wb-confirm-summary">
            “{build.name || 'Untitled build'}” will be removed from Saved builds. This cannot be undone.
          </p>
          <p className="wb-confirm-note">Share a link first if you want to keep a copy.</p>
        </div>
      </Modal>

      <Modal
        open={slotConfirm != null}
        onClose={() => setSlotConfirm(null)}
        title={slotConfirmCopy?.title ?? 'Confirm slot operation'}
        size="sm"
        footer={(
          <div className="wb-confirm-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setSlotConfirm(null)}>Cancel</button>
            <button type="button" className="btn btn-danger" onClick={confirmSlotOp}>
              <Trash2 size={13} aria-hidden="true" /> {slotConfirmCopy?.confirm ?? 'Confirm'}
            </button>
          </div>
        )}
      >
        <div className="wb-confirm-body">
          <p className="wb-confirm-summary">{slotConfirmCopy?.summary}</p>
          <p className="wb-confirm-note">{slotConfirmCopy?.note}</p>
        </div>
      </Modal>

      <ShareBuildModal build={build} open={shareOpen} onClose={() => setShareOpen(false)} />
      {copyPrompt.dialog}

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
