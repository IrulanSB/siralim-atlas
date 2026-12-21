import {
  Fragment, useEffect, useId, useMemo, useRef, useState,
  type KeyboardEvent as ReactKeyboardEvent, type ReactNode,
} from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowLeft, ArrowLeftRight, BarChart3, Check, CheckCircle2, ChevronDown, Copy, Download,
  ExternalLink, FileText, FlaskConical, Info, Link2, Plus, Printer, RotateCcw, Scale, Search, Share2, ShieldCheck,
  Sparkles, Trash2, Trophy, Undo2, Upload, X,
} from 'lucide-react';
import { useAppData } from '../../lib/data';
import { useBuild, useBuilds } from '../../lib/store';
import {
  defaultSharedAnchors,
  formatCompareKey,
  initialCompareSelection,
  loadComparePicks,
  myBuildEntry,
  normalizeCompareKeys,
  parseCompareKey,
  recordCoverageCacheKey,
  resolveCompareEntries,
  resolveCompareEntriesDetailed,
  savedBuildCoverageCacheKey,
  savedBuildKeysForCompare,
  saveComparePicks,
  sharedEntry,
  suggestRelevantLibrary,
  type CompareEntry,
  type ComparePickDiagnostic,
  type LibrarySuggestion,
} from '../../lib/compare';
import {
  buildCompareSearch,
  buildCompareShareLink,
  parseCompareShareLocation,
} from '../../lib/compareShare';
import {
  buildCompareCsv,
  buildCompareMarkdown,
  buildMetricRows,
  buildSourceComparison,
  columnLeadLabel,
  coverageCaution,
  coverageInfoFromSummary,
  coverageSummaryText,
  diffBuilds,
  diffChangedLines,
  groupMetricRows,
  leadSummaryText,
  missingPlanItems,
  sourceKindLabel,
  summarizeLeads,
  teamRowsForBuild,
  type CompareColumn,
  type CompareReportInput,
  type CoverageInfo,
  type LoadoutDiff,
  type MetricRow,
} from '../../lib/compareReport';
import { sharedBuildById, sharedBuildsOf, sharedOriginOf, sharedSpecLabel } from '../../lib/sharedBuilds';
import { deriveParty } from '../../lib/sim/derive';
import { describeScenario, resolveSimScenario } from '../../lib/sim/scenarios';
import { evaluateBuild, formatDamage } from '../../lib/sim/evaluate';
import { DEFAULT_SIM_OPTIONS, type SimOptions, type SimResult } from '../../lib/sim/types';
import { normalizeSimOptions, loadSimOptions, saveSimOptions } from '../../lib/sim/settings';
import type { AppData, Build, DataIndexes, PartySlot, RelicPlan, SharedBuildRecord } from '../../lib/types';
import { BuildWorkspaceNav } from '../build/BuildWorkspaceNav';
import { SimSettingsPanel } from '../sim/SimSettingsPanel';
import { EmptyState, Modal } from '../../components/ui';
import { copyTextToClipboard } from '../../lib/submissions';
import '../sim/sim.css';
import './compare.css';

const MAX_COMPARE = 3;
const COVERAGE_SHORTLIST = 32;
const LIB_PAGE_SIZE = 40;
const SOURCE_ROW_LIMIT = 10;
const MAX_SUGGESTION_REASONS = 6;

type EvalState = { result: SimResult | null; error: string | null; empty: boolean };
type PickTab = 'suggested' | 'library' | 'mine';
type PickerState = { mode: 'add' } | { mode: 'swap'; index: number };

interface NoticeState {
  text: string;
  undo?: { keys: string[]; pathname: string };
  link?: { to: string; label: string };
}

interface InitialCompareState {
  picks: string[];
  diagnostics: ComparePickDiagnostic[];
  embeddedBuilds: Build[];
  linkSnapshot: SimOptions | null;
  useLinkSettings: boolean;
  settingsInvalid: boolean;
}

// ---------------------------------------------------------------------------
// Coverage cache + shortlist computation
// ---------------------------------------------------------------------------

const coverageCaches = new WeakMap<object, Map<string, CoverageInfo | null>>();

function coverageCacheFor(index: DataIndexes): Map<string, CoverageInfo | null> {
  let cache = coverageCaches.get(index);
  if (!cache) {
    cache = new Map<string, CoverageInfo | null>();
    coverageCaches.set(index, cache);
  }
  if (cache.size > 6000) cache.clear();
  return cache;
}

function coverageSignature(options: SimOptions): string {
  return JSON.stringify([
    options.level,
    options.horizon,
    options.scenario,
    options.scenarioId,
    options.gearMode,
    options.baseline,
    options.dummy,
    options.realmDepth,
    options.enemyLevel,
    options.encounter,
  ]);
}

function cachedCoverageInfo(
  cacheKey: string,
  build: Build,
  data: AppData,
  index: DataIndexes,
  options: SimOptions,
  cache: Map<string, CoverageInfo | null>,
): CoverageInfo | null {
  if (cache.has(cacheKey)) return cache.get(cacheKey) ?? null;
  let info: CoverageInfo | null = null;
  try {
    info = coverageInfoFromSummary(deriveParty(build, data, index, options).coverage);
  } catch {
    info = null;
  }
  cache.set(cacheKey, info);
  return info;
}

function coverageInfoForBuild(
  build: Build,
  data: AppData,
  index: DataIndexes,
  options: SimOptions,
): CoverageInfo | null {
  const sig = coverageSignature(options);
  const cache = coverageCacheFor(index);
  return cachedCoverageInfo(savedBuildCoverageCacheKey(sig, build), build, data, index, options, cache);
}

function coverageInfoForRecord(
  record: SharedBuildRecord,
  data: AppData,
  index: DataIndexes,
  options: SimOptions,
): CoverageInfo | null {
  const sig = coverageSignature(options);
  const cache = coverageCacheFor(index);
  return cachedCoverageInfo(recordCoverageCacheKey(sig, record), record.build, data, index, options, cache);
}

/**
 * Build a bounded modeled-coverage map for the anchor + its top base-similarity
 * candidates (plus any currently selected entries). Ranked coverage is memoized
 * per data index/options/build content fingerprint (saved-build keys include
 * updatedAt + content hash so edits invalidate stale coverage).
 */
function computeCoverageMap(
  anchorBuild: Build | null,
  extraEntries: CompareEntry[],
  data: AppData,
  index: DataIndexes,
  options: SimOptions,
): Record<string, number> {
  const map: Record<string, number> = {};
  if (!anchorBuild) return map;

  const anchorInfo = coverageInfoForBuild(anchorBuild, data, index, options);
  if (anchorInfo) {
    map[anchorBuild.id] = anchorInfo.pct;
    const originId = sharedOriginOf(data, anchorBuild)?.id ?? anchorBuild.originSharedId;
    if (originId) map[originId] = anchorInfo.pct;
  }

  const base = suggestRelevantLibrary(anchorBuild, data, index, COVERAGE_SHORTLIST, { preferCoverage: false });
  for (const suggestion of base) {
    const info = coverageInfoForRecord(suggestion.record, data, index, options);
    if (info) map[suggestion.record.id] = info.pct;
  }
  for (const entry of extraEntries) {
    if (entry.record) {
      const info = coverageInfoForRecord(entry.record, data, index, options);
      if (info) map[entry.record.id] = info.pct;
    } else {
      const info = coverageInfoForBuild(entry.build, data, index, options);
      if (info) {
        map[entry.build.id] = info.pct;
        const originId = sharedOriginOf(data, entry.build)?.id ?? entry.build.originSharedId;
        if (originId) map[originId] = info.pct;
      }
    }
  }
  return map;
}

// ---------------------------------------------------------------------------
// Persistence / initial picks
// ---------------------------------------------------------------------------

function mergeBuilds(local: Build[], embedded: Build[]): Build[] {
  if (!embedded || embedded.length === 0) return local;
  const ids = new Set(local.map((b) => b.id));
  const extra = embedded.filter((b) => b && !ids.has(b.id));
  return extra.length > 0 ? [...local, ...extra] : local;
}

function embeddedDiagnostics(parsed: ReturnType<typeof parseCompareShareLocation>): ComparePickDiagnostic[] {
  if (parsed.embeddedFailed <= 0) return [];
  return [{
    key: 'sc',
    reason: 'invalid',
    message: `${parsed.embeddedFailed} embedded saved-build share code${parsed.embeddedFailed === 1 ? '' : 's'} in this link could not be read.`,
  }];
}

/**
 * Auto-fill handled entirely by initialCompareSelection:
 * - empty shared collection: explicit anchor first, then latest updated saved builds;
 * - shared collection present: explicit anchor -> latest saved -> default shared anchor,
 *   then relevant shared suggestions only.
 */
function autoFillPicks(args: Pick<{ id?: string; anchorBuild: Build | null; builds: Build[]; data: AppData; index: DataIndexes; options: SimOptions }, 'id' | 'anchorBuild' | 'builds' | 'data' | 'index' | 'options'>): string[] {
  const { id, anchorBuild, builds, data, index, options } = args;
  if (id && !anchorBuild) return [];
  const bootstrapAnchor = id
    ? anchorBuild
    : initialCompareSelection({ myBuilds: builds, data, index, limit: 1 }).entries[0]?.build ?? null;
  const coverageByRecord = computeCoverageMap(bootstrapAnchor, [], data, index, options);
  const selection = initialCompareSelection({
    anchor: id ? anchorBuild : undefined,
    myBuilds: builds,
    data,
    index,
    limit: MAX_COMPARE,
    coverageByRecord,
    preferCoverage: true,
  });
  return selection.entries.map((entry) => entry.key);
}

function resolveInitialCompare(args: {
  id?: string;
  anchorBuild: Build | null;
  builds: Build[];
  data: AppData;
  index: DataIndexes;
  scope: string;
  search: string;
  options: SimOptions;
}): InitialCompareState {
  const { id, anchorBuild, builds, data, index, scope, search } = args;
  const parsed = parseCompareShareLocation(search, data, index);
  const embeddedBuilds = parsed.embeddedBuilds;
  const allBuilds = mergeBuilds(builds, embeddedBuilds);
  const linkSnapshot = parsed.settings;
  const useLinkSettings = !!linkSnapshot;
  const diagBase = embeddedDiagnostics(parsed);
  const settingsInvalid = parsed.settingsInvalid;

  if (parsed.hasPicksParam) {
    const raw = parsed.picks;
    if (id && anchorBuild) {
      const anchorKey = formatCompareKey('mine', anchorBuild.id);
      const rest = normalizeCompareKeys(raw).filter((k) => k !== anchorKey);
      const combined = resolveCompareEntriesDetailed([anchorKey, ...rest], allBuilds, data, MAX_COMPARE);
      const diagnostics = combined.diagnostics.filter((d) => d.key !== anchorKey);
      return { picks: combined.entries.map((e) => e.key), diagnostics: [...diagBase, ...diagnostics], embeddedBuilds, linkSnapshot, useLinkSettings, settingsInvalid };
    }
    const res = resolveCompareEntriesDetailed(raw, allBuilds, data, MAX_COMPARE);
    return { picks: res.entries.map((e) => e.key), diagnostics: [...diagBase, ...res.diagnostics], embeddedBuilds, linkSnapshot, useLinkSettings, settingsInvalid };
  }

  if (id && !anchorBuild) {
    return { picks: [], diagnostics: diagBase, embeddedBuilds, linkSnapshot, useLinkSettings, settingsInvalid };
  }

  // No explicit `b=` in the URL: try session picks for this scope, then auto-fill.
  const sessionRaw = normalizeCompareKeys(loadComparePicks(scope));
  if (sessionRaw.length > 0) {
    if (id && anchorBuild) {
      const anchorKey = formatCompareKey('mine', anchorBuild.id);
      const rest = sessionRaw.filter((k) => k !== anchorKey);
      const rawResolved = resolveCompareEntriesDetailed(rest, allBuilds, data, MAX_COMPARE);
      if (rawResolved.entries.length > 0) {
        const combined = resolveCompareEntriesDetailed([anchorKey, ...rest], allBuilds, data, MAX_COMPARE);
        return { picks: combined.entries.map((e) => e.key), diagnostics: [...diagBase], embeddedBuilds, linkSnapshot, useLinkSettings, settingsInvalid };
      }
    } else {
      const res = resolveCompareEntriesDetailed(sessionRaw, allBuilds, data, MAX_COMPARE);
      if (res.entries.length > 0) {
        return { picks: res.entries.map((e) => e.key), diagnostics: [...diagBase], embeddedBuilds, linkSnapshot, useLinkSettings, settingsInvalid };
      }
    }
  }

  const autoOptions = linkSnapshot ?? args.options;
  const autoKeys = autoFillPicks({ id, anchorBuild, builds: allBuilds, data, index, options: autoOptions });
  return { picks: normalizeCompareKeys(autoKeys), diagnostics: [...diagBase], embeddedBuilds, linkSnapshot, useLinkSettings, settingsInvalid };
}

// ---------------------------------------------------------------------------
// Presentation helpers
// ---------------------------------------------------------------------------

function hasCreatures(build: Build): boolean {
  return (build.party ?? []).some((slot) => !!slot.creatureId);
}

function creatureCount(build: Build): number {
  return (build.party ?? []).filter((slot) => !!slot.creatureId).length;
}

function specNameForBuild(build: Build, index: DataIndexes): string {
  if (!build.specializationId) return 'Any specialization';
  return index.specById.get(build.specializationId)?.name ?? build.specializationId;
}

function sharedAuthorName(rec: SharedBuildRecord): string {
  return rec.author?.trim() || rec.credit?.trim() || 'Unknown submitter';
}

function sharedReviewerName(rec: SharedBuildRecord): string {
  return rec.reviewer?.trim() || 'reviewer';
}

function sharedMeta(rec: SharedBuildRecord): string {
  const bits: string[] = [sharedSpecLabel(rec), `Submitted by ${sharedAuthorName(rec)}`];
  if (rec.stageLabel?.trim()) bits.push(rec.stageLabel.trim());
  if (rec.rd != null && Number.isFinite(rec.rd)) bits.push(`Tested RD ${rec.rd}`);
  return bits.join(' · ');
}

function savedMetaForBuild(build: Build, index: DataIndexes, data: AppData): string {
  const bits: string[] = [specNameForBuild(build, index), `${creatureCount(build)}/6 creatures`];
  if (sharedOriginOf(data, build)) bits.push('Based on a shared build');
  return bits.join(' · ');
}

function savedMeta(entry: CompareEntry, index: DataIndexes, data: AppData): string {
  return savedMetaForBuild(entry.build, index, data);
}

function safeExternalUrl(url: string | null | undefined): string | null {
  const clean = typeof url === 'string' ? url.trim() : '';
  return /^https?:\/\//i.test(clean) ? clean : null;
}

function SharedLinks({ record, className = 'compare-shared-links' }: { record: SharedBuildRecord; className?: string }) {
  const sourceUrl = safeExternalUrl(record.sourceUrl);
  const plannerUrl = safeExternalUrl(record.plannerUrl);
  if (!sourceUrl && !plannerUrl) return null;
  return (
    <span className={className}>
      {sourceUrl && (
        <a href={sourceUrl} target="_blank" rel="noreferrer noopener">Source <ExternalLink size={10} aria-hidden="true" /></a>
      )}
      {plannerUrl && (
        <a href={plannerUrl} target="_blank" rel="noreferrer noopener">Planner link <ExternalLink size={10} aria-hidden="true" /></a>
      )}
    </span>
  );
}

function sharedSearchText(rec: SharedBuildRecord, index: DataIndexes): string {
  const creatureNames: string[] = [];
  for (const slot of rec.build?.party ?? []) {
    if (slot?.creatureId) creatureNames.push(index.creatureById.get(slot.creatureId)?.name ?? slot.creatureId);
    if (slot?.fusionId) creatureNames.push(index.creatureById.get(slot.fusionId)?.name ?? slot.fusionId);
  }
  return [
    rec.name,
    rec.buildName,
    rec.author,
    rec.credit,
    sharedSpecLabel(rec),
    rec.stageLabel,
    Array.isArray(rec.tags) ? rec.tags.join(' ') : '',
    creatureNames.join(' '),
  ].join(' ').toLowerCase();
}

function savedSearchText(build: Build, index: DataIndexes): string {
  const creatureNames: string[] = [];
  for (const slot of build.party ?? []) {
    if (slot?.creatureId) creatureNames.push(index.creatureById.get(slot.creatureId)?.name ?? slot.creatureId);
    if (slot?.fusionId) creatureNames.push(index.creatureById.get(slot.fusionId)?.name ?? slot.fusionId);
  }
  return [build.name, specNameForBuild(build, index), creatureNames.join(' '), build.notes ?? ''].join(' ').toLowerCase();
}

function originIdForBuild(data: AppData, build: Build): string | null {
  const origin = sharedOriginOf(data, build);
  return origin?.id ?? build.originSharedId ?? null;
}

function originIdForEntry(data: AppData, entry: CompareEntry): string | null {
  if (entry.record?.id) return entry.record.id;
  return originIdForBuild(data, entry.build);
}

function cardReasons(
  entry: CompareEntry,
  suggestion: LibrarySuggestion | undefined,
  coveragePct: number | null,
): string[] {
  const out: string[] = [];
  const push = (text: string) => {
    if (text && !out.includes(text)) out.push(text);
  };
  if (suggestion) for (const reason of suggestion.reasons) push(reason);
  const rec = entry.record;
  if (rec) {
    if (rec.experimental && !out.some((reason) => /experimental/i.test(reason))) push('Submitter flagged experimental');
    if (coveragePct != null && !out.some((reason) => /coverage/i.test(reason))) {
      push(`${coveragePct}% modeled coverage`);
    }
  } else if (coveragePct != null) {
    push(`${coveragePct}% modeled coverage`);
  }
  return out.slice(0, MAX_SUGGESTION_REASONS);
}

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState<boolean>(() => (
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(query).matches
      : false
  ));
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(query);
    const update = () => setMatches(mq.matches);
    update();
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', update);
      return () => mq.removeEventListener('change', update);
    }
    return undefined;
  }, [query]);
  return matches;
}

function readRouteNotice(state: unknown): NoticeState | null {
  if (!state || typeof state !== 'object') return null;
  const s = state as { notice?: unknown; undo?: unknown };
  if (typeof s.notice !== 'string' || !s.notice.trim()) return null;
  let undo: NoticeState['undo'];
  if (s.undo && typeof s.undo === 'object') {
    const u = s.undo as { keys?: unknown; pathname?: unknown };
    if (Array.isArray(u.keys) && typeof u.pathname === 'string') {
      undo = { keys: normalizeCompareKeys(u.keys), pathname: u.pathname };
    }
  }
  return { text: s.notice.trim(), undo };
}

function diagnosticLabel(reason: ComparePickDiagnostic['reason']): string {
  switch (reason) {
    case 'localOnly': return 'Local only';
    case 'unavailable': return 'Unavailable';
    case 'dedupedOrigin': return 'Duplicate origin';
    case 'duplicate': return 'Duplicate';
    case 'limit': return 'Limit';
    default: return 'Invalid';
  }
}

function RecoveryBanner({
  diagnostics, onDismiss, onAdd, onAutoFill, onOpenGlobal,
}: {
  diagnostics: ComparePickDiagnostic[];
  onDismiss: () => void;
  onAdd?: () => void;
  onAutoFill?: () => void;
  onOpenGlobal?: () => void;
}) {
  if (diagnostics.length === 0) return null;
  return (
    <div className="compare-recovery" role="status" aria-live="polite">
      <AlertTriangle size={15} aria-hidden="true" />
      <div className="compare-recovery-body">
        <strong>Some picks from this link couldn't be included</strong>
        <ul className="compare-recovery-list">
          {diagnostics.map((d, i) => (
            <li key={`${d.key}-${d.reason}-${i}`} className={`compare-diagnostic is-${d.reason}`} data-reason={d.reason}>
              <span className="compare-diagnostic-tag">{diagnosticLabel(d.reason)}</span>
              <span>{d.message}</span>
            </li>
          ))}
        </ul>
        <div className="compare-recovery-actions">
          {onAdd && (
            <button type="button" className="btn btn-sm" onClick={onAdd}>
              <Plus size={12} aria-hidden="true" /> Add builds manually
            </button>
          )}
          {onAutoFill && (
            <button type="button" className="btn btn-sm btn-gold" onClick={onAutoFill}>
              <Sparkles size={12} aria-hidden="true" /> Auto-fill picks instead
            </button>
          )}
          {onOpenGlobal && (
            <button type="button" className="btn btn-sm" onClick={onOpenGlobal}>
              Open global Compare
            </button>
          )}
          <button type="button" className="btn btn-sm btn-ghost" onClick={onDismiss}>Dismiss</button>
        </div>
      </div>
    </div>
  );
}

function downloadTextFile(filename: string, content: string, mime: string) {
  try {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch {
    // download unavailable (private mode / sandbox): ignore
  }
}

function SlotDetails({
  slot,
  relic,
  index,
}: {
  slot: PartySlot | undefined;
  relic: RelicPlan | undefined;
  index: DataIndexes;
}) {
  if (!slot?.creatureId) return <span className="compare-empty-slot">— empty —</span>;
  const primary = index.creatureById.get(slot.creatureId)?.name ?? slot.creatureId;
  const fusion = slot.fusionId ? index.creatureById.get(slot.fusionId)?.name ?? slot.fusionId : null;
  const traitName = slot.artifactTraitId ? index.traitById.get(slot.artifactTraitId)?.name ?? slot.artifactTraitId : null;

  const art = slot.artifact;
  const artTypeName = art?.typeId ? index.artifactTypeById.get(art.typeId)?.name ?? art.typeId : null;
  const artBits: string[] = [];
  if (artTypeName) artBits.push(artTypeName);
  if (art && (artTypeName || art.tier > 1 || art.extraUpgrade)) {
    artBits.push(`T${art.tier}${art.extraUpgrade ? '+' : ''}`);
  }
  const modNames: string[] = [];
  for (const id of [...(art?.statSlots ?? []), ...(art?.trickSlots ?? [])]) {
    if (id) modNames.push(index.artModById.get(id)?.name ?? id);
  }
  if (art?.spellSlotId) modNames.push(index.spellById.get(art.spellSlotId)?.name ?? art.spellSlotId);

  const gemItems: { spell: string; tier: number; props: string[]; label: string }[] = [];
  for (const gem of slot.gems ?? []) {
    if (!gem?.spellId) continue;
    const spellName = index.spellById.get(gem.spellId)?.name ?? gem.spellId;
    const props: string[] = [];
    for (const pid of gem.propertyIds ?? []) {
      if (pid) props.push(index.gemPropById.get(pid)?.name ?? pid);
    }
    gemItems.push({
      spell: spellName,
      tier: gem.tier,
      props,
      label: `${spellName} T${gem.tier}${props.length ? ` · ${props.join(', ')}` : ''}`,
    });
  }

  let netherText: string | null = null;
  if (slot.nether?.enabled) {
    const bits: string[] = [`rarity ${slot.nether.rarity}`];
    const netherTraits: string[] = [];
    for (const id of slot.nether.traitIds ?? []) {
      if (id) netherTraits.push(index.traitById.get(id)?.name ?? id);
    }
    const netherSpells: string[] = [];
    for (const id of slot.nether.spellIds ?? []) {
      if (id) netherSpells.push(index.spellById.get(id)?.name ?? id);
    }
    if (netherTraits.length) bits.push(`traits: ${netherTraits.join(', ')}`);
    if (netherSpells.length) bits.push(`spells: ${netherSpells.join(', ')}`);
    netherText = bits.join(' · ');
  }

  let relicText: string | null = null;
  if (relic?.relicId) {
    const relicName = index.relicById.get(relic.relicId)?.name ?? relic.relicId;
    relicText = `${relicName} · rank ${relic.rank}`;
  }

  return (
    <div className="compare-slot">
      <div className="compare-slot-main">
        <strong>{primary}</strong>
        {fusion && <span className="compare-slot-fusion"> + {fusion}</span>}
      </div>
      <div className="compare-slot-row"><em>Trait</em><span>{traitName ?? '—'}</span></div>
      <div className="compare-slot-row"><em>Artifact</em><span>{artBits.length ? artBits.join(' · ') : '—'}</span></div>
      {modNames.length > 0 && <div className="compare-slot-row"><em>Mods</em><span>{modNames.join(', ')}</span></div>}
      <div className="compare-slot-row">
        <em>Gems</em>
        {gemItems.length > 0 ? (
          <ul className="compare-gem-list" aria-label="Spell gems and properties">
            {gemItems.map((gem, gi) => (
              <li key={gi} className="compare-gem-item">
                <span className="compare-gem-spell">{gem.spell}</span>
                <span className="compare-gem-tier"> T{gem.tier}</span>
                {gem.props.length > 0 && (
                  <span className="compare-gem-props">
                    {gem.props.map((prop, pi) => (
                      <Fragment key={prop}>
                        {pi > 0 ? ', ' : ' · '}
                        <span className="compare-gem-prop">{prop}</span>
                      </Fragment>
                    ))}
                  </span>
                )}
              </li>
            ))}
          </ul>
        ) : <span>—</span>}
      </div>
      {relicText && <div className="compare-slot-row"><em>Relic</em><span>{relicText}</span></div>}
      {netherText && <div className="compare-slot-row"><em>Nether</em><span>{netherText}</span></div>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export function ComparePage() {
  const { id } = useParams<{ id?: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const { data, index } = useAppData();
  const { builds, createBuild, importBuild } = useBuilds();
  const anchorBuild = useBuild(id);
  const isBuildRoute = !!id;
  const isAnchorRoute = isBuildRoute && !!anchorBuild;
  const scope = isAnchorRoute ? `build:${id}` : 'global';
  const sharedRecords = useMemo(() => sharedBuildsOf(data), [data]);

  // Settings: myOptions is the persisted local preference; a link snapshot is kept apart
  // so opening a shared link never overwrites global defaults.
  const [myOptions, setMyOptions] = useState<SimOptions>(() => loadSimOptions());
  const [routeNotice] = useState<NoticeState | null>(() => readRouteNotice(location.state));

  const [initial] = useState<InitialCompareState>(() => resolveInitialCompare({
    id,
    anchorBuild,
    builds,
    data,
    index,
    scope,
    search: location.search,
    options: myOptions,
  }));

  const [picks, setPicks] = useState<string[]>(initial.picks);
  const [diagnostics, setDiagnostics] = useState<ComparePickDiagnostic[]>(initial.diagnostics);
  const [embeddedBuilds, setEmbeddedBuilds] = useState<Build[]>(initial.embeddedBuilds);
  const [linkSnapshot, setLinkSnapshot] = useState<SimOptions | null>(initial.linkSnapshot);
  const [useLinkSettings, setUseLinkSettings] = useState<boolean>(initial.useLinkSettings);
  const [settingsInvalid, setSettingsInvalid] = useState<boolean>(initial.settingsInvalid);

  const options = useLinkSettings && linkSnapshot ? linkSnapshot : myOptions;

  const [picker, setPicker] = useState<PickerState | null>(null);
  const [pickerTab, setPickerTab] = useState<PickTab>('suggested');
  const [libQuery, setLibQuery] = useState('');
  const [myQuery, setMyQuery] = useState('');
  const [libSpec, setLibSpec] = useState('all');
  const [libLimit, setLibLimit] = useState(LIB_PAGE_SIZE);
  const [notice, setNotice] = useState<NoticeState | null>(() => routeNotice);
  const [shareOpen, setShareOpen] = useState(false);
  const [includeSaved, setIncludeSaved] = useState(false);
  const [includeSettings, setIncludeSettings] = useState(true);
  const [shareStatus, setShareStatus] = useState<string | null>(null);
  const [showDeltas, setShowDeltas] = useState(false);
  const [showDiffOnly, setShowDiffOnly] = useState(false);
  const [showAllSources, setShowAllSources] = useState(false);
  const [trayCleared, setTrayCleared] = useState<boolean>(() => (
    initial.picks.length === 0 && parseCompareShareLocation(location.search).hasPicksParam
  ));
  const [settingsOpen, setSettingsOpen] = useState<boolean>(() => !(
    typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 720px)').matches
  ));
  const isMobileViewport = useMediaQuery('(max-width: 720px)');
  useEffect(() => {
    setSettingsOpen(!isMobileViewport);
  }, [isMobileViewport]);

  // Print/PDF: temporarily expand coverage <details> so inspection content is included, then restore.
  useEffect(() => {
    const before = () => {
      document.querySelectorAll<HTMLDetailsElement>('.compare-cov-card, .compare-cov-assumptions').forEach((el) => {
        if (!el.open) {
          el.dataset.printOpened = '1';
          el.open = true;
        }
      });
    };
    const after = () => {
      document.querySelectorAll<HTMLDetailsElement>('[data-print-opened="1"]').forEach((el) => {
        el.open = false;
        delete el.dataset.printOpened;
      });
    };
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
    };
  }, []);

  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const shareUrlRef = useRef<HTMLTextAreaElement>(null);
  const shareUrlId = useId();

  const picksRef = useRef(picks);
  picksRef.current = picks;
  const lastObservedSearchRef = useRef(location.search);

  // Clear one-shot route state (notice/undo handed over from a navigation) without touching the URL query.
  useEffect(() => {
    if (routeNotice && location.state) {
      navigate({ pathname: location.pathname, search: location.search, hash: location.hash }, { replace: true, state: null });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!notice) return;
    const ms = notice.undo ? 7000 : notice.link ? 6000 : 3200;
    const t = window.setTimeout(() => setNotice(null), ms);
    return () => window.clearTimeout(t);
  }, [notice]);

  useEffect(() => {
    if (!shareOpen) return;
    setShareStatus(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shareOpen, includeSaved, includeSettings]);

  const allBuilds = useMemo(() => mergeBuilds(builds, embeddedBuilds), [builds, embeddedBuilds]);
  const embeddedIds = useMemo(() => new Set(embeddedBuilds.map((b) => b.id)), [embeddedBuilds]);

  const entries = useMemo(
    () => resolveCompareEntries(picks, allBuilds, data, MAX_COMPARE),
    [picks, allBuilds, data],
  );
  const anchorEntry = entries[0] ?? null;

  const defaultAnchorEntry = useMemo<CompareEntry | null>(() => {
    if (isAnchorRoute && anchorBuild) return myBuildEntry(anchorBuild);
    if (isBuildRoute) return null;
    if (builds.length === 0) {
      const [anchor] = defaultSharedAnchors(data, index, 1);
      return anchor ? sharedEntry(anchor) : null;
    }
    return initialCompareSelection({ myBuilds: builds, data, index, limit: 1 }).entries[0] ?? null;
  }, [isAnchorRoute, isBuildRoute, anchorBuild, builds, data, index]);

  const coverageMap = useMemo(() => {
    if (isBuildRoute && !anchorBuild) return {} as Record<string, number>;
    const anchorForMap = anchorEntry?.build ?? defaultAnchorEntry?.build ?? null;
    return computeCoverageMap(anchorForMap, entries, data, index, options);
  }, [isBuildRoute, anchorBuild, anchorEntry, defaultAnchorEntry, entries, data, index, options]);

  const suggestions = useMemo<LibrarySuggestion[]>(() => {
    const anchorForSuggestions = anchorEntry?.build ?? defaultAnchorEntry?.build ?? null;
    if (!anchorForSuggestions) return [];
    return suggestRelevantLibrary(anchorForSuggestions, data, index, 14, {
      coverageByRecord: coverageMap,
      preferCoverage: true,
    });
  }, [anchorEntry, defaultAnchorEntry, data, index, coverageMap]);

  const hasSharedSuggestions = sharedRecords.length > 0 && suggestions.length > 0;

  const suggestionByKey = useMemo(() => {
    const map = new Map<string, LibrarySuggestion>();
    for (const suggestion of suggestions) {
      map.set(formatCompareKey('library', suggestion.record.id), suggestion);
    }
    return map;
  }, [suggestions]);

  // -------------------------------------------------------------------------
  // Redirect: `/build/:id/compare` with a missing build but explicit shared picks
  // (e.g. `?b=lib:...`) compares the shared entries on global Compare instead of
  // showing "Build not found". Raw query (incl. diagnostics/settings/sc) is kept.
  // -------------------------------------------------------------------------
  useEffect(() => {
    if (!isBuildRoute || anchorBuild || entries.length === 0) return;
    navigate({ pathname: '/compare', search: location.search }, { replace: true });
  }, [isBuildRoute, anchorBuild, entries.length, location.search, navigate]);

  // -------------------------------------------------------------------------
  // External location.search changes (history, shared links, manual URL edits)
  // -------------------------------------------------------------------------
  useEffect(() => {
    if (location.search === lastObservedSearchRef.current) return;
    lastObservedSearchRef.current = location.search;
    const parsed = parseCompareShareLocation(location.search, data, index);
    const nextEmbedded = parsed.embeddedBuilds;
    const nextAllBuilds = mergeBuilds(builds, nextEmbedded);
    const nextLink = parsed.settings;
    const diagBase = embeddedDiagnostics(parsed);

    if (isBuildRoute && !anchorBuild) {
      const nextKeys = parsed.hasPicksParam
        ? resolveCompareEntriesDetailed(parsed.picks, nextAllBuilds, data, MAX_COMPARE).entries.map((e) => e.key)
        : [];
      const nextDiags = parsed.hasPicksParam
        ? [...diagBase, ...resolveCompareEntriesDetailed(parsed.picks, nextAllBuilds, data, MAX_COMPARE).diagnostics]
        : diagBase;
      setEmbeddedBuilds(nextEmbedded);
      setPicks(nextKeys);
      setDiagnostics(nextDiags);
      if (nextLink) { setLinkSnapshot(nextLink); setUseLinkSettings(true); }
      else { setLinkSnapshot(null); setUseLinkSettings(false); }
      setSettingsInvalid(parsed.settingsInvalid);
      return;
    }

    const currentKeys = resolveCompareEntries(picksRef.current, allBuilds, data, MAX_COMPARE).map((entry) => entry.key);
    let nextKeys: string[];
    let nextDiagnostics: ComparePickDiagnostic[] = [];

    if (parsed.hasPicksParam) {
      if (isAnchorRoute && anchorBuild) {
        const anchorKey = formatCompareKey('mine', anchorBuild.id);
        const rest = normalizeCompareKeys(parsed.picks).filter((k) => k !== anchorKey);
        const combined = resolveCompareEntriesDetailed([anchorKey, ...rest], nextAllBuilds, data, MAX_COMPARE);
        nextKeys = combined.entries.map((e) => e.key);
        nextDiagnostics = [...diagBase, ...combined.diagnostics.filter((d) => d.key !== anchorKey)];
      } else {
        const res = resolveCompareEntriesDetailed(parsed.picks, nextAllBuilds, data, MAX_COMPARE);
        nextKeys = res.entries.map((e) => e.key);
        nextDiagnostics = [...diagBase, ...res.diagnostics];
      }
    } else if (currentKeys.length > 0) {
      // Query cleared on the same route (e.g. top-nav Compare click): keep current picks and restore `b=`.
      nextKeys = currentKeys;
    } else {
      const sessionRaw = normalizeCompareKeys(loadComparePicks(scope));
      let sessionKeys: string[] = [];
      if (sessionRaw.length > 0) {
        if (isAnchorRoute && anchorBuild) {
          const anchorKey = formatCompareKey('mine', anchorBuild.id);
          const rest = sessionRaw.filter((k) => k !== anchorKey);
          const rawResolved = resolveCompareEntriesDetailed(rest, nextAllBuilds, data, MAX_COMPARE);
          if (rawResolved.entries.length > 0) {
            sessionKeys = resolveCompareEntriesDetailed([anchorKey, ...rest], nextAllBuilds, data, MAX_COMPARE).entries.map((e) => e.key);
          }
        } else {
          sessionKeys = resolveCompareEntriesDetailed(sessionRaw, nextAllBuilds, data, MAX_COMPARE).entries.map((e) => e.key);
        }
      }
      nextKeys = sessionKeys.length > 0
        ? sessionKeys
        : normalizeCompareKeys(autoFillPicks({ id, anchorBuild, builds: nextAllBuilds, data, index, options: nextLink ?? options }));
    }

    setEmbeddedBuilds(nextEmbedded);
    setPicks(nextKeys);
    setTrayCleared(nextKeys.length === 0 && parsed.hasPicksParam);
    setDiagnostics(nextDiagnostics);
    if (nextLink) { setLinkSnapshot(nextLink); setUseLinkSettings(true); }
    else { setLinkSnapshot(null); setUseLinkSettings(false); }
    setSettingsInvalid(parsed.settingsInvalid);
    setPicker(null);
    saveComparePicks(scope, nextKeys);

    const referenced = nextEmbedded.filter((b) => nextKeys.includes(formatCompareKey('mine', b.id)));
    const nextSearch = buildCompareSearch(nextKeys, { settings: nextLink, embedded: referenced.length ? referenced : null });
    if (location.search !== nextSearch) {
      lastObservedSearchRef.current = nextSearch;
      navigate({ pathname: location.pathname, search: nextSearch }, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.search]);

  // -------------------------------------------------------------------------
  // Persist local pick/settings changes to the URL (`b=`, optional `s=`/`sc=`)
  // and sessionStorage for this scope. Keyed on resolved state, not location.search,
  // so external URL navigation is never overwritten before the sync effect runs.
  // -------------------------------------------------------------------------
  const resolvedKeys = entries.map((entry) => entry.key);
  const resolvedKeysKey = resolvedKeys.join('\u001f');
  const referencedEmbedded = useMemo(
    () => embeddedBuilds.filter((b) => resolvedKeys.includes(formatCompareKey('mine', b.id))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [embeddedBuilds, resolvedKeysKey],
  );
  const linkSettingsActive = useLinkSettings && !!linkSnapshot;

  useEffect(() => {
    if (isBuildRoute && !anchorBuild) return;
    const keys = resolvedKeysKey ? resolvedKeysKey.split('\u001f') : [];
    saveComparePicks(scope, keys);
    const nextSearch = buildCompareSearch(keys, {
      settings: linkSettingsActive ? linkSnapshot : null,
      embedded: referencedEmbedded.length > 0 ? referencedEmbedded : null,
    });
    if (location.search !== nextSearch) {
      lastObservedSearchRef.current = nextSearch;
      navigate({ pathname: location.pathname, search: nextSearch }, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolvedKeysKey, scope, isBuildRoute, anchorBuild, linkSettingsActive, linkSnapshot, referencedEmbedded, navigate]);

  // -------------------------------------------------------------------------
  // Evaluations
  // -------------------------------------------------------------------------
  const evaluations = useMemo(() => {
    const out = new Map<string, EvalState>();
    for (const entry of entries) {
      if (!hasCreatures(entry.build)) {
        out.set(entry.key, { result: null, error: null, empty: true });
        continue;
      }
      try {
        const result = evaluateBuild(entry.build, data, index, options, 'compare');
        out.set(entry.key, { result, error: null, empty: false });
      } catch (err) {
        out.set(entry.key, {
          result: null,
          error: err instanceof Error ? err.message : String(err || 'Unknown evaluation error'),
          empty: false,
        });
      }
    }
    return out;
  }, [entries, data, index, options]);

  const resolvedScenario = useMemo(() => resolveSimScenario(options, data, index), [options, data, index]);
  const scenario = useMemo(() => describeScenario(resolvedScenario), [resolvedScenario]);
  const isClear = resolvedScenario.objective === 'clear';
  const isDummyLikeScenario = resolvedScenario.kind === 'dummy' || resolvedScenario.kind === 'fallback-dummy';
  const scenarioWarnings = resolvedScenario.warnings ?? [];
  const fmtInt = (n: number) => n.toLocaleString('en-US');
  const settingsSummaryLine = `${scenario.label} · Ally Lv ${fmtInt(resolvedScenario.allyLevel)} · Enemy Lv ${isDummyLikeScenario ? 'n/a' : fmtInt(resolvedScenario.enemyLevel)} · ${options.horizon} turn${options.horizon === 1 ? '' : 's'} · ${options.gearMode === 'max' ? 'Max gear' : 'Benchmark gear'}`;

  const specList = useMemo(
    () => [...new Set(sharedRecords.map((rec) => sharedSpecLabel(rec)))].sort((a, b) => a.localeCompare(b)),
    [sharedRecords],
  );

  const columns = useMemo<CompareColumn[]>(
    () => entries.map((entry) => {
      const state = evaluations.get(entry.key);
      return {
        key: entry.key,
        name: entry.name,
        result: state?.result ?? null,
        error: state?.error ?? null,
        empty: state?.empty ?? false,
      };
    }),
    [entries, evaluations],
  );

  const metricRows = useMemo(
    () => buildMetricRows(columns, { isClear, horizon: options.horizon }),
    [columns, isClear, options.horizon],
  );
  const metricGroups = useMemo(() => groupMetricRows(metricRows), [metricRows]);
  const leadSummary = useMemo(() => summarizeLeads(metricRows, entries.length), [metricRows, entries.length]);
  const leadText = useMemo(
    () => (entries.length >= 2 ? leadSummaryText(leadSummary, entries.map((entry) => entry.name)) : ''),
    [leadSummary, entries],
  );
  const cautionData = useMemo(
    () => coverageCaution(entries.map((entry) => ({ name: entry.name, coverage: evaluations.get(entry.key)?.result?.coverage }))),
    [entries, evaluations],
  );
  const showCaution = entries.length > 0 && cautionData.show;

  const sourceComparison = useMemo(
    () => buildSourceComparison(entries.map((entry) => evaluations.get(entry.key)?.result?.expected.breakdown ?? null)),
    [entries, evaluations],
  );

  const loadoutDiffs = useMemo(() => {
    const map = new Map<string, LoadoutDiff>();
    if (entries.length === 0) return map;
    const baseBuild = entries[0]?.build ?? null;
    for (const entry of entries) map.set(entry.key, diffBuilds(baseBuild, entry.build, { data, index }));
    return map;
  }, [entries, data, index]);

  const teamTableRows = useMemo(() => {
    if (entries.length === 0) return [] as { key: string; label: string; values: string[] }[];
    const sections = entries.map((entry) => loadoutDiffs.get(entry.key)?.sections.find((s) => s.key === 'team') ?? null);
    const labelSource = sections[0]?.rows ?? [];
    return labelSource.map((row) => ({
      key: row.key,
      label: row.label,
      values: sections.map((sec) => sec?.rows.find((r) => r.key === row.key)?.target ?? '—'),
    }));
  }, [entries, loadoutDiffs]);

  const visibleTeamRows = useMemo(() => {
    if (!showDiffOnly) return teamTableRows;
    return teamTableRows.filter((row) => row.values.some((v, i) => i > 0 && v !== row.values[0]));
  }, [teamTableRows, showDiffOnly]);

  const slotIsChanged = (entryKey: string, slotIndex: number): boolean => {
    const diff = loadoutDiffs.get(entryKey);
    const section = diff?.sections.find((s) => s.key === `slot-${slotIndex}`);
    return (section?.changedCount ?? 0) > 0;
  };

  const failedEntries = entries.filter((entry) => evaluations.get(entry.key)?.error);

  // -------------------------------------------------------------------------
  // Picker data
  // -------------------------------------------------------------------------
  const pickerTargetIndex = picker?.mode === 'swap' ? picker.index : null;
  const pickerVerb = picker?.mode === 'swap' ? 'Swap' : 'Add build';
  const pickerTitle = picker?.mode === 'swap'
    ? (picker.index === 0 ? 'Swap starting build' : `Swap build in slot ${picker.index + 1}`)
    : 'Add build to compare';

  /** Selection rules + an explicit reason so picker rows render disabled instead of vanishing. */
  const availabilityFor = (key: string, replacingIndex: number | null): { ok: true } | { ok: false; reason: string } => {
    const selected = entries.find((entry) => entry.key === key);
    if (selected) return { ok: false, reason: `Already in comparison${selected.name ? ` · ${selected.name}` : ''}` };
    const parsed = parseCompareKey(key);
    if (!parsed) return { ok: false, reason: 'Unavailable build' };

    const source: 'mine' | 'library' = parsed.source;
    const baseEntries = replacingIndex != null ? entries.filter((_, i) => i !== replacingIndex) : entries;
    let candidateOriginId: string | null = null;
    if (source === 'library') {
      const rec = sharedBuildById(data, parsed.id);
      candidateOriginId = rec?.id ?? null;
    } else {
      const build = allBuilds.find((item) => item.id === parsed.id);
      candidateOriginId = build ? originIdForBuild(data, build) : null;
    }

    if (candidateOriginId) {
      const conflict = baseEntries.find(
        (entry) => entry.source !== source && originIdForEntry(data, entry) === candidateOriginId,
      );
      if (conflict) {
        return {
          ok: false,
          reason: source === 'library'
            ? `Already included via saved build${conflict.name ? ` · ${conflict.name}` : ''}`
            : `Already included via shared build${conflict.name ? ` · ${conflict.name}` : ''}`,
        };
      }
    }

    const candidateKey = formatCompareKey(source, parsed.id);
    let nextKeys: string[];
    if (replacingIndex != null) {
      if (replacingIndex < 0 || replacingIndex >= entries.length) return { ok: false, reason: 'Unavailable slot' };
      nextKeys = entries.map((entry, i) => (i === replacingIndex ? candidateKey : entry.key));
    } else {
      if (entries.length >= MAX_COMPARE) return { ok: false, reason: `Compare already holds ${MAX_COMPARE} builds` };
      nextKeys = [...entries.map((entry) => entry.key), candidateKey];
    }
    const resolved = resolveCompareEntries(nextKeys, allBuilds, data, Infinity);
    if (resolved.length === nextKeys.length && resolved.some((entry) => entry.key === candidateKey)) return { ok: true };
    return { ok: false, reason: 'Already included in comparison' };
  };

  const suggestionRows = suggestions.map((suggestion) => {
    const key = formatCompareKey('library', suggestion.record.id);
    return { suggestion, key, availability: availabilityFor(key, pickerTargetIndex) };
  });
  const availableSuggestionRows = suggestionRows.filter((row) => row.availability.ok);
  const blockedSuggestionRows = suggestionRows.filter((row) => !row.availability.ok);
  const orderedSuggestionRows = [...availableSuggestionRows, ...blockedSuggestionRows];
  const showSuggestedTab = availableSuggestionRows.length > 0;
  const showSharedTab = sharedRecords.length > 0;
  const activeTab: PickTab = pickerTab === 'suggested' && !showSuggestedTab
    ? (showSharedTab ? 'library' : 'mine')
    : pickerTab === 'library' && !showSharedTab
      ? 'mine'
      : pickerTab;

  const q = libQuery.trim().toLowerCase();
  const sharedRows = sharedRecords
    .map((rec) => {
      const key = formatCompareKey('library', rec.id);
      return { rec, key, availability: availabilityFor(key, pickerTargetIndex) };
    })
    .filter(({ rec }) => {
      if (libSpec !== 'all' && sharedSpecLabel(rec) !== libSpec) return false;
      if (!q) return true;
      return sharedSearchText(rec, index).includes(q);
    });
  const shownSharedRows = sharedRows.slice(0, libLimit);
  const sharedBlockedCount = sharedRows.filter((row) => !row.availability.ok).length;

  const myRows = builds
    .map((build) => {
      const key = formatCompareKey('mine', build.id);
      return { build, key, availability: availabilityFor(key, pickerTargetIndex) };
    })
    .sort((a, b) => (b.build.updatedAt || '').localeCompare(a.build.updatedAt || '')
      || (b.build.createdAt || '').localeCompare(a.build.createdAt || '')
      || (a.build.name || '').localeCompare(b.build.name || '')
      || (a.build.id || '').localeCompare(b.build.id || ''));
  const myQ = myQuery.trim().toLowerCase();
  const filteredMyRows = myRows.filter(({ build }) => !myQ || savedSearchText(build, index).includes(myQ));
  const availableMyRows = filteredMyRows.filter((row) => row.availability.ok);
  const blockedMyRows = filteredMyRows.filter((row) => !row.availability.ok);
  const orderedMyRows = [...availableMyRows, ...blockedMyRows];

  // Coverage info for the rows currently visible in the picker (same % / fraction across tabs).
  const pickerRowIds = activeTab === 'suggested'
    ? orderedSuggestionRows.map((row) => row.suggestion.record.id).join('|')
    : activeTab === 'library'
      ? shownSharedRows.map((row) => row.rec.id).join('|')
      : orderedMyRows.map((row) => row.build.id).join('|');
  const coverageSig = useMemo(() => coverageSignature(options), [options]);
  const pickerCoverageInfo = useMemo(() => {
    const out: Record<string, CoverageInfo | null> = {};
    if (!picker) return out;
    const cache = coverageCacheFor(index);
    if (activeTab === 'suggested') {
      for (const row of orderedSuggestionRows) {
        const rec = row.suggestion.record;
        out[rec.id] = cachedCoverageInfo(recordCoverageCacheKey(coverageSig, rec), rec.build, data, index, options, cache);
      }
    } else if (activeTab === 'library') {
      for (const row of shownSharedRows) {
        const rec = row.rec;
        out[rec.id] = cachedCoverageInfo(recordCoverageCacheKey(coverageSig, rec), rec.build, data, index, options, cache);
      }
    } else {
      for (const row of orderedMyRows) {
        const build = row.build;
        out[build.id] = cachedCoverageInfo(savedBuildCoverageCacheKey(coverageSig, build), build, data, index, options, cache);
      }
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picker, activeTab, pickerRowIds, coverageSig, data, index, options]);

  const pickerCoverageText = (info: CoverageInfo | null | undefined): string => (
    info ? `${info.pct}% (${info.modeled}/${info.total})` : '—'
  );

  // -------------------------------------------------------------------------
  // Actions (picks, settings, share, reports)
  // -------------------------------------------------------------------------
  const setSim = (next: SimOptions) => {
    if (useLinkSettings && linkSnapshot) {
      // Editing while a link snapshot is active stays in-memory derived (never writes global defaults).
      setLinkSnapshot(next);
      return;
    }
    setMyOptions(next);
    saveSimOptions(next);
  };

  const useMySettings = () => {
    setUseLinkSettings(false);
    setLinkSnapshot(null);
    setSettingsInvalid(false);
    setNotice({ text: 'Using saved simulator settings.' });
  };

  const resetSettings = () => {
    const defaults = normalizeSimOptions(DEFAULT_SIM_OPTIONS);
    setMyOptions(defaults);
    saveSimOptions(defaults);
    setUseLinkSettings(false);
    setLinkSnapshot(null);
    setSettingsInvalid(false);
    setNotice({ text: 'Simulator settings reset to defaults.' });
  };

  const commitPicks = (
    nextKeys: string[],
    message?: string,
    opts: { undo?: boolean; prevKeys?: string[]; prevPath?: string; link?: { to: string; label: string }; navigateTo?: { pathname: string; search: string; state?: unknown } } = {},
  ) => {
    const prevKeys = opts.prevKeys ?? entries.map((entry) => entry.key);
    if (opts.navigateTo) {
      const state = message
        ? { notice: message, undo: opts.undo ? { keys: prevKeys, pathname: opts.prevPath ?? location.pathname } : undefined }
        : opts.navigateTo.state;
      navigate({ pathname: opts.navigateTo.pathname, search: opts.navigateTo.search }, { state });
      return;
    }
    const canonical = resolveCompareEntries(nextKeys, allBuilds, data, MAX_COMPARE).map((entry) => entry.key);
    setPicks(canonical);
    setDiagnostics([]);
    setTrayCleared(canonical.length === 0);
    if (message) {
      setNotice({
        text: message,
        undo: opts.undo ? { keys: prevKeys, pathname: opts.prevPath ?? location.pathname } : undefined,
        link: opts.link,
      });
    }
  };

  const handleUndo = () => {
    const undo = notice?.undo;
    if (!undo) return;
    setNotice(null);
    const targetPath = undo.pathname || location.pathname;
    if (targetPath !== location.pathname) {
      const embeddedForUndo = embeddedBuilds;
      navigate({
        pathname: targetPath,
        search: buildCompareSearch(undo.keys, {
          settings: linkSettingsActive ? linkSnapshot : null,
          embedded: embeddedForUndo.length > 0 ? embeddedForUndo : null,
        }),
      }, { state: { notice: 'Restored previous picks.' } });
      return;
    }
    const canonical = resolveCompareEntries(undo.keys, allBuilds, data, MAX_COMPARE).map((entry) => entry.key);
    setPicks(canonical);
    setDiagnostics([]);
    setTrayCleared(canonical.length === 0);
    setNotice({ text: 'Restored previous picks.' });
  };

  const openPicker = (next: PickerState) => {
    setLibQuery('');
    setMyQuery('');
    setLibSpec('all');
    setLibLimit(LIB_PAGE_SIZE);
    const targetIndex = next.mode === 'swap' ? next.index : null;
    let tab: PickTab = 'mine';
    if (sharedRecords.length > 0) {
      const hasAvailableSuggestion = suggestions.some(
        (suggestion) => availabilityFor(formatCompareKey('library', suggestion.record.id), targetIndex).ok,
      );
      tab = hasAvailableSuggestion ? 'suggested' : 'library';
    }
    setPickerTab(tab);
    setPicker(next);
  };

  const openNewBuild = () => {
    const created = createBuild();
    navigate(`/build/${created.id}`);
  };

  const removeEntry = (entry: CompareEntry) => {
    const indexInList = entries.findIndex((item) => item.key === entry.key);
    const prevKeys = entries.map((item) => item.key);
    const nextKeys = entries.filter((item) => item.key !== entry.key).map((item) => item.key);
    if (indexInList === 0 && isAnchorRoute) {
      const canonical = resolveCompareEntries(nextKeys, allBuilds, data, MAX_COMPARE).map((item) => item.key);
      const refEmb = embeddedBuilds.filter((b) => canonical.includes(formatCompareKey('mine', b.id)));
      const search = buildCompareSearch(canonical, {
        settings: linkSettingsActive ? linkSnapshot : null,
        embedded: refEmb.length > 0 ? refEmb : null,
      });
      navigate({
        pathname: '/compare',
        search,
      }, { state: { notice: `Removed starting build ${entry.name}.`, undo: { keys: prevKeys, pathname: location.pathname } } });
      return;
    }
    commitPicks(nextKeys, `Removed ${entry.name}.`, { undo: true });
  };

  const pickCandidate = (entry: CompareEntry) => {
    const replacingIndex = picker?.mode === 'swap' ? picker.index : null;
    const availability = availabilityFor(entry.key, replacingIndex);
    if (!availability.ok) {
      setNotice({ text: availability.reason });
      return;
    }
    const prevKeys = entries.map((item) => item.key);
    let nextKeys: string[];
    if (replacingIndex != null && replacingIndex >= 0 && replacingIndex < entries.length) {
      nextKeys = entries.map((item, i) => (i === replacingIndex ? entry.key : item.key));
    } else {
      if (entries.length >= MAX_COMPARE) {
        setPicker(null);
        return;
      }
      nextKeys = [...prevKeys, entry.key];
    }
    setPicker(null);

    if (replacingIndex === 0 && isAnchorRoute) {
      const message = `Swapped starting build to ${entry.name}.`;
      if (entry.source === 'mine' && !embeddedIds.has(entry.build.id) && builds.some((b) => b.id === entry.build.id)) {
        const otherKeys = nextKeys.filter((k) => k !== entry.key);
        const refEmb = embeddedBuilds.filter((b) => otherKeys.includes(formatCompareKey('mine', b.id)));
        const search = buildCompareSearch(otherKeys, {
          settings: linkSettingsActive ? linkSnapshot : null,
          embedded: refEmb.length > 0 ? refEmb : null,
        });
        navigate({
          pathname: `/build/${entry.build.id}/compare`,
          search,
        }, { state: { notice: message, undo: { keys: prevKeys, pathname: location.pathname } } });
        return;
      }
      const canonical = resolveCompareEntries(nextKeys, allBuilds, data, MAX_COMPARE).map((item) => item.key);
      const refEmb = embeddedBuilds.filter((b) => canonical.includes(formatCompareKey('mine', b.id)));
      const search = buildCompareSearch(canonical, {
        settings: linkSettingsActive ? linkSnapshot : null,
        embedded: refEmb.length > 0 ? refEmb : null,
      });
      navigate({
        pathname: '/compare',
        search,
      }, { state: { notice: message, undo: { keys: prevKeys, pathname: location.pathname } } });
      return;
    }

    commitPicks(nextKeys, replacingIndex != null ? `Swapped in ${entry.name}.` : `Added ${entry.name}.`, { undo: true });
  };

  const clearTray = () => {
    const prevKeys = entries.map((entry) => entry.key);
    if (isAnchorRoute) {
      navigate({
        pathname: '/compare',
        search: buildCompareSearch([], {}),
      }, { state: { notice: 'Cleared comparison tray.', undo: { keys: prevKeys, pathname: location.pathname } } });
      return;
    }
    commitPicks([], 'Cleared comparison tray.', { undo: true });
  };

  const compareMySavedBuilds = () => {
    const keys = savedBuildKeysForCompare(builds, MAX_COMPARE);
    if (keys.length === 0) return;
    const message = `Comparing the ${keys.length} most recently updated saved build${keys.length === 1 ? '' : 's'}.`;
    const prevKeys = entries.map((entry) => entry.key);
    if (isAnchorRoute) {
      navigate({
        pathname: '/compare',
        search: buildCompareSearch(keys, {}),
      }, { state: { notice: message, undo: { keys: prevKeys, pathname: location.pathname } } });
      return;
    }
    commitPicks(keys, message, { undo: true });
  };

  const saveCopy = (entry: CompareEntry) => {
    try {
      const copy = importBuild(entry.build);
      setNotice({
        text: `Saved a copy of ${entry.name} to Saved builds.`,
        link: { to: `/build/${copy.id}`, label: 'Open' },
      });
    } catch {
      setNotice({ text: 'Could not save a copy — local storage may be unavailable.' });
    }
  };

  const applyAutoFill = (keepAnchor: boolean) => {
    if (isBuildRoute && !anchorBuild) return;
    let nextKeys: string[] = [];

    const fillWithAnchor = (anchor: CompareEntry): string[] => {
      const cov = computeCoverageMap(anchor.build, entries, data, index, options);
      if (anchor.source === 'mine') {
        const selection = initialCompareSelection({
          anchor: anchor.build,
          myBuilds: builds,
          data,
          index,
          limit: MAX_COMPARE,
          coverageByRecord: cov,
          preferCoverage: true,
        });
        return selection.entries.map((entry) => entry.key);
      }
      const hasCleanLibrary = sharedRecords.some((record) => !record.experimental);
      const more = suggestRelevantLibrary(anchor.build, data, index, MAX_COMPARE - 1, {
        coverageByRecord: cov,
        preferCoverage: true,
        excludeKeys: [anchor.key],
        excludeSharedIds: anchor.record?.id ? [anchor.record.id] : undefined,
      }).filter((suggestion) => !hasCleanLibrary || !suggestion.record.experimental);
      return [anchor.key, ...more.map((suggestion) => formatCompareKey('library', suggestion.record.id))];
    };

    if (keepAnchor && anchorEntry) {
      nextKeys = fillWithAnchor(anchorEntry);
    } else if (isAnchorRoute && anchorBuild) {
      const cov = computeCoverageMap(anchorBuild, [], data, index, options);
      const selection = initialCompareSelection({
        anchor: anchorBuild,
        myBuilds: builds,
        data,
        index,
        limit: MAX_COMPARE,
        coverageByRecord: cov,
        preferCoverage: true,
      });
      nextKeys = selection.entries.map((entry) => entry.key);
    } else {
      const bootstrapAnchor = initialCompareSelection({ myBuilds: builds, data, index, limit: 1 }).entries[0]?.build ?? null;
      const cov = computeCoverageMap(bootstrapAnchor, [], data, index, options);
      const selection = initialCompareSelection({
        myBuilds: builds,
        data,
        index,
        limit: MAX_COMPARE,
        coverageByRecord: cov,
        preferCoverage: true,
      });
      nextKeys = selection.entries.map((entry) => entry.key);
    }

    const canonical = resolveCompareEntries(nextKeys, allBuilds, data, MAX_COMPARE).map((entry) => entry.key);
    let message: string;
    if (keepAnchor) {
      message = canonical.length > 1
        ? 'Kept the starting build and chose relevant higher-coverage shared builds.'
        : 'No other relevant shared builds to add.';
    } else if (canonical.length === 0) {
      message = 'No builds available to auto-fill.';
    } else if (sharedRecords.length > 0) {
      message = 'Picks reset to auto-filled defaults.';
    } else {
      message = 'Picks reset to the latest saved builds.';
    }
    commitPicks(nextKeys, message, { undo: true });
  };

  // -------------------------------------------------------------------------
  // Share link + report builders
  // -------------------------------------------------------------------------
  const embeddedKeySignature = useMemo(
    () => entries.filter((entry) => entry.source === 'mine' && embeddedIds.has(entry.build.id)).map((entry) => entry.key).join('\u001f'),
    [entries, embeddedIds],
  );
  const shareResult = useMemo(() => buildCompareShareLink({
    entries,
    includeSaved,
    embeddedKeys: embeddedKeySignature ? embeddedKeySignature.split('\u001f') : [],
    settings: includeSettings ? options : null,
  }), [entries, includeSaved, includeSettings, options, embeddedKeySignature]);

  const makeReportInput = (): CompareReportInput => {
    const diffLines = entries.slice(1).flatMap((entry) => {
      const diff = loadoutDiffs.get(entry.key);
      return diffChangedLines(diff).map((line) => `${entry.name} · ${line}`);
    });
    const coverageRows = entries.map((entry) => {
      const info = coverageInfoFromSummary(evaluations.get(entry.key)?.result?.coverage);
      return {
        name: entry.name,
        pct: info?.pct ?? null,
        modeled: info?.modeled ?? null,
        total: info?.total ?? null,
        unmodeled: info?.unmodeled ?? [],
      };
    });
    return {
      title: isAnchorRoute && anchorBuild ? `Compare ${anchorBuild.name || 'build'}` : 'Compare builds',
      generatedAt: new Date().toLocaleString('en-US'),
      snapshot: data.meta.snapshot,
      scenario: scenario.label,
      scenarioDetail: scenario.detail,
      settingsSummary: settingsSummaryLine,
      columns: entries.map((entry) => ({
        name: entry.name,
        kind: entry.source === 'library'
          ? 'Shared build'
          : embeddedIds.has(entry.build.id) ? 'Saved build (embedded share code)' : 'Saved build',
        subtitle: entry.record ? sharedMeta(entry.record) : savedMeta(entry, index, data),
        error: evaluations.get(entry.key)?.error ?? null,
        empty: evaluations.get(entry.key)?.empty ?? false,
      })),
      metricRows,
      leadSummary,
      leadText,
      coverage: coverageRows,
      coverageCaution: showCaution ? cautionData.text : undefined,
      sources: sourceComparison,
      teamRows: teamTableRows.map((row) => ({ label: row.label, values: row.values })),
      diffLines,
      notes: [
        isClear ? `Objective: clear encounter (${fmtInt(resolvedScenario.allyLevel)} ally vs ${fmtInt(resolvedScenario.enemyLevel)} enemy).` : 'Objective: training dummy.',
        'Leads count only outcome metrics with at least two evaluated builds; modeled coverage (plan quality) and neutral info rows never count toward leads.',
        'Same simulator settings and assumptions are used for every compared build.',
      ],
      includeDeltas: true,
    };
  };

  const copyMarkdown = async () => {
    const md = buildCompareMarkdown(makeReportInput());
    const ok = await copyTextToClipboard(md);
    if (ok) {
      setNotice({ text: 'Compare report copied as Markdown.' });
      setShareStatus('Markdown copied to clipboard.');
    } else {
      setNotice({ text: 'Clipboard is blocked — open Share and copy manually.' });
      setShareStatus('Clipboard blocked.');
    }
  };

  const exportCsv = () => {
    const csv = buildCompareCsv(makeReportInput());
    const stamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(`siralim-atlas-compare-${stamp}.csv`, `\uFEFF${csv}`, 'text/csv;charset=utf-8');
    setNotice({ text: 'Compare report exported as CSV.' });
    setShareStatus('CSV downloaded.');
  };

  const printReport = () => {
    try {
      window.print();
    } catch {
      // ignore
    }
  };

  const openShare = () => {
    setShareStatus(null);
    setShareOpen(true);
  };

  const copyShareLink = async () => {
    if (shareResult.picks.length === 0) return;
    const ok = await copyTextToClipboard(shareResult.url);
    if (ok) {
      setShareStatus('Compare link copied to clipboard.');
      setNotice({ text: 'Compare link copied.' });
    } else {
      shareUrlRef.current?.focus();
      shareUrlRef.current?.select();
      setShareStatus('Clipboard is blocked — the link is selected; copy it with Ctrl/Cmd+C.');
    }
  };

  // -------------------------------------------------------------------------
  // Missing per-build anchor with no resolvable picks
  // -------------------------------------------------------------------------
  if (isBuildRoute && !anchorBuild && entries.length === 0) {
    return (
      <div className="sim-page compare-missing-anchor">
        <RecoveryBanner
          diagnostics={diagnostics}
          onDismiss={() => setDiagnostics([])}
          onAdd={() => navigate({ pathname: '/compare', search: '?b=' })}
          onAutoFill={builds.length > 0 || sharedRecords.length > 0 ? () => {
            const keys = autoFillPicks({ anchorBuild: null, builds, data, index, options });
            navigate({ pathname: '/compare', search: buildCompareSearch(keys, {}) });
          } : undefined}
        />
        <EmptyState
          icon={<Scale size={20} />}
          title="Build not found"
          action={(
            <div className="compare-empty-actions">
              <Link to="/" className="btn btn-primary"><ArrowLeft size={15} aria-hidden="true" /> Builds</Link>
              <Link to="/compare" className="btn">Compare</Link>
            </div>
          )}
        >
          This build isn't in Saved builds. It may have been removed, or saved on another device.
        </EmptyState>
      </div>
    );
  }

  // Shared entries found on a missing-build route: redirect effect is moving to global Compare.
  if (isBuildRoute && !anchorBuild) return null;

  // -------------------------------------------------------------------------
  // Derived labels used by render
  // -------------------------------------------------------------------------
  const targetHp = isClear
    ? (() => {
      for (const entry of entries) {
        const r = evaluations.get(entry.key)?.result;
        const hp = r?.expected.encounterHp ?? r?.expected.targetHp;
        if (hp != null && Number.isFinite(hp) && hp > 0) return hp;
      }
      return null;
    })()
    : null;

  const pickerSubtitle = (() => {
    if (picker?.mode === 'swap' && picker.index === 0) return 'Pick a new starting build for this comparison.';
    const sources: string[] = [];
    if (showSuggestedTab) sources.push('suggested shared builds');
    if (showSharedTab) sources.push('shared builds');
    sources.push('saved builds');
    const phrase = sources.length === 1
      ? sources[0]
      : `${sources.slice(0, -1).join(', ')} or ${sources[sources.length - 1]}`;
    return `Compare holds up to ${MAX_COMPARE} builds. Choose from ${phrase}.`;
  })();

  const emptyLibrary = sharedRecords.length === 0;
  const nothingAtAll = builds.length === 0 && emptyLibrary;
  const hasSharedEntries = entries.some((entry) => entry.source === 'library');
  const addSub = emptyLibrary
    ? 'Choose from saved builds'
    : suggestions.length > 0
      ? 'Suggested, shared builds or saved builds'
      : 'Shared builds or saved builds';
  const heroCopy = nothingAtAll
    ? `Compare up to ${MAX_COMPARE} builds side by side on the same simulator and assumptions. Nothing to compare yet — create a build, import a build, or submit a build to get started.`
    : emptyLibrary
      ? builds.length > 1
        ? `Up to ${MAX_COMPARE} builds side by side, auto-filled with the most recently updated saved builds. Swap or add any saved build.`
        : `Up to ${MAX_COMPARE} builds side by side. Add another saved build or create a new one to compare.`
      : hasSharedSuggestions
        ? `Up to ${MAX_COMPARE} builds side by side, auto-filled with relevant shared builds — same specialization, creatures, traits and modeled coverage first, with experimental builds skipped when clean ones exist. Swap or add any build from suggestions, shared builds or saved builds.`
        : builds.length === 0
          ? `Up to ${MAX_COMPARE} builds side by side, starting from a default shared anchor. Browse shared builds or saved builds to add more.`
          : `Up to ${MAX_COMPARE} builds side by side. Browse shared builds or saved builds to add to the comparison.`;

  const canResetPicks = (() => {
    if (sharedRecords.length === 0) {
      const selection = initialCompareSelection({
        anchor: isAnchorRoute ? anchorBuild : undefined,
        myBuilds: builds,
        data,
        index,
        limit: MAX_COMPARE,
      });
      return selection.entries.length > 1;
    }
    return suggestions.length > 0;
  })();

  const visibleSharedCount = shownSharedRows.length;
  const remainingShared = Math.max(0, sharedRows.length - visibleSharedCount);
  const visibleSourceRows = showAllSources ? sourceComparison.rows : sourceComparison.rows.slice(0, SOURCE_ROW_LIMIT);
  const hasMoreSources = sourceComparison.rows.length > SOURCE_ROW_LIMIT;

  const tabs: { id: PickTab; label: string; count: number; icon: ReactNode }[] = [];
  if (showSuggestedTab) tabs.push({ id: 'suggested', label: 'Suggested', count: availableSuggestionRows.length, icon: <Trophy size={14} aria-hidden="true" /> });
  if (showSharedTab) tabs.push({ id: 'library', label: 'Shared builds', count: sharedRecords.length, icon: <Search size={14} aria-hidden="true" /> });
  tabs.push({ id: 'mine', label: 'Saved builds', count: builds.length, icon: <Plus size={14} aria-hidden="true" /> });

  const onTabKeyDown = (e: ReactKeyboardEvent<HTMLButtonElement>) => {
    const current = tabs.findIndex((t) => t.id === activeTab);
    if (current < 0) return;
    let nextIndex = current;
    if (e.key === 'ArrowRight') nextIndex = (current + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') nextIndex = (current - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') nextIndex = 0;
    else if (e.key === 'End') nextIndex = tabs.length - 1;
    else return;
    e.preventDefault();
    const nextTab = tabs[nextIndex];
    setPickerTab(nextTab.id);
    setLibLimit(LIB_PAGE_SIZE);
    tabRefs.current[nextTab.id]?.focus();
  };

  const onPickerTabClick = (tab: PickTab) => {
    setPickerTab(tab);
    setLibLimit(LIB_PAGE_SIZE);
  };

  const failedCoverageCount = cautionData.values.filter((v) => v.pct == null).length;

  return (
    <div className="compare-page">
      <div className="sr-only" aria-live="polite">
        {entries.length === 0
          ? 'No builds selected for comparison.'
          : `${entries.length} build${entries.length === 1 ? '' : 's'} selected: ${entries.map((entry) => entry.name).join(', ')}.`}
      </div>
      {isAnchorRoute && anchorBuild ? (
        <BuildWorkspaceNav build={anchorBuild} />
      ) : (
        <header className="compare-topbar">
          <div className="compare-topbar-inner">
            <Link to="/" className="btn btn-sm btn-ghost"><ArrowLeft size={14} aria-hidden="true" /> Builds</Link>
            <span className="compare-topbar-title">Compare</span>
            <span className="compare-topbar-note">
              Up to {MAX_COMPARE} builds · {builds.length} saved + {sharedRecords.length} shared
            </span>
          </div>
        </header>
      )}
      <div className="sim-page">
        <header className="sim-head">
          <div>
            <div className="eyebrow">Compare · same simulator, same assumptions</div>
            <h1>{isAnchorRoute && anchorBuild ? `Compare ${anchorBuild.name || 'build'}` : 'Compare builds'}</h1>
            <p>{heroCopy}</p>
          </div>
          <div className="sim-head-actions compare-head-actions">
            <button type="button" className="btn btn-sm" onClick={openShare} aria-label="Share comparison">
              <Share2 size={14} aria-hidden="true" /> Share
            </button>
            <button type="button" className="btn btn-sm" onClick={() => void copyMarkdown()} aria-label="Copy compare report as Markdown">
              <Copy size={14} aria-hidden="true" /> Copy Markdown
            </button>
            <button type="button" className="btn btn-sm" onClick={exportCsv} aria-label="Export compare report as CSV">
              <Download size={14} aria-hidden="true" /> Export CSV
            </button>
            <button type="button" className="btn btn-sm" onClick={printReport} aria-label="Print or save compare as PDF">
              <Printer size={14} aria-hidden="true" /> Print / Save PDF
            </button>
            {!isAnchorRoute && (
              <Link to="/" className="btn btn-sm btn-ghost"><ArrowLeft size={14} aria-hidden="true" /> All builds</Link>
            )}
          </div>
        </header>

        {/* Compact print-only header (names/origins, scenario, options, snapshot/date, coverage warning). */}
        <div className="compare-print-head" aria-hidden="true">
          <div className="compare-print-title">Siralim Atlas · Compare builds</div>
          <div className="compare-print-line">
            <strong>Builds:</strong>{' '}
            {entries.length === 0 ? 'None selected' : entries.map((entry, i) => (
              <Fragment key={entry.key}>
                {i > 0 ? ' | ' : ''}
                {entry.name} ({entry.record
                  ? `Shared build · ${sharedSpecLabel(entry.record)} · submitted by ${sharedAuthorName(entry.record)}${entry.record.experimental ? ' · experimental' : ''}`
                  : `Saved build · ${specNameForBuild(entry.build, index)}${originIdForEntry(data, entry) ? ` · based on shared build ${sharedIdLabel(data, entry)}` : ''}`})
              </Fragment>
            ))}
          </div>
          <div className="compare-print-line">
            <strong>Scenario:</strong> {scenario.label} — {scenario.detail}{isClear && targetHp != null ? ` · Target HP ${formatDamage(targetHp)}` : ''}
          </div>
          <div className="compare-print-line"><strong>Settings:</strong> {settingsSummaryLine}{linkSettingsActive ? ' · settings snapshot from link' : ''}</div>
          <div className="compare-print-line">
            <strong>Data snapshot:</strong> {data.meta.snapshot} · Printed {new Date().toLocaleString('en-US')} · Saved builds stay on this device.
          </div>
          {showCaution && (
            <div className="compare-print-line compare-print-warning">
              <strong>Coverage warning:</strong> {cautionData.text} Current: {cautionData.values.map((v) => `${v.name} ${v.pct != null ? `${v.pct}%` : '—'}${v.modeled != null && v.total != null ? ` (${v.modeled}/${v.total} modeled${v.unmodeledCount ? `, ${v.unmodeledCount} unmodeled` : ''})` : ''}`).join('; ')}.
            </div>
          )}
          {failedEntries.length > 0 && (
            <div className="compare-print-line compare-print-warning">
              <strong>Evaluation errors:</strong> {failedEntries.map((entry) => `${entry.name}: ${evaluations.get(entry.key)?.error ?? 'error'}`).join(' | ')}
            </div>
          )}
        </div>

        <div className="compare-settings">
          <div className="compare-settings-bar">
            <button
              type="button"
              className="compare-settings-summary"
              aria-expanded={settingsOpen}
              aria-controls="compare-settings-body"
              onClick={() => setSettingsOpen((o) => !o)}
            >
              <span className="compare-settings-title">Scenario &amp; settings</span>
              <span className="compare-settings-meta">{settingsSummaryLine}</span>
              {scenarioWarnings.length > 0 && (
                <span className="compare-settings-warn" title={scenarioWarnings.join(' · ')}>
                  {scenarioWarnings.length} warning{scenarioWarnings.length === 1 ? '' : 's'}
                </span>
              )}
              <ChevronDown size={14} className="compare-settings-chevron" aria-hidden="true" />
            </button>
            <button
              type="button"
              className="btn btn-sm compare-settings-reset"
              onClick={resetSettings}
              title="Reset simulator settings to defaults (saved preferences revert to default values)"
              aria-label="Reset simulator settings to defaults"
            >
              <RotateCcw size={12} aria-hidden="true" /> Reset defaults
            </button>
          </div>
          <div id="compare-settings-body" className={`compare-settings-body${settingsOpen ? '' : ' is-collapsed'}`}>
            <SimSettingsPanel options={options} onChange={setSim} compact />
          </div>
        </div>

        {linkSettingsActive && (
          <div className="compare-link-banner" role="status">
            <Link2 size={14} aria-hidden="true" />
            <div className="compare-link-banner-body">
              <strong>Using settings from this link</strong>
              <span className="compare-link-banner-meta">{settingsSummaryLine} · nothing was saved to this device.</span>
            </div>
            <button type="button" className="btn btn-sm" onClick={useMySettings}>Use my settings</button>
          </div>
        )}
        {settingsInvalid && !linkSettingsActive && (
          <div className="compare-link-banner is-warn" role="status">
            <AlertTriangle size={14} aria-hidden="true" />
            <div className="compare-link-banner-body">
              <strong>Settings snapshot unreadable</strong>
              <span className="compare-link-banner-meta">The settings in this link couldn't be decoded — using saved simulator settings instead.</span>
            </div>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setSettingsInvalid(false)}>Dismiss</button>
          </div>
        )}

        <section className="compare-tray" aria-label="Compare tray">
          <div className="compare-tray-head">
            <div className="compare-tray-heading">
              <span className="eyebrow">Compare tray</span>
              <span className="compare-tray-count">{entries.length}/{MAX_COMPARE} selected</span>
            </div>
            <div className="compare-tray-actions">
              {builds.length >= 2 && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={compareMySavedBuilds}
                  title="Compare the most recently updated saved builds side by side"
                >
                  <Scale size={13} aria-hidden="true" /> Compare my saved builds
                </button>
              )}
              {canResetPicks && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => applyAutoFill(false)}
                  title={emptyLibrary
                    ? 'Reset picks and auto-fill the most recently updated saved builds'
                    : 'Reset picks and auto-fill relevant shared builds'}
                  aria-label={emptyLibrary
                    ? 'Reset picks and auto-fill saved builds'
                    : 'Reset picks and auto-fill suggested shared builds'}
                >
                  <RotateCcw size={13} aria-hidden="true" /> Reset picks
                </button>
              )}
              {entries.length > 0 && (
                <button
                  type="button"
                  className="btn btn-sm compare-clear-btn"
                  onClick={clearTray}
                  title="Clear all builds from the comparison tray"
                  aria-label="Clear comparison tray"
                >
                  <Trash2 size={13} aria-hidden="true" /> Clear tray
                </button>
              )}
            </div>
          </div>

          <div className="compare-picked" aria-label="Selected builds">
            {entries.map((entry, i) => {
              const isAnchorSlot = i === 0;
              const isEmbedded = entry.source === 'mine' && embeddedIds.has(entry.build.id);
              const rec = entry.record;
              const state = evaluations.get(entry.key);
              const coverageInfo = state?.result
                ? coverageInfoFromSummary(state.result.coverage)
                : (rec ? coverageInfoForRecord(rec, data, index, options) : coverageInfoForBuild(entry.build, data, index, options));
              const coveragePct = coverageInfo?.pct ?? null;
              const suggestion = suggestionByKey.get(entry.key);
              const reasons = cardReasons(entry, suggestion, coveragePct);
              const reviewer = rec ? sharedReviewerName(rec) : '';
              const sourceBadge = entry.source === 'mine'
                ? { text: 'Saved build', cls: 'is-mine' }
                : { text: 'Shared build', cls: 'is-shared' };
              const meta = rec ? sharedMeta(rec) : savedMeta(entry, index, data);
              return (
                <article
                  className={`compare-chip is-slot-${i}${isAnchorSlot ? ' is-anchor' : ''}${state?.error ? ' is-error' : ''}`}
                  key={entry.key}
                  aria-label={`${isAnchorSlot ? 'Starting build' : `Slot ${i + 1}`}: ${entry.name}`}
                >
                  <div className="compare-chip-head">
                    <div className="compare-badges">
                      {isAnchorSlot && <span className="compare-badge is-anchor">Starting build</span>}
                      <span className={`compare-badge ${sourceBadge.cls}`}>{sourceBadge.text}</span>
                      {isEmbedded && (
                        <span className="compare-badge is-embedded" title="Embedded share-code snapshot from a link — not saved on this device">
                          <Link2 size={10} aria-hidden="true" /> Link copy
                        </span>
                      )}
                      {rec && (
                        <span
                          className="compare-badge is-approved"
                          title={`Approved build · Reviewed & approved by ${reviewer}`}
                        >
                          <ShieldCheck size={11} aria-hidden="true" /> Approved build
                        </span>
                      )}
                      {rec?.experimental && (
                        <span className="compare-badge is-experimental" title="Submitter flagged experimental">Experimental</span>
                      )}
                    </div>
                    <div className="compare-chip-actions">
                      <button
                        type="button"
                        className="btn btn-sm compare-swap-btn"
                        onClick={() => openPicker({ mode: 'swap', index: i })}
                        aria-label={`Swap ${entry.name}`}
                        title="Swap this build"
                      >
                        <ArrowLeftRight size={12} aria-hidden="true" /> Swap
                      </button>
                      <button
                        type="button"
                        className="icon-btn compare-remove-btn"
                        onClick={() => removeEntry(entry)}
                        aria-label={`Remove ${entry.name} from comparison`}
                        title="Remove"
                      >
                        <X size={14} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                  <div className="compare-chip-body">
                    <strong className="compare-chip-title">{entry.name}</strong>
                    <span className="compare-chip-meta">{meta}</span>
                    {isEmbedded && (
                      <span className="compare-chip-embedded-note">
                        Shared link copy · not in Saved builds
                      </span>
                    )}
                    {rec && (
                      <span className="compare-chip-review">Reviewed &amp; approved by {reviewer}</span>
                    )}
                    {state?.error && (
                      <span className="compare-chip-warn is-error"><AlertTriangle size={11} aria-hidden="true" /> Evaluation error — see column note</span>
                    )}
                    {state?.empty && (
                      <span className="compare-chip-warn">
                        <Info size={11} aria-hidden="true" /> No creatures yet
                        {entry.source === 'mine' && !isEmbedded && <> · <Link to={`/build/${entry.build.id}`}>Edit</Link></>}
                      </span>
                    )}
                    {reasons.length > 0 && (
                      <div className="compare-reasons" aria-label="Why this build is relevant">
                        {reasons.map((reason) => <span className="compare-reason" key={reason}>{reason}</span>)}
                      </div>
                    )}
                    {rec ? (
                      <div className="compare-chip-links">
                        <SharedLinks record={rec} />
                        <button
                          type="button"
                          className="compare-link-btn compare-save-copy-btn"
                          onClick={() => saveCopy(entry)}
                          title="Save a copy to Saved builds (keeps shared origin)"
                        >
                          <Copy size={11} aria-hidden="true" /> Save a copy
                        </button>
                      </div>
                    ) : isEmbedded ? (
                      <div className="compare-chip-links">
                        <button
                          type="button"
                          className="compare-link-btn compare-save-copy-btn"
                          onClick={() => saveCopy(entry)}
                          title="Save this shared link copy to Saved builds"
                        >
                          <Copy size={11} aria-hidden="true" /> Save a copy
                        </button>
                      </div>
                    ) : (
                      <div className="compare-chip-links compare-chip-direct-links">
                        <Link to={`/build/${entry.build.id}`}>Edit</Link>
                        <Link to={`/build/${entry.build.id}/numbers`}><BarChart3 size={11} aria-hidden="true" /> Numbers</Link>
                        <Link to={`/build/${entry.build.id}/playbook`}><FileText size={11} aria-hidden="true" /> Playbook</Link>
                        <Link to={`/build/${entry.build.id}/optimize`}><FlaskConical size={11} aria-hidden="true" /> Optimize</Link>
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
            {entries.length === 0 ? (
              <button
                type="button"
                className="compare-add-card is-wide"
                onClick={() => openPicker({ mode: 'add' })}
                aria-label="Add a build to compare"
              >
                <Plus size={16} aria-hidden="true" />
                <span className="compare-add-title">Add build</span>
                <span className="compare-add-sub">{addSub}</span>
              </button>
            ) : (
              Array.from({ length: Math.max(0, MAX_COMPARE - entries.length) }).map((_, k) => {
                const slotIndex = entries.length + k;
                return (
                  <button
                    type="button"
                    className="compare-add-card"
                    key={`add-${slotIndex}`}
                    onClick={() => openPicker({ mode: 'add' })}
                    aria-label={`Add build to slot ${slotIndex + 1}`}
                  >
                    <Plus size={16} aria-hidden="true" />
                    <span className="compare-add-title">Add build</span>
                    <span className="compare-add-sub">{addSub}</span>
                  </button>
                );
              })
            )}
          </div>
        </section>

        <RecoveryBanner
          diagnostics={diagnostics}
          onDismiss={() => setDiagnostics([])}
          onAdd={() => openPicker({ mode: 'add' })}
          onAutoFill={builds.length > 0 || sharedRecords.length > 0 ? () => applyAutoFill(false) : undefined}
        />

        {showCaution && (
          <div className="compare-caution" role="note">
            <AlertTriangle size={14} aria-hidden="true" />
            <div className="compare-caution-body">
              <div className="compare-caution-values" aria-label="Modeled coverage per build">
                <span className="compare-caution-label">Modeled coverage:</span>
                {cautionData.values.map((value, i) => (
                  <span className="compare-cov-item" key={`${value.name}-${i}`}>
                    <span className="compare-cov-name">{value.name}</span>{' '}
                    <strong>{value.pct != null ? `${value.pct}%` : '—'}</strong>
                    {value.modeled != null && value.total != null && (
                      <span className="compare-cov-detail">
                        ({value.modeled}/{value.total} modeled
                        {value.unmodeledCount > 0
                          ? ` · ${value.unmodeledCount} unmodeled${value.unmodeledSample ? `: ${value.unmodeledSample}${value.unmodeledCount > 3 ? '…' : ''}` : ''}`
                          : ' · 0 unmodeled'}
                        )
                      </span>
                    )}
                  </span>
                ))}
                <a className="compare-caution-link" href="#compare-coverage">Coverage details ↓</a>
              </div>
              <span>{cautionData.text}</span>
            </div>
            {hasSharedSuggestions && (
              <button
                type="button"
                className="btn btn-sm btn-gold compare-prefer-btn"
                onClick={() => applyAutoFill(true)}
                title="Keep the starting build and fill the other slots with relevant shared builds with higher modeled coverage"
              >
                <Sparkles size={12} aria-hidden="true" /> Prefer higher coverage
              </button>
            )}
          </div>
        )}

        {failedEntries.length > 0 && (
          <div className="compare-alert" role="note">
            <AlertTriangle size={14} aria-hidden="true" />
            <div className="compare-alert-body">
              {failedEntries.map((entry) => (
                <div key={entry.key}>
                  <strong>{entry.name}</strong>: {evaluations.get(entry.key)?.error}
                </div>
              ))}
            </div>
          </div>
        )}

        {entries.length === 0 ? (
          <div className="sim-empty">
            {nothingAtAll ? (
              <EmptyState
                icon={<Scale size={20} />}
                title="Nothing to compare yet"
                action={(
                  <div className="compare-empty-actions">
                    <button type="button" className="btn btn-primary" onClick={openNewBuild}>
                      <Plus size={14} aria-hidden="true" /> Create build
                    </button>
                    <Link to="/?import=1" className="btn"><Upload size={14} aria-hidden="true" /> Import build</Link>
                    <Link to="/submit" className="btn">Submit a build</Link>
                  </div>
                )}
              >
                No saved or shared builds are available yet. Create a build, import a build file or share code, or submit a build for review.
              </EmptyState>
            ) : (
              <EmptyState
                icon={<Scale size={20} />}
                title={trayCleared ? 'Comparison tray is empty' : 'No builds selected yet'}
                action={(
                  <div className="compare-empty-actions">
                    <button type="button" className="btn btn-primary" onClick={() => applyAutoFill(false)}>
                      <Sparkles size={14} aria-hidden="true" /> Auto-fill picks
                    </button>
                    {builds.length >= 2 && (
                      <button type="button" className="btn" onClick={compareMySavedBuilds}>
                        <Scale size={14} aria-hidden="true" /> Compare my saved builds
                      </button>
                    )}
                    <button type="button" className="btn" onClick={() => openPicker({ mode: 'add' })}>
                      <Plus size={14} aria-hidden="true" /> Add build
                    </button>
                    <button type="button" className="btn" onClick={openNewBuild}>
                      New build
                    </button>
                  </div>
                )}
              >
                {trayCleared
                  ? 'The tray was cleared. Add builds manually, auto-fill picks, or undo from the toast.'
                  : emptyLibrary
                    ? builds.length > 1
                      ? 'Auto-fill picks the most recently updated saved builds, or add a build manually.'
                      : 'Auto-fill picks the saved build, or add a build manually.'
                    : 'Auto-fill picks a starting build and relevant shared builds, or add a build manually.'}
              </EmptyState>
            )}
          </div>
        ) : (
          <>
            {entries.length < 2 && (
              <div className="sim-panel-note compare-single-note">
                <Info size={13} aria-hidden="true" /> Add at least one more build to see side-by-side leaders per metric. The starting build is already evaluated.
              </div>
            )}

            <section className="compare-panel compare-metrics-panel" aria-label="Metric comparison">
              <div className="compare-panel-head">
                <div>
                  <h2>Metrics</h2>
                  <div className="compare-scenario-line">
                    <span>{scenario.label}</span>
                    <span className="compare-scenario-detail">{scenario.detail}</span>
                    {isClear && targetHp != null && (
                      <span className="compare-scenario-target">Target HP {formatDamage(targetHp)}</span>
                    )}
                  </div>
                </div>
                {leadText && <div className="compare-lead">{leadText}</div>}
              </div>

              {entries.length >= 2 && (
                <div className="compare-viewbar" role="group" aria-label="Comparison display options">
                  <button
                    type="button"
                    className={`btn btn-sm compare-toggle${showDeltas ? ' is-active' : ''}`}
                    aria-pressed={showDeltas}
                    onClick={() => setShowDeltas((v) => !v)}
                    title="Show change vs the starting build in every metric cell"
                  >
                    Δ Deltas vs starting build
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm compare-toggle${showDiffOnly ? ' is-active' : ''}`}
                    aria-pressed={showDiffOnly}
                    onClick={() => setShowDiffOnly((v) => !v)}
                    title="Show only party and team-plan rows that differ from the starting build"
                  >
                    <ArrowLeftRight size={12} aria-hidden="true" /> Differences only
                  </button>
                </div>
              )}

              <div className="compare-mobile-builds" aria-hidden="true">
                {entries.map((entry, i) => (
                  <div className="compare-mobile-build" key={entry.key}>
                    <span className="compare-mobile-build-name">{entry.name}</span>
                    <span className="compare-mobile-build-meta">
                      {entry.source === 'library' ? 'Shared build' : 'Saved build'}
                      {entries.length >= 2 && leadSummary.totalOutcome > 0 ? ` · ${columnLeadLabel(leadSummary, i)}` : ''}
                    </span>
                  </div>
                ))}
              </div>

              <div className="sim-table-wrap compare-table-wrap compare-metrics-wrap" tabIndex={0} role="group" aria-label="Metric comparison table; scroll horizontally for more columns">
                <table className="sim-table compare-table compare-metrics-table">
                  <thead>
                    <tr>
                      <th scope="col">Metric</th>
                      {entries.map((entry, i) => {
                        const state = evaluations.get(entry.key);
                        const isEmbedded = entry.source === 'mine' && embeddedIds.has(entry.build.id);
                        return (
                          <th scope="col" key={entry.key}>
                            <div className="compare-th-name">{entry.name}</div>
                            <span className="compare-th-sub">
                              {entry.source === 'library' ? 'Shared build' : isEmbedded ? 'Shared link copy' : 'Saved build'}
                              {entries.length >= 2 && leadSummary.totalOutcome > 0 ? ` · ${columnLeadLabel(leadSummary, i)}` : ''}
                            </span>
                            {state?.error && (
                              <span className="compare-col-alert is-error" title={state.error}>
                                <AlertTriangle size={11} aria-hidden="true" /> Evaluation error
                              </span>
                            )}
                            {state?.empty && (
                              <span className="compare-col-alert">
                                <Info size={11} aria-hidden="true" /> No creatures
                                {entry.source === 'mine' && !isEmbedded && <> · <Link to={`/build/${entry.build.id}`}>Edit</Link></>}
                              </span>
                            )}
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody>
                    {metricGroups.map((group) => (
                      <Fragment key={group.key}>
                        <tr className="compare-group-row">
                          <th scope="colgroup" colSpan={entries.length + 1}>{group.label}</th>
                        </tr>
                        {group.rows.map((row) => (
                          <tr key={row.key} data-metric={row.key} className={`compare-metric-row compare-metric-${row.key}${row.grade !== 'outcome' ? ' is-secondary' : ''}`}>
                            <th scope="row">{row.label}</th>
                            {entries.map((entry, i) => {
                              const state = evaluations.get(entry.key);
                              const cell = row.cells[i];
                              const isBest = row.bestIndices.includes(i);
                              const classes = [
                                isBest ? 'is-best' : '',
                                row.isTie && isBest ? 'is-tied' : '',
                                row.dir !== 'none' ? 'num' : '',
                                state?.error ? 'is-error-cell' : '',
                                state?.empty ? 'is-empty-cell' : '',
                              ].filter(Boolean).join(' ');
                              return (
                                <td key={entry.key} data-label={entry.name} className={classes || undefined} title={state?.error ?? undefined}>
                                  <span className="compare-cell-value">
                                    <span className="compare-cell-text">{cell?.text ?? '—'}</span>
                                    {isBest && (
                                      <span className={`compare-best-badge${row.isTie ? ' is-tied' : ''}`}>
                                        <CheckCircle2 size={12} className="compare-best-icon" aria-hidden="true" />
                                        <span>{row.isTie ? 'Best · tied' : 'Best'}</span>
                                      </span>
                                    )}
                                    {showDeltas && i > 0 && cell?.delta && (
                                      <span className={`compare-delta is-${cell.delta.tone}`} title={`Change vs starting build (${entries[0]?.name ?? ''})`}>
                                        {cell.delta.text}
                                      </span>
                                    )}
                                  </span>
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </Fragment>
                    ))}
                    <tr className="compare-group-row">
                      <th scope="colgroup" colSpan={entries.length + 1}>Turn detail &amp; order</th>
                    </tr>
                    <tr className="compare-metric-row compare-turns-row">
                      <th scope="row">Damage per turn</th>
                      {entries.map((entry) => {
                        const state = evaluations.get(entry.key);
                        const r = state?.result;
                        return (
                          <td key={entry.key} data-label={entry.name} className={`compare-turns${state?.error ? ' is-error-cell' : ''}`} title={state?.error ?? undefined}>
                            {r ? (
                              <ol className="compare-turn-list" aria-label={`${entry.name} damage per turn`}>
                                {r.expected.damagePerTurn.map((d, ti) => (
                                  <li key={ti} className="compare-turn-token">
                                    <span className="compare-turn-label">T{ti + 1}</span>
                                    <span className="compare-turn-value">{formatDamage(d)}</span>
                                  </li>
                                ))}
                              </ol>
                            ) : (state?.error ? 'Error' : '—')}
                          </td>
                        );
                      })}
                    </tr>
                    <tr className="compare-metric-row compare-order-row">
                      <th scope="row">Party order</th>
                      {entries.map((entry) => {
                        const state = evaluations.get(entry.key);
                        const r = state?.result;
                        return (
                          <td key={entry.key} data-label={entry.name} className={`compare-order${state?.error ? ' is-error-cell' : ''}`} title={state?.error ?? undefined}>
                            {r ? (
                              <ol className="compare-order-list" aria-label={`${entry.name} party order`}>
                                {r.expected.combatants.filter((c) => c.side === 'ally').map((c, ci) => (
                                  <li key={`${c.slot}-${c.name}-${ci}`}>
                                    <span className="compare-order-slot">{c.slot != null ? `S${c.slot + 1}` : `${ci + 1}.`}</span>
                                    <span>{c.name}{c.artifact ? ` · ${c.artifact}` : ''}</span>
                                  </li>
                                ))}
                              </ol>
                            ) : (state?.error ? 'Error' : '—')}
                          </td>
                        );
                      })}
                    </tr>
                  </tbody>
                </table>
              </div>

              <details className="compare-definitions">
                <summary><Info size={13} aria-hidden="true" /> Metric definitions &amp; how leaders work</summary>
                <div className="compare-definitions-body">
                  <p className="compare-definitions-note">
                    Leads count only outcome metrics with at least two evaluated builds. Tied best values show <strong>Best · tied</strong> on every tied build and count as ties, never as leads. N/A means fewer than two builds have a comparable value. Modeled coverage is plan quality and Acts first is information only — neither ever counts toward leads.
                  </p>
                  {metricGroups.map((group) => (
                    <div key={group.key} className="compare-definitions-group">
                      <h3>{group.label}</h3>
                      <dl>
                        {group.rows.map((row) => (
                          <Fragment key={row.key}>
                            <dt>{row.label}{row.grade !== 'outcome' ? <span className="compare-def-tag">{row.grade === 'quality' ? 'plan quality · not scored' : 'info · not scored'}</span> : null}</dt>
                            <dd>{row.definition}</dd>
                          </Fragment>
                        ))}
                      </dl>
                    </div>
                  ))}
                  <p className="compare-definitions-note">
                    Deltas compare each build against the starting build (slot 1): percentages for damage, Speed and healing; percentage points for HP and coverage; turns saved for turns; absolute differences for deaths, waves and overkill. Zero or unavailable baselines fall back to absolute text or no delta.
                  </p>
                </div>
              </details>
            </section>

            {sourceComparison.rows.length > 0 && (
              <section className="compare-panel" aria-label="Damage source comparison">
                <div className="compare-panel-head">
                  <div>
                    <h2>Damage by source</h2>
                    <p className="compare-panel-sub">Union of every source across these builds with kind labels and per-build totals.</p>
                  </div>
                  {hasMoreSources && (
                    <button
                      type="button"
                      className="btn btn-sm compare-show-all-btn"
                      onClick={() => setShowAllSources((v) => !v)}
                    >
                      {showAllSources ? `Show top ${SOURCE_ROW_LIMIT}` : `Show all (${sourceComparison.rows.length})`}
                    </button>
                  )}
                </div>
                <p className="compare-scroll-hint" aria-hidden="true">Swipe sideways to see every build →</p>
                <div className="sim-table-wrap compare-table-wrap" tabIndex={0} role="group" aria-label="Damage source comparison table; scroll horizontally for more columns">
                  <table className="sim-table compare-table compare-source-table">
                    <thead>
                      <tr>
                        <th scope="col">Source</th>
                        {entries.map((entry) => <th scope="col" key={entry.key}>{entry.name}</th>)}
                      </tr>
                    </thead>
                    <tbody>
                      {visibleSourceRows.map((sourceRow) => {
                        const amounts = sourceRow.cells.map((cell) => (cell ? cell.amount : null));
                        const max = sourceRow.max;
                        const maxCount = max > 0 ? amounts.filter((v) => v === max).length : 0;
                        return (
                          <tr key={sourceRow.source}>
                            <th scope="row" className="compare-source-th">
                              <span className="compare-source-name">{sourceRow.source}</span>
                              <span className="compare-source-kind">{sourceKindLabel(sourceRow.kind)}</span>
                            </th>
                            {sourceRow.cells.map((cell, i) => {
                              const isBest = !!cell && max > 0 && cell.amount === max;
                              const tied = isBest && maxCount > 1;
                              return (
                                <td key={entries[i].key} className={`num${isBest ? ' is-best' : ''}${tied ? ' is-tied' : ''}`}>
                                  {cell ? (
                                    <span className="compare-cell-value">
                                      <span className="compare-cell-text">{formatDamage(cell.amount)} · {cell.pct}%</span>
                                      {isBest && (
                                        <span className={`compare-best-badge${tied ? ' is-tied' : ''}`}>
                                          <CheckCircle2 size={12} className="compare-best-icon" aria-hidden="true" />
                                          <span>{tied ? 'Best · tied' : 'Best'}</span>
                                        </span>
                                      )}
                                    </span>
                                  ) : '—'}
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                      <tr className="compare-source-total">
                        <th scope="row">Total</th>
                        {sourceComparison.totals.map((total, i) => (
                          <td key={entries[i].key} className="num">{formatDamage(total)}</td>
                        ))}
                      </tr>
                    </tbody>
                  </table>
                </div>
                {!showAllSources && hasMoreSources && (
                  <p className="sim-panel-note compare-source-more">
                    Showing {visibleSourceRows.length} of {sourceComparison.rows.length} sources by total damage. <button type="button" className="link-btn" onClick={() => setShowAllSources(true)}>Show all</button>
                  </p>
                )}
              </section>
            )}

            <section className="compare-panel" aria-label="Party side by side">
              <div className="compare-panel-head">
                <div>
                  <h2>Party &amp; fusions</h2>
                </div>
                {showDiffOnly && <span className="compare-panel-flag"><ArrowLeftRight size={11} aria-hidden="true" /> Differences only vs {entries[0]?.name}</span>}
              </div>
              <p className="compare-scroll-hint" aria-hidden="true">Swipe sideways to see every build →</p>
              <div className="sim-table-wrap compare-table-wrap" tabIndex={0} role="group" aria-label="Party and fusions table; scroll horizontally for more columns">
                <table className="sim-table compare-table compare-party-table">
                  <thead>
                    <tr>
                      <th scope="col">Slot</th>
                      {entries.map((entry) => <th scope="col" key={entry.key}>{entry.name}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {[0, 1, 2, 3, 4, 5].map((si) => {
                      const rowChanged = entries.some((entry) => slotIsChanged(entry.key, si));
                      if (showDiffOnly && !rowChanged) return null;
                      return (
                        <tr key={si}>
                          <th scope="row">{si + 1}</th>
                          {entries.map((entry) => {
                            const slot = (entry.build.party ?? [])[si];
                            const relic = (entry.build.relics ?? []).find((r) => r.bearer === si && r.relicId);
                            const changed = slotIsChanged(entry.key, si);
                            return (
                              <td key={entry.key} className={changed ? 'is-changed' : undefined}>
                                <SlotDetails slot={slot} relic={relic} index={index} />
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                    {showDiffOnly && !entries.some((entry) => [0, 1, 2, 3, 4, 5].some((si) => slotIsChanged(entry.key, si))) && (
                      <tr><td colSpan={entries.length + 1} className="compare-no-diff">No party differences from the starting build.</td></tr>
                    )}
                    <tr>
                      <th scope="row">Specialization</th>
                      {entries.map((entry) => (
                        <td key={entry.key}>
                          {specNameForBuild(entry.build, index)}
                          {entry.build.ascensionAllSpecs ? ' · ascension mode' : ''}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <th scope="row">Coverage &amp; gaps</th>
                      {entries.map((entry) => {
                        const state = evaluations.get(entry.key);
                        const r = state?.result;
                        const info = r ? coverageInfoFromSummary(r.coverage) : null;
                        return (
                          <td key={entry.key} className="compare-cov">
                            {r ? (
                              <a href="#compare-coverage" className="compare-cov-link" title="Open detailed coverage, unmodeled effects and assumptions below">
                                {coverageSummaryText(info)}
                              </a>
                            ) : state?.error ? 'Evaluation error' : state?.empty ? 'No creatures' : '—'}
                          </td>
                        );
                      })}
                    </tr>
                  </tbody>
                </table>
              </div>
              <p className="sim-panel-note compare-party-note">
                <Info size={12} aria-hidden="true" /> {hasSharedEntries ? 'Shared builds follow the submitted plan; ' : ''}Optional fields left blank — such as
                Artifact type/tier, Spell Gems, Cards or specialization perks — show as empty and produce lower modeled coverage rather than invented values.
              </p>
            </section>

            <section className="compare-panel" aria-label="Team and plan side by side">
              <div className="compare-panel-head">
                <div>
                  <h2>Team &amp; plan</h2>
                  <p className="compare-panel-sub">Specialization, ascension, Anointments, perk ranks, card targets, guild targets and build notes.</p>
                </div>
                {showDiffOnly && <span className="compare-panel-flag"><ArrowLeftRight size={11} aria-hidden="true" /> Differences only</span>}
              </div>
              <p className="compare-scroll-hint" aria-hidden="true">Swipe sideways to see every build →</p>
              <div className="sim-table-wrap compare-table-wrap" tabIndex={0} role="group" aria-label="Team and plan table; scroll horizontally for more columns">
                <table className="sim-table compare-table compare-team-table">
                  <thead>
                    <tr>
                      <th scope="col">Plan field</th>
                      {entries.map((entry) => <th scope="col" key={entry.key}>{entry.name}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {visibleTeamRows.map((row) => (
                      <tr key={row.key}>
                        <th scope="row">{row.label}</th>
                        {row.values.map((value, i) => (
                          <td key={entries[i].key} className={i > 0 && value !== row.values[0] ? 'is-changed' : undefined}>
                            {value}
                          </td>
                        ))}
                      </tr>
                    ))}
                    {displayNoTeamRows(visibleTeamRows, showDiffOnly) && (
                      <tr><td colSpan={entries.length + 1} className="compare-no-diff">No team or plan differences from the starting build.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="compare-panel compare-coverage-panel" id="compare-coverage" aria-label="Coverage and assumptions">
              <div className="compare-panel-head">
                <div>
                  <h2>Coverage &amp; assumptions</h2>
                  <p className="compare-panel-sub">Expand a build for modeled/unmodeled entries, rules, enemy coverage and assumptions. Coverage is plan quality and never counts toward outcome leads.</p>
                </div>
              </div>
              <div className="compare-cov-cards">
                {entries.map((entry) => {
                  const state = evaluations.get(entry.key);
                  const r = state?.result;
                  const info = coverageInfoFromSummary(r?.coverage);
                  const enemyCov = r?.enemyCoverage;
                  return (
                    <details className="compare-cov-card" key={entry.key}>
                      <summary className="compare-cov-card-summary">
                        <span className="compare-cov-card-name">{entry.name}</span>
                        <span className="compare-cov-card-meta">
                          {r
                            ? coverageSummaryText(info)
                            : state?.error ? 'Evaluation error' : state?.empty ? 'No creatures — not evaluated' : 'Not evaluated'}
                        </span>
                        <ChevronDown size={14} className="compare-cov-chevron" aria-hidden="true" />
                      </summary>
                      <div className="compare-cov-card-body">
                        {!r ? (
                          <p className="sim-panel-note">
                            {state?.error ?? (state?.empty ? 'Add creatures in Edit to evaluate this build.' : 'No result available.')}
                          </p>
                        ) : (
                          <>
                            <p className="compare-cov-summary-line">
                              <strong>{r.coverage.pct}% modeled</strong> · {r.coverage.modeled}/{r.coverage.total} active effects modeled · {r.coverage.ignored.length} unmodeled
                            </p>
                            {r.coverage.ignored.length > 0 && (
                              <div className="compare-cov-block">
                                <h4>Unmodeled effects ({r.coverage.ignored.length})</h4>
                                <ul className="sim-cov-list compare-cov-list">
                                  {r.coverage.ignored.map((name) => {
                                    const hit = r.coverage.entries.find((x) => !x.modeled && x.name === name);
                                    return (
                                      <li key={name}>
                                        <strong>{name}</strong>
                                        {hit?.slotLabel ? ` (${hit.slotLabel})` : ''}
                                        {hit?.ignored ? ` — ${hit.ignored}` : ''}
                                        {hit && hit.unmodeledParts && hit.unmodeledParts.length > 0 ? ` — ${hit.unmodeledParts.join('; ')}` : ''}
                                      </li>
                                    );
                                  })}
                                </ul>
                              </div>
                            )}
                            <div className="compare-cov-block">
                              <h4>Effect entries &amp; rules ({r.coverage.entries.length})</h4>
                              {r.coverage.entries.length === 0 ? (
                                <p className="sim-panel-note">No active effects in this build plan.</p>
                              ) : (
                                <ul className="sim-cov-list compare-cov-list">
                                  {r.coverage.entries.map((x, xi) => {
                                    const clauseBits = x.clauses && x.clauses.length > 0
                                      ? x.clauses.reduce<Record<string, number>>((acc, c) => { acc[c.tier] = (acc[c.tier] ?? 0) + 1; return acc; }, {})
                                      : null;
                                    return (
                                      <li key={`${x.kind}-${x.name}-${xi}`} className={x.modeled ? 'is-modeled' : 'is-unmodeled'}>
                                        <div className="compare-cov-entry-head">
                                          <strong>{x.name}</strong>
                                          <span className={`compare-cov-tier${x.modeled ? ' is-modeled' : ' is-unmodeled'}`}>{x.modeled ? 'modeled' : 'unmodeled'}</span>
                                          {x.slotLabel && <span className="compare-cov-slot">{x.slotLabel}</span>}
                                          {x.kind && <span className="compare-cov-kind">{x.kind}</span>}
                                        </div>
                                        {x.rules && x.rules.length > 0 && (
                                          <div className="compare-cov-rules">Rules: {x.rules.join('; ')}</div>
                                        )}
                                        {x.ignored && <div className="compare-cov-ignored">Reason: {x.ignored}</div>}
                                        {x.unmodeledParts && x.unmodeledParts.length > 0 && (
                                          <div className="compare-cov-ignored">Unmodeled parts: {x.unmodeledParts.join('; ')}</div>
                                        )}
                                        {x.assumptionIds && x.assumptionIds.length > 0 && (
                                          <div className="compare-cov-assumptions">Assumptions: {x.assumptionIds.join(', ')}</div>
                                        )}
                                        {clauseBits && (
                                          <div className="compare-cov-clauses">
                                            Clauses: {(['exact', 'approx', 'unmodeled'] as const).map((tier) => `${clauseBits[tier] ?? 0} ${tier}`).join(' · ')}
                                          </div>
                                        )}
                                      </li>
                                    );
                                  })}
                                </ul>
                              )}
                            </div>
                            {enemyCov && (enemyCov.total > 0 || enemyCov.ignored.length > 0) && (
                              <div className="compare-cov-block">
                                <h4>Enemy coverage — {enemyCov.pct}% modeled ({enemyCov.modeled}/{enemyCov.total})</h4>
                                {enemyCov.ignored.length > 0 ? (
                                  <p className="compare-cov-ignored">Unmodeled enemy effects ({enemyCov.ignored.length}): {enemyCov.ignored.join(', ')}</p>
                                ) : (
                                  <p className="sim-panel-note">All active enemy effects are modeled.</p>
                                )}
                              </div>
                            )}
                            <details className="sim-details compare-cov-assumptions">
                              <summary>Assumptions &amp; notes ({r.assumptions.length})</summary>
                              <ul>
                                {r.assumptions.map((line, i) => <li key={i}>{line}</li>)}
                              </ul>
                            </details>
                          </>
                        )}
                      </div>
                    </details>
                  );
                })}
              </div>
            </section>

            <p className="sim-panel-note compare-foot">
              <Info size={13} aria-hidden="true" /> Numbers come from the same deterministic simulator and options for every column. Open a build's Numbers
              tab for the full coverage list, per-effect rules, assumptions and turn log; builds with missing Artifact types, gems or perk ranks show lower
              modeled coverage and fewer simulated parts rather than invented ones.
            </p>
          </>
        )}
      </div>

      <Modal
        open={picker !== null}
        onClose={() => setPicker(null)}
        title={pickerTitle}
        subtitle={pickerSubtitle}
        size="md"
        className="compare-picker-modal"
        bodyClassName="compare-picker-body"
        footer={(
          <div className="compare-picker-foot">
            <span className="compare-picker-foot-note">Up to {MAX_COMPARE} builds side by side · starting build is slot 1</span>
            <button type="button" className="btn btn-sm" onClick={() => setPicker(null)}>Close</button>
          </div>
        )}
      >
        <div className="compare-picker-tabs" role="tablist" aria-label="Add a build to compare">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`compare-picker-tab-${tab.id}`}
              ref={(el) => { tabRefs.current[tab.id] = el; }}
              aria-selected={activeTab === tab.id}
              aria-controls="compare-picker-panel"
              tabIndex={activeTab === tab.id ? 0 : -1}
              className={`compare-picker-tab${activeTab === tab.id ? ' is-active' : ''}`}
              onClick={() => onPickerTabClick(tab.id)}
              onKeyDown={onTabKeyDown}
            >
              {tab.icon} {tab.label} <span className="compare-tab-count">({tab.count})</span>
            </button>
          ))}
        </div>

        <div
          id="compare-picker-panel"
          role="tabpanel"
          aria-labelledby={`compare-picker-tab-${activeTab}`}
          className="compare-picker-panel"
          tabIndex={0}
        >
          {activeTab === 'library' && (
            <div className="compare-picker-controls">
              <div className="compare-lib-filters">
                <div className="search-field">
                  <Search size={13} aria-hidden="true" />
                  <input
                    type="search"
                    placeholder="Search shared builds, submitters, tags, creatures…"
                    value={libQuery}
                    onChange={(e) => { setLibQuery(e.target.value); setLibLimit(LIB_PAGE_SIZE); }}
                    aria-label="Search shared builds"
                    autoFocus
                  />
                </div>
                <select
                  className="select select-sm"
                  value={libSpec}
                  onChange={(e) => { setLibSpec(e.target.value); setLibLimit(LIB_PAGE_SIZE); }}
                  aria-label="Filter shared builds by specialization"
                >
                  <option value="all">All specializations</option>
                  {specList.map((spec) => <option value={spec} key={spec}>{spec}</option>)}
                </select>
              </div>
              <div className="compare-picker-count">
                {sharedRows.length} matching shared build{sharedRows.length === 1 ? '' : 's'}
                {sharedBlockedCount > 0 ? ` · ${sharedBlockedCount} already included` : ''}
                {remainingShared > 0 ? ` · showing ${visibleSharedCount} of ${sharedRows.length}` : ''}
              </div>
            </div>
          )}

          {activeTab === 'mine' && (
            <div className="compare-picker-controls">
              <div className="compare-lib-filters">
                <div className="search-field">
                  <Search size={13} aria-hidden="true" />
                  <input
                    type="search"
                    placeholder="Search saved builds, specializations, creatures…"
                    value={myQuery}
                    onChange={(e) => setMyQuery(e.target.value)}
                    aria-label="Search saved builds"
                    autoFocus
                  />
                </div>
              </div>
              {myRows.length > 0 && (
                <div className="compare-picker-count">
                  {filteredMyRows.length} matching saved build{filteredMyRows.length === 1 ? '' : 's'}
                  {blockedMyRows.length > 0 ? ` · ${blockedMyRows.length} already included` : ''}
                </div>
              )}
            </div>
          )}

          <div className="compare-picker-list">
            {activeTab === 'suggested' && (
              orderedSuggestionRows.length === 0 ? (
                <p className="compare-picker-empty">No relevant shared builds found for this starting build.</p>
              ) : (
                orderedSuggestionRows.map(({ suggestion, availability }) => {
                  const rec = suggestion.record;
                  const reason = availability.ok ? null : availability.reason;
                  const reviewer = sharedReviewerName(rec);
                  const missing = rec.extras?.missing ?? [];
                  const info = pickerCoverageInfo[rec.id] ?? null;
                  return (
                    <div className={`compare-picker-row compare-suggest-row${availability.ok ? '' : ' is-disabled'}`} key={rec.id}>
                      <div className="compare-picker-main">
                        <div className="compare-picker-title-row">
                          <strong className="compare-picker-title">{rec.name}</strong>
                          <span className="compare-badge is-approved" title={`Approved build · Reviewed & approved by ${reviewer}`}>
                            <ShieldCheck size={11} aria-hidden="true" /> Approved build
                          </span>
                          {rec.experimental && (
                            <span className="compare-badge is-experimental" title="Submitter flagged experimental">Experimental</span>
                          )}
                        </div>
                        <span className="compare-picker-meta">{sharedMeta(rec)}</span>
                        <span className="compare-picker-facts">
                          <span className="compare-picker-origin">Origin: Shared library · Approved build</span>
                          <span className="compare-picker-coverage">Coverage: {pickerCoverageText(info)}</span>
                          <span className="compare-picker-missing">
                            {missing.length > 0 ? `Not specified: ${missing.join(', ')}` : 'Plan: nothing listed as missing'}
                          </span>
                        </span>
                        <SharedLinks record={rec} className="compare-picker-links" />
                        {reason && (
                          <span className="compare-picker-disabled-reason">
                            <Info size={12} aria-hidden="true" /> {reason}
                          </span>
                        )}
                        <span className="compare-reasons">
                          {suggestion.reasons.map((item) => <span className="compare-reason" key={item}>{item}</span>)}
                        </span>
                      </div>
                      {availability.ok ? (
                        <button
                          type="button"
                          className="btn btn-sm btn-gold"
                          onClick={() => pickCandidate(sharedEntry(rec))}
                          aria-label={`${pickerVerb} ${rec.name}`}
                        >
                          <Plus size={13} aria-hidden="true" /> {pickerVerb}
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled
                          aria-label={`${rec.name}: ${reason ?? 'Already included'}`}
                          title={reason ?? undefined}
                        >
                          <CheckCircle2 size={13} aria-hidden="true" /> In compare
                        </button>
                      )}
                    </div>
                  );
                })
              )
            )}

            {activeTab === 'library' && (
              shownSharedRows.length === 0 ? (
                <p className="compare-picker-empty">No shared builds match that search or filter.</p>
              ) : shownSharedRows.map(({ rec, availability }) => {
                const reason = availability.ok ? null : availability.reason;
                const reviewer = sharedReviewerName(rec);
                const missing = rec.extras?.missing ?? [];
                const info = pickerCoverageInfo[rec.id] ?? null;
                return (
                  <div className={`compare-picker-row compare-lib-row compare-shared-row${availability.ok ? '' : ' is-disabled'}`} key={rec.id}>
                    <div className="compare-picker-main">
                      <div className="compare-picker-title-row">
                        <strong className="compare-picker-title">{rec.name}</strong>
                        <span className="compare-badge is-approved" title={`Approved build · Reviewed & approved by ${reviewer}`}>
                          <ShieldCheck size={11} aria-hidden="true" /> Approved build
                        </span>
                        {rec.experimental && (
                          <span className="compare-badge is-experimental" title="Submitter flagged experimental">Experimental</span>
                        )}
                      </div>
                      <span className="compare-picker-meta">{sharedMeta(rec)}</span>
                      <span className="compare-picker-facts">
                        <span className="compare-picker-origin">Origin: Shared library · Approved build</span>
                        <span className="compare-picker-coverage">Coverage: {pickerCoverageText(info)}</span>
                        <span className="compare-picker-missing">
                          {missing.length > 0 ? `Not specified: ${missing.join(', ')}` : 'Plan: nothing listed as missing'}
                        </span>
                      </span>
                      <SharedLinks record={rec} className="compare-picker-links" />
                      {reason && (
                        <span className="compare-picker-disabled-reason">
                          <Info size={12} aria-hidden="true" /> {reason}
                        </span>
                      )}
                    </div>
                    {availability.ok ? (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => pickCandidate(sharedEntry(rec))}
                        aria-label={`${pickerVerb} ${rec.name}`}
                      >
                        <Plus size={13} aria-hidden="true" /> {pickerVerb}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled
                        aria-label={`${rec.name}: ${reason ?? 'Already included'}`}
                        title={reason ?? undefined}
                      >
                        <CheckCircle2 size={13} aria-hidden="true" /> In compare
                      </button>
                    )}
                  </div>
                );
              })
            )}

            {activeTab === 'mine' && (
              myRows.length === 0 ? (
                <div className="compare-picker-empty">
                  <p>No saved builds yet.</p>
                  <div className="compare-empty-actions">
                    <button type="button" className="btn btn-sm" onClick={openNewBuild}>New build</button>
                    <Link to="/?import=1" className="btn btn-sm" onClick={() => setPicker(null)}>Import build</Link>
                  </div>
                </div>
              ) : filteredMyRows.length === 0 ? (
                <p className="compare-picker-empty">No saved builds match that search.</p>
              ) : (
                <>
                  {availableMyRows.length === 0 && (
                    <p className="compare-picker-inline-note">
                      No other saved builds can join this comparison — already-included builds are shown below.
                    </p>
                  )}
                  {orderedMyRows.map(({ build, availability }) => {
                    const reason = availability.ok ? null : availability.reason;
                    const name = build.name || 'Untitled build';
                    const origin = sharedOriginOf(data, build);
                    const missing = missingPlanItems(build, index);
                    const info = pickerCoverageInfo[build.id] ?? null;
                    return (
                      <div className={`compare-picker-row compare-mine-row${availability.ok ? '' : ' is-disabled'}`} key={build.id}>
                        <div className="compare-picker-main">
                          <strong className="compare-picker-title">{name}</strong>
                          <span className="compare-picker-meta">{savedMetaForBuild(build, index, data)}</span>
                          <span className="compare-picker-facts">
                            <span className="compare-picker-origin">
                              Origin: {origin ? `Based on shared build · ${origin.name}` : 'Saved on this device'}
                            </span>
                            <span className="compare-picker-coverage">Coverage: {pickerCoverageText(info)}</span>
                            <span className="compare-picker-missing">
                              {missing.length > 0 ? `Missing plan: ${missing.join(', ')}` : 'Plan: no missing items detected'}
                            </span>
                          </span>
                          {reason && (
                            <span className="compare-picker-disabled-reason">
                              <Info size={12} aria-hidden="true" /> {reason}
                            </span>
                          )}
                        </div>
                        {availability.ok ? (
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => pickCandidate(myBuildEntry(build))}
                            aria-label={`${pickerVerb} ${name}`}
                          >
                            <Plus size={13} aria-hidden="true" /> {pickerVerb}
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-sm"
                            disabled
                            aria-label={`${name}: ${reason ?? 'Already included'}`}
                            title={reason ?? undefined}
                          >
                            <CheckCircle2 size={13} aria-hidden="true" /> In compare
                          </button>
                        )}
                      </div>
                    );
                  })}
                </>
              )
            )}

            {activeTab === 'library' && remainingShared > 0 && (
              <div className="compare-load-more-wrap">
                <button
                  type="button"
                  className="btn btn-sm compare-load-more"
                  onClick={() => setLibLimit((n) => n + LIB_PAGE_SIZE)}
                >
                  <Plus size={13} aria-hidden="true" /> Load more shared builds ({remainingShared} remaining)
                </button>
              </div>
            )}
          </div>
        </div>
      </Modal>

      <Modal
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        title="Share comparison"
        subtitle="Shared-only links by default. Saved builds stay on this device unless embedded as share codes."
        size="md"
        bodyClassName="compare-share-body"
      >
        <div className="compare-share-modal">
          <div className="compare-share-section">
            <h3 className="compare-share-heading">Entries</h3>
            {entries.length === 0 ? (
              <p className="compare-share-empty">No builds are selected — add builds before sharing.</p>
            ) : (
              <ul className="compare-share-entries">
                {entries.map((entry) => {
                  const status = shareResult.included.find((item) => item.key === entry.key)
                    ?? shareResult.omittedLocal.find((item) => item.key === entry.key);
                  const st = status?.status ?? 'omitted';
                  return (
                    <li key={entry.key} className={`compare-share-entry is-${st}`}>
                      <span className={`compare-badge ${entry.source === 'library' ? 'is-shared' : 'is-mine'}`}>
                        {entry.source === 'library' ? 'Shared build' : 'Saved build'}
                      </span>
                      <span className="compare-share-entry-name">{entry.name}</span>
                      <span className="compare-share-entry-status">
                        {st === 'shared'
                          ? 'Included · linked from shared library'
                          : st === 'embedded'
                            ? 'Included · embedded share code'
                            : 'Omitted · local-only saved build'}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="compare-share-options">
            {entries.some((entry) => entry.source === 'mine' && !embeddedIds.has(entry.build.id)) && (
              <label className="compare-share-option">
                <input
                  type="checkbox"
                  checked={includeSaved}
                  onChange={(e) => setIncludeSaved(e.target.checked)}
                  aria-label="Include saved builds as share codes"
                />
                <span className="compare-share-option-text">
                  <strong>Include saved builds as share codes ({entries.filter((entry) => entry.source === 'mine' && !embeddedIds.has(entry.build.id)).length})</strong>
                  <em>Embeds a read-only snapshot of each local saved build in the link. Recipients get a compare copy they can save, not a silent mine key.</em>
                </span>
              </label>
            )}
            <label className="compare-share-option">
              <input
                type="checkbox"
                checked={includeSettings}
                onChange={(e) => setIncludeSettings(e.target.checked)}
                aria-label="Include simulator settings snapshot"
              />
              <span className="compare-share-option-text">
                <strong>Include simulator settings snapshot</strong>
                <em>{settingsSummaryLine}. Recipients see a “Using settings from this link” banner and can switch to their own settings; nothing is saved to their device automatically.</em>
              </span>
            </label>
          </div>

          {shareResult.warnings.length > 0 && (
            <div className="compare-share-warning" role="note">
              <AlertTriangle size={14} aria-hidden="true" />
              <div>
                {shareResult.warnings.map((warning) => <div key={warning}>{warning}</div>)}
              </div>
            </div>
          )}

          <div className="compare-share-field">
            <label className="compare-share-label" htmlFor={shareUrlId}>Compare link {shareResult.picks.length === 0 ? '(no builds included)' : `(${shareResult.picks.length} build${shareResult.picks.length === 1 ? '' : 's'})`}</label>
            <textarea
              id={shareUrlId}
              ref={shareUrlRef}
              className="input compare-share-url"
              readOnly
              rows={3}
              value={shareResult.url}
              aria-label="Compare share link"
              onFocus={(e) => e.currentTarget.select()}
            />
            <div className="compare-share-actions">
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => void copyShareLink()}
                disabled={shareResult.picks.length === 0}
              >
                <Copy size={13} aria-hidden="true" /> Copy link
              </button>
              <button type="button" className="btn btn-sm" onClick={() => void copyMarkdown()}>
                <Copy size={13} aria-hidden="true" /> Copy Markdown
              </button>
              <button type="button" className="btn btn-sm" onClick={exportCsv}>
                <Download size={13} aria-hidden="true" /> Export CSV
              </button>
              <button type="button" className="btn btn-sm" onClick={printReport}>
                <Printer size={13} aria-hidden="true" /> Print / Save PDF
              </button>
            </div>
            {shareStatus && <div className="compare-share-status" role="status" aria-live="polite">{shareStatus}</div>}
            <p className="compare-share-note">
              Links carry picks (`b=`), the optional settings snapshot (`s=`) and embedded saved builds (`sc=`). They never include local-only keys silently.
            </p>
          </div>
        </div>
      </Modal>

      {notice && (
        <div className="toast compare-toast" role="status">
          <Info size={14} aria-hidden="true" />
          <span className="compare-toast-text">{notice.text}</span>
          {notice.link && (
            <Link to={notice.link.to} className="toast-link" onClick={() => setNotice(null)}>{notice.link.label}</Link>
          )}
          {notice.undo && (
            <button type="button" className="toast-undo" onClick={handleUndo}>
              <Undo2 size={13} aria-hidden="true" /> Undo
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function sharedIdLabel(data: AppData, entry: CompareEntry): string {
  const origin = entry.record ?? sharedOriginOf(data, entry.build);
  return origin?.name ?? 'shared build';
}

function displayNoTeamRows(rows: { key: string; values: string[] }[], showDiffOnly: boolean): boolean {
  if (showDiffOnly) return rows.length === 0;
  return rows.length === 0;
}
