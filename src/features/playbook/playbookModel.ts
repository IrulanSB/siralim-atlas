import type { AppData, Build, DataIndexes, SharedBuildRecord } from '../../lib/types';
import { normalizePersonalityId } from '../../lib/personality';
import { canonicalItemNotesForPublish } from '../../lib/itemNotes';
import type { BuildGuide, GuideOrigin, GuidePhaseId, GuideStep } from '../../lib/guide';
import { sharedOriginOf } from '../../lib/sharedBuilds';
import type {
  PlaybookAssumptionDepth,
  PlaybookColorMode,
  PlaybookConfig,
  PlaybookMargins,
  PlaybookPageSize,
  PlaybookPreset,
  PlaybookProgress,
  PlaybookProgressValidity,
  PlaybookSectionId,
} from '../../lib/playbookStore';
import type { ResolvedScenario } from '../../lib/sim/types';
import type { SimOptions } from '../../lib/sim/types';

/* --------------------------------------------------------------------------
   Canonical build comparison & shared origin state
   -------------------------------------------------------------------------- */

interface CanonicalBuild {
  name: string;
  notes: string;
  specializationId: string | null;
  ascensionAllSpecs: boolean;
  party: unknown[];
  perkRanks: Record<string, number>;
  anointments: string[];
  relics: unknown[];
  cardTargets: Record<string, number>;
  guildTargets: Record<string, number>;
  itemNotes: Record<string, string>;
}

function sortedNumberRecord(input: Record<string, number> | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  for (const key of Object.keys(input ?? {}).sort()) {
    const value = input?.[key];
    if (typeof value === 'number' && Number.isFinite(value)) out[key] = value;
  }
  return out;
}

/** Stable content view of a build: ignores ids, timestamps, origin and slot/relic instance ids. */
export function canonicalBuildShape(build: Build): CanonicalBuild {
  return {
    name: (build.name ?? '').trim(),
    notes: (build.notes ?? '').replace(/\r\n?/g, '\n').trim(),
    specializationId: build.specializationId ?? null,
    ascensionAllSpecs: !!build.ascensionAllSpecs,
    party: (build.party ?? []).map((slot) => ({
      creatureId: slot.creatureId ?? null,
      fusionId: slot.fusionId ?? null,
      artifact: {
        typeId: slot.artifact?.typeId ?? null,
        tier: slot.artifact?.tier ?? 1,
        extraUpgrade: !!slot.artifact?.extraUpgrade,
        statSlots: [...(slot.artifact?.statSlots ?? [null, null, null])],
        trickSlots: [...(slot.artifact?.trickSlots ?? [null, null])],
        spellSlotId: slot.artifact?.spellSlotId ?? null,
      },
      artifactTraitId: slot.artifactTraitId ?? null,
      ...(normalizePersonalityId(slot.personality) ? { personality: normalizePersonalityId(slot.personality) } : {}),
      ...(typeof slot.gemSlotBonus === 'number' && Number.isFinite(slot.gemSlotBonus) && slot.gemSlotBonus > 0
        ? { gemSlotBonus: slot.gemSlotBonus }
        : {}),
      nether: {
        enabled: !!slot.nether?.enabled,
        rarity: slot.nether?.rarity ?? 0,
        traitIds: [...(slot.nether?.traitIds ?? [null, null, null])],
        spellIds: [...(slot.nether?.spellIds ?? [null, null, null])],
        extraGemSlots: slot.nether?.extraGemSlots ?? 0,
        note: slot.nether?.note ?? '',
      },
      gems: (slot.gems ?? []).map((gem) => ({
        spellId: gem.spellId ?? null,
        tier: gem.tier ?? 1,
        propertyIds: [...(gem.propertyIds ?? [])],
      })),
      notes: slot.notes ?? '',
    })),
    perkRanks: sortedNumberRecord(build.perkRanks),
    anointments: [...(build.anointments ?? [])],
    relics: (build.relics ?? []).map((rp) => ({
      relicId: rp.relicId ?? null,
      bearer: rp.bearer ?? null,
      rank: rp.rank ?? 1,
    })),
    cardTargets: sortedNumberRecord(build.cardTargets),
    guildTargets: sortedNumberRecord(build.guildTargets),
    itemNotes: canonicalItemNotesForPublish(build),
  };
}

export function canonicalBuildContent(build: Build): string {
  return JSON.stringify(canonicalBuildShape(build));
}

export interface SharedOriginState {
  record: SharedBuildRecord | null;
  isShared: boolean;
  /** True when the saved copy's canonical content differs from the approved shared record. */
  isEdited: boolean;
  /** True only when the copy is identical to a shared record with an approval timestamp. */
  approved: boolean;
  /** Human badge label: "Approved build" only when unedited. */
  badgeLabel: string | null;
}

export function resolveSharedOrigin(
  build: Build,
  data: AppData,
  origin: GuideOrigin,
): SharedOriginState {
  const record = sharedOriginOf(data, build);
  if (!record) {
    return { record: null, isShared: false, isEdited: false, approved: false, badgeLabel: null };
  }
  const isEdited = canonicalBuildContent(build) !== canonicalBuildContent(record.build);
  const approved = !isEdited && !!record.approvedAt;
  let badgeLabel: string;
  if (isEdited) badgeLabel = 'Based on approved shared build — locally edited';
  else if (approved) badgeLabel = 'Approved build';
  else badgeLabel = origin.stageLabel ? `Shared build · ${origin.stageLabel}` : 'Shared build';
  return { record, isShared: true, isEdited, approved, badgeLabel };
}

export function formatSharedAttribution(origin: GuideOrigin): string {
  const credit = origin.credit?.trim() || origin.author?.trim() || 'Unknown submitter';
  const reviewer = origin.reviewer?.trim();
  const date = origin.approvedAt || origin.reviewedAt;
  const reviewed = reviewer
    ? `Reviewed & approved by ${reviewer}${date ? ` (${formatIsoDate(date)})` : ''}`
    : `Reviewed & approved${date ? ` (${formatIsoDate(date)})` : ''}`;
  return `Shared build "${origin.name || 'Untitled build'}" by ${credit} · ${reviewed}`;
}

function formatIsoDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

export interface PilotNoteRow {
  key: string;
  label: string;
  text: string;
}

/** Canonical shared-build origin summary / author commentary notes. */
export function sharedPilotNotes(origin: GuideOrigin): PilotNoteRow[] {
  if (origin.kind !== 'shared') return [];
  const normalize = (r: { key: string; label: string; text: string }): PilotNoteRow => ({
    ...r, text: r.text.replace(/\r\n?/g, '\n').trim(),
  });
  const warnings = Array.isArray(origin.contentWarnings)
    ? origin.contentWarnings.map((w) => (typeof w === 'string' ? w.trim() : '')).filter(Boolean)
    : [];
  const rows: { key: string; label: string; text: string }[] = [
    { key: 'description', label: 'Summary', text: origin.description ?? '' },
    { key: 'setup', label: 'Strategy & game plan', text: origin.setup ?? '' },
    { key: 'turnOrder', label: 'Opening, priority & turn order', text: origin.turnOrder ?? '' },
    { key: 'macros', label: 'Macros & combo lines', text: origin.macros ?? '' },
    { key: 'statPriorities', label: 'Stat, perk & gear priorities', text: origin.statPriorities ?? '' },
    { key: 'matchups', label: 'Bosses, gates & farming', text: origin.matchups ?? '' },
    { key: 'whenToUse', label: 'When to use', text: origin.whenToUse ?? '' },
    { key: 'mandatory', label: 'Mandatory pieces', text: origin.mandatory ?? '' },
    { key: 'weakness', label: 'Weaknesses & counters', text: origin.weakness ?? '' },
    { key: 'gate', label: 'Acquisition / gate notes', text: origin.gate ?? '' },
    { key: 'anointNotes', label: 'Anointment commentary', text: origin.anointNotes ?? '' },
    { key: 'relicNotes', label: 'Relic commentary', text: origin.relicNotes ?? '' },
    { key: 'changelog', label: 'Revision notes', text: origin.changelog ?? '' },
    { key: 'contentWarnings', label: 'Content notes', text: warnings.join('\n') },
    { key: 'reviewerNote', label: 'Reviewer note', text: origin.reviewerNote ?? '' },
    { key: 'provenanceNote', label: 'Provenance', text: origin.provenanceNote ?? '' },
  ];
  return rows.map(normalize).filter((r) => r.text.length > 0);
}

/** Pick the 2–3 key notes shown prominently on the cover (summary + strategy + opening/macros or next best). */
export function keyPilotNotes(notes: PilotNoteRow[], max = 3): PilotNoteRow[] {
  const priority = [
    'description', 'setup', 'turnOrder', 'macros', 'weakness', 'gate', 'whenToUse', 'mandatory',
    'anointNotes', 'relicNotes', 'statPriorities', 'matchups', 'changelog',
    'contentWarnings', 'reviewerNote', 'provenanceNote',
  ];
  const rank = new Map(priority.map((key, i) => [key, i]));
  return [...notes]
    .sort((a, b) => (rank.get(a.key) ?? 99) - (rank.get(b.key) ?? 99))
    .slice(0, max);
}

/** Split local build notes from the optimizer record appended when saving an optimized copy. */
export interface BuildNotesSplit {
  localText: string;
  optimizerText: string;
  localLines: string[];
  localParagraphs: string[];
  optimizerLines: string[];
}

export function splitBuildNotes(notes: string | null | undefined): BuildNotesSplit {
  const normalized = (notes ?? '').replace(/\r\n?/g, '\n').trim();
  if (!normalized) return { localText: '', optimizerText: '', localLines: [], localParagraphs: [], optimizerLines: [] };
  const lines = normalized.split('\n');
  let marker = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (/^Optimized build from\b/i.test(lines[i].trim()) || /^Optimization record\b/i.test(lines[i].trim())) {
      marker = i;
      break;
    }
  }
  if (marker < 0) {
    const local = normalized;
    return { localText: local, optimizerText: '', localLines: [local], localParagraphs: [local], optimizerLines: [] };
  }
  const localRaw = lines.slice(0, marker).join('\n').trim();
  const optimizerRaw = lines.slice(marker).join('\n').trim();
  const paragraphs = localRaw ? localRaw.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean) : [];
  return {
    localText: localRaw,
    optimizerText: optimizerRaw,
    localLines: paragraphs,
    localParagraphs: paragraphs,
    optimizerLines: optimizerRaw ? optimizerRaw.split('\n').map((l) => l.trim()).filter(Boolean) : [],
  };
}

/* --------------------------------------------------------------------------
   Stable semantic check-off keys & reconciliation
   -------------------------------------------------------------------------- */

export function slugKeyPart(text: string, max = 64): string {
  const slug = text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max)
    .replace(/-+$/g, '');
  return slug || 'item';
}

export function semanticStepKey(phaseId: string, step: Pick<GuideStep, 'kind' | 'title'>, occurrence = 1): string {
  const base = `step:${phaseId}:${step.kind}:${slugKeyPart(step.title)}`;
  return occurrence > 1 ? `${base}~${occurrence}` : base;
}

export function semanticShopKey(category: string, itemId: string): string {
  return `${category}|${itemId}`;
}

export interface GuideStepRef {
  key: string;
  legacyKey: string;
  phaseId: GuidePhaseId;
  phaseIndex: number;
  stepIndex: number;
  /** 1-based global step number across all phases. */
  number: number;
  step: GuideStep;
}

export interface GuideKeyIndex {
  steps: GuideStepRef[];
  stepKeysByPhase: Map<GuidePhaseId, string[]>;
  shopKeys: string[];
  shopKeyByCategory: Map<string, string[]>;
  legacyStepMap: Record<string, string>;
  validStepKeys: Set<string>;
  validShopKeys: Set<string>;
  stepByKey: Map<string, GuideStepRef>;
}

export function buildGuideKeyIndex(guide: BuildGuide): GuideKeyIndex {
  const steps: GuideStepRef[] = [];
  const stepKeysByPhase = new Map<GuidePhaseId, string[]>();
  const legacyStepMap: Record<string, string> = {};
  const stepByKey = new Map<string, GuideStepRef>();
  const occurrences = new Map<string, number>();
  let number = 0;
  guide.phases.forEach((phase, phaseIndex) => {
    const keys: string[] = [];
    phase.steps.forEach((step, stepIndex) => {
      number += 1;
      const base = `step:${phase.meta.id}:${step.kind}:${slugKeyPart(step.title)}`;
      const seen = (occurrences.get(base) ?? 0) + 1;
      occurrences.set(base, seen);
      const key = seen > 1 ? `${base}~${seen}` : base;
      const legacyKey = `${phase.meta.id}:${step.id}`;
      const ref: GuideStepRef = { key, legacyKey, phaseId: phase.meta.id, phaseIndex, stepIndex, number, step };
      steps.push(ref);
      keys.push(key);
      stepByKey.set(key, ref);
      if (!legacyStepMap[legacyKey]) legacyStepMap[legacyKey] = key;
    });
    stepKeysByPhase.set(phase.meta.id, keys);
  });

  const shopKeys: string[] = [];
  const shopKeyByCategory = new Map<string, string[]>();
  const shopOccurrences = new Map<string, number>();
  const validShopKeys = new Set<string>();
  for (const group of guide.shopping) {
    const keys: string[] = [];
    for (const item of group.items) {
      const base = semanticShopKey(group.category, item.id);
      const seen = (shopOccurrences.get(base) ?? 0) + 1;
      shopOccurrences.set(base, seen);
      const key = seen > 1 ? `${base}~${seen}` : base;
      keys.push(key);
      shopKeys.push(key);
      validShopKeys.add(key);
    }
    shopKeyByCategory.set(group.category, keys);
  }

  return {
    steps,
    stepKeysByPhase,
    shopKeys,
    shopKeyByCategory,
    legacyStepMap,
    validStepKeys: new Set(steps.map((s) => s.key)),
    validShopKeys,
    stepByKey,
  };
}

export function progressValidity(index: GuideKeyIndex): PlaybookProgressValidity {
  return {
    steps: index.validStepKeys,
    shop: index.validShopKeys,
    legacyStepMap: index.legacyStepMap,
  };
}

export function progressDomId(kind: 'step' | 'shop', key: string): string {
  // Deterministic compact id safe for getElementById/scrollIntoView.
  let hash = 2166136261;
  for (let i = 0; i < key.length; i += 1) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `pb-${kind}-${(hash >>> 0).toString(36)}`;
}

export interface PhaseProgress {
  phaseId: GuidePhaseId;
  title: string;
  band: string;
  total: number;
  done: number;
  pct: number;
  keys: string[];
}

export interface ProgressSummary {
  phases: PhaseProgress[];
  doneSteps: number;
  totalSteps: number;
  doneShop: number;
  totalShop: number;
  doneTotal: number;
  totalTotal: number;
  pct: number;
}

export function summarizeProgress(guide: BuildGuide, index: GuideKeyIndex, progress: PlaybookProgress): ProgressSummary {
  const checkedSteps = new Set<string>();
  for (const raw of progress.steps) {
    const key = index.validStepKeys.has(raw) ? raw : index.legacyStepMap[raw];
    if (key && index.validStepKeys.has(key)) checkedSteps.add(key);
  }
  const checkedShop = new Set<string>();
  for (const raw of progress.shop) {
    if (index.validShopKeys.has(raw)) checkedShop.add(raw);
  }
  const phases: PhaseProgress[] = guide.phases.map((phase) => {
    const keys = index.stepKeysByPhase.get(phase.meta.id) ?? [];
    const done = keys.reduce((count, key) => count + (checkedSteps.has(key) ? 1 : 0), 0);
    return {
      phaseId: phase.meta.id,
      title: phase.meta.title,
      band: phase.meta.band,
      total: keys.length,
      done,
      pct: keys.length > 0 ? Math.round((done / keys.length) * 100) : 0,
      keys,
    };
  });
  const totalSteps = index.steps.length;
  const doneSteps = phases.reduce((sum, p) => sum + p.done, 0);
  const totalShop = index.shopKeys.length;
  const doneShop = index.shopKeys.reduce((count, key) => count + (checkedShop.has(key) ? 1 : 0), 0);
  const totalTotal = totalSteps + totalShop;
  const doneTotal = doneSteps + doneShop;
  return {
    phases,
    doneSteps,
    totalSteps,
    doneShop,
    totalShop,
    doneTotal,
    totalTotal,
    pct: totalTotal > 0 ? Math.round((doneTotal / totalTotal) * 100) : 0,
  };
}

export interface NextUnchecked {
  kind: 'step' | 'shop';
  key: string;
  domId: string;
  label: string;
  phaseTitle?: string;
}

export function findNextUnchecked(index: GuideKeyIndex, guide: BuildGuide, progress: PlaybookProgress): NextUnchecked | null {
  const checkedSteps = new Set(progress.steps);
  for (const ref of index.steps) {
    if (checkedSteps.has(ref.key)) continue;
    const phase = guide.phases[ref.phaseIndex];
    return {
      kind: 'step',
      key: ref.key,
      domId: progressDomId('step', ref.key),
      label: `Step ${ref.number}: ${ref.step.title}`,
      phaseTitle: phase?.meta.title,
    };
  }
  const checkedShop = new Set(progress.shop);
  for (const group of guide.shopping) {
    const keys = index.shopKeyByCategory.get(group.category) ?? [];
    for (let i = 0; i < group.items.length; i += 1) {
      const key = keys[i];
      if (!key || checkedShop.has(key)) continue;
      return {
        kind: 'shop',
        key,
        domId: progressDomId('shop', key),
        label: `Buy ${group.items[i].name} (${group.items[i].qty})`,
      };
    }
  }
  return null;
}

/* --------------------------------------------------------------------------
   Snapshot metadata
   -------------------------------------------------------------------------- */

export type SnapshotSource = 'print' | 'share' | 'markdown' | 'html' | 'json';

export interface SimSnapshotSettings {
  scenarioId: string;
  scenarioName: string;
  scenarioKind: string;
  scenarioDetail: string;
  objective: string;
  allyLevel: number;
  enemyLevel: number;
  realmDepth: number;
  horizon: number;
  gearMode: string;
  baselines: string[];
  waveCount: number;
  enemyCount: number;
}

export interface PlaybookSnapshotMeta {
  capturedAt: string;
  buildId: string;
  buildName: string;
  buildUpdatedAt: string;
  dataSnapshot: string;
  steamBuildId: string;
  ruleset: string;
  preset: PlaybookPreset;
  sections: PlaybookSectionId[];
  configKey: string;
  assumptions: PlaybookAssumptionDepth;
  pageSize: PlaybookPageSize;
  margins: PlaybookMargins;
  colorMode: PlaybookColorMode;
  source: SnapshotSource;
  sim: SimSnapshotSettings | null;
}

export function configFingerprint(config: PlaybookConfig): string {
  return JSON.stringify({
    preset: config.preset,
    sections: config.sections,
    pageSize: config.pageSize,
    margins: config.margins,
    colorMode: config.colorMode,
    assumptions: config.assumptions,
    detail: config.detail,
  });
}

export function baselineList(options: SimOptions): string[] {
  const list: string[] = [];
  if (options.baseline?.guildBonuses) list.push('Guild bonuses');
  if (options.baseline?.mastery) list.push('Max Mastery');
  if (options.baseline?.knowledge) list.push('Knowledge rank C');
  if (options.baseline?.personality) list.push('Optimal Personality');
  return list.length > 0 ? list : ['Neutral baselines'];
}

export function createSimSnapshotSettings(
  options: SimOptions,
  resolved: ResolvedScenario | null | undefined,
  summary?: { label: string; detail: string },
): SimSnapshotSettings {
  const waves = Array.isArray(resolved?.waves) ? resolved!.waves : [];
  const waveCount = waves.length;
  const enemyCount = waves.reduce((sum, wave) => sum + (Array.isArray(wave) ? wave.length : 0), 0);
  return {
    scenarioId: resolved?.id ?? options.scenarioId ?? options.scenario,
    scenarioName: resolved?.name ?? summary?.label ?? options.scenario,
    scenarioKind: resolved?.kind ?? options.scenario,
    scenarioDetail: summary?.detail ?? resolved?.description ?? '',
    objective: resolved?.objective ?? 'dummy',
    allyLevel: resolved?.allyLevel ?? options.level,
    enemyLevel: resolved?.enemyLevel ?? options.enemyLevel ?? options.level,
    realmDepth: resolved?.realmDepth ?? options.realmDepth ?? 1,
    horizon: options.horizon,
    gearMode: options.gearMode,
    baselines: baselineList(options),
    waveCount,
    enemyCount,
  };
}

export function createPlaybookSnapshotMeta(args: {
  build: Build;
  config: PlaybookConfig;
  data: AppData;
  simOptions?: SimOptions | null;
  resolvedSim?: ResolvedScenario | null;
  simSummary?: { label: string; detail: string } | null;
  source: SnapshotSource;
  now?: Date;
}): PlaybookSnapshotMeta {
  const { build, config, data, simOptions, resolvedSim, simSummary, source } = args;
  const now = args.now ?? new Date();
  return {
    capturedAt: now.toISOString(),
    buildId: build.id,
    buildName: build.name || 'Untitled build',
    buildUpdatedAt: build.updatedAt,
    dataSnapshot: data.meta.snapshot,
    steamBuildId: data.meta.steamBuildId || '',
    ruleset: data.meta.ruleset || '2.0',
    preset: config.preset,
    sections: [...config.sections],
    configKey: configFingerprint(config),
    assumptions: config.assumptions,
    pageSize: config.pageSize,
    margins: config.margins,
    colorMode: config.colorMode,
    source,
    sim: simOptions ? createSimSnapshotSettings(simOptions, resolvedSim, simSummary ?? undefined) : null,
  };
}

export function isSnapshotStale(meta: PlaybookSnapshotMeta | null | undefined, build: Build, config: PlaybookConfig): boolean {
  if (!meta) return false;
  return meta.buildId !== build.id
    || meta.buildUpdatedAt !== build.updatedAt
    || meta.configKey !== configFingerprint(config);
}

export function formatClockTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function formatUpdatedClock(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function buildDisplayFilename(build: Pick<Build, 'name'>): string {
  return (build.name || 'siralim-build')
    .replace(/[^a-z0-9]+/gi, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase() || 'siralim-build';
}

export function snapshotStaleLabel(meta: PlaybookSnapshotMeta): string {
  return `Snapshot captured ${formatClockTime(meta.capturedAt)} · Refresh from build`;
}

/** Compact toolbar chip label for the frozen snapshot (details live in the popover). */
export function snapshotChipLabel(meta: PlaybookSnapshotMeta | null | undefined, stale: boolean): string {
  if (!meta) return 'Snapshot';
  return `Snapshot ${formatClockTime(meta.capturedAt)}${stale ? ' · stale' : ''}`;
}

export function snapshotSourceName(source: SnapshotSource): string {
  switch (source) {
    case 'print': return 'print';
    case 'share': return 'share';
    case 'markdown': return 'Markdown';
    case 'html': return 'HTML';
    case 'json': return 'JSON';
    default: return source;
  }
}

export interface PlaybookContentDefaults {
  hasBuildNotes: boolean;
  hasPilotNotes: boolean;
  isOverride: boolean;
}

/**
 * Content-aware defaults layered on top of the stored config without mutating it:
 * - Author commentary is off when the build has no commentary to show.
 * - Build notes are on by default when the build has notes (unless a build override is active).
 */
export function applyPlaybookContentDefaults(config: PlaybookConfig, opts: PlaybookContentDefaults): PlaybookConfig {
  let sections = config.sections.filter((sid) => sid !== 'commentary' || opts.hasPilotNotes);
  if (!opts.isOverride && opts.hasBuildNotes && !sections.includes('notes')) {
    const next = [...sections];
    const before = next.findIndex((sid) => sid === 'pilot' || sid === 'numbers');
    if (before >= 0) next.splice(before, 0, 'notes');
    else next.push('notes');
    sections = next;
  }
  const same = sections.length === config.sections.length
    && sections.every((sid, index) => sid === config.sections[index]);
  return same ? config : { ...config, sections, detail: { ...config.detail } };
}

/** Compact one-line provenance label used on cover/colophon. */
export function buildProvenanceLine(args: {
  build: Build;
  data: AppData;
  index: DataIndexes;
  origin: GuideOrigin;
  shared: SharedOriginState;
}): string {
  const { origin, shared } = args;
  if (shared.isShared) {
    return `${formatSharedAttribution(origin)}${shared.isEdited ? ' · locally edited copy' : ''}`;
  }
  return `Saved build, using gameplay data from the installed 2.0 game files and the Siralim Wiki (snapshot ${args.data.meta.snapshot}).`;
}
