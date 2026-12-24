import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import {
  AlertTriangle, Check, ChevronDown, Info, Lock, Pencil, Search, X,
} from 'lucide-react';
import { useAppData } from '../../lib/data';
import { gateEnemyLevel } from '../../lib/sim/assumptions';
import { describeScenario, pickDefaultBossScenario, resolveSimScenario } from '../../lib/sim/scenarios';
import { normalizeSimEncounter } from '../../lib/sim/settings';
import { describeInstability, instabilityFusionChancePct, instabilityOptions } from '../../lib/sim/instability';
import { normalizeDifficultySetting } from '../../lib/sim/difficulty';
import type {
  ResolvedScenario, ScenariosData, SimEncounter, SimOptions,
} from '../../lib/sim/types';
import type { AppData, DataIndexes, ScenarioDef } from '../../lib/types';
import { Modal } from '../../components/ui';
import { InfoTip } from '../../components/InfoTip';
import { DraftNumberInput, EncounterBuilder, cloneEncounterForBuilder, countEncounterValid } from './EncounterBuilder';
import './sim.css';

/* ---------------------------------------------------------------------------
 * Labels, tones and data helpers
 * ------------------------------------------------------------------------- */
export type SimBadgeTone = 'neutral' | 'good' | 'info' | 'warn' | 'bad' | 'violet' | 'gold';

export const SCENARIO_ABOVE_RD_LABEL = 'Above selected RD';

const CATEGORY_ORDER: ScenarioDef['category'][] = ['realm', 'story', 'nether', 'gate', 'master', 'falsegod'];

const PICKER_CATEGORY_LABELS: Record<ScenarioDef['category'], string> = {
  realm: 'Realm packs',
  story: 'Story',
  nether: 'Nether',
  gate: 'Gate of the Gods',
  master: 'Rodian Masters',
  falsegod: 'False Gods',
};

const CONFIDENCE_LABELS: Record<ScenarioDef['confidence'], string> = {
  verified: 'Data-backed',
  template: 'Wiki template',
  profile: 'Profile',
  derived: 'Derived',
  proxy: 'Proxy template',
};

const STATS_POLICY_LABELS: Record<ScenarioDef['statsPolicy'], string> = {
  'data-backed': 'Data-backed stats',
  mixed: 'Mixed stats',
  proxy: 'Proxy stats',
  'profile-only': 'Profile only',
};

function categoryOf(def: ScenarioDef): ScenarioDef['category'] | null {
  return (CATEGORY_ORDER as string[]).includes(def.category) ? def.category : null;
}

function confidenceTone(confidence: ScenarioDef['confidence']): SimBadgeTone {
  switch (confidence) {
    case 'verified': return 'good';
    case 'template': return 'info';
    case 'derived': return 'info';
    case 'profile': return 'violet';
    case 'proxy': return 'warn';
    default: return 'neutral';
  }
}

function statsPolicyTone(policy: ScenarioDef['statsPolicy']): SimBadgeTone {
  switch (policy) {
    case 'data-backed': return 'good';
    case 'mixed': return 'warn';
    case 'proxy': return 'warn';
    case 'profile-only': return 'violet';
    default: return 'neutral';
  }
}

export function badgeToneFor(label: string): SimBadgeTone {
  const l = label.toLowerCase();
  if (l === SCENARIO_ABOVE_RD_LABEL.toLowerCase()) return 'warn';
  if (l === 'data-backed' || l === 'data-backed stats') return 'good';
  if (l === 'wiki template' || l === 'derived' || l === 'template') return 'info';
  if (l === 'mixed stats') return 'warn';
  if (l === 'profile' || l === 'profile only') return 'violet';
  if (l.startsWith('instability')) return 'info';
  if (l === 'proxy template' || l === 'proxy' || l === 'proxy stats' || l.includes('warning') || l.includes('fallback') || l.includes('override')) return 'warn';
  if (l.includes('clear')) return 'gold';
  if (l === 'dummy' || l === 'no enemy turns') return 'neutral';
  return 'neutral';
}

/** Read the scenario library defensively so a missing/empty shard never crashes the UI. */
export function getScenarioLibrary(data: AppData | null | undefined): ScenarioDef[] {
  const carrier = data as unknown as { scenarios?: ScenariosData | ScenarioDef[] | null } | null | undefined;
  const raw = carrier?.scenarios;
  let list: unknown[] = [];
  if (Array.isArray(raw)) list = raw;
  else if (raw && typeof raw === 'object' && Array.isArray((raw as ScenariosData).scenarios)) list = (raw as ScenariosData).scenarios;
  return list.filter((d): d is ScenarioDef => (
    !!d && typeof d === 'object' && typeof (d as ScenarioDef).id === 'string' && typeof (d as ScenarioDef).name === 'string'
  ));
}

export function scenarioDefHasWaves(def: ScenarioDef): boolean {
  return Array.isArray(def.waves) && def.waves.some((w) => !!w && Array.isArray(w.enemies) && w.enemies.length > 0);
}

/** Profile-only entries and entries without modeled waves stay readable but cannot be simulated. */
export function scenarioDefBlockedReason(def: ScenarioDef): string | null {
  if (def.statsPolicy === 'profile-only') return 'Profile only — no documented enemy stats';
  if (!scenarioDefHasWaves(def)) return 'Profile only — no modeled enemy waves';
  return null;
}

export function scenarioDefSelectable(def: ScenarioDef): boolean {
  return scenarioDefBlockedReason(def) == null;
}

export function scenarioGateTag(resolved: ResolvedScenario): string | null {
  if (resolved.category !== 'gate') return null;
  const d = resolved.scenarioDef?.difficulty;
  return d != null ? `Gate D${d}` : 'Gate of the Gods';
}

/** Ally/enemy level line that keeps Gate's fixed ally level and difficulty label visible. */
export function scenarioLevelLine(resolved: ResolvedScenario, options?: Pick<SimOptions, 'enemyLevel'>): string {
  if (resolved.kind === 'dummy') return `Lv ${resolved.allyLevel}`;
  if (resolved.kind === 'fallback-dummy') return `Lv ${resolved.allyLevel} · fallback dummy`;
  const gate = resolved.category === 'gate'
    ? ` (${resolved.scenarioDef?.difficulty != null ? `Gate D${resolved.scenarioDef.difficulty}` : 'Gate'})`
    : '';
  const override = options?.enemyLevel != null ? ' · enemy Lv override' : '';
  return `Ally Lv ${resolved.allyLevel} · Enemy Lv ${resolved.enemyLevel}${gate}${override}`;
}

export interface ScenarioRdTag {
  text: string;
  warn: boolean;
  title: string;
  /** True when the selected library scenario's depth metadata exceeds options.realmDepth. */
  above: boolean;
  libraryRd: number | null;
  currentRd: number;
}

/**
 * Realm Depth is availability/depth metadata only: it never scales enemy level and never blocks a
 * scenario. When a library scenario's depth is above the current RD field, surface a clear warning.
 */
export function scenarioRdTag(
  resolved: ResolvedScenario,
  options: Pick<SimOptions, 'realmDepth'>,
): ScenarioRdTag | null {
  if (resolved.kind === 'dummy') return null;
  const currentRd = options.realmDepth;
  const def = resolved.scenarioDef;
  if (resolved.kind === 'library' && def && def.realmDepth != null) {
    const listed = def.realmDepth;
    const unlock = (def.tags ?? []).some((t) => t.startsWith('unlock-rd:'));
    if (listed > currentRd) {
      return {
        text: SCENARIO_ABOVE_RD_LABEL,
        warn: true,
        above: true,
        libraryRd: listed,
        currentRd,
        title: `Scenario depth RD ${listed} is above the current Realm Depth (${currentRd}). It can still be selected and simulated; Realm Depth is metadata and never scales enemy level.`,
      };
    }
    return {
      text: unlock ? `unlocks at RD ${listed}` : `listed at RD ${listed}`,
      warn: false,
      above: false,
      libraryRd: listed,
      currentRd,
      title: unlock
        ? `Unlocks at RD ${listed}. Realm Depth is metadata and never scales enemy level.`
        : `Scenario depth metadata is RD ${listed}. Realm Depth never scales enemy level.`,
    };
  }
  if (resolved.kind === 'fallback-dummy') {
    return {
      text: 'fallback', warn: true, above: false, libraryRd: null, currentRd,
      title: 'The selected scenario fell back to the training dummy.',
    };
  }
  return {
    text: 'labels only',
    warn: false,
    above: false,
    libraryRd: null,
    currentRd,
    title: 'Realm Depth is metadata only for custom and legacy scenarios; it never converts into an enemy level.',
  };
}

/** Clear warning when a library scenario's depth metadata is above the current Realm Depth field. */
export function scenarioAboveRdWarning(
  resolved: ResolvedScenario,
  options: Pick<SimOptions, 'realmDepth'>,
): string | null {
  const tag = scenarioRdTag(resolved, options);
  if (!tag?.above || tag.libraryRd == null) return null;
  return `Above selected RD — scenario depth RD ${tag.libraryRd} is higher than the current Realm Depth (${tag.currentRd}); still simulatable, and RD never scales enemy level.`;
}

/** Resolve the optional data-layer scenario definition carried on a resolved scenario. */
export function resolvedScenarioDef(resolved: ResolvedScenario): ScenarioDef | null {
  return (resolved.scenarioDef as ScenarioDef | undefined) ?? null;
}

/** Concise, accurate Gate profile wording built from the scenario's own documented fields. */
function gateProfileSummary(def: ScenarioDef | null): string | null {
  if (!def) return null;
  const bits: string[] = [];
  if (def.avatarBacked) bits.push('Avatar-backed god template');
  if (def.companionPoolSize != null) bits.push(`${def.companionPoolSize}-creature companion pool draw`);
  if (def.gateModifiers?.indirectDamageReductionPct != null) bits.push(`${def.gateModifiers.indirectDamageReductionPct}% indirect DR`);
  if (def.traitName) bits.push(`challenge trait ${def.traitName}`);
  if (bits.length === 0) return null;
  return `${bits.join(' · ')} — proxy approximations; documented trait/modifiers are modeled in simulation`;
}

/** Concise, honest warning lines (RD depth, proxy / template / fallback) for a resolved scenario. */
export function scenarioNoticeLines(resolved: ResolvedScenario, options?: Pick<SimOptions, 'realmDepth'>): string[] {
  const lines: string[] = [];
  const add = (line: string | null) => { if (line && !lines.includes(line)) lines.push(line); };
  if (options) add(scenarioAboveRdWarning(resolved, options));
  const def = resolvedScenarioDef(resolved);
  if (resolved.category === 'gate') {
    add(gateProfileSummary(def) ?? 'Avatar-backed god template — proxy approximations; documented trait/modifiers are modeled in simulation');
  } else if (resolved.statsPolicy === 'proxy') {
    add('Proxy enemy stats — numbers are approximations');
  } else if (resolved.statsPolicy === 'mixed') {
    add('Mixed data-backed and proxy stats — proxy enemies are approximations');
  }
  for (const warning of resolved.warnings) {
    if (resolved.category === 'gate' && /(uses proxy enemy stats|avatar-backed god template|gate proxy template)/i.test(warning)) continue;
    add(warning);
  }
  return lines;
}

/* ---------------------------------------------------------------------------
 * Small shared display pieces
 * ------------------------------------------------------------------------- */
export function ScenarioBadges({ badges, className = '' }: { badges: string[]; className?: string }) {
  if (badges.length === 0) return null;
  return (
    <span className={`scn-badges ${className}`}>
      {badges.map((b) => (
        <span key={b} className={`sim-badge is-${badgeToneFor(b)}`}>{b}</span>
      ))}
    </span>
  );
}

export function ScenarioNotices({
  resolved, options, showUnmodeled = true, className = '',
}: {
  resolved: ResolvedScenario;
  /** When provided, adds the "Above selected RD" depth warning. */
  options?: Pick<SimOptions, 'realmDepth'>;
  showUnmodeled?: boolean;
  className?: string;
}) {
  const lines = scenarioNoticeLines(resolved, options);
  const unmodeled = resolved.unmodeled ?? [];
  if (lines.length === 0 && (!showUnmodeled || unmodeled.length === 0)) return null;
  return (
    <div className={`scn-notices ${className}`}>
      {lines.map((line, i) => (
        <div className="scn-notice" key={i}>
          <AlertTriangle size={12} aria-hidden="true" />
          <span>{line}</span>
        </div>
      ))}
      {showUnmodeled && unmodeled.length > 0 && (
        <details className="scn-unmodeled">
          <summary>Unmodeled notes ({unmodeled.length})</summary>
          <ul>
            {unmodeled.map((note, i) => <li key={i}>{note}</li>)}
          </ul>
        </details>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------------------
 * ScenarioPickerModal
 * ------------------------------------------------------------------------- */
export interface ScenarioPickerModalProps {
  open: boolean;
  options: SimOptions;
  onApply: (next: SimOptions) => void;
  onClose: () => void;
}

export function ScenarioPickerModal({ open, options, onApply, onClose }: ScenarioPickerModalProps) {
  if (!open) return null;
  return <ScenarioPickerInner options={options} onApply={onApply} onClose={onClose} />;
}

type PickerTab = 'presets' | 'library' | 'custom';
type PresetId = 'auto' | 'boss' | 'dummy';
type CategoryFilter = 'all' | ScenarioDef['category'];

const PAGE_SIZE = 40;
const ALL = '__all__';

const DEPTH_BANDS: { id: string; label: string; min: number; max: number }[] = [
  { id: '1-64', label: 'RD 1–64', min: 1, max: 64 },
  { id: '65-99', label: 'RD 65–99', min: 65, max: 99 },
  { id: '100-239', label: 'RD 100–239', min: 100, max: 239 },
  { id: '240-414', label: 'RD 240–414', min: 240, max: 414 },
  { id: '415+', label: 'RD 415+', min: 415, max: Number.MAX_SAFE_INTEGER },
];

const PRESET_DEFS: { id: PresetId; name: string; sub: string; desc: string; tag: string }[] = [
  {
    id: 'auto',
    name: 'Real realm encounter (auto)',
    sub: 'Real data-backed realm pack · nearest to your depth · default',
    desc: 'Automatically picks the nearest real data-backed Realm encounter to your Realm Depth and uses your party highest creature unlock depth when available. Real creatures with innate traits, modeled artifacts and class-legal Spell Gems.',
    tag: 'Default',
  },
  {
    id: 'boss',
    name: 'Real boss check',
    sub: 'Nearest Nether Boss template (or Gate / False God template)',
    desc: 'Picks the nearest simulatable real boss encounter to your Realm Depth: Nether Boss template first, then a Gate of the Gods god template, then a False God template. Labeled proxies stay clearly marked.',
    tag: 'Real boss',
  },
  {
    id: 'dummy',
    name: 'Training dummy (test tool)',
    sub: 'No enemy turns · optional damage test',
    desc: 'Measures raw damage output over the turn horizon against a configurable or benchmark dummy. Enemy level, Realm Depth and Realm Instability are not used.',
    tag: 'Tool',
  },
];

function gateGroupKey(def: ScenarioDef, useGroup: boolean): string {
  const group = def.group?.trim();
  const realm = def.realm?.trim();
  if (useGroup && group) return group;
  return realm || group || 'Other';
}

interface ScenarioPickerInnerProps {
  options: SimOptions;
  onApply: (next: SimOptions) => void;
  onClose: () => void;
}

function ScenarioPickerInner({ options, onApply, onClose }: ScenarioPickerInnerProps) {
  const { data, index } = useAppData();
  const defs = useMemo(() => getScenarioLibrary(data), [data]);

  const allGateDefs = useMemo(() => defs.filter((d) => d.category === 'gate'), [defs]);
  const gateUseGroup = useMemo(() => {
    const groups = new Set(allGateDefs.map((d) => d.group?.trim()).filter(Boolean));
    const realms = new Set(allGateDefs.map((d) => d.realm?.trim()).filter(Boolean));
    if (groups.size > 1) return true;
    if (groups.size === 0 && realms.size > 0) return false;
    return groups.size > 0 && realms.size === 0;
  }, [allGateDefs]);
  const gateGroups = useMemo(() => {
    const counts = new Map<string, number>();
    for (const d of allGateDefs) {
      const key = gateGroupKey(d, gateUseGroup);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [allGateDefs, gateUseGroup]);
  const gateDiffs = useMemo(() => {
    const values = new Set<number>();
    for (const d of allGateDefs) {
      if (d.difficulty != null && Number.isFinite(d.difficulty)) values.add(Math.round(d.difficulty));
    }
    return [...values].sort((a, b) => a - b);
  }, [allGateDefs]);

  const initialDef = options.scenario === 'library' && options.scenarioId
    ? defs.find((d) => d.id === options.scenarioId)
    : undefined;
  const initialCategory: CategoryFilter = initialDef && categoryOf(initialDef) ? categoryOf(initialDef)! : 'all';
  const initialGateGroup = initialDef && initialDef.category === 'gate' ? gateGroupKey(initialDef, gateUseGroup) : ALL;
  const initialGateDiff = initialDef && initialDef.category === 'gate' && initialDef.difficulty != null ? String(initialDef.difficulty) : ALL;

  const [tab, setTab] = useState<PickerTab>(
    options.scenario === 'custom'
      ? 'custom'
      : options.scenario === 'library' && options.scenarioId
        ? 'library'
        : 'presets',
  );
  const [preset, setPreset] = useState<PresetId | null>(
    options.scenario === 'dummy'
      ? 'dummy'
      : options.scenario === 'library' && !options.scenarioId
        ? 'auto'
        : options.scenario === 'library' || options.scenario === 'custom'
          ? null
          : 'auto',
  );
  const [libraryId, setLibraryId] = useState<string | null>(
    options.scenario === 'library' ? options.scenarioId : null,
  );
  const [encounter, setEncounter] = useState<SimEncounter>(() => (
    cloneEncounterForBuilder(options.scenario === 'custom' ? options.encounter : null)
  ));
  const [draftRealmDepth, setDraftRealmDepth] = useState<number>(options.realmDepth || 1);
  const [draftInstability, setDraftInstability] = useState<number>(options.instability ?? 0);
  const [draftDifficulty, setDraftDifficulty] = useState<number>(normalizeDifficultySetting(options.difficulty ?? 0));

  const [category, setCategory] = useState<CategoryFilter>(initialCategory);
  const [query, setQuery] = useState('');
  const [gateGroup, setGateGroup] = useState<string>(initialGateGroup);
  const [gateDiff, setGateDiff] = useState<string>(initialGateDiff);
  const [depthBand, setDepthBand] = useState<string>(ALL);
  const [limit, setLimit] = useState(PAGE_SIZE);

  const panelId = useId();
  const tabId = (name: PickerTab) => `${panelId}-tab-${name}`;

  const libraryDef = useMemo(
    () => (libraryId ? defs.find((d) => d.id === libraryId) ?? null : null),
    [libraryId, defs],
  );
  const normalizedCustom = useMemo(
    () => (tab === 'custom' ? normalizeSimEncounter(encounter) : null),
    [tab, encounter],
  );

  const defaultBossDef = useMemo(
    () => pickDefaultBossScenario(data, draftRealmDepth),
    [data, draftRealmDepth],
  );
  const draftOptions = useMemo<SimOptions | null>(() => {
    const context: SimOptions = {
      ...options,
      realmDepth: Math.max(1, Math.min(99999, Math.round(draftRealmDepth || 1))),
      instability: Math.max(0, Math.min(5, Math.round(draftInstability || 0))),
      difficulty: normalizeDifficultySetting(draftDifficulty),
    };
    if (tab === 'presets') {
      if (preset === 'auto') return { ...context, scenario: 'library', scenarioId: null, encounter: null };
      if (preset === 'boss') {
        return defaultBossDef
          ? { ...context, scenario: 'library', scenarioId: defaultBossDef.id, encounter: null }
          : null;
      }
      if (preset === 'dummy') return { ...context, scenario: 'dummy', scenarioId: null, encounter: null };
      return null;
    }
    if (tab === 'library') {
      return libraryId ? { ...context, scenario: 'library', scenarioId: libraryId, encounter: null } : null;
    }
    return normalizedCustom ? { ...context, scenario: 'custom', encounter: normalizedCustom, scenarioId: null } : null;
  }, [tab, preset, libraryId, normalizedCustom, options, draftRealmDepth, draftInstability, draftDifficulty, defaultBossDef]);

  const gateSpecialFoes = data.scenarios?.meta?.gateSpecialFoes ?? [];
  const gateIndirectDrPct = data.scenarios?.meta?.gateModifiers?.indirectDamageReductionPct;

  const draftResolved = useMemo(
    () => (draftOptions ? resolveSimScenario(draftOptions, data, index) : null),
    [draftOptions, data, index],
  );
  const draftSummary = useMemo(() => (draftResolved ? describeScenario(draftResolved) : null), [draftResolved]);

  const canApply = tab === 'presets'
    ? (preset === 'auto' || preset === 'dummy' || (preset === 'boss' && !!defaultBossDef))
    : tab === 'library'
      ? !!(libraryDef && scenarioDefSelectable(libraryDef))
      : normalizedCustom != null;

  const filteredDefs = useMemo(() => {
    const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const list = defs.filter((def) => {
      if (category !== 'all' && def.category !== category) return false;
      if (category === 'gate') {
        if (gateGroup !== ALL && gateGroupKey(def, gateUseGroup) !== gateGroup) return false;
        if (gateDiff !== ALL && String(def.difficulty ?? '') !== gateDiff) return false;
      }
      if (depthBand !== ALL) {
        const band = DEPTH_BANDS.find((b) => b.id === depthBand);
        if (!band || def.realmDepth == null || def.realmDepth < band.min || def.realmDepth > band.max) return false;
      }
      if (terms.length > 0) {
        const hay = `${def.name} ${def.realm ?? ''} ${def.group ?? ''} ${def.masterName ?? ''} ${def.traitName ?? ''} ${def.klass ?? ''} ${def.race ?? ''} ${(def.mechanics ?? []).join(' ')} ${def.strategy ?? ''} ${(def.tags ?? []).join(' ')} ${def.id} ${PICKER_CATEGORY_LABELS[def.category] ?? ''}`.toLowerCase();
        if (!terms.every((t) => hay.includes(t))) return false;
      }
      return true;
    });
    const catRank = (c: ScenarioDef['category']) => {
      const i = CATEGORY_ORDER.indexOf(c);
      return i < 0 ? 99 : i;
    };
    return list.slice().sort((a, b) => {
      if (category === 'all') {
        const c = catRank(a.category) - catRank(b.category);
        if (c !== 0) return c;
      }
      if (a.category === 'gate' && b.category === 'gate') {
        const g = gateGroupKey(a, gateUseGroup).localeCompare(gateGroupKey(b, gateUseGroup));
        if (g !== 0) return g;
        const d = (a.difficulty ?? 0) - (b.difficulty ?? 0);
        if (d !== 0) return d;
      }
      const ra = a.realmDepth ?? Number.MAX_SAFE_INTEGER;
      const rb = b.realmDepth ?? Number.MAX_SAFE_INTEGER;
      if (ra !== rb) return ra - rb;
      return a.name.localeCompare(b.name);
    });
  }, [defs, category, query, gateGroup, gateDiff, gateUseGroup, depthBand]);

  useEffect(() => {
    setLimit(PAGE_SIZE);
  }, [category, query, gateGroup, gateDiff, depthBand, tab]);

  // Keep the currently selected library card visible when its list is opened or filtered.
  useEffect(() => {
    if (!libraryId) return;
    const idx = filteredDefs.findIndex((d) => d.id === libraryId);
    if (idx >= limit) setLimit(idx + 10);
  }, [filteredDefs, libraryId, limit]);

  const allBlocked = filteredDefs.length > 0 && filteredDefs.every((d) => !scenarioDefSelectable(d));
  const gateFiltersActive = gateGroup !== ALL || gateDiff !== ALL;
  const hasActiveFilters = [query.trim() !== '', category !== 'all', gateFiltersActive && category === 'gate', depthBand !== ALL].some(Boolean);

  const clearFilters = () => {
    setQuery('');
    setCategory('all');
    setGateGroup(ALL);
    setGateDiff(ALL);
    setDepthBand(ALL);
  };

  const apply = () => {
    if (!canApply || !draftOptions) return;
    onApply(draftOptions);
    onClose();
  };

  const switchTab = (next: PickerTab) => {
    if (next === 'presets' && preset == null) setPreset('auto');
    setTab(next);
  };

  const gateTag = draftResolved ? scenarioGateTag(draftResolved) : null;
  const draftOverride = draftOptions?.enemyLevel != null && draftResolved && draftResolved.kind !== 'dummy' && draftResolved.kind !== 'fallback-dummy';
  const draftRdTag = draftResolved && draftOptions ? scenarioRdTag(draftResolved, draftOptions) : null;
  const draftBadges = draftSummary
    ? [...draftSummary.badges, ...(draftRdTag?.above ? [SCENARIO_ABOVE_RD_LABEL] : [])]
    : [];
  const draftFootDetail = draftSummary
    ? `${draftSummary.detail}${gateTag ? ` · ${gateTag}` : ''}${draftOverride ? ' · enemy Lv override' : ''}`
    : '';
  const draftFootDetailTip = draftResolved && draftSummary
    ? (draftResolved.warnings.length > 0
      ? `${draftFootDetail} — Warnings: ${draftResolved.warnings.join(' ')}`
      : draftFootDetail)
    : '';

  const footer = (
    <div className="scn-foot">
      {draftResolved && draftSummary ? (
        <div className="scn-foot-preview">
          <InfoTip
            plain
            placement="top"
            className="scn-foot-tip"
            triggerClassName="scn-foot-label"
            label={`Full scenario name: ${draftSummary.label}`}
            content={draftSummary.label}
          >
            {draftSummary.label}
          </InfoTip>
          <InfoTip
            plain
            placement="top"
            className="scn-foot-tip"
            triggerClassName="scn-foot-detail"
            label={`Full scenario summary for ${draftSummary.label}`}
            content={draftFootDetailTip}
          >
            {draftFootDetail}
          </InfoTip>
          <ScenarioBadges badges={draftBadges} />
          {draftRdTag?.above && draftRdTag.libraryRd != null && (
            <span className="scn-foot-warn">
              <AlertTriangle size={12} aria-hidden="true" />
              <span>
                Above selected RD: scenario depth RD {draftRdTag.libraryRd} is higher than the current Realm Depth ({draftRdTag.currentRd}); still simulatable, and RD never scales enemy level.
              </span>
            </span>
          )}
          {draftResolved.kind === 'fallback-dummy' && (
            <span className="scn-foot-warn">
              <AlertTriangle size={12} aria-hidden="true" />
              <span>{draftResolved.warnings[0] ?? 'Falls back to the training dummy.'}</span>
            </span>
          )}
        </div>
      ) : (
        <div className="scn-foot-preview is-empty">
          {tab === 'custom'
            ? 'Add at least one enemy with a creature to apply this custom encounter.'
            : tab === 'library' && libraryId && !libraryDef
              ? 'Selected library scenario was not found — choose another scenario.'
              : libraryDef && !scenarioDefSelectable(libraryDef)
                ? scenarioDefBlockedReason(libraryDef) ?? 'This scenario cannot be simulated.'
                : 'Select a scenario to apply.'}
        </div>
      )}
      <div className="scn-foot-actions">
        <button type="button" className="btn btn-sm" onClick={onClose}>Cancel</button>
        <button type="button" className="btn btn-sm btn-primary" onClick={apply} disabled={!canApply}>Apply scenario</button>
      </div>
    </div>
  );

  return (
    <Modal
      open
      onClose={onClose}
      title="Scenario"
      subtitle="Pick a real encounter. Depth, Realm Instability (0–5) and Gate difficulty live here; ally/enemy level stays in Run overrides."
      size="xl"
      className={`scn-modal scn-modal-${tab}`}
      bodyClassName="scn-modal-body"
      footer={footer}
    >
      <div className="scn-tabs" role="tablist" aria-label="Scenario source">
        <button
          type="button"
          role="tab"
          id={tabId('presets')}
          aria-selected={tab === 'presets'}
          aria-controls={panelId}
          className={`scn-tab${tab === 'presets' ? ' is-active' : ''}`}
          onClick={() => switchTab('presets')}
        >
          Quick presets
        </button>
        <button
          type="button"
          role="tab"
          id={tabId('library')}
          aria-selected={tab === 'library'}
          aria-controls={panelId}
          className={`scn-tab${tab === 'library' ? ' is-active' : ''}`}
          onClick={() => switchTab('library')}
        >
          Scenario library <span className="scn-tab-count">{defs.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          id={tabId('custom')}
          aria-selected={tab === 'custom'}
          aria-controls={panelId}
          className={`scn-tab${tab === 'custom' ? ' is-active' : ''}`}
          onClick={() => switchTab('custom')}
        >
          Custom encounter
        </button>
      </div>

      <div className="scn-context-controls" role="group" aria-label="Scenario context: depth, Realm Instability and Gate difficulty">
        <label className="scn-control">
          <span>Realm depth</span>
          <DraftNumberInput
            className="input sim-num"
            value={draftRealmDepth}
            min={1}
            max={99999}
            onChange={(v) => setDraftRealmDepth(v ?? 1)}
            ariaLabel="Realm depth"
          />
        </label>
        <label className="scn-control">
          <span>
            Realm Instability 0–5
            <InfoTip
              plain
              placement="top"
              label="About Realm Instability"
              content="The game's real name is Realm Instability (some players call it insanity): 0 = off, 1–5 after the RD 33 story boss. Enemies can be Fused; model: approx 15% fusion chance per level for eligible non-boss enemies. Realm Properties are counted (2 per level) but their effects are not simulated; no flat stat multiplier is applied."
            />
          </span>
          <select
            className="select select-sm"
            value={draftInstability}
            onChange={(e) => setDraftInstability(Number(e.target.value))}
            aria-label="Realm Instability 0 to 5"
          >
            {instabilityOptions().map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
          </select>
        </label>
        <label className="scn-control">
          <span>Gate difficulty (Gate only)</span>
          <select
            className="select select-sm"
            value={draftDifficulty}
            onChange={(e) => setDraftDifficulty(normalizeDifficultySetting(e.target.value))}
            aria-label="Gate of the Gods difficulty 0 to 10"
          >
            <option value={0}>None (scenario tier)</option>
            {Array.from({ length: 10 }, (_, i) => i + 1).map((d) => (
              <option key={d} value={d}>D{d} · Enemy Lv {gateEnemyLevel(d)}</option>
            ))}
          </select>
        </label>
        <span className="scn-context-note">
          {draftInstability > 0
            ? describeInstability(draftInstability)
            : 'Realm Instability 0–5 (0 = off): enemy fusion is modeled approximately; Realm Property effects are not simulated.'}
        </span>
      </div>

      <div className="scn-panel" id={panelId} role="tabpanel" aria-labelledby={tabId(tab)}>
        {tab === 'presets' && (
          <>
            <p className="scn-panel-note">Real encounters first; Training Dummy is an optional damage-test tool.</p>
            <div className="scn-presets" role="group" aria-label="Quick scenario presets">
              {PRESET_DEFS.map((p) => {
                const selected = preset === p.id;
                return (
                  <button
                    type="button"
                    key={p.id}
                    className={`scn-preset-card${selected ? ' is-selected' : ''}`}
                    aria-pressed={selected}
                    onClick={() => setPreset(p.id)}
                  >
                    <span className="scn-preset-head">
                      <span className="scn-preset-name">{p.name}</span>
                      <span className="scn-preset-tags">
                        <span className={`sim-badge is-${p.tag === 'Default' ? 'gold' : 'neutral'}`}>{p.tag}</span>
                        {selected && <span className="scn-selected-tag"><Check size={12} aria-hidden="true" /> Selected</span>}
                      </span>
                    </span>
                    <span className="scn-preset-sub">{p.sub}</span>
                    <span className="scn-preset-desc">{p.desc}</span>
                    {p.id === 'boss' && preset === 'boss' && defaultBossDef && (
                      <span className="scn-preset-desc">Selected: {defaultBossDef.name} (RD {defaultBossDef.realmDepth ?? '—'})</span>
                    )}
                    {p.id === 'auto' && preset === 'auto' && draftResolved && (
                      <span className="scn-preset-desc">Selected: {draftResolved.name} (RD {draftResolved.realmDepth})</span>
                    )}
                  </button>
                );
              })}
            </div>
          </>
        )}

        {tab === 'library' && (defs.length === 0 ? (
          <div className="scn-empty-panel">
            <div className="scn-empty-icon"><Info size={18} aria-hidden="true" /></div>
            <h3>Scenario library isn’t loaded</h3>
            <p>
              This data snapshot has no scenario library shard, so only the optional Training Dummy tool and the Custom encounter builder are available.
              Saved library selections fall back to the training dummy with a warning.
            </p>
            <button type="button" className="btn btn-sm btn-gold" onClick={() => switchTab('presets')}>Use quick presets</button>
          </div>
        ) : (
          <div className="scn-lib">
            <div className="scn-lib-controls">
              <div className="search-field scn-search">
                <Search size={15} aria-hidden="true" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search by name, realm, god or tag…"
                  aria-label="Search scenario library"
                  autoComplete="off"
                  spellCheck={false}
                />
                {query && (
                  <button type="button" className="search-clear" onClick={() => setQuery('')} aria-label="Clear scenario search">
                    <X size={13} aria-hidden="true" />
                  </button>
                )}
              </div>

              <div className="chip-row scn-cat-row" role="tablist" aria-label="Scenario categories">
                <button
                  type="button"
                  role="tab"
                  aria-selected={category === 'all'}
                  className={`chip${category === 'all' ? ' is-active' : ''}`}
                  onClick={() => setCategory('all')}
                >
                  All <span className="chip-count">{defs.length}</span>
                </button>
                {CATEGORY_ORDER.map((cat) => {
                  const count = defs.filter((d) => d.category === cat).length;
                  if (count === 0) return null;
                  return (
                    <button
                      key={cat}
                      type="button"
                      role="tab"
                      aria-selected={category === cat}
                      className={`chip${category === cat ? ' is-active' : ''}`}
                      onClick={() => setCategory(cat)}
                    >
                      {PICKER_CATEGORY_LABELS[cat]} <span className="chip-count">{count}</span>
                    </button>
                  );
                })}
              </div>

              <div className="scn-gate-controls scn-depth-controls">
                <label className="scn-control">
                  <span>Depth band</span>
                  <select
                    className="select select-sm"
                    value={depthBand}
                    onChange={(e) => setDepthBand(e.target.value)}
                    aria-label="Filter scenarios by Realm Depth band"
                  >
                    <option value={ALL}>All depths</option>
                    {DEPTH_BANDS.map((b) => <option key={b.id} value={b.id}>{b.label}{b.id === '100-239' ? ' · proxy packs' : ''}</option>)}
                  </select>
                </label>
                <InfoTip
                  plain
                  placement="top"
                  triggerClassName="scn-instability-honest"
                  label="About Realm Instability 0–5"
                  content={`${describeInstability(draftInstability)}. Use the Realm Instability selector above: enemy fusion is modeled as an explicit approximation; Realm Property effects and cross-realm spawns are not simulated.`}
                >
                  Instability {draftInstability}: {draftInstability > 0 ? 'fusion modeled (approx); properties not simulated' : 'off'}
                </InfoTip>
              </div>

              {category === 'gate' && gateGroups.length > 0 && (
                <div className="scn-gate-controls">
                  <label className="scn-control">
                    <span>God / realm</span>
                    <select
                      className="select select-sm"
                      value={gateGroup}
                      onChange={(e) => setGateGroup(e.target.value)}
                      aria-label="Filter Gate of the Gods by god or realm"
                    >
                      <option value={ALL}>All gods / realms ({allGateDefs.length})</option>
                      {gateGroups.map(([g, n]) => <option key={g} value={g}>{g} ({n})</option>)}
                    </select>
                  </label>
                  <label className="scn-control">
                    <span>Difficulty</span>
                    <select
                      className="select select-sm"
                      value={gateDiff}
                      onChange={(e) => setGateDiff(e.target.value)}
                      aria-label="Filter Gate of the Gods by difficulty"
                    >
                      <option value={ALL}>All difficulties</option>
                      {gateDiffs.map((d) => (
                        <option key={d} value={String(d)}>D{d} · Enemy Lv {gateEnemyLevel(d)}</option>
                      ))}
                    </select>
                  </label>
                </div>
              )}

              <div className="scn-lib-status">
                <span>
                  {filteredDefs.length} scenario{filteredDefs.length === 1 ? '' : 's'}
                  {category === 'gate' && gateGroup !== ALL ? ` · ${gateGroup}` : ''}
                </span>
                {category === 'gate' && (
                  <span className="scn-lib-hint">{gateGroups.length} god{gateGroups.length === 1 ? '' : 's'} × D1–D10 — filter by god/realm or difficulty to narrow.</span>
                )}
                {hasActiveFilters && (
                  <button type="button" className="link-btn scn-clear-filters" onClick={clearFilters}>Clear filters</button>
                )}
              </div>
            </div>

            {allBlocked && (
              <div className="scn-lib-note">
                <Lock size={12} aria-hidden="true" />
                <span>Profile-only category: these entries are reference profiles without documented enemy stats and cannot be selected for simulation.</span>
              </div>
            )}

            {category === 'gate' && (gateIndirectDrPct != null || gateSpecialFoes.length > 0) && (
              <div className="scn-gate-extra">
                {gateIndirectDrPct != null && (
                  <span className="scn-gate-mod-note">All Gate enemies: {gateIndirectDrPct}% indirect damage reduction (applied to all Gate enemies in simulation).</span>
                )}
                {gateSpecialFoes.length > 0 && (
                  <details className="scn-gate-foes">
                    <summary>Extra Gate challenge{gateSpecialFoes.length === 1 ? '' : 's'} ({gateSpecialFoes.length})</summary>
                    <ul>
                      {gateSpecialFoes.map((foe) => (
                        <li key={`${foe.name}-${foe.traitId}`}>
                          <strong>{foe.name}</strong> — {foe.traitName}: {foe.traitText}
                          {foe.note ? ` ${foe.note}` : ''}
                          {foe.sourceUrl && (
                            <> <a href={foe.sourceUrl} target="_blank" rel="noreferrer">Source</a></>
                          )}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>
            )}

            <div className="scn-list">
              {filteredDefs.length === 0 && (
                <div className="scn-empty">No scenarios match these filters. Try a different search or clear the filters.</div>
              )}
              {filteredDefs.slice(0, limit).map((def) => (
                <ScenarioCard
                  key={def.id}
                  def={def}
                  selected={libraryId === def.id}
                  onSelect={() => setLibraryId(def.id)}
                  index={index}
                  currentRd={draftRealmDepth}
                  instabilityLevel={draftInstability}
                />
              ))}
              {filteredDefs.length > limit && (
                <button type="button" className="btn btn-sm scn-more-btn" onClick={() => setLimit((n) => n + PAGE_SIZE)}>
                  Show {Math.min(60, filteredDefs.length - limit)} more ({filteredDefs.length - limit} remaining)
                </button>
              )}
            </div>
          </div>
        ))}

        {tab === 'custom' && (
          <>
            <p className="scn-panel-note">
              Build an encounter from real statted creatures and bosses. Enemies use the simulator's enemy level unless a per-enemy override is set.
              Set Realm depth, Realm Instability (0–5) and Gate difficulty in the Scenario context row above. Enemies without explicit Spell Gems receive the modeled fair loadout (class artifact scaled by depth + up to 3 class-legal property-less tier-15 gems).
            </p>
            <EncounterBuilder value={encounter} onChange={setEncounter} />
            <p className="scn-panel-note scn-custom-summary">
              {countEncounterValid(encounter).validEnemies > 0
                ? `${countEncounterValid(encounter).validWaves} wave${countEncounterValid(encounter).validWaves === 1 ? '' : 's'} · ${countEncounterValid(encounter).validEnemies} enem${countEncounterValid(encounter).validEnemies === 1 ? 'y' : 'ies'} ready to apply.`
                : 'Add at least one creature to Apply. Empty slots and rows without a spell are ignored.'}
            </p>
          </>
        )}
      </div>
    </Modal>
  );
}

/* ---------------------------------------------------------------------------
 * ScenarioCard
 * ------------------------------------------------------------------------- */
/** Documented profile details (collapsed under each card's Details control). */
function ScenarioProfileDetails({ def, index }: { def: ScenarioDef; index: DataIndexes }) {
  const blocks: ReactNode[] = [];
  const add = (key: string, label: string, body: ReactNode) => {
    blocks.push(
      <div className="scn-card-extra-block" key={key}>
        <span className="scn-card-extra-label">{label}</span>
        {body}
      </div>,
    );
  };
  const creatureName = (id: string | null | undefined) => (id ? index.creatureById.get(id)?.name ?? id : '');
  const traitName = (id: string | null | undefined) => (id ? index.traitById.get(id)?.name ?? id : '');
  const sourceLink = def.sourceUrl ? (
    <a className="scn-profile-link" href={def.sourceUrl} target="_blank" rel="noreferrer">Source page</a>
  ) : null;

  if (def.category === 'nether') {
    const profileBits: string[] = [];
    if (def.klass) profileBits.push(`Class: ${def.klass}`);
    if (def.race) profileBits.push(`Race: ${def.race}`);
    if (def.members?.length) {
      profileBits.push(`Members: ${def.members.map((m) => `${m.name} (${m.klass} / ${m.race})`).join('; ')}`);
    }
    if (profileBits.length > 0) {
      add('nether-profile', 'Nether Boss profile', <p className="scn-profile-text">{profileBits.join(' · ')}</p>);
    }
    if (def.traitName || def.traitTiers?.length) {
      add('nether-trait', 'Boss trait', (
        <>
          {def.traitName && <p className="scn-profile-text"><strong>{def.traitName}</strong></p>}
          {def.traitTiers && def.traitTiers.length > 0 && (
            <ul className="scn-profile-list">
              {def.traitTiers.map((tier) => (
                <li key={tier.tier}><em>Tier {tier.tier}:</em> {tier.text}</li>
              ))}
            </ul>
          )}
        </>
      ));
    }
    if (def.traitMaterials?.length || def.tierMaterial) {
      add('nether-materials', 'Trait materials', (
        <>
          {def.traitMaterials && def.traitMaterials.length > 0 && (
            <p className="scn-profile-text">
              {def.traitMaterials.map((m) => `${m.name} (Tier ${m.tier})`).join(' · ')}
            </p>
          )}
          {def.tierMaterial && (
            <p className="scn-profile-text">This tier: {def.tierMaterial.name} (Tier {def.tierMaterial.tier})</p>
          )}
        </>
      ));
    }
    if (def.fixedTeamNotes?.length) {
      add('nether-team', 'Fixed team notes', (
        <ul className="scn-profile-list">
          {def.fixedTeamNotes.map((note, i) => <li key={i}>{note}</li>)}
        </ul>
      ));
    }
  }

  if (def.category === 'falsegod') {
    const parts = def.parts ?? [];
    if (parts.length > 0 || def.bodyPartCount != null) {
      add('falsegod-parts', `Body parts (${def.bodyPartCount ?? parts.length})`, (
        <ul className="scn-profile-list">
          {parts.map((part, i) => (
            <li key={`${part.name}-${i}`}><em>{part.name}:</em> {part.behavior}</li>
          ))}
        </ul>
      ));
    }
  }

  if (def.category === 'gate') {
    const poolSize = def.companionPoolSize ?? def.companionPool?.length ?? def.companionSample?.length ?? 0;
    const sampleIds = def.companionSample?.length ? def.companionSample : (def.companionPool ?? []).slice(0, 5);
    const sampleNames = sampleIds.map((id) => creatureName(id)).filter(Boolean);
    const stats = def.avatarBaseStats;
    add('gate-avatar', 'Avatar-backed template', (
      <>
        <p className="scn-profile-text">
          {def.avatarBacked ? 'Avatar-backed god template' : 'Gate proxy template'}
          {def.avatarName ? ` — summonable Avatar ${def.avatarName}` : ''}
          {def.avatarClass ? ` · ${def.avatarClass}` : ''}
          {def.ultimateSpell ? ` · Ultimate spell: ${def.ultimateSpell}` : ''}
        </p>
        {stats && (
          <p className="scn-profile-text">
            Summonable Avatar base stats: HP {stats.health} · Atk {stats.attack} · Int {stats.intelligence}
            {' '}· Def {stats.defense} · Spd {stats.speed}. Scaled at enemy level with benchmark boss multipliers
            {' '}(HP ×25, Atk/Int ×1.25, Def ×1.15, Spd ×0.9).
          </p>
        )}
        {def.traitName && (
          <p className="scn-profile-text">
            Challenge trait <strong>{def.traitName}</strong>{def.traitText ? ` — ${def.traitText}` : ''}
          </p>
        )}
        {def.gateModifiers?.indirectDamageReductionPct != null && (
          <p className="scn-profile-text">
            Gate modifier: {def.gateModifiers.indirectDamageReductionPct}% indirect damage reduction (applied to all Gate enemies in simulation).
          </p>
        )}
        {poolSize > 0 && (
          <p className="scn-profile-text">
            Companion pool: {poolSize} creatures
            {sampleNames.length > 0 ? ` · ${def.companionSample?.length ? 'sample' : 'first'}: ${sampleNames.join(', ')}` : ''}.
          </p>
        )}
      </>
    ));
  }

  if (def.category === 'master') {
    const headerBits: string[] = [];
    if (def.masterName) headerBits.push(`Master: ${def.masterName}`);
    if (def.masteryTraitName) headerBits.push(`Mastery trait: ${def.masteryTraitName}`);
    if (def.wikiAuthor) headerBits.push(`Wiki author: ${def.wikiAuthor}`);
    if (headerBits.length > 0) {
      add('master-profile', 'Master template', <p className="scn-profile-text">{headerBits.join(' · ')}</p>);
    }
    const dupGroups = def.duplicateGroups ?? [];
    const dupCount = def.duplicateCount ?? dupGroups.reduce((sum, group) => sum + group.count, 0);
    if (dupGroups.length > 0 || dupCount > 0) {
      add('master-duplicates', `Duplicate creature IDs (${dupCount})`, (
        <ul className="scn-profile-list">
          {dupGroups.length > 0
            ? dupGroups.map((group) => <li key={group.creatureId}>{group.name} ×{group.count}</li>)
            : (def.duplicateCreatureIds ?? []).map((id) => <li key={id}>{creatureName(id)}</li>)}
        </ul>
      ));
    }
    const guests = def.offRaceGuests ?? [];
    const guestCount = def.guestCount ?? guests.reduce((sum, guest) => sum + guest.count, 0);
    if (guests.length > 0 || guestCount > 0) {
      add('master-guests', `Off-race guests (${guestCount})`, (
        <ul className="scn-profile-list">
          {guests.map((guest) => (
            <li key={guest.creatureId}>
              {guest.name}{guest.family ? ` (${guest.family})` : ''} ×{guest.count}
            </li>
          ))}
        </ul>
      ));
    }
    if (def.raceChangeTraitIds?.length) {
      add('master-race-traits', 'Race-change traits', (
        <p className="scn-profile-text">
          {def.raceChangeTraitIds.map((id) => traitName(id)).join(' · ')}
        </p>
      ));
    }
  }

  if (def.category === 'realm') {
    const isFamilyStack = (def.tags ?? []).includes('family-stack');
    if (isFamilyStack) {
      add('realm-family', 'Derived roster sample', (
        <p className="scn-profile-text">
          Family six-stack derived from catalogued variants — a deterministic roster sample, not an exact encounter table.
        </p>
      ));
    }
    if (def.encounterSource) {
      const src = def.encounterSource;
      add('realm-source', 'Encounter source', (
        <p className="scn-profile-text">
          {src.object ?? src.kind ?? 'Realm encounter'}
          {src.race ? ` · ${src.race}` : ''}
          {src.realm ? ` · ${src.realm}` : ''}
          {src.count != null ? ` · ${src.count} enemies` : ''}
          {src.sourceUrl && (
            <> · <a className="scn-profile-link" href={src.sourceUrl} target="_blank" rel="noreferrer">Source page</a></>
          )}
        </p>
      ));
    }
    if (def.packPoolKind) {
      const poolCopy = def.packPoolKind === 'roaming'
        ? 'Representative pack derived from documented Roaming races; not an exact game encounter.'
        : def.packPoolKind === 'realm-claims-fallback'
          ? 'Representative pack from realm claims fallback; not an exact game encounter.'
          : `Pack pool: ${def.packPoolKind}`;
      add('realm-pool', 'Pack pool', <p className="scn-profile-text">{poolCopy}</p>);
    }
  }

  if (def.mechanics?.length) {
    add('mechanics', 'Documented mechanics', (
      <ul className="scn-profile-list">
        {def.mechanics.map((line, i) => <li key={i}>{line}</li>)}
      </ul>
    ));
  }
  if (def.strategy) {
    add('strategy', 'Strategy', <p className="scn-profile-text">{def.strategy}</p>);
  }
  if (sourceLink) {
    add('source', 'Reference', sourceLink);
  }

  if (blocks.length === 0) return null;
  return <>{blocks}</>;
}

function scenarioPolicyNote(def: ScenarioDef): string | null {
  if (def.category === 'gate') {
    const bits: string[] = [def.avatarBacked ? 'Avatar-backed template' : 'Gate proxy template'];
    if (def.gateModifiers?.indirectDamageReductionPct != null) bits.push(`${def.gateModifiers.indirectDamageReductionPct}% indirect DR`);
    if (def.traitName) bits.push(`trait ${def.traitName}`);
    bits.push('proxy approximations · traits/modifiers modeled');
    return bits.join(' · ');
  }
  if (def.statsPolicy === 'proxy') return 'Proxy enemy stats · approximations';
  if (def.statsPolicy === 'mixed') return 'Mixed stats · proxy enemies are approximations';
  return null;
}

function ScenarioCard({
  def, selected, onSelect, index, currentRd, instabilityLevel = 0,
}: {
  def: ScenarioDef;
  selected: boolean;
  onSelect: () => void;
  index: DataIndexes;
  currentRd: number;
  instabilityLevel?: number;
}) {
  const [expanded, setExpanded] = useState(false);
  const blocked = scenarioDefBlockedReason(def);
  const category = categoryOf(def);
  const confidenceLabel = CONFIDENCE_LABELS[def.confidence] ?? def.confidence;
  const statsPolicyLabel = STATS_POLICY_LABELS[def.statsPolicy] ?? def.statsPolicy;
  const rdAbove = def.realmDepth != null && def.realmDepth > currentRd;

  const meta: string[] = [];
  if (category) meta.push(PICKER_CATEGORY_LABELS[category]);
  const group = def.group?.trim();
  const realm = def.realm?.trim();
  if (group && group !== def.name && !(realm && group.includes(realm))) meta.push(group);
  if (realm && !(group && group.includes(realm))) meta.push(realm);
  if (def.realmDepth != null) meta.push(`RD ${def.realmDepth}`);
  if (def.tier != null) meta.push(`Tier ${def.tier}`);
  if (def.category === 'gate') {
    const d = def.difficulty ?? 1;
    meta.push(`D${d} · Enemy Lv ${def.enemyLevel ?? gateEnemyLevel(d)}`);
    if (def.traitName) meta.push(`Trait ${def.traitName}`);
  } else if (def.category === 'nether' && def.traitName) {
    meta.push(`Trait ${def.traitName}`);
  } else if (def.category === 'falsegod' && def.bodyPartCount != null) {
    meta.push(`${def.bodyPartCount} parts`);
  } else if (def.category === 'master' && def.masterName) {
    meta.push(`Master: ${def.masterName}`);
  } else if (def.difficulty != null) {
    meta.push(`D${def.difficulty}`);
  } else if (def.enemyLevel != null && def.allyLevel != null && def.allyLevel !== def.enemyLevel) {
    meta.push(`Ally Lv ${def.allyLevel} · Enemy Lv ${def.enemyLevel}`);
  } else if (def.enemyLevel != null) {
    meta.push(`Enemy Lv ${def.enemyLevel}`);
  } else if (def.allyLevel != null) {
    meta.push(`Lv ${def.allyLevel}`);
  }

  const policyNote = scenarioPolicyNote(def);
  const tags = def.tags ?? [];
  const isAvatarBacked = tags.includes('avatar-backed') || def.avatarBacked === true;
  const isFamilyStack = tags.includes('family-stack');
  const unmodeled = def.unmodeled ?? [];
  const waves = Array.isArray(def.waves) ? def.waves : [];

  const content = (
    <>
      <span className="scn-card-head">
        <span className="scn-card-name">{def.name}</span>
        <span className="scn-card-state">
          {selected && <span className="scn-selected-tag"><Check size={12} aria-hidden="true" /> Selected</span>}
          {blocked && !selected && <span className="sim-badge is-violet">Profile only</span>}
        </span>
      </span>
      <span className="scn-card-badges">
        <span className={`sim-badge is-${confidenceTone(def.confidence)}`}>{confidenceLabel}</span>
        <span className={`sim-badge is-${statsPolicyTone(def.statsPolicy)}`}>{statsPolicyLabel}</span>
        {rdAbove && (
          <span className="sim-badge is-warn">
            {SCENARIO_ABOVE_RD_LABEL}
          </span>
        )}
        {isAvatarBacked && <span className="sim-badge is-info">Avatar-backed</span>}
        {isFamilyStack && <span className="sim-badge is-info">Family six-stack · derived</span>}
        {instabilityLevel > 0 && (
          <span className="sim-badge is-info">Instability {instabilityLevel} · fusion ~{instabilityFusionChancePct(instabilityLevel)}% (approx)</span>
        )}
      </span>
      {meta.length > 0 && <span className="scn-card-meta">{meta.join(' · ')}</span>}
      {def.description && <span className="scn-card-desc">{def.description}</span>}
      {blocked && (
        <span className="scn-card-blocked">
          <Lock size={12} aria-hidden="true" />
          <span>{blocked}</span>
        </span>
      )}
      {!blocked && policyNote && (
        <span className="scn-card-warn">
          <AlertTriangle size={12} aria-hidden="true" />
          <span>{policyNote}</span>
        </span>
      )}
    </>
  );

  return (
    <article className={`scn-card${selected ? ' is-selected' : ''}${blocked ? ' is-blocked' : ''}${policyNote ? ' has-warn' : ''}`}>
      <div className="scn-card-row">
        {blocked ? (
          <div className="scn-card-select is-blocked" aria-disabled="true">{content}</div>
        ) : (
          <button
            type="button"
            className="scn-card-select"
            aria-pressed={selected}
            aria-label={`Select ${def.name}${meta.length > 0 ? ` — ${meta.join(', ')}` : ''}${rdAbove ? ` (scenario depth RD ${def.realmDepth} is above the current Realm Depth ${currentRd}; still selectable, and RD never scales enemy level)` : ''}`}
            onClick={onSelect}
          >
            {content}
          </button>
        )}
        {rdAbove && (
          <InfoTip
            plain
            placement="top"
            className="scn-card-rd-tip"
            label={`About above selected RD for ${def.name}`}
            content={`Scenario depth RD ${def.realmDepth} is above the current Realm Depth (${currentRd}). Still selectable; RD never scales enemy level.`}
          />
        )}
        <button
          type="button"
          className="scn-card-details-btn"
          aria-expanded={expanded}
          aria-label={`${expanded ? 'Hide' : 'Show'} details for ${def.name}`}
          onClick={() => setExpanded((v) => !v)}
        >
          {expanded ? 'Hide' : 'Details'}
          <ChevronDown size={13} aria-hidden="true" className={expanded ? 'is-open' : ''} />
        </button>
      </div>
      {expanded && (
        <div className="scn-card-extra">
          {def.description && <p className="scn-card-longdesc">{def.description}</p>}
          {waves.length > 0 && (
            <div className="scn-card-extra-block">
              <span className="scn-card-extra-label">Encounter enemies</span>
              {waves.map((wave, wi) => (
                <div className="scn-card-wave" key={wi}>
                  <em>Wave {wi + 1}:</em>{' '}
                  {(wave?.enemies ?? []).map((enemy) => {
                    const name = enemy.creatureId
                      ? index.creatureById.get(enemy.creatureId)?.name ?? enemy.creatureId
                      : enemy.label ?? (enemy.proxyStats ? 'Proxy enemy' : 'Empty slot');
                    const bits = [name];
                    if (enemy.isBoss) bits.push('boss');
                    if (enemy.level != null) bits.push(`Lv ${enemy.level}`);
                    if (enemy.fusionId) bits.push(`fused with ${index.creatureById.get(enemy.fusionId)?.name ?? enemy.fusionId}`);
                    if (enemy.proxyStats) bits.push('proxy stats');
                    return bits.join(' · ');
                  }).join(', ') || 'No enemies'}
                </div>
              ))}
            </div>
          )}
          <ScenarioProfileDetails def={def} index={index} />
          {instabilityLevel > 0 && (
            <div className="scn-card-extra-block">
              <span className="scn-card-extra-label">Realm Instability {instabilityLevel}</span>
              <p className="scn-profile-text">
                {describeInstability(instabilityLevel)}. Eligible non-boss enemies have a deterministic approx {instabilityFusionChancePct(instabilityLevel)}% chance to fuse with another real creature in their wave; Realm Property effects and cross-realm spawns are not simulated.
              </p>
            </div>
          )}
          {unmodeled.length > 0 && (
            <div className="scn-card-extra-block">
              <span className="scn-card-extra-label">Unmodeled notes ({unmodeled.length})</span>
              <ul className="scn-card-unmodeled">
                {unmodeled.map((note, i) => <li key={i}>{note}</li>)}
              </ul>
            </div>
          )}
          {def.notes && <p className="scn-card-note">{def.notes}</p>}
          {tags.length > 0 && (
            <div className="scn-card-tags">
              {tags.map((t) => <span key={t} className="scn-tag">#{t}</span>)}
            </div>
          )}
        </div>
      )}
    </article>
  );
}

/* ---------------------------------------------------------------------------
 * ScenarioSummaryButton
 * ------------------------------------------------------------------------- */
export interface ScenarioSummaryButtonProps {
  options: SimOptions;
  onChange: (next: SimOptions) => void;
  /** `field` is the compact form-style trigger; `card` is a run-bar target card. */
  variant?: 'field' | 'card';
  className?: string;
  /** Field variant only: hides the detail line and badges compactly. */
  compact?: boolean;
  /** Card variant only: when false the card is static (no Change button). */
  showEdit?: boolean;
}

export function ScenarioSummaryButton({
  options, onChange, variant = 'field', className = '', compact = false, showEdit = true,
}: ScenarioSummaryButtonProps) {
  const { data, index } = useAppData();
  const [open, setOpen] = useState(false);
  const resolved = useMemo(() => resolveSimScenario(options, data, index), [options, data, index]);
  const summary = useMemo(() => describeScenario(resolved), [resolved]);
  const levelLine = scenarioLevelLine(resolved, options);
  const rdTag = scenarioRdTag(resolved, options);
  const notices = scenarioNoticeLines(resolved, options);
  const displayBadges = rdTag?.above ? [...summary.badges, SCENARIO_ABOVE_RD_LABEL] : summary.badges;
  const unmodeledCount = resolved.unmodeled?.length ?? 0;

  let trigger: ReactNode;
  if (variant === 'card') {
    const body = (
      <>
        <span className="scn-card-trigger-body">
          <span className="scn-trigger-eyebrow">Scenario target</span>
          <span className="scn-trigger-title">{summary.label}</span>
          <span className="scn-trigger-level">{levelLine}</span>
          <span className="scn-trigger-detail">{summary.detail}</span>
          <ScenarioBadges badges={displayBadges} />
          {notices.slice(0, 2).map((line, i) => (
            <span className="scn-trigger-warn" key={i}>
              <AlertTriangle size={12} aria-hidden="true" />
              <span>{line}</span>
            </span>
          ))}
          {unmodeledCount > 0 && (
            <span className="scn-trigger-unmodeled">
              {unmodeledCount} unmodeled note{unmodeledCount === 1 ? '' : 's'} — open to review
            </span>
          )}
        </span>
        {showEdit && <span className="scn-card-edit"><Pencil size={12} aria-hidden="true" /> Change</span>}
      </>
    );
    const cardClass = `scn-card-trigger${resolved.kind === 'fallback-dummy' ? ' is-warn' : ''} ${className}`;
    trigger = showEdit ? (
      <button
        type="button"
        className={cardClass}
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-label={`Scenario target: ${summary.label}. ${levelLine}. Change scenario`}
      >
        {body}
      </button>
    ) : (
      <div className={`${cardClass} is-static`}>{body}</div>
    );
  } else {
    trigger = (
      <button
        type="button"
        className={`scn-trigger-field${compact ? ' is-compact' : ''} ${className}`}
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-label={`Scenario: ${summary.label}. ${summary.detail}. Change scenario`}
      >
        <span className="scn-trigger-field-head">
          <span className="scn-trigger-eyebrow">Scenario</span>
          <span className="scn-trigger-change"><Pencil size={11} aria-hidden="true" /> Change</span>
        </span>
        <span className="scn-trigger-field-label">{summary.label}</span>
        {!compact && <span className="scn-trigger-field-detail">{summary.detail}</span>}
        <span className="scn-trigger-badges"><ScenarioBadges badges={displayBadges} /></span>
      </button>
    );
  }

  return (
    <>
      {trigger}
      <ScenarioPickerModal
        open={open}
        options={options}
        onApply={onChange}
        onClose={() => setOpen(false)}
      />
    </>
  );
}
