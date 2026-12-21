import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowLeft, ArrowLeftRight, CheckCircle2, ExternalLink, Info, Plus, RotateCcw, Scale, Search, ShieldCheck, Sparkles, Trophy, Upload, X,
} from 'lucide-react';
import { useAppData } from '../../lib/data';
import { useBuild, useBuilds } from '../../lib/store';
import {
  defaultSharedAnchors,
  formatCompareKey,
  initialCompareSelection,
  loadComparePicks,
  myBuildEntry,
  parseCompareKey,
  parseCompareSearch,
  resolveCompareEntries,
  saveComparePicks,
  serializeCompareSearch,
  sharedEntry,
  suggestRelevantLibrary,
  type CompareEntry,
  type LibrarySuggestion,
} from '../../lib/compare';
import { sharedBuildById, sharedBuildsOf, sharedOriginOf, sharedSpecLabel } from '../../lib/sharedBuilds';
import { deriveParty } from '../../lib/sim/derive';
import { describeScenario, resolveSimScenario } from '../../lib/sim/scenarios';
import { evaluateBuild, formatDamage } from '../../lib/sim/evaluate';
import { loadSimOptions, saveSimOptions } from '../../lib/sim/settings';
import type { SimOptions, SimResult } from '../../lib/sim/types';
import type { AppData, Build, DataIndexes, PartySlot, RelicPlan, SharedBuildRecord } from '../../lib/types';
import { BuildWorkspaceNav } from '../build/BuildWorkspaceNav';
import { SimSettingsPanel } from '../sim/SimSettingsPanel';
import { EmptyState, Modal } from '../../components/ui';
import { formatNumber } from '../../lib/format';
import '../sim/sim.css';
import './compare.css';

const MAX_COMPARE = 3;
const COVERAGE_SHORTLIST = 32;
const MAX_LIBRARY_ROWS = 80;
const MAX_SUGGESTION_REASONS = 6;

type EvalState = { result: SimResult | null; error: string | null; empty: boolean };
type PickTab = 'suggested' | 'library' | 'mine';
type PickerState = { mode: 'add' } | { mode: 'swap'; index: number };
type MetricDir = 'max' | 'min' | 'none';
interface MetricRow {
  key: string;
  label: string;
  dir: MetricDir;
  raw: (number | null)[];
  text: string[];
}

// ---------------------------------------------------------------------------
// Coverage cache + shortlist computation
// ---------------------------------------------------------------------------

const coverageCaches = new WeakMap<object, Map<string, number | null>>();

function coverageCacheFor(index: DataIndexes): Map<string, number | null> {
  let cache = coverageCaches.get(index);
  if (!cache) {
    cache = new Map<string, number | null>();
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

function deriveCoveragePct(build: Build, data: AppData, index: DataIndexes, options: SimOptions): number | null {
  try {
    return deriveParty(build, data, index, options).coverage.pct;
  } catch {
    return null;
  }
}

function recordCoveragePct(
  record: SharedBuildRecord,
  data: AppData,
  index: DataIndexes,
  options: SimOptions,
  sig: string,
  cache: Map<string, number | null>,
): number | null {
  const key = `${sig}|r:${record.id}`;
  if (cache.has(key)) return cache.get(key) ?? null;
  const pct = deriveCoveragePct(record.build, data, index, options);
  cache.set(key, pct);
  return pct;
}

function buildCoveragePct(
  build: Build,
  data: AppData,
  index: DataIndexes,
  options: SimOptions,
  sig: string,
  cache: Map<string, number | null>,
): number | null {
  const key = `${sig}|b:${build.id}`;
  if (cache.has(key)) return cache.get(key) ?? null;
  const pct = deriveCoveragePct(build, data, index, options);
  cache.set(key, pct);
  return pct;
}

/**
 * Build a bounded modeled-coverage map for the anchor + its top base-similarity
 * candidates (plus any currently selected entries). Ranked coverage is memoized
 * per data index / options signature so re-renders stay cheap.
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
  const sig = coverageSignature(options);
  const cache = coverageCacheFor(index);

  const anchorPct = deriveCoveragePct(anchorBuild, data, index, options);
  if (anchorPct != null) {
    map[anchorBuild.id] = anchorPct;
    const origin = sharedOriginOf(data, anchorBuild);
    const originId = origin?.id ?? anchorBuild.originSharedId;
    if (originId) map[originId] = anchorPct;
  }

  const base = suggestRelevantLibrary(anchorBuild, data, index, COVERAGE_SHORTLIST, { preferCoverage: false });
  for (const suggestion of base) {
    const pct = recordCoveragePct(suggestion.record, data, index, options, sig, cache);
    if (pct != null) map[suggestion.record.id] = pct;
  }
  for (const entry of extraEntries) {
    if (entry.record) {
      const pct = recordCoveragePct(entry.record, data, index, options, sig, cache);
      if (pct != null) map[entry.record.id] = pct;
    } else {
      const pct = buildCoveragePct(entry.build, data, index, options, sig, cache);
      if (pct != null) {
        map[entry.build.id] = pct;
        const origin = sharedOriginOf(data, entry.build);
        const originId = origin?.id ?? entry.build.originSharedId;
        if (originId) map[originId] = pct;
      }
    }
  }
  return map;
}

// ---------------------------------------------------------------------------
// Persistence / initial picks
// ---------------------------------------------------------------------------

interface RoutePickArgs {
  id?: string;
  anchorBuild: Build | null;
  builds: Build[];
  data: AppData;
}

interface InitialPicksArgs extends RoutePickArgs {
  scope: string;
  index: DataIndexes;
  search: string;
  options: SimOptions;
}

/**
 * Resolve raw persisted keys (`b=` / sessionStorage) against the live store.
 * Per-build routes always keep the fixed anchor in slot 1; global routes keep the
 * helper's order and dedupe. Returns null when no key resolves to a live entry.
 * Retired `lib:` keys from the old collection resolve to nothing and are dropped here.
 */
function normalizeKeysForRoute(rawKeys: string[], args: RoutePickArgs): string[] | null {
  if (rawKeys.length === 0) return null;
  const { id, anchorBuild, builds, data } = args;
  if (id) {
    if (!anchorBuild) return null;
    const rawResolved = resolveCompareEntries(rawKeys, builds, data, MAX_COMPARE);
    if (rawResolved.length === 0) return null;
    const anchorKey = formatCompareKey('mine', anchorBuild.id);
    const combined = resolveCompareEntries([anchorKey, ...rawKeys], builds, data, MAX_COMPARE);
    return combined.length > 0 ? combined.map((entry) => entry.key) : null;
  }
  const resolved = resolveCompareEntries(rawKeys, builds, data, MAX_COMPARE);
  return resolved.length > 0 ? resolved.map((entry) => entry.key) : null;
}

/**
 * Auto-fill handled entirely by initialCompareSelection:
 * - empty shared collection: explicit anchor first, then latest updated saved builds;
 * - shared collection present: explicit anchor -> latest saved -> default shared anchor,
 *   then relevant shared suggestions only.
 */
function autoFillPicks(args: Pick<InitialPicksArgs, 'id' | 'anchorBuild' | 'builds' | 'data' | 'index' | 'options'>): string[] {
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

function resolveInitialPicks(args: InitialPicksArgs): string[] {
  const { id, scope, anchorBuild, builds, data, index, search, options } = args;
  if (id && !anchorBuild) return [];
  const routeArgs: RoutePickArgs = { id, anchorBuild, builds, data };

  const fromUrl = normalizeKeysForRoute(parseCompareSearch(search), routeArgs);
  if (fromUrl) return fromUrl;

  const fromSession = normalizeKeysForRoute(loadComparePicks(scope), routeArgs);
  if (fromSession) return fromSession;

  return autoFillPicks({ id, anchorBuild, builds, data, index, options });
}

// ---------------------------------------------------------------------------
// Presentation helpers
// ---------------------------------------------------------------------------

function avgSpeed(result: SimResult): number {
  const allies = result.expected.combatants.filter((c) => c.side === 'ally');
  if (!allies.length) return 0;
  return allies.reduce((s, c) => s + c.final.speed, 0) / allies.length;
}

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

function coverageShort(result: SimResult): string {
  const c = result.coverage;
  if (c.total === 0) return 'No active effects';
  return `${c.modeled}/${c.total} modeled (${c.pct}%)${c.ignored.length ? ` · unmodeled: ${c.ignored.slice(0, 3).join(', ')}${c.ignored.length > 3 ? '…' : ''}` : ''}`;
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

  const gemItems: { label: string; title: string }[] = [];
  for (const gem of slot.gems ?? []) {
    if (!gem?.spellId) continue;
    const spellName = index.spellById.get(gem.spellId)?.name ?? gem.spellId;
    const props: string[] = [];
    for (const pid of gem.propertyIds ?? []) {
      if (pid) props.push(index.gemPropById.get(pid)?.name ?? pid);
    }
    gemItems.push({
      label: `${spellName} (T${gem.tier}${props.length ? ` + ${props.length} prop${props.length === 1 ? '' : 's'}` : ''})`,
      title: props.length ? `${spellName} T${gem.tier}: ${props.join(', ')}` : `${spellName} T${gem.tier}`,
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
          <span className="compare-slot-gems">
            {gemItems.map((gem, gi) => (
              <span key={gi} title={gem.title}>{gem.label}{gi < gemItems.length - 1 ? ', ' : ''}</span>
            ))}
          </span>
        ) : <span>—</span>}
      </div>
      {relicText && <div className="compare-slot-row"><em>Relic</em><span>{relicText}</span></div>}
      {netherText && <div className="compare-slot-row"><em>Nether</em><span>{netherText}</span></div>}
    </div>
  );
}

function bestIndex(row: { dir: MetricDir; raw: (number | null)[] }): number {
  if (row.dir === 'none' || row.raw.every((v) => v == null)) return -1;
  let best = -1;
  let bestVal: number | null = null;
  row.raw.forEach((v, i) => {
    if (v == null) return;
    if (bestVal == null || (row.dir === 'max' ? v > bestVal : v < bestVal)) {
      bestVal = v;
      best = i;
    }
  });
  // Ties (or a single finite value) never get a winner badge.
  const finite = row.raw.filter((v) => v != null) as number[];
  if (finite.length < 2 || new Set(finite).size < 2) return -1;
  return best;
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export function ComparePage() {
  const { id } = useParams<{ id?: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const { data, index } = useAppData();
  const { builds, createBuild } = useBuilds();
  const anchorBuild = useBuild(id);
  const isBuildRoute = !!id;
  const scope = id ? `build:${id}` : 'global';
  const sharedRecords = useMemo(() => sharedBuildsOf(data), [data]);

  const [options, setOptions] = useState<SimOptions>(() => loadSimOptions());
  const setSim = (next: SimOptions) => { setOptions(next); saveSimOptions(next); };

  const [initial] = useState(() => resolveInitialPicks({
    id,
    scope,
    anchorBuild,
    builds,
    data,
    index,
    search: location.search,
    options,
  }));
  const [picks, setPicks] = useState<string[]>(initial);
  const picksRef = useRef(picks);
  picksRef.current = picks;
  // Tracks the last URL search string observed or written so replace navigations never loop back.
  const lastObservedSearchRef = useRef(location.search);

  const [picker, setPicker] = useState<PickerState | null>(null);
  const [pickerTab, setPickerTab] = useState<PickTab>('suggested');
  const [libQuery, setLibQuery] = useState('');
  const [myQuery, setMyQuery] = useState('');
  const [libSpec, setLibSpec] = useState('all');
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 2800);
    return () => window.clearTimeout(t);
  }, [notice]);

  const entries = useMemo(
    () => resolveCompareEntries(picks, builds, data, MAX_COMPARE),
    [picks, builds, data],
  );
  const anchorEntry = entries[0] ?? null;

  const defaultAnchorEntry = useMemo<CompareEntry | null>(() => {
    if (isBuildRoute) return anchorBuild ? myBuildEntry(anchorBuild) : null;
    if (builds.length === 0) {
      const [anchor] = defaultSharedAnchors(data, index, 1);
      return anchor ? sharedEntry(anchor) : null;
    }
    return initialCompareSelection({ myBuilds: builds, data, index, limit: 1 }).entries[0] ?? null;
  }, [isBuildRoute, anchorBuild, builds, data, index]);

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

  // React to external location.search changes on the same mounted route (history, shared links, manual URL edits).
  // Persistence writes update lastObservedSearchRef first, so this effect only sees outside changes.
  useEffect(() => {
    if (location.search === lastObservedSearchRef.current) return;
    lastObservedSearchRef.current = location.search;
    if (isBuildRoute && !anchorBuild) return;

    const routeArgs: RoutePickArgs = { id, anchorBuild, builds, data };
    const currentKeys = resolveCompareEntries(picksRef.current, builds, data, MAX_COMPARE).map((entry) => entry.key);
    const urlRaw = parseCompareSearch(location.search);
    let nextKeys: string[] | null = null;

    if (urlRaw.length > 0) nextKeys = normalizeKeysForRoute(urlRaw, routeArgs);
    if (!nextKeys) {
      const sessionRaw = loadComparePicks(scope);
      if (sessionRaw.length > 0) nextKeys = normalizeKeysForRoute(sessionRaw, routeArgs);
    }
    if (!nextKeys) {
      if (urlRaw.length === 0 && currentKeys.length > 0) {
        // Query cleared on the same route (e.g. top-nav Compare click): keep current picks and restore `b=`.
        nextKeys = currentKeys;
      } else {
        nextKeys = autoFillPicks({ id, anchorBuild, builds, data, index, options });
      }
    }

    const nextCanonical = resolveCompareEntries(nextKeys, builds, data, MAX_COMPARE).map((entry) => entry.key);
    if (nextCanonical.join('\u001f') !== currentKeys.join('\u001f')) {
      setPicks(nextCanonical);
      setPicker(null);
      saveComparePicks(scope, nextCanonical);
    }

    const canonicalSearch = serializeCompareSearch(nextCanonical);
    if (location.search !== canonicalSearch) {
      lastObservedSearchRef.current = canonicalSearch;
      navigate({ pathname: location.pathname, search: canonicalSearch }, { replace: true });
    }
    // Only external location.search changes trigger this sync; local actions are persisted by the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.search]);

  // Persist local pick changes to sessionStorage + URL `b=` query for this route scope.
  // Deliberately keyed on state/scope only (not location.search) so external URL changes never get overwritten.
  const resolvedKeys = entries.map((entry) => entry.key);
  const resolvedKeysKey = resolvedKeys.join('\u001f');
  useEffect(() => {
    if (isBuildRoute && !anchorBuild) return;
    const keys = resolvedKeysKey ? resolvedKeysKey.split('\u001f') : [];
    saveComparePicks(scope, keys);
    const nextSearch = serializeCompareSearch(keys);
    if (location.search !== nextSearch) {
      lastObservedSearchRef.current = nextSearch;
      navigate({ pathname: location.pathname, search: nextSearch }, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolvedKeysKey, scope, isBuildRoute, anchorBuild, navigate]);

  // Evaluations with explicit per-column error/empty states.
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

  const specList = useMemo(
    () => [...new Set(sharedRecords.map((rec) => sharedSpecLabel(rec)))].sort((a, b) => a.localeCompare(b)),
    [sharedRecords],
  );

  const selectedKeys = useMemo(() => new Set(entries.map((entry) => entry.key)), [entries]);

  const canResetPicks = useMemo(() => {
    if (sharedRecords.length === 0) {
      const selection = initialCompareSelection({
        anchor: isBuildRoute ? anchorBuild : undefined,
        myBuilds: builds,
        data,
        index,
        limit: MAX_COMPARE,
      });
      return selection.entries.length > 1;
    }
    return suggestions.length > 0;
  }, [sharedRecords.length, isBuildRoute, anchorBuild, builds, data, index, suggestions.length]);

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
      const build = builds.find((item) => item.id === parsed.id);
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
    const resolved = resolveCompareEntries(nextKeys, builds, data, Infinity);
    if (resolved.length === nextKeys.length && resolved.some((entry) => entry.key === candidateKey)) return { ok: true };
    return { ok: false, reason: 'Already included in comparison' };
  };

  const openPicker = (next: PickerState) => {
    setLibQuery('');
    setMyQuery('');
    setLibSpec('all');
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
    if (isBuildRoute && entry.key === anchorEntry?.key) return; // fixed starting build on build routes
    setPicks((prev) => {
      const current = resolveCompareEntries(prev, builds, data, MAX_COMPARE);
      return current.filter((item) => item.key !== entry.key).map((item) => item.key);
    });
    setNotice(`Removed ${entry.name}.`);
  };

  const pickCandidate = (entry: CompareEntry) => {
    const replacingIndex = picker?.mode === 'swap' ? picker.index : null;
    const availability = availabilityFor(entry.key, replacingIndex);
    if (!availability.ok) {
      setNotice(availability.reason);
      return;
    }
    setPicks((prev) => {
      const current = resolveCompareEntries(prev, builds, data, MAX_COMPARE);
      let nextKeys: string[];
      if (replacingIndex != null && replacingIndex < current.length) {
        nextKeys = current.map((item, i) => (i === replacingIndex ? entry.key : item.key));
      } else {
        if (current.length >= MAX_COMPARE) return prev;
        nextKeys = [...current.map((item) => item.key), entry.key];
      }
      return resolveCompareEntries(nextKeys, builds, data, MAX_COMPARE).map((item) => item.key);
    });
    setNotice(replacingIndex != null ? `Swapped in ${entry.name}.` : `Added ${entry.name}.`);
    setPicker(null);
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
    } else if (isBuildRoute && anchorBuild) {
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

    const canonical = resolveCompareEntries(nextKeys, builds, data, MAX_COMPARE).map((entry) => entry.key);
    setPicks(canonical);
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
    setNotice(message);
  };

  // -----------------------------------------------------------------------
  // Missing per-build anchor: useful empty state with ways out.
  // -----------------------------------------------------------------------
  if (isBuildRoute && !anchorBuild) {
    return (
      <div className="sim-page compare-missing-anchor">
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

  // -----------------------------------------------------------------------
  // Derived labels / picker data
  // -----------------------------------------------------------------------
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

  const evalRaw = (entry: CompareEntry, get: (result: SimResult) => number | null): number | null => {
    const result = evaluations.get(entry.key)?.result;
    return result ? get(result) : null;
  };
  const cellText = (entry: CompareEntry, get: (result: SimResult) => string): string => {
    const state = evaluations.get(entry.key);
    if (state?.result) return get(state.result);
    return state?.error ? 'Error' : '—';
  };
  const ttkOf = (result: SimResult): number | null => result.expected.clearTurns ?? result.expected.ttkTurns;

  const metricRows: MetricRow[] = [
    {
      key: 'exp',
      label: isClear ? 'Damage to clear' : 'Expected damage',
      dir: 'max',
      raw: entries.map((entry) => evalRaw(entry, (r) => r.expected.totalDamage)),
      text: entries.map((entry) => cellText(entry, (r) => formatDamage(r.expected.totalDamage))),
    },
    {
      key: 'best',
      label: 'Best-case damage',
      dir: 'max',
      raw: entries.map((entry) => evalRaw(entry, (r) => r.best.totalDamage)),
      text: entries.map((entry) => cellText(entry, (r) => formatDamage(r.best.totalDamage))),
    },
    {
      key: 'worst',
      label: 'Worst-case damage',
      dir: 'max',
      raw: entries.map((entry) => evalRaw(entry, (r) => r.worst.totalDamage)),
      text: entries.map((entry) => cellText(entry, (r) => formatDamage(r.worst.totalDamage))),
    },
    {
      key: 'ttk',
      label: isClear ? 'Turns to clear' : 'Turns to kill',
      dir: 'min',
      raw: entries.map((entry) => evalRaw(entry, (r) => {
        const turns = ttkOf(r);
        return turns != null ? turns : 9999;
      })),
      text: entries.map((entry) => cellText(entry, (r) => {
        const turns = ttkOf(r);
        return turns != null ? `${turns} turn${turns === 1 ? '' : 's'}` : `>${options.horizon}`;
      })),
    },
    {
      key: 'surv',
      label: 'Team HP left',
      dir: 'max',
      raw: entries.map((entry) => evalRaw(entry, (r) => r.expected.teamHpRemainingPct)),
      text: entries.map((entry) => cellText(entry, (r) => `${r.expected.teamHpRemainingPct}%`)),
    },
    {
      key: 'taken',
      label: 'Damage taken',
      dir: 'min',
      raw: entries.map((entry) => evalRaw(entry, (r) => r.expected.damageTaken)),
      text: entries.map((entry) => cellText(entry, (r) => formatDamage(r.expected.damageTaken))),
    },
    {
      key: 'heal',
      label: 'Healing done',
      dir: 'max',
      raw: entries.map((entry) => evalRaw(entry, (r) => r.expected.healingDone)),
      text: entries.map((entry) => cellText(entry, (r) => formatDamage(r.expected.healingDone))),
    },
    {
      key: 'deaths',
      label: 'Deaths',
      dir: 'min',
      raw: entries.map((entry) => evalRaw(entry, (r) => r.expected.deaths)),
      text: entries.map((entry) => cellText(entry, (r) => String(r.expected.deaths))),
    },
    {
      key: 'cons',
      label: 'Consistency (floor / expected)',
      dir: 'max',
      raw: entries.map((entry) => evalRaw(entry, (r) => (r.expected.totalDamage > 0 ? r.worst.totalDamage / r.expected.totalDamage : 0))),
      text: entries.map((entry) => cellText(entry, (r) => `${Math.round((r.worst.totalDamage / Math.max(1, r.expected.totalDamage)) * 100)}%`)),
    },
    {
      key: 'cov',
      label: 'Modeled coverage',
      dir: 'max',
      raw: entries.map((entry) => evalRaw(entry, (r) => r.coverage.pct)),
      text: entries.map((entry) => cellText(entry, (r) => `${r.coverage.pct}%`)),
    },
    {
      key: 'speed',
      label: 'Average party Speed',
      dir: 'max',
      raw: entries.map((entry) => evalRaw(entry, (r) => Math.round(avgSpeed(r)))),
      text: entries.map((entry) => cellText(entry, (r) => formatNumber(Math.round(avgSpeed(r))))),
    },
    {
      key: 'first',
      label: 'Acts first',
      dir: 'none',
      raw: entries.map(() => null),
      text: entries.map((entry) => cellText(entry, (r) => r.expected.firstActor ?? '—')),
    },
  ];

  if (isClear && entries.some((entry) => evaluations.get(entry.key)?.result?.expected.waves != null)) {
    metricRows.splice(4, 0, {
      key: 'waves',
      label: 'Waves cleared',
      dir: 'max',
      raw: entries.map((entry) => evalRaw(entry, (r) => {
        const waves = r.expected.waves;
        return waves != null ? r.expected.wavesCleared ?? 0 : null;
      })),
      text: entries.map((entry) => cellText(entry, (r) => {
        const waves = r.expected.waves;
        return waves != null ? `${r.expected.wavesCleared ?? 0}/${waves}` : '—';
      })),
    });
  }

  const bestByRow = metricRows.map((row) => bestIndex(row));
  const wins = entries.map(() => 0);
  metricRows.forEach((_, ri) => {
    const best = bestByRow[ri];
    if (best >= 0) wins[best] += 1;
  });
  const comparableMetrics = metricRows.filter(
    (row) => row.dir !== 'none' && row.raw.filter((v) => v != null).length >= 2,
  ).length;
  let leadText = '';
  if (entries.length >= 2) {
    if (comparableMetrics === 0) {
      leadText = 'No metrics with two evaluated columns yet.';
    } else {
      const maxWins = Math.max(...wins);
      const leaders = entries.filter((_, i) => wins[i] === maxWins);
      if (maxWins <= 0) leadText = `No clear winners across ${comparableMetrics} comparable metrics (ties or identical values).`;
      else if (leaders.length === 1) leadText = `${leaders[0].name} leads ${maxWins} of ${comparableMetrics} metrics`;
      else leadText = `Tied at ${maxWins} of ${comparableMetrics} metrics: ${leaders.map((entry) => entry.name).join(', ')}`;
    }
  }

  const breakdownSources = (() => {
    const totals = new Map<string, number>();
    for (const entry of entries) {
      const r = evaluations.get(entry.key)?.result;
      for (const b of r?.expected.breakdown ?? []) totals.set(b.source, Math.max(totals.get(b.source) ?? 0, b.amount));
    }
    return [...totals.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([source]) => source);
  })();

  const failedEntries = entries.filter((entry) => evaluations.get(entry.key)?.error);

  const coverageValues = entries.map((entry) => {
    const state = evaluations.get(entry.key);
    const pct = state?.result?.coverage.pct
      ?? (entry.record ? coverageMap[entry.record.id] : coverageMap[entry.build.id])
      ?? null;
    return { entry, pct: pct != null && Number.isFinite(pct) ? pct : null };
  });
  const knownCoverage = coverageValues.filter((item) => item.pct != null) as { entry: CompareEntry; pct: number }[];
  const coverageDiffers = knownCoverage.length >= 2
    && Math.max(...knownCoverage.map((item) => item.pct)) - Math.min(...knownCoverage.map((item) => item.pct)) >= 1;
  const showCaution = coverageDiffers;

  // -----------------------------------------------------------------------
  // Picker modal data
  // -----------------------------------------------------------------------
  const pickerTargetIndex = picker?.mode === 'swap' ? picker.index : null;
  const pickerVerb = picker?.mode === 'swap' ? 'Swap' : 'Add build';
  const pickerTitle = picker?.mode === 'swap'
    ? (picker.index === 0 ? 'Swap starting build' : `Swap build in slot ${picker.index + 1}`)
    : 'Add build to compare';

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
  const shownSharedRows = sharedRows.slice(0, MAX_LIBRARY_ROWS);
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

  return (
    <div className="compare-page">
      <div className="sr-only" aria-live="polite">
        {entries.length === 0
          ? 'No builds selected for comparison.'
          : `${entries.length} build${entries.length === 1 ? '' : 's'} selected: ${entries.map((entry) => entry.name).join(', ')}.`}
      </div>
      {isBuildRoute && anchorBuild ? (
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
            <h1>{isBuildRoute && anchorBuild ? `Compare ${anchorBuild.name || 'build'}` : 'Compare builds'}</h1>
            <p>{heroCopy}</p>
          </div>
          <div className="sim-head-actions">
            {!isBuildRoute && (
              <Link to="/" className="btn btn-sm btn-ghost"><ArrowLeft size={14} aria-hidden="true" /> All builds</Link>
            )}
          </div>
        </header>

        <SimSettingsPanel options={options} onChange={setSim} compact />

        <section className="compare-tray" aria-label="Compare tray">
          <div className="compare-tray-head">
            <div className="compare-tray-heading">
              <span className="eyebrow">Compare tray</span>
              <span className="compare-tray-count">{entries.length}/{MAX_COMPARE} selected</span>
            </div>
            <div className="compare-tray-actions">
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
            </div>
          </div>

          <div className="compare-picked" aria-label="Selected builds">
            {entries.map((entry, i) => {
              const isAnchorSlot = i === 0;
              const fixedAnchor = isBuildRoute && isAnchorSlot;
              const rec = entry.record;
              const state = evaluations.get(entry.key);
              const coveragePct = state?.result?.coverage.pct
                ?? (rec ? coverageMap[rec.id] : coverageMap[entry.build.id])
                ?? null;
              const covValue = coveragePct != null && Number.isFinite(coveragePct) ? coveragePct : null;
              const suggestion = suggestionByKey.get(entry.key);
              const reasons = cardReasons(entry, suggestion, covValue);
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
                      {!fixedAnchor && (
                        <button
                          type="button"
                          className="btn btn-sm compare-swap-btn"
                          onClick={() => openPicker({ mode: 'swap', index: i })}
                          aria-label={`Swap ${entry.name}`}
                          title="Swap this build"
                        >
                          <ArrowLeftRight size={12} aria-hidden="true" /> Swap
                        </button>
                      )}
                      {!isAnchorSlot && (
                        <button
                          type="button"
                          className="icon-btn compare-remove-btn"
                          onClick={() => removeEntry(entry)}
                          aria-label={`Remove ${entry.name} from comparison`}
                          title="Remove"
                        >
                          <X size={14} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="compare-chip-body">
                    <strong className="compare-chip-title">{entry.name}</strong>
                    <span className="compare-chip-meta">{meta}</span>
                    {rec && (
                      <span className="compare-chip-review">Reviewed &amp; approved by {reviewer}</span>
                    )}
                    {state?.error && (
                      <span className="compare-chip-warn is-error"><AlertTriangle size={11} aria-hidden="true" /> Evaluation error — see column note</span>
                    )}
                    {state?.empty && (
                      <span className="compare-chip-warn">
                        <Info size={11} aria-hidden="true" /> No creatures yet
                        {entry.source === 'mine' && <> · <Link to={`/build/${entry.build.id}`}>Edit</Link></>}
                      </span>
                    )}
                    {reasons.length > 0 && (
                      <div className="compare-reasons" aria-label="Why this build is relevant">
                        {reasons.map((reason) => <span className="compare-reason" key={reason}>{reason}</span>)}
                      </div>
                    )}
                    {rec ? (
                      (safeExternalUrl(rec.sourceUrl) || safeExternalUrl(rec.plannerUrl)) && (
                        <div className="compare-chip-links">
                          <SharedLinks record={rec} />
                        </div>
                      )
                    ) : (
                      <div className="compare-chip-links">
                        <Link to={`/build/${entry.build.id}`}>Edit build</Link>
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

        {showCaution && (
          <div className="compare-caution" role="note">
            <AlertTriangle size={14} aria-hidden="true" />
            <div className="compare-caution-body">
              <div className="compare-caution-values" aria-label="Modeled coverage per build">
                <span className="compare-caution-label">Modeled coverage:</span>
                {coverageValues.map(({ entry, pct }) => (
                  <span className="compare-cov-item" key={entry.key}>
                    <span className="compare-cov-name" title={entry.name}>{entry.name}</span>{' '}
                    <strong>{pct != null ? `${pct}%` : '—'}</strong>
                  </span>
                ))}
              </div>
              <span>
                Coverage differs between these builds. Raw damage and healing totals may not be like-for-like when modeled coverage differs.
              </span>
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
                title="No builds selected yet"
                action={(
                  <div className="compare-empty-actions">
                    <button type="button" className="btn btn-primary" onClick={() => applyAutoFill(false)}>
                      <Sparkles size={14} aria-hidden="true" /> Auto-fill picks
                    </button>
                    <button type="button" className="btn" onClick={() => openPicker({ mode: 'add' })}>
                      <Plus size={14} aria-hidden="true" /> Add build
                    </button>
                    <button type="button" className="btn" onClick={openNewBuild}>
                      New build
                    </button>
                  </div>
                )}
              >
                {emptyLibrary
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
                <Info size={13} aria-hidden="true" /> Add at least one more build to see side-by-side winners per metric. The starting build is already evaluated.
              </div>
            )}

            <section className="compare-panel" aria-label="Metric comparison">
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
              <div className="sim-table-wrap compare-table-wrap" tabIndex={0} role="group" aria-label="Metric comparison table; scroll horizontally for more columns">
                <table className="sim-table compare-table">
                  <thead>
                    <tr>
                      <th scope="col">Metric</th>
                      {entries.map((entry, i) => {
                        const state = evaluations.get(entry.key);
                        return (
                          <th scope="col" key={entry.key}>
                            <div className="compare-th-name">{entry.name}</div>
                            <span className="compare-th-sub">
                              {entry.source === 'library' ? 'Shared build' : 'Saved build'}
                              {entries.length >= 2 && comparableMetrics > 0 ? ` · ${wins[i]} win${wins[i] === 1 ? '' : 's'}` : ''}
                            </span>
                            {state?.error && (
                              <span className="compare-col-alert is-error" title={state.error}>
                                <AlertTriangle size={11} aria-hidden="true" /> Evaluation error
                              </span>
                            )}
                            {state?.empty && (
                              <span className="compare-col-alert">
                                <Info size={11} aria-hidden="true" /> No creatures
                                {entry.source === 'mine' && <> · <Link to={`/build/${entry.build.id}`}>Edit</Link></>}
                              </span>
                            )}
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody>
                    {metricRows.map((row, ri) => {
                      const best = bestByRow[ri];
                      return (
                        <tr key={row.key}>
                          <th scope="row">{row.label}</th>
                          {entries.map((entry, i) => {
                            const state = evaluations.get(entry.key);
                            const classes = [
                              i === best ? 'is-best' : '',
                              row.dir !== 'none' ? 'num' : '',
                              state?.error ? 'is-error-cell' : '',
                              state?.empty ? 'is-empty-cell' : '',
                            ].filter(Boolean).join(' ');
                            return (
                              <td key={entry.key} className={classes || undefined} title={state?.error ?? undefined}>
                                {row.text[i]}
                                {i === best && <CheckCircle2 size={12} className="compare-best-icon" aria-label="Best" />}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                    <tr>
                      <th scope="row">Damage per turn</th>
                      {entries.map((entry) => {
                        const state = evaluations.get(entry.key);
                        const r = state?.result;
                        if (!r) {
                          return (
                            <td key={entry.key} className={`compare-turns${state?.error ? ' is-error-cell' : ''}`} title={state?.error ?? undefined}>
                              {state?.error ? 'Error' : '—'}
                            </td>
                          );
                        }
                        return (
                          <td key={entry.key} className="compare-turns">
                            {r.expected.damagePerTurn.map((d, ti) => (
                              <span key={ti}><em>T{ti + 1}</em> {formatDamage(d)}</span>
                            ))}
                          </td>
                        );
                      })}
                    </tr>
                    <tr>
                      <th scope="row">Party order &amp; targets</th>
                      {entries.map((entry) => {
                        const state = evaluations.get(entry.key);
                        const r = state?.result;
                        if (!r) {
                          return (
                            <td key={entry.key} className={`compare-order${state?.error ? ' is-error-cell' : ''}`} title={state?.error ?? undefined}>
                              {state?.error ? 'Error' : '—'}
                            </td>
                          );
                        }
                        return (
                          <td key={entry.key} className="compare-order">
                            {r.expected.combatants.filter((c) => c.side === 'ally').map((c) => (
                              <span key={`${c.slot}-${c.name}`}>
                                <em>{c.slot != null ? `S${c.slot + 1}` : ''}</em> {c.name}{c.artifact ? ` · ${c.artifact}` : ''}
                              </span>
                            ))}
                            <span className="sim-muted">Acts first: {r.expected.firstActor ?? '—'}</span>
                          </td>
                        );
                      })}
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>

            {breakdownSources.length > 0 && (
              <section className="compare-panel" aria-label="Damage source comparison">
                <h2>Damage by source</h2>
                <div className="sim-table-wrap compare-table-wrap" tabIndex={0} role="group" aria-label="Damage source comparison table; scroll horizontally for more columns">
                  <table className="sim-table compare-table">
                    <thead>
                      <tr>
                        <th scope="col">Source</th>
                        {entries.map((entry) => <th scope="col" key={entry.key}>{entry.name}</th>)}
                      </tr>
                    </thead>
                    <tbody>
                      {breakdownSources.map((source) => {
                        const vals = entries.map((entry) => evaluations.get(entry.key)?.result?.expected.breakdown.find((b) => b.source === source) ?? null);
                        const max = Math.max(...vals.map((v) => v?.amount ?? 0));
                        const maxCount = max > 0 ? vals.filter((v) => v?.amount === max).length : 0;
                        return (
                          <tr key={source}>
                            <th scope="row">{source}</th>
                            {vals.map((v, i) => {
                              const isBest = !!v && max > 0 && v.amount === max && maxCount === 1;
                              return (
                                <td key={entries[i].key} className={`num${isBest ? ' is-best' : ''}`}>
                                  {v ? `${formatDamage(v.amount)} · ${v.pct}%` : '—'}
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            <section className="compare-panel" aria-label="Party side by side">
              <div className="compare-panel-head">
                <h2>Party &amp; fusions</h2>
              </div>
              <div className="sim-table-wrap compare-table-wrap" tabIndex={0} role="group" aria-label="Party and fusions table; scroll horizontally for more columns">
                <table className="sim-table compare-table compare-party-table">
                  <thead>
                    <tr>
                      <th scope="col">Slot</th>
                      {entries.map((entry) => <th scope="col" key={entry.key}>{entry.name}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {[0, 1, 2, 3, 4, 5].map((si) => (
                      <tr key={si}>
                        <th scope="row">{si + 1}</th>
                        {entries.map((entry) => {
                          const slot = (entry.build.party ?? [])[si];
                          const relic = (entry.build.relics ?? []).find((r) => r.bearer === si && r.relicId);
                          return (
                            <td key={entry.key}>
                              <SlotDetails slot={slot} relic={relic} index={index} />
                            </td>
                          );
                        })}
                      </tr>
                    ))}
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
                        return (
                          <td key={entry.key} className="compare-cov">
                            {r ? coverageShort(r) : state?.error ? 'Evaluation error' : state?.empty ? 'No creatures' : '—'}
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
          {showSuggestedTab && (
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'suggested'}
              className={`compare-picker-tab${activeTab === 'suggested' ? ' is-active' : ''}`}
              onClick={() => setPickerTab('suggested')}
            >
              <Trophy size={14} aria-hidden="true" /> Suggested <span className="compare-tab-count">({availableSuggestionRows.length})</span>
            </button>
          )}
          {showSharedTab && (
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'library'}
              className={`compare-picker-tab${activeTab === 'library' ? ' is-active' : ''}`}
              onClick={() => setPickerTab('library')}
            >
              <Search size={14} aria-hidden="true" /> Shared builds <span className="compare-tab-count">({sharedRecords.length})</span>
            </button>
          )}
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'mine'}
            className={`compare-picker-tab${activeTab === 'mine' ? ' is-active' : ''}`}
            onClick={() => setPickerTab('mine')}
          >
            <Plus size={14} aria-hidden="true" /> Saved builds <span className="compare-tab-count">({builds.length})</span>
          </button>
        </div>

        {activeTab === 'library' && (
          <div className="compare-picker-controls">
            <div className="compare-lib-filters">
              <div className="search-field">
                <Search size={13} aria-hidden="true" />
                <input
                  type="search"
                  placeholder="Search shared builds, submitters, tags, creatures…"
                  value={libQuery}
                  onChange={(e) => setLibQuery(e.target.value)}
                  aria-label="Search shared builds"
                  autoFocus
                />
              </div>
              <select
                className="select select-sm"
                value={libSpec}
                onChange={(e) => setLibSpec(e.target.value)}
                aria-label="Filter shared builds by specialization"
              >
                <option value="all">All specializations</option>
                {specList.map((spec) => <option value={spec} key={spec}>{spec}</option>)}
              </select>
            </div>
            <div className="compare-picker-count">
              {sharedRows.length} matching shared build{sharedRows.length === 1 ? '' : 's'}
              {sharedBlockedCount > 0 ? ` · ${sharedBlockedCount} already included` : ''}
              {sharedRows.length > shownSharedRows.length ? ` · showing first ${shownSharedRows.length}, refine search to narrow` : ''}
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
                    <SharedLinks record={rec} className="compare-picker-links" />
                    {reason && (
                      <span className="compare-picker-disabled-reason">
                        <Info size={12} aria-hidden="true" /> {reason}
                      </span>
                    )}
                    {missing.length > 0 && (
                      <span className="compare-picker-meta compare-picker-missing">
                        Not specified: {missing.join(', ')}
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
                  return (
                    <div className={`compare-picker-row compare-mine-row${availability.ok ? '' : ' is-disabled'}`} key={build.id}>
                      <div className="compare-picker-main">
                        <strong className="compare-picker-title">{name}</strong>
                        <span className="compare-picker-meta">{savedMetaForBuild(build, index, data)}</span>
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
        </div>
      </Modal>

      {notice && <div className="toast" role="status"><Info size={14} aria-hidden="true" /> {notice}</div>}
    </div>
  );
}
