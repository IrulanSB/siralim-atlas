import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { CSSProperties, ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowDown, ArrowLeft, ArrowUp, Check, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, Copy, Download, Ellipsis, ExternalLink, FileCode2,
  FileText, ListChecks, Printer, RefreshCw, RotateCcw, Share2, ShieldCheck, SlidersHorizontal, X,
} from 'lucide-react';
import { useAppData } from '../../lib/data';
import { isEscapeKeyEvent } from '../../lib/hotkeys';
import { useBuild, useBuilds } from '../../lib/store';
import { effectiveCreatureClass, summarizeIssues, validateBuild } from '../../lib/build';
import { prunePerkOrderForSpec, selectedPerksInOrder } from '../../lib/perkOrder';
import { buildAcquisitionGuide, type BuildGuide, type GuideOrigin, type GuideStep } from '../../lib/guide';
import { buildShareUrl, encodeBuild } from '../../lib/codec';
import { getItemNote, slotNoteKey } from '../../lib/itemNotes';
import {
  buildToMarkdown, collectSourceItems, downloadPlaybookBundle, downloadPlaybookHtml, downloadPlaybookMarkdown, slotIsEmpty,
  type BuildSourceGroups, type SourceItem,
} from '../plan/export';
import {
  PLAYBOOK_PRESETS, PLAYBOOK_SECTIONS, applyPlaybookPreset, normalizePlaybookConfig, normalizeSectionOrder,
  readBuildConfig, readGlobalConfig, saveBuildConfig, resetPlaybookProgress, togglePlaybookProgress,
  writePlaybookProgress, loadReconciledPlaybookProgress, type PlaybookAssumptionDepth, type PlaybookColorMode, type PlaybookConfig,
  type PlaybookConfigSelection, type PlaybookMargins, type PlaybookPageSize, type PlaybookPreset, type PlaybookProgress,
  type PlaybookSectionId, type PlaybookSourcesMode,
} from '../../lib/playbookStore';
import { buildPlaybookAssumptions, ASSUMPTION_CONFIDENCE_LABELS, type PlaybookAssumptionSummary } from './playbookAssumptions';
import {
  planCommentaryRows, planDocument, pageBudgetForPaper, pageLabel, type PlanBlock, type PlanSectionInput, type PlannedBlockSlice,
  type PlannedTocEntry,
} from './playbookPages';
import {
  applyPlaybookContentDefaults, buildGuideKeyIndex, configFingerprint, createPlaybookSnapshotMeta, findNextUnchecked, formatClockTime,
  formatSharedAttribution, formatUpdatedClock, isSnapshotStale, keyPilotNotes, progressDomId, progressValidity,
  resolveSharedOrigin, sharedPilotNotes, snapshotChipLabel, snapshotSourceName, splitBuildNotes, snapshotStaleLabel, summarizeProgress,
  type GuideKeyIndex, type PlaybookSnapshotMeta, type ProgressSummary,
  type SharedOriginState, type SnapshotSource,
} from './playbookModel';
import { PLAYBOOK_EXPORT_OPTIONS, type PlaybookExportOptionId } from './playbookExport';
import { buildStandalonePlaybookHtml } from './playbookHtml';
import {
  CompactSlotCard, CompactSourceItem, CompactTeamSummary, FullSourceClaim, InlineNotesEditor, PartySlotCard,
  TeamAnointmentsPanel, TeamCardsPanel, TeamGuildsPanel, TeamMacrosPanel, TeamPerksPanel, TeamRelicsPanel, TeamSpecPanel,
  buildCitationMap, claimCitationKey,
} from './PlaybookSheets';
import { ShareBuildModal } from '../../components/ShareBuildModal';
import { InfoTip } from '../../components/InfoTip';
import {
  menuItem, useContextMenu, useContextMenuDelegation, type ContextMenuEntry,
} from '../../components/ContextMenu';
import { copyTextToClipboard } from '../../lib/submissions';
import { EmptyDiorama } from '../../components/obsidian';
import { PrintSeal } from '../../components/Motion';
import { ClassBadge, CreatureSprite, Modal } from '../../components/ui';
import { formatDateTime, formatNumber } from '../../lib/format';
import { evaluateBuild, formatDamage } from '../../lib/sim/evaluate';
import { describeScenario, resolveSimScenario } from '../../lib/sim/scenarios';
import { loadSimOptions } from '../../lib/sim/settings';
import { resolveDefaultSimOptions } from '../../lib/sim/defaults';
import { resolveInstabilityMetadata } from '../../lib/sim/instability';
import { describeDifficultySetting } from '../../lib/sim/difficulty';
import { buildBenchmarkLadder } from '../../lib/sim/benchmarkLadder';
import { objectiveLabel, objectiveOptions, normalizeObjectiveMode } from '../../lib/sim/objectives';
import { DEFAULT_GOAL_PRESET_ID, OPTIMIZER_GOAL_PRESETS } from '../../lib/sim/optimizerPresets';
import {
  BenchmarkAssumptionStrip, BenchmarkLadderDiagram, InstabilityBlock, OptimizerPresetGrid, ScenarioChips,
  ScenarioDepthReference, TurnHpChart,
} from './PlaybookV42';
import type { CombatantSummary, PerTurnMetrics, SimOptions, SimResult } from '../../lib/sim/types';
import type { AppData, Build, DataIndexes, ValidationIssue } from '../../lib/types';
import { BuildWorkspaceNav } from '../build/BuildWorkspaceNav';
import playbookCssRaw from './playbook.css?raw';
import planCssRaw from '../plan/plan.css?raw';
import '../plan/plan.css';
import './playbook.css';

interface CapturedSnapshot {
  meta: PlaybookSnapshotMeta;
  build: Build;
  config: PlaybookConfig;
}

const SNAPSHOT_STORAGE_PREFIX = 'atlas.playbook.snapshot.v1.';

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function readStoredSnapshot(buildId: string): CapturedSnapshot | null {
  try {
    const raw = window.sessionStorage.getItem(`${SNAPSHOT_STORAGE_PREFIX}${buildId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CapturedSnapshot>;
    if (!parsed || typeof parsed !== 'object' || !parsed.meta || !parsed.build || !parsed.config) return null;
    if (parsed.meta.buildId !== buildId) return null;
    return parsed as CapturedSnapshot;
  } catch {
    return null;
  }
}

function writeStoredSnapshot(buildId: string, snapshot: CapturedSnapshot | null): void {
  try {
    if (!snapshot) window.sessionStorage.removeItem(`${SNAPSHOT_STORAGE_PREFIX}${buildId}`);
    else window.sessionStorage.setItem(`${SNAPSHOT_STORAGE_PREFIX}${buildId}`, JSON.stringify(snapshot));
  } catch {
    // session storage can be blocked; snapshot state still works in memory
  }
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

function waitForPaint(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
      resolve();
      return;
    }
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve()));
  });
}

function playbookTurnWaves(perTurn: PerTurnMetrics[], combatants: CombatantSummary[], wavesTotal: number): (number | null)[] {
  if (perTurn.length === 0) return [];
  if (wavesTotal <= 1) return perTurn.map(() => (wavesTotal === 1 ? 1 : null));
  const waveHp: number[] = Array.from({ length: wavesTotal }, () => 0);
  for (const c of combatants) {
    if (c.side !== 'enemy') continue;
    const runtime = c as CombatantSummary & { wave?: number; uid?: string };
    let wave = typeof runtime.wave === 'number' && Number.isFinite(runtime.wave) ? runtime.wave : null;
    if (wave == null && runtime.uid) {
      const m = /^enemy:w(\d+):/.exec(runtime.uid);
      if (m) wave = Number(m[1]);
    }
    const w = wave ?? 0;
    if (w >= 0 && w < waveHp.length) waveHp[w] += Math.max(0, c.maxHp);
  }
  const total = waveHp.reduce((sum, hp) => sum + hp, 0);
  if (total <= 0 || waveHp.some((hp) => hp <= 0)) return perTurn.map(() => null);
  const cumulative: number[] = [];
  let acc = 0;
  for (const hp of waveHp) {
    acc += hp;
    cumulative.push(acc);
  }
  const eps = total * 0.0015;
  let prevSpent = 0;
  return perTurn.map((pt, i) => {
    const frac = Math.max(0, Math.min(100, pt.enemyHpRemainingPct)) / 100;
    const spent = (1 - frac) * total;
    let wave = 1;
    while (wave < wavesTotal && spent > cumulative[wave - 1] + eps) wave += 1;
    if (wave < wavesTotal && spent <= cumulative[wave - 1] + eps && prevSpent >= cumulative[wave - 1] - eps && i > 0) wave += 1;
    prevSpent = spent;
    return wave;
  });
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.top = '-1000px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

interface GroupedIssue { key: string; severity: string; text: string; }

function groupIssues(issues: ValidationIssue[]): GroupedIssue[] {
  const groups = new Map<string, { severity: string; base: string; slots: number[]; message: string }>();
  for (const issue of issues) {
    const m = issue.message.match(/^Slot (\d+):\s*(.*)$/);
    const key = `${issue.severity}|${m ? m[2] : issue.message}`;
    const g = groups.get(key) ?? { severity: issue.severity, base: m ? m[2] : issue.message, slots: [] as number[], message: issue.message };
    if (m && !g.slots.includes(Number(m[1]))) g.slots.push(Number(m[1]));
    groups.set(key, g);
  }
  return [...groups.values()].map((g) => {
    if (g.slots.length <= 1) return { key: `${g.severity}|${g.message}`, severity: g.severity, text: g.message };
    const sorted = [...g.slots].sort((a, b) => a - b);
    const contiguous = sorted[sorted.length - 1] - sorted[0] === sorted.length - 1;
    const label = sorted.length > 2 && contiguous ? `Slots ${sorted[0]}–${sorted[sorted.length - 1]}` : `Slots ${sorted.join(', ')}`;
    return { key: `${g.severity}|${g.base}`, severity: g.severity, text: `${label}: ${g.base}` };
  });
}

/** Rough text-height estimate in planner units (1 unit ≈ one compact line). */
function textUnits(text: string | null | undefined, charsPerLine = 110): number {
  const len = (text ?? '').replace(/\s+/g, ' ').trim().length;
  if (len === 0) return 0;
  return Math.max(1, Math.ceil(len / Math.max(20, charsPerLine)));
}

/* --------------------------------------------------------------------------
   Document model builder
   -------------------------------------------------------------------------- */

interface RenderContext {
  toc: PlannedTocEntry[];
  totalPages: number;
  snapshotMeta: PlaybookSnapshotMeta | null;
  generatedAt: string;
}

interface BuiltSection {
  input: PlanSectionInput;
  kind: string;
  extraClass?: string;
}

interface DocBuilderArgs {
  build: Build;
  config: PlaybookConfig;
  data: AppData;
  index: DataIndexes;
  guide: BuildGuide;
  keyIndex: GuideKeyIndex;
  sources: BuildSourceGroups;
  issues: ValidationIssue[];
  groupedIssues: GroupedIssue[];
  simResult: SimResult | null;
  simOptions: SimOptions;
  simResolved: ReturnType<typeof resolveSimScenario>;
  simSummary: ReturnType<typeof describeScenario>;
  shared: SharedOriginState;
  progress: PlaybookProgress;
  progressSummary: ProgressSummary;
  snapshotMeta: PlaybookSnapshotMeta | null;
  generatedAt: string;
  onToggleStep: (key: string) => void;
  onToggleShop: (key: string) => void;
  onSaveNotes: (notes: string) => void;
  onJumpToSection: (sectionId: string) => void;
}

interface BuiltDocument {
  sections: BuiltSection[];
  renderers: Map<string, (slice: PlannedBlockSlice, ctx: RenderContext) => ReactNode>;
}

function buildDocumentModel(args: DocBuilderArgs): BuiltDocument {
  const { build, config, data, index, guide, keyIndex, sources, issues, groupedIssues, simResult, simOptions, simResolved, simSummary, shared, progress, progressSummary, snapshotMeta, generatedAt } = args;
  const sections: BuiltSection[] = [];
  const renderers = new Map<string, (slice: PlannedBlockSlice, ctx: RenderContext) => ReactNode>();
  const selected = new Set<PlaybookSectionId>(config.sections);
  const origin: GuideOrigin = guide.origin;
  const filledSlots = build.party.map((slot, i) => ({ slot, i })).filter(({ slot }) => !slotIsEmpty(slot));
  const emptySlotLabels = build.party.map((slot, i) => ({ slot, i })).filter(({ slot }) => slotIsEmpty(slot)).map(({ i }) => `Slot ${i + 1}`);
  const spec = build.specializationId ? index.specById.get(build.specializationId) ?? null : null;
  const summaryOn = selected.has('summary');
  const overviewOn = selected.has('overview');
  const notesSplit = splitBuildNotes(build.notes);
  const pilotNotes = sharedPilotNotes(origin);
  const keyNotes = keyPilotNotes(pilotNotes, 3);

  const addSection = (section: BuiltSection): BuiltSection => {
    sections.push(section);
    return section;
  };
  const addBlock = (
    section: BuiltSection,
    block: PlanBlock,
    render: (slice: PlannedBlockSlice, ctx: RenderContext) => ReactNode,
  ) => {
    section.input.blocks.push(block);
    renderers.set(block.id, render);
  };

  /* ------------------------------ Cover / summary + overview ------------------------------ */
  if (summaryOn || overviewOn) {
    const coverLabel = summaryOn && overviewOn ? 'Summary & overview' : summaryOn ? 'Summary & legality' : 'Party & overview';
    const cover = addSection({
      input: {
        sectionId: 'cover',
        tocLabel: coverLabel,
        kind: summaryOn ? 'summary' : 'overview',
        blocks: [],
      },
      kind: summaryOn ? 'summary' : 'overview',
      extraClass: overviewOn ? 'plan-sheet-overview' : undefined,
    });

    addBlock(cover, { kind: 'atomic', id: 'cover-head', units: 8.2 }, () => {
      const record = shared.record;
      const sharedPartyCount = typeof record?.extras?.creatureCount === 'number'
        ? Math.max(0, Math.min(6, record.extras.creatureCount))
        : build.party.filter((slot) => !!slot.creatureId).length;
      const partialShared = shared.isShared && sharedPartyCount < 6;
      return (
        <header className="plan-head pb-cover-head">
          <PrintSeal size={50} className="pb-cover-seal is-ink" label="Siralim Atlas playbook seal" />
          <div className="plan-head-top">
            <div className="plan-doc-eyebrow">Siralim Atlas — Playbook</div>
            <span className="pb-updated-chip">
              Updated {formatUpdatedClock(build.updatedAt)}
              <span className="sr-only"> (build updated {formatDateTime(build.updatedAt)})</span>
            </span>
          </div>
          <h1 className="plan-title">{build.name || 'Untitled build'}</h1>
          <div className="plan-head-badges">
            {spec ? (
              <span className="plan-spec-pill">
                <span className="plan-spec-pill-abbr" aria-hidden="true">{spec.abbreviation || spec.name.slice(0, 2).toUpperCase()}</span>
                {spec.name}
                {spec.isChallenge && <em>Challenge</em>}
                {spec.isNew2_0 && <em>New in 2.0</em>}
                {spec.starterAllowed && <em>Starter-eligible</em>}
              </span>
            ) : build.specializationId ? (
              <span className="plan-pill-muted is-bad">Unknown specialization</span>
            ) : (
              <span className="plan-pill-muted">Any specialization</span>
            )}
            {shared.isShared && (
              <>
                {shared.isEdited ? (
                  <span className="plan-pill-muted pb-edited-badge">{shared.badgeLabel}</span>
                ) : (
                  <>
                    <span className="plan-pill-muted">Shared build{origin.stageLabel ? ` · ${origin.stageLabel}` : ''}</span>
                    {shared.approved && (
                      <span className="approved-badge">
                        <ShieldCheck size={11} aria-hidden="true" /> Approved build
                        <span className="sr-only"> — reviewed and approved by the site owner</span>
                      </span>
                    )}
                  </>
                )}
                {partialShared && (
                  <span className="plan-pill-muted pb-partial-badge">
                    Partial party · {sharedPartyCount}/6 creatures
                  </span>
                )}
              </>
            )}
            {!shared.isShared && <span className="plan-pill-muted">Saved build</span>}
          </div>
          <p className="plan-disclaimer">Legality checked against 2.0 snapshot rules; combat figures from the deterministic Atlas simulator.</p>
        </header>
      );
    });

    if (summaryOn) {
      const sum = summarizeIssues(issues);
      const hasErrors = sum.error > 0;
      const hasWarnings = sum.warning > 0;
      const legalityHead = (
        <>
          <div className="plan-legality-head">
            {hasErrors ? <FileText size={16} aria-hidden="true" /> : hasWarnings ? <RotateCcw size={16} aria-hidden="true" /> : <CheckCircle2 size={16} aria-hidden="true" />}
            <strong>
              {hasErrors || hasWarnings ? `${sum.error} error${sum.error === 1 ? '' : 's'} · ${sum.warning} warning${sum.warning === 1 ? '' : 's'}` : 'No legality issues'}
            </strong>
            {sum.info > 0 && <span className="plan-legality-info">{sum.info} note{sum.info === 1 ? '' : 's'}</span>}
          </div>
        </>
      );
      const legalityClass = `plan-legality ${hasErrors ? 'is-error' : hasWarnings ? 'is-warn' : 'is-ok'}`;
      if (groupedIssues.length === 0) {
        addBlock(cover, { kind: 'atomic', id: 'cover-legality', units: 2.8 }, () => (
          <div className={legalityClass}>{legalityHead}</div>
        ));
      } else {
        addBlock(
          cover,
          {
            kind: 'rows',
            id: 'cover-legality',
            headerUnits: 2.8,
            rowUnits: groupedIssues.map((issue) => 1.0 + textUnits(issue.text, 120) * 0.55),
          },
          (slice) => {
            const rows = groupedIssues.slice(slice.rowStart ?? 0, slice.rowEnd ?? 0);
            return (
              <div className={legalityClass}>
                {legalityHead}
                <ul className="plan-legality-list">
                  {rows.map((issue) => <li key={issue.key} className={`plan-issue is-${issue.severity}`}><span>{issue.text}</span></li>)}
                </ul>
              </div>
            );
          },
        );
      }
    }

    const totals = guide.totals;
    addBlock(cover, { kind: 'atomic', id: 'cover-strip', units: 9.6 }, () => {
      const chips: { key: string; label: string; value: string }[] = [
        { key: 'creatures', label: 'Creatures', value: formatNumber(totals.creatures) },
        { key: 'fusions', label: 'Fusions', value: formatNumber(totals.fusions) },
        { key: 'brimstone', label: 'Brimstone', value: formatNumber(totals.brimstone) },
        { key: 'piety', label: 'Piety', value: formatNumber(totals.piety) },
        { key: 'cards', label: 'Cards', value: formatNumber(totals.cards) },
        { key: 'relics', label: 'Relics', value: formatNumber(totals.relics) },
        { key: 'anointments', label: 'Anointments', value: formatNumber(totals.anointments) },
        { key: 'guilds', label: 'Guilds', value: formatNumber(totals.guildTargets) },
      ];
      return (
        <section className="pb-cover-strip" aria-label="Party sprites and build totals">
          <div className="pb-sprite-strip">
            {build.party.map((slot, i) => {
              const creature = slot.creatureId ? index.creatureById.get(slot.creatureId) ?? null : null;
              const partner = slot.fusionId ? index.creatureById.get(slot.fusionId) ?? null : null;
              const klass = effectiveCreatureClass(slot, index) || creature?.klass;
              return (
                <div className={`pb-sprite-slot${creature ? '' : ' is-empty'}`} key={i} data-slot={i + 1}>
                  {creature ? (
                    <CreatureSprite name={creature.name} sprite={creature.sprite} klass={klass} size="sm" />
                  ) : (
                    <span className="pb-sprite-empty" aria-hidden="true">+</span>
                  )}
                  <span className="pb-sprite-slot-label">Slot {i + 1}</span>
                  <span className="pb-sprite-slot-name">{creature ? `${creature.name}${partner ? ` + ${partner.name}` : ''}` : 'Empty'}</span>
                </div>
              );
            })}
          </div>
          <div className="pb-totals" aria-label="Build totals">
            {chips.map((chip) => (
              <span className="pb-total-chip" key={chip.key}>
                <em>{chip.label}</em>
                <strong>{chip.value}</strong>
              </span>
            ))}
          </div>
        </section>
      );
    });

    addBlock(cover, { kind: 'atomic', id: 'cover-provenance', units: 2.6 }, () => {
      const sharedText = shared.isShared
        ? formatSharedAttribution(origin)
        : 'Saved build, using gameplay data from the installed 2.0 game files and the Siralim Wiki.';
      const sourceUrl = origin.sourceUrl;
      const plannerUrl = origin.plannerUrl;
      const record = shared.record;
      const linkParts: ReactNode[] = [];
      if (sourceUrl) linkParts.push(<a key="source" href={sourceUrl} target="_blank" rel="noreferrer noopener">Source</a>);
      if (plannerUrl) linkParts.push(<a key="planner" href={plannerUrl} target="_blank" rel="noreferrer noopener">Planner link</a>);
      if (shared.isEdited && record) linkParts.push(<Link key="approved" to={`/shared/${encodeURIComponent(record.slug)}`}>View approved build</Link>);
      return (
        <p className="plan-origin">
          <strong>Where this build comes from:</strong> {sharedText}.
          {shared.isEdited && <> <span className="pb-edited-note">Locally edited copy — original approved plan unchanged.</span></>}
          {linkParts.length > 0 && (
            <>
              {' '}
              <span className="plan-origin-links">
                {linkParts.map((node, i) => <Fragment key={i}>{i > 0 && ' · '}{node}</Fragment>)}
              </span>
            </>
          )}
        </p>
      );
    });

    const tocEstimateRows = Math.max(1, config.sections.filter((sid) => {
      if (sid === 'summary' || sid === 'overview') return true;
      if (sid === 'route') return guide.phases.length > 0;
      if (sid === 'shopping') return guide.shopping.length > 0;
      if (sid === 'sources') return config.detail.sources !== 'off';
      return true;
    }).length - 1);
    addBlock(cover, { kind: 'atomic', id: 'cover-contents', units: 2.2 + tocEstimateRows * 1.05 }, (_, ctx) => (
      <nav className="pb-toc" aria-label="Contents">
        <h2 className="pb-cover-h2">Contents</h2>
        <ol className="pb-toc-list">
          {ctx.toc.map((entry) => (
            <li key={entry.sectionId}>
              <button type="button" className="pb-toc-row" data-section={entry.sectionId} data-page={entry.page} onClick={() => args.onJumpToSection(entry.sectionId)}>
                <span className="pb-toc-label">{entry.label}</span>
                <span className="pb-toc-dots" aria-hidden="true" />
                <span className="pb-toc-page">p. {entry.page}</span>
              </button>
            </li>
          ))}
        </ol>
      </nav>
    ));

    if (keyNotes.length > 0) {
      addBlock(cover, { kind: 'atomic', id: 'cover-pilot-key', units: 2.0 + keyNotes.reduce((sum, n) => sum + 1.1 + textUnits(n.text, 110) * 0.62, 0) }, () => (
        <section className="pb-pilot-summary">
          <h2 className="pb-cover-h2">Summary &amp; piloting</h2>
          <div className="pb-pilot-key-notes">
            {keyNotes.map((note) => (
              <div className="pb-pilot-note" key={note.key}>
                <span className="plan-label">{note.label}</span>
                <p>{note.text}</p>
              </div>
            ))}
          </div>
        </section>
      ));
    }
    if (overviewOn) {
      const overviewRows = filledSlots.map(({ slot, i }) => {
        const c = slot.creatureId ? index.creatureById.get(slot.creatureId) ?? null : null;
        const f = slot.fusionId ? index.creatureById.get(slot.fusionId) ?? null : null;
        const at = slot.artifactTraitId ? index.traitById.get(slot.artifactTraitId) ?? null : null;
        const nt = slot.nether.enabled ? slot.nether.traitIds.filter(Boolean).map((tid) => index.traitById.get(tid!)?.name ?? '').filter(Boolean) : [];
        const rp = build.relics.find((r) => r.bearer === i && r.relicId);
        const relic = rp?.relicId ? index.relicById.get(rp.relicId) : null;
        const artType = slot.artifact.typeId ? index.artifactTypeById.get(slot.artifact.typeId) : null;
        const artText = artType || slot.artifact.tier > 1
          ? `${artType?.name ?? 'Artifact'} · T${slot.artifact.tier}${slot.artifact.extraUpgrade ? '+' : ''}`
          : '—';
        const traitText = [at?.name, nt.length ? `Nether: ${nt.join(', ')}` : ''].filter(Boolean).join(' · ');
        return {
          i,
          creature: c ? `${c.name}${f ? ` + ${f.name}` : ''}` : 'empty',
          artText,
          traitText: traitText || '—',
          relic: relic ? relic.name : '—',
        };
      });

      if (overviewRows.length === 0) {
        addBlock(cover, { kind: 'atomic', id: 'cover-overview-empty', units: 2.4 }, () => (
          <div className="pb-overview">
            <h2 className="pb-cover-h2">At a glance</h2>
            <p className="plan-none">No creatures or gear planned in the six party slots yet.</p>
          </div>
        ));
      } else {
        addBlock(
          cover,
          {
            kind: 'rows',
            id: 'cover-overview',
            headerUnits: 3.8,
            rowUnits: overviewRows.map((r) => 1.05 + textUnits(`${r.creature} ${r.artText} ${r.traitText} ${r.relic}`, 130) * 0.35),
          },
          (slice) => {
            const rows = overviewRows.slice(slice.rowStart ?? 0, slice.rowEnd ?? 0);
            return (
              <div className="pb-overview">
                {!slice.continued && <h2 className="pb-cover-h2">At a glance</h2>}
                <table className="plan-overview-table">
                  <thead><tr><th>Slot</th><th>Creature + fusion</th><th>Artifact</th><th>Trait / Nether</th><th>Relic</th></tr></thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.i}>
                        <td className="plan-num" data-label="Slot">{r.i + 1}</td>
                        <td data-label="Creature">{r.creature === 'empty' ? <span className="plan-muted-inline">empty</span> : <strong>{r.creature}</strong>}</td>
                        <td data-label="Artifact">{r.artText}</td>
                        <td data-label="Traits">{r.traitText}</td>
                        <td data-label="Relic">{r.relic}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          },
        );
      }
      if (filledSlots.length > 0 && emptySlotLabels.length > 0) {
        addBlock(cover, { kind: 'atomic', id: 'cover-empty-slots', units: 1.4 }, () => (
          <p className="plan-empty-slots">Empty slots ({emptySlotLabels.length} of 6): {emptySlotLabels.join(', ')}.</p>
        ));
      }

      const perkNames = selectedPerksInOrder(build, data).map(({ perk }) => perk.name);
      const spend = guide.totals.perkPoints;
      const anointNames = build.anointments.map((pid) => index.perkById.get(pid)?.name ?? pid);
      const relicNames = build.relics.filter((rp) => rp.relicId).map((rp) => `${index.relicById.get(rp.relicId!)?.name ?? '?'} (rank ${rp.rank})`);
      const cardsText = Object.entries(build.cardTargets).filter(([, tier]) => tier > 0).map(([cid, tier]) => `${index.cardById.get(cid)?.family ?? cid} T${tier}`).join(', ');
      const guildsText = Object.entries(build.guildTargets).filter(([, rank]) => rank > 0).map(([gid, rank]) => `${data.reference.guilds.find((g) => g.id === gid)?.name ?? gid} rank ${rank}`).join(', ');
      addBlock(cover, { kind: 'atomic', id: 'cover-overview-team', units: 6.2 }, () => (
        <div className="plan-overview-team">
          <span><strong>Specialization</strong> {spec ? spec.name : 'Any specialization'}</span>
          <span><strong>Perks</strong> {perkNames.length ? `${perkNames.length} chosen · ${formatNumber(spend)} pts${perkNames.length ? ` · ${perkNames.slice(0, 5).join(', ')}` : ''}` : 'none'}</span>
          <span><strong>Anointments</strong> {anointNames.length ? anointNames.join(', ') : 'none'}</span>
          <span><strong>Relics</strong> {relicNames.length ? relicNames.join(', ') : 'none'}</span>
          <span><strong>Card targets</strong> {cardsText || 'none'}</span>
          <span><strong>Guild targets</strong> {guildsText || 'none'}</span>
        </div>
      ));
    }
  }

  /* ------------------------------ Slots ------------------------------ */
  if (selected.has('slots')) {
    const slotsSection = addSection({
      input: { sectionId: 'slots', tocLabel: 'Party slots', kind: 'slot', blocks: [] },
      kind: 'slot',
    });
    if (filledSlots.length === 0) {
      addBlock(slotsSection, { kind: 'atomic', id: 'slots-empty', units: 2.4 }, () => (
        <div className="pb-section-lead">
          <h2>Party slots</h2>
          <p className="plan-none">No creatures or gear planned in the six party slots yet.</p>
        </div>
      ));
    } else if (config.detail.slots === 'compact') {
      addBlock(slotsSection, { kind: 'atomic', id: 'slots-intro', units: 2.8 }, () => (
        <div className="pb-section-lead">
          <div className="plan-kicker">Section · Party checklist</div>
          <h2>Party slots</h2>
          <p>Filled slots only.</p>
        </div>
      ));
      const rowUnits = filledSlots.map(({ slot, i }) => {
        const gems = slot.gems.filter((g) => g.spellId != null || g.tier !== 1 || g.propertyIds.some(Boolean)).length;
        const hasArt = !!slot.artifact.typeId || slot.artifact.tier !== 1 || slot.artifact.extraUpgrade || slot.artifact.spellSlotId != null
          || slot.artifact.statSlots.some(Boolean) || slot.artifact.trickSlots.some(Boolean) || slot.artifactTraitId != null;
        const netherBits = slot.nether.enabled || slot.nether.traitIds.some(Boolean) || slot.nether.spellIds.some(Boolean) || slot.nether.extraGemSlots > 0 || !!getItemNote(build, slotNoteKey('nether', i)).trim();
        const traits = !!(slot.creatureId || slot.fusionId || slot.artifactTraitId || slot.nether.traitIds.some(Boolean));
        const noteRows = [
          getItemNote(build, slotNoteKey('slot', i)),
          getItemNote(build, slotNoteKey('artifact', i)),
          getItemNote(build, slotNoteKey('gems', i)),
        ].filter((text) => text.trim()).length;
        return 4.6 + (traits ? 1.0 : 0) + (hasArt ? 1.4 : 0) + (netherBits ? 1.0 : 0) + gems * 0.8 + noteRows * 0.8;
      });
      addBlock(
        slotsSection,
        { kind: 'rows', id: 'slots-compact', headerUnits: 0, rowUnits },
        (slice) => (
          <div className="pb-compact-slots">
            {filledSlots.slice(slice.rowStart ?? 0, slice.rowEnd ?? 0).map(({ slot, i }) => (
              <CompactSlotCard key={i} slot={slot} slotIndex={i} build={build} data={data} index={index} />
            ))}
          </div>
        ),
      );
    } else {
      filledSlots.forEach(({ slot, i }, fi) => {
        const creature = slot.creatureId ? index.creatureById.get(slot.creatureId) ?? null : null;
        const gemRows = slot.gems.filter((g) => g.spellId != null || g.tier !== 1 || g.propertyIds.some(Boolean)).length;
        const noteLines = [
          getItemNote(build, slotNoteKey('slot', i)),
          getItemNote(build, slotNoteKey('artifact', i)),
          getItemNote(build, slotNoteKey('nether', i)),
          getItemNote(build, slotNoteKey('gems', i)),
        ].filter((text) => text.trim()).length;
        const units = 26 + (slot.artifact.typeId || slot.artifact.tier > 1 || slot.artifact.statSlots.some(Boolean) || slot.artifact.trickSlots.some(Boolean) ? 14 : 2)
          + gemRows * 1.7 + (slot.nether.enabled || slot.nether.traitIds.some(Boolean) ? 7 : 0) + noteLines * 2;
        addBlock(
          slotsSection,
          { kind: 'atomic', id: `slot-${i}`, units, breakBefore: fi > 0 },
          () => (
            <div className="plan-slots">
              <PartySlotCard slot={slot} slotIndex={i} build={build} data={data} index={index} />
            </div>
          ),
        );
        void creature;
      });
    }
  }

  /* ------------------------------ Team ------------------------------ */
  if (selected.has('team')) {
    const teamSection = addSection({
      input: { sectionId: 'team', tocLabel: 'Team rules', kind: 'team', blocks: [] },
      kind: 'team',
    });
    if (config.preset === 'compact' || config.detail.slots === 'compact') {
      const rowsPresent = 1 + (spec ? 1 : 0) + (Object.values(build.perkRanks || {}).some((r) => r > 0) ? 1 : 0)
        + (build.anointments.length ? 1 : 0) + (build.relics.some((r) => r.relicId) ? 1 : 0)
        + (Object.values(build.cardTargets || {}).some((t) => t > 0) ? 1 : 0) + (Object.values(build.guildTargets || {}).some((r) => r > 0) ? 1 : 0)
        + ((build.macros?.length ?? 0) > 0 ? 1 : 0);
      addBlock(teamSection, { kind: 'atomic', id: 'team-compact', units: 3.2 + rowsPresent * 1.7 }, () => (
        <div className="pb-team-compact-wrap">
          <div className="plan-kicker">Section · Team rules</div>
          <h2>Team rules summary</h2>
          <CompactTeamSummary build={build} data={data} index={index} />
        </div>
      ));
    } else {
      addBlock(teamSection, { kind: 'atomic', id: 'team-intro', units: 2.6 }, () => (
        <div className="pb-section-lead">
          <div className="plan-kicker">Section · Team rules</div>
          <h2>Team rules &amp; reference</h2>
        </div>
      ));
      const selectedPerks = selectedPerksInOrder(build, data).map((entry) => entry.perk);
      const relicRankRows = build.relics.reduce((sum, rp) => {
        const relic = rp.relicId ? index.relicById.get(rp.relicId) : null;
        return sum + (relic ? relic.ranks.filter((rr) => rr.rank <= rp.rank).length : 0);
      }, 0);
      const cardTierRows = Object.entries(build.cardTargets).filter(([, t]) => t > 0).reduce((sum, [cid, t]) => {
        const set = index.cardById.get(cid);
        return sum + (set ? set.tiers.filter((tt) => tt.tier <= Math.round(t)).length : 1);
      }, 0);
      const teamBlocks: { id: string; units: number; render: () => ReactNode }[] = [
        { id: 'team-spec', units: 6.5 + textUnits(spec?.description ?? '', 120) * 0.7, render: () => <TeamSpecPanel build={build} data={data} index={index} /> },
        { id: 'team-perks', units: 6 + selectedPerks.reduce((sum, p) => sum + 2.4 + textUnits(p.text, 80) * 0.55, 0), render: () => <TeamPerksPanel build={build} data={data} index={index} /> },
        { id: 'team-anoint', units: 6 + build.anointments.reduce((sum, pid) => sum + 2.1 + textUnits(index.perkById.get(pid)?.text ?? '', 80) * 0.5, 0), render: () => <TeamAnointmentsPanel build={build} data={data} index={index} /> },
        { id: 'team-relics', units: 6 + relicRankRows * 1.25 + build.relics.length * 1.8, render: () => <TeamRelicsPanel build={build} data={data} index={index} /> },
        { id: 'team-cards', units: 6 + cardTierRows * 1.35 + Object.values(build.cardTargets).filter((t) => t > 0).length * 1.2, render: () => <TeamCardsPanel build={build} index={index} /> },
        { id: 'team-guilds', units: 6 + Object.values(build.guildTargets).filter((r) => r > 0).length * 2.3, render: () => <TeamGuildsPanel build={build} data={data} /> },
        { id: 'team-macros', units: 6 + (build.macros ?? []).reduce((sum, m) => sum + 2.4 + m.lines.length * 1.15, 0), render: () => <TeamMacrosPanel build={build} data={data} index={index} /> },
      ];
      const firstHalf = teamBlocks.slice(0, 3);
      const secondHalf = teamBlocks.slice(3);
      const firstUnits = firstHalf.reduce((sum, tb) => sum + tb.units, 0);
      const secondUnits = secondHalf.reduce((sum, tb) => sum + tb.units, 0);
      addBlock(teamSection, { kind: 'atomic', id: 'team-first-half', units: firstUnits }, () => (
        <>{firstHalf.map((tb) => <Fragment key={tb.id}>{tb.render()}</Fragment>)}</>
      ));
      addBlock(teamSection, { kind: 'atomic', id: 'team-second-half', units: secondUnits, breakBefore: true }, () => (
        <>{secondHalf.map((tb) => <Fragment key={tb.id}>{tb.render()}</Fragment>)}</>
      ));
    }
  }

  /* ------------------------------ Acquisition route ------------------------------ */
  if (selected.has('route') && guide.phases.length > 0) {
    const routeSection = addSection({
      input: { sectionId: 'route', tocLabel: 'Acquisition route', kind: 'route', blocks: [] },
      kind: 'route',
    });
    addBlock(routeSection, { kind: 'atomic', id: 'route-intro', units: 3.2 }, () => (
      <div className="pb-section-lead">
        <div className="plan-kicker">Section · Acquisition route</div>
        <h2>Acquisition route</h2>
        <p>Follow in order; tick steps on screen as progress is made.</p>
      </div>
    ));

    const checkedSteps = new Set(progress.steps);
    const phaseItems: { phase: BuildGuide['phases'][number]; items: { step: GuideStep; key: string; number: number }[]; phaseProgress: ProgressSummary['phases'][number] }[] = [];
    for (const phase of guide.phases) {
      const phaseProgress = progressSummary.phases.find((p) => p.phaseId === phase.meta.id)
        ?? { phaseId: phase.meta.id, title: phase.meta.title, band: phase.meta.band, total: phase.steps.length, done: 0, pct: 0, keys: [] };
      const items: { step: GuideStep; key: string; number: number }[] = [];
      phase.steps.forEach((step, stepIndex) => {
        const ref = keyIndex.steps.find((s) => s.phaseId === phase.meta.id && s.stepIndex === stepIndex);
        const key = ref?.key ?? `step:${phase.meta.id}:${step.kind}:${step.id}`;
        const number = ref?.number ?? 0;
        if (config.hideCompleted && checkedSteps.has(key)) return;
        items.push({ step, key, number });
      });
      if (items.length > 0) phaseItems.push({ phase, items, phaseProgress });
    }

    if (phaseItems.length === 0 && config.hideCompleted) {
      addBlock(routeSection, { kind: 'atomic', id: 'route-all-done', units: 2.0 }, () => (
        <p className="plan-none">All acquisition route steps are checked off.</p>
      ));
    }

    for (const { phase, items, phaseProgress } of phaseItems) {
      const headerUnits = 4.1;
      addBlock(
        routeSection,
        {
          kind: 'rows',
          id: `route-${phase.meta.id}`,
          headerUnits,
          rowUnits: items.map(({ step }) => 1.25 + (step.title.length > 52 ? 0.7 : 0) + ((step.where || step.cost || step.gate) ? 0.45 : 0)),
        },
        (slice) => {
          const rows = items.slice(slice.rowStart ?? 0, slice.rowEnd ?? 0);
          return (
            <div className="pb-route-block">
              <div className="pb-phase-head">
                <div className="pb-phase-title">
                  <span className="pb-phase-band">{phase.meta.band}</span>
                  <h3>{phase.meta.title}{slice.continued ? ' (continued)' : ''}</h3>
                </div>
                {!slice.continued && <p className="pb-phase-summary">{phase.meta.summary}</p>}
                {!slice.continued && phase.meta.milestones.length > 0 && (
                  <p className="pb-milestones">{phase.meta.milestones.join(' · ')}</p>
                )}
                <div className="pb-phase-progress" aria-label={`${phase.meta.title} progress: ${phaseProgress.done} of ${phaseProgress.total} done`}>
                  <span className="pb-phase-progress-text">{phaseProgress.done}/{phaseProgress.total} done · {phaseProgress.pct}%</span>
                  <span className="pb-progress-track" aria-hidden="true"><span className="pb-progress-fill" style={{ width: `${phaseProgress.pct}%` }} /></span>
                </div>
              </div>
              <ol className="pb-steps">
                {rows.map(({ step, key, number }) => {
                  const checked = checkedSteps.has(key);
                  return (
                    <li
                      className={`pb-step-row${checked ? ' is-done' : ''}`}
                      key={key}
                      id={progressDomId('step', key)}
                      data-check-key={key}
                      tabIndex={0}
                      onClick={() => args.onToggleStep(key)}
                    >
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={checked}
                        aria-label={`${checked ? 'Uncheck' : 'Check'} step ${number}: ${step.title}`}
                        className={`pb-check${checked ? ' is-done motion-check-stamp' : ''}`}
                        onClick={(e) => { e.stopPropagation(); args.onToggleStep(key); }}
                      >
                        {checked && <Check size={11} aria-hidden="true" />}
                      </button>
                      <span className="pb-step-no">{number}</span>
                      <span className="pb-step-main">
                        <strong>{step.title}</strong>
                        {(step.where || step.cost || step.gate) && (
                          <span className="pb-step-meta">
                            {step.where && <span>{step.where}</span>}
                            {step.cost && <span>{step.cost}</span>}
                            {step.gate && <span>{step.gate}</span>}
                          </span>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ol>
            </div>
          );
        },
      );
    }
  }

  /* ------------------------------ Shopping list ------------------------------ */
  if (selected.has('shopping') && guide.shopping.length > 0) {
    const shopSection = addSection({
      input: { sectionId: 'shopping', tocLabel: 'Shopping list', kind: 'shopping', blocks: [] },
      kind: 'shopping',
    });
    addBlock(shopSection, { kind: 'atomic', id: 'shopping-intro', units: 3.0 }, () => (
      <div className="pb-section-lead">
        <div className="plan-kicker">Section · Shopping list</div>
        <h2>Shopping list</h2>
        <p>Requirements by source.</p>
      </div>
    ));
    const checkedShop = new Set(progress.shop);
    const showNotes = config.preset === 'full';
    let anyRows = false;
    for (const group of guide.shopping) {
      const items = group.items
        .map((item, idx) => {
          const keys = keyIndex.shopKeyByCategory.get(group.category) ?? [];
          const key = keys[idx] ?? `${group.category}|${item.id}`;
          return { item, key };
        })
        .filter(({ key }) => !(config.hideCompleted && checkedShop.has(key)));
      if (items.length === 0) continue;
      anyRows = true;
      addBlock(
        shopSection,
        {
          kind: 'rows',
          id: `shop-${group.category}`,
          headerUnits: 2.1,
          rowUnits: items.map(({ item }) => 1.25 + textUnits(`${item.where} ${item.cost ?? ''} ${showNotes ? item.note ?? '' : ''}`, 95) * 0.45),
        },
        (slice) => {
          const rows = items.slice(slice.rowStart ?? 0, slice.rowEnd ?? 0);
          return (
            <div className="pb-shop-block">
              <h3 className="pb-shop-cat">{group.category}{slice.continued ? ' (continued)' : ''} <span>{group.items.length} item{group.items.length === 1 ? '' : 's'}</span></h3>
              <ul className="pb-shop-list">
                {rows.map(({ item, key }) => {
                  const checked = checkedShop.has(key);
                  return (
                    <li
                      className={`pb-shop-row${checked ? ' is-done' : ''}`}
                      key={key}
                      id={progressDomId('shop', key)}
                      data-check-key={key}
                      tabIndex={0}
                      onClick={() => args.onToggleShop(key)}
                    >
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={checked}
                        aria-label={`${checked ? 'Uncheck' : 'Check'} shopping item ${item.name}`}
                        className={`pb-check${checked ? ' is-done motion-check-stamp' : ''}`}
                        onClick={(e) => { e.stopPropagation(); args.onToggleShop(key); }}
                      >
                        {checked && <Check size={11} aria-hidden="true" />}
                      </button>
                      <span className="pb-shop-name">{item.name}</span>
                      <span className="pb-shop-qty">{item.qty}</span>
                      <span className="pb-shop-where">
                        {item.where}{item.cost ? ` · ${item.cost}` : ''}{showNotes && item.note ? ` — ${item.note}` : ''}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        },
      );
    }
    if (!anyRows && config.hideCompleted) {
      addBlock(shopSection, { kind: 'atomic', id: 'shopping-all-done', units: 2.0 }, () => (
        <p className="plan-none">All shopping items are checked off.</p>
      ));
    }
  }

  /* ------------------------------ Sources ------------------------------ */
  if (selected.has('sources') && config.detail.sources !== 'off') {
    const allItems: SourceItem[] = [
      ...sources.party.flatMap((g) => g.items),
      ...sources.team,
    ];
    if (allItems.length > 0) {
      const mode = config.detail.sources;
      const citationMap = buildCitationMap(allItems);
      const unknownCount = allItems.filter((it) => it.claims.length === 0).length;
      const uniqueCount = citationMap.size;
      const srcSection = addSection({
        input: { sectionId: 'sources', tocLabel: mode === 'index' ? 'Sources & citations' : 'Sources & evidence', kind: 'sources', blocks: [] },
        kind: 'sources',
      });
      addBlock(srcSection, { kind: 'atomic', id: 'sources-intro', units: 3.0 }, () => (
        <div className="pb-section-lead">
          <div className="plan-kicker">Section · Sources</div>
          <h2>{mode === 'index' ? 'Sources & citations' : 'Sources & evidence'}</h2>
          <p>
            {mode === 'index'
              ? `${uniqueCount} unique citation${uniqueCount === 1 ? '' : 's'} across ${allItems.length} item${allItems.length === 1 ? '' : 's'} · ${unknownCount} item${unknownCount === 1 ? '' : 's'} with unknown source.`
              : `${unknownCount} of ${allItems.length} item${allItems.length === 1 ? '' : 's'} with unknown source.`}
          </p>
        </div>
      ));

      const groups: { key: string; heading: string; items: SourceItem[] }[] = [
        ...sources.party.map((g) => ({ key: `slot-${g.slotIndex}`, heading: g.heading, items: g.items })).filter((g) => g.items.length > 0),
        ...(sources.team.length > 0 ? [{ key: 'team', heading: 'Team & rules', items: sources.team }] : []),
      ];

      if (mode === 'index') {
        for (const group of groups) {
          addBlock(
            srcSection,
            {
              kind: 'rows',
              id: `src-index-${group.key}`,
              headerUnits: 2.3,
              rowUnits: group.items.map((item) => {
                const claimText = item.claims.map((c) => `${c.label} ${c.cost ?? ''} ${c.prerequisites ?? ''} ${c.evidence ?? ''}`).join(' ');
                return 1.4 + item.claims.length * 1.3 + textUnits(claimText, 100) * 0.75;
              }),
            },
            (slice) => {
              const rows = group.items.slice(slice.rowStart ?? 0, slice.rowEnd ?? 0);
              return (
                <div className="plan-source-group">
                  <h3 className="plan-source-group-title">{group.heading}{slice.continued ? ' (continued)' : ''}</h3>
                  {rows.map((item, idx) => (
                    <CompactSourceItem key={`${item.key}-${slice.rowStart ?? 0}-${idx}`} item={item} citationNumbers={citationMap} />
                  ))}
                </div>
              );
            },
          );
        }
      } else {
        for (const group of groups) {
          addBlock(srcSection, { kind: 'atomic', id: `src-full-head-${group.key}`, units: 2.0 }, () => (
            <h3 className="plan-source-group-title">{group.heading}</h3>
          ));
          for (const item of group.items) {
            const claims = item.claims;
            const blockId = `src-full-${group.key}-${item.key}`;
            if (claims.length === 0) {
              addBlock(srcSection, { kind: 'atomic', id: blockId, units: 2.6 }, () => (
                <div className="plan-source-item is-full" tabIndex={0}>
                  <h4 className="plan-source-item-title">{item.title}</h4>
                  <p className="plan-muted-line plan-source-unknown">Unknown — no source recorded for this item in the 2.0 snapshot.</p>
                </div>
              ));
              continue;
            }
            addBlock(
              srcSection,
              {
                kind: 'rows',
                id: blockId,
                headerUnits: 2.4,
                rowUnits: claims.map((claim) => 5.2 + textUnits(`${claim.label} ${claim.detail ?? ''} ${claim.location ?? ''} ${claim.cost ?? ''} ${claim.prerequisites ?? ''} ${claim.evidenceUrl ?? ''}`, 74) * 1.08),
              },
              (slice) => {
                const rows = claims.slice(slice.rowStart ?? 0, slice.rowEnd ?? 0);
                return (
                  <div className="plan-source-item is-full" tabIndex={0}>
                    <h4 className="plan-source-item-title">{item.title}{slice.continued ? ' (continued)' : ''}</h4>
                    <div className="source-list pb-full-claim-list">
                      {rows.map((claim, idx) => (
                        <FullSourceClaim key={`${claim.kind}-${slice.rowStart ?? 0}-${idx}`} claim={claim} data={data} />
                      ))}
                    </div>
                  </div>
                );
              },
            );
          }
        }
      }
    }
  }

  /* ------------------------------ Author commentary & macros ------------------------------ */
  if (selected.has('commentary') && pilotNotes.length > 0) {
    const commentarySection = addSection({
      input: { sectionId: 'commentary', tocLabel: 'Author commentary & macros', kind: 'commentary', blocks: [] },
      kind: 'commentary',
    });
    addBlock(commentarySection, { kind: 'atomic', id: 'commentary-intro', units: 3.1 }, () => (
      <div className="pb-section-lead">
        <div className="plan-kicker">Section · Author commentary</div>
        <h2>Author commentary &amp; macros</h2>
        <p>Strategy, combos, priorities, matchups.</p>
      </div>
    ));
    const commentaryPlan = planCommentaryRows(pilotNotes);
    addBlock(
      commentarySection,
      {
        kind: 'rows',
        id: 'commentary-rows',
        headerUnits: 1.9,
        rowUnits: commentaryPlan.rowUnits,
      },
      (slice) => {
        const rows = commentaryPlan.rows.slice(slice.rowStart ?? 0, slice.rowEnd ?? 0);
        return (
          <div className="pb-commentary">
            <h3 className="pb-subhead pb-commentary-head">{slice.continued ? 'Author commentary & macros (continued)' : 'Author notes'}</h3>
            {rows.map((row, idx) => (
              <div className={`pb-commentary-row pb-commentary-${row.kind}`} key={`${slice.rowStart ?? 0}-${idx}`}>
                {row.items.map((item) => (
                  <div className="pb-commentary-item" key={item.key}>
                    <span className="plan-label">{item.label}{item.continued ? ' (continued)' : ''}</span>
                    <p>{item.text}</p>
                  </div>
                ))}
              </div>
            ))}
          </div>
        );
      },
    );
  }

  /* ------------------------------ Notes ------------------------------ */
  if (selected.has('notes')) {
    const notesSection = addSection({
      input: { sectionId: 'notes', tocLabel: 'Build notes & optimizer record', kind: 'notes', blocks: [] },
      kind: 'notes',
    });
    addBlock(notesSection, { kind: 'atomic', id: 'notes-intro', units: 2.8 }, () => (
      <div className="pb-section-lead">
        <div className="plan-kicker">Section · Notes</div>
        <h2>Build notes &amp; optimizer record</h2>
      </div>
    ));
    addBlock(notesSection, { kind: 'atomic', id: 'notes-editor', units: 1.8 }, () => (
      <InlineNotesEditor notes={build.notes} onSave={args.onSaveNotes} readOnlyHint="Saved with the build." />
    ));
    if (notesSplit.localParagraphs.length > 0) {
      addBlock(
        notesSection,
        {
          kind: 'rows',
          id: 'notes-local',
          headerUnits: 2.1,
          rowUnits: notesSplit.localParagraphs.map((para) => 0.8 + textUnits(para, 105) * 0.7),
        },
        (slice) => {
          const rows = notesSplit.localParagraphs.slice(slice.rowStart ?? 0, slice.rowEnd ?? 0);
          return (
            <div className="pb-note-block">
              <h3>Build notes{slice.continued ? ' (continued)' : ''}</h3>
              {rows.map((para, i) => <p key={i}>{para}</p>)}
            </div>
          );
        },
      );
    }
    if (notesSplit.optimizerLines.length > 0) {
      addBlock(
        notesSection,
        {
          kind: 'rows',
          id: 'notes-optimizer',
          headerUnits: 2.2,
          rowUnits: notesSplit.optimizerLines.map((line) => 0.8 + textUnits(line, 100) * 0.6),
        },
        (slice) => {
          const rows = notesSplit.optimizerLines.slice(slice.rowStart ?? 0, slice.rowEnd ?? 0);
          return (
            <div className="pb-note-block pb-optimizer-record">
              <h3>Optimizer record{slice.continued ? ' (continued)' : ''}</h3>
              <ul className="pb-optimizer-list">
                {rows.map((line, i) => <li key={i}>{line}</li>)}
              </ul>
            </div>
          );
        },
      );
    }
    if (notesSplit.localParagraphs.length === 0 && notesSplit.optimizerLines.length === 0) {
      addBlock(notesSection, { kind: 'atomic', id: 'notes-empty', units: 1.8 }, () => (
        <p className="plan-none">No local build notes yet.</p>
      ));
    }
  }

  /* ------------------------------ Pilot notes (optional custom section) ------------------------------ */
  if (selected.has('pilot')) {
    const pilotSection = addSection({
      input: { sectionId: 'pilot', tocLabel: 'Pilot notes', kind: 'pilot', blocks: [] },
      kind: 'pilot',
    });
    addBlock(pilotSection, { kind: 'atomic', id: 'pilot-intro', units: 2.6 }, () => (
      <div className="pb-section-lead">
        <div className="plan-kicker">Section · Pilot notes</div>
        <h2>Pilot notes</h2>
      </div>
    ));
    const showShared = !summaryOn && pilotNotes.length > 0;
    if (pilotNotes.length > 0 && showShared) {
      addBlock(
        pilotSection,
        {
          kind: 'rows',
          id: 'pilot-shared',
          headerUnits: 1.8,
          rowUnits: pilotNotes.map((n) => 0.9 + textUnits(n.text, 95) * 0.6),
        },
        (slice) => {
          const rows = pilotNotes.slice(slice.rowStart ?? 0, slice.rowEnd ?? 0);
          return (
            <section className="pb-pilot-summary">
              <h3 className="pb-cover-h2">Shared summary &amp; piloting</h3>
              <div className="pb-pilot-more-list">
                {rows.map((note) => (
                  <div className="pb-pilot-more-item" key={note.key}>
                    <span className="plan-label">{note.label}</span>
                    <p>{note.text}</p>
                  </div>
                ))}
              </div>
            </section>
          );
        },
      );
    }
    if (notesSplit.localParagraphs.length > 0) {
      addBlock(pilotSection, { kind: 'atomic', id: 'pilot-custom-notes', units: 1.8 + notesSplit.localParagraphs.reduce((sum, p) => sum + 0.8 + textUnits(p, 105) * 0.7, 0) }, () => (
        <div className="pb-note-block">
          <h3>Custom pilot notes (from build notes)</h3>
          {notesSplit.localParagraphs.map((para, i) => <p key={i}>{para}</p>)}
        </div>
      ));
    }
    if (!selected.has('notes')) {
      addBlock(pilotSection, { kind: 'atomic', id: 'pilot-editor', units: 1.8 }, () => (
        <InlineNotesEditor notes={build.notes} onSave={args.onSaveNotes} readOnlyHint="Uses the build's Notes field." />
      ));
    } else {
      addBlock(pilotSection, { kind: 'atomic', id: 'pilot-notes-link', units: 1.0 }, () => (
        <p className="plan-muted-line">Build notes are editable inline in the Notes section and Workbench.</p>
      ));
    }
  }

  /* ------------------------------ Simulator summary ------------------------------ */
  if (selected.has('numbers') && simResult) {
    const e = simResult.expected;
    const combatants = Array.isArray(e?.combatants) ? e.combatants : [];
    const hasAlly = combatants.some((c) => c.side === 'ally');
    if (hasAlly) {
      const numSection = addSection({
        input: { sectionId: 'numbers', tocLabel: 'Simulator & benchmarks', kind: 'numbers', blocks: [] },
        kind: 'numbers',
      });
      const isClear = e.waves != null || e.clearTurns != null;
      const effectiveResolved = isClear || simResolved.objective !== 'clear'
        ? simResolved
        : { ...simResolved, kind: 'fallback-dummy' as const, objective: 'dummy' as const };
      const effectiveSummary = describeScenario(effectiveResolved);
      const objectiveMode = normalizeObjectiveMode(effectiveResolved.objectiveMode ?? simOptions.objective);
      const objectiveText = effectiveResolved.objective === 'dummy'
        ? 'training dummy (no enemy turns)'
        : objectiveLabel(objectiveMode, effectiveResolved.survivalTurns ?? simOptions.survivalTurns);
      const instabilityMeta = resolveInstabilityMetadata(simOptions.instability ?? 0);
      const difficultyLabel = describeDifficultySetting(simOptions.difficulty ?? 0);
      const ladder = buildBenchmarkLadder({
        data,
        index,
        targetRd: simOptions.realmDepth,
        targetLevel: simOptions.level,
        baseOptions: simOptions,
      });
      const weightShort: Record<string, string> = {
        damage: 'Damage', ttk: 'TTK', speed: 'Speed', survivability: 'Survive', worstSurvival: 'Worst',
        control: 'Control', consistency: 'Reliability', acquisition: 'Cost',
      };
      const optimizerPresets = OPTIMIZER_GOAL_PRESETS.map((p) => ({
        id: p.id,
        label: p.label,
        optimizes: p.tagline,
        sacrifices: p.sacrifices,
        objectiveLabel: p.objective === 'no-loss'
          ? 'No-loss objective'
          : p.objective === 'survival'
            ? `Survive ${p.survivalTurns ?? 5} turns`
            : null,
        weightSummary: Object.entries(p.weights)
          .filter(([, v]) => typeof v === 'number' && Number.isFinite(v) && Number(v) > 0)
          .map(([k, v]) => `${weightShort[k] ?? k} ${Math.round(Number(v))}`)
          .join(' · '),
        softCost: p.softCost,
        hardRd: p.hardRd,
      }));
      const optimizerDefaultPreset = DEFAULT_GOAL_PRESET_ID;
      const scenarioDefs = Array.isArray(data.scenarios?.scenarios) ? data.scenarios.scenarios : [];
      const scenarioCategoryCounts = (() => {
        const counts = new Map<string, number>();
        for (const def of scenarioDefs) {
          if (!def?.category) continue;
          counts.set(def.category, (counts.get(def.category) ?? 0) + 1);
        }
        const labels: Record<string, string> = {
          realm: 'Realm', story: 'Story', nether: 'Nether boss', gate: 'Gate', master: 'Master', falsegod: 'False God',
        };
        return [...counts.entries()].map(([key, count]) => ({ label: labels[key] ?? key, count }));
      })();
      const wavesTotal = isClear ? (e.waves ?? 1) : 0;
      const wavesCleared = isClear ? (e.wavesCleared ?? (e.clearTurns != null ? wavesTotal : 0)) : 0;
      const clearTurns = e.clearTurns ?? e.ttkTurns;
      const encounterHp = e.encounterHp ?? e.targetHp;
      const perTurn = Array.isArray(e.perTurn) ? e.perTurn : [];
      const breakdownRows = Array.isArray(e.breakdown) ? e.breakdown.slice(0, 8) : [];
      const logLines = Array.isArray(e.log) ? e.log : [];
      const waveNums = isClear && wavesTotal > 1 ? playbookTurnWaves(perTurn, combatants, wavesTotal) : [];
      const assumptions = buildPlaybookAssumptions(simResult);
      const enemyCov = simResult.enemyCoverage;
      const scenarioWarnings = [...new Set([
        ...simResolved.warnings,
        ...assumptions.warnings,
      ])];
      const scenarioUnmodeled = [...new Set([
        ...(simResolved.unmodeled ?? []),
        ...assumptions.unmodeled,
      ])];
      const baselineText = (() => {
        const parts: string[] = [];
        if (simOptions.baseline?.guildBonuses) parts.push('Guild bonuses');
        if (simOptions.baseline?.mastery) parts.push('Max Mastery');
        if (simOptions.baseline?.knowledge) parts.push('Knowledge rank C');
        if (simOptions.baseline?.personality) parts.push('Optimal Personality');
        return parts.length ? parts.join(', ') : 'Neutral baselines';
      })();
      const capturedLabel = snapshotMeta?.capturedAt ? formatDateTime(snapshotMeta.capturedAt) : formatDateTime(generatedAt);

      addBlock(numSection, { kind: 'atomic', id: 'num-head', units: 4.8 }, () => (
        <div className="pb-section-lead">
          <div className="plan-kicker">Section · Simulator &amp; benchmarks</div>
          <h2>Simulator &amp; benchmarks</h2>
          <p>{effectiveSummary.label} — {effectiveSummary.detail}. Objective: {objectiveText}. Deterministic engine estimate; actual game results can differ.</p>
          <ScenarioChips badges={effectiveSummary.badges} />
        </div>
      ));

      addBlock(numSection, { kind: 'atomic', id: 'num-strip', units: 6.2 }, () => (
        <div className="pb-sim-strip" aria-label="Simulator settings">
          <span className="pb-sim-chip"><em>Scenario</em><strong>{effectiveSummary.label}</strong></span>
          <span className="pb-sim-chip"><em>Kind</em><strong>{effectiveResolved.kind}</strong></span>
          <span className="pb-sim-chip"><em>Objective</em><strong>{objectiveText}</strong></span>
          <span className="pb-sim-chip"><em>Horizon</em><strong>{simOptions.horizon} turns</strong></span>
          <span className="pb-sim-chip"><em>Gear</em><strong>{simOptions.gearMode === 'max' ? 'Max gear' : 'Benchmark gear'}</strong></span>
          <span className="pb-sim-chip"><em>Baselines</em><strong>{baselineText}</strong></span>
          <span className="pb-sim-chip"><em>Levels</em><strong>Ally {effectiveResolved.allyLevel} / Enemy {effectiveResolved.enemyLevel}</strong></span>
          <span className="pb-sim-chip"><em>Realm Depth</em><strong>{effectiveResolved.realmDepth}</strong></span>
          <span className="pb-sim-chip"><em>Difficulty</em><strong>{difficultyLabel}</strong></span>
          <span className="pb-sim-chip"><em>Instability</em><strong>{instabilityMeta.level === 0 ? '0 (Off)' : `${instabilityMeta.level} / 5`}</strong></span>
          <span className="pb-sim-chip"><em>Captured</em><strong>{capturedLabel}</strong></span>
        </div>
      ));

      addBlock(numSection, { kind: 'atomic', id: 'num-context', units: 10.8 }, () => (
        <div className="pb-v42-context">
          <BenchmarkAssumptionStrip
            gearMode={simOptions.gearMode}
            baselines={baselineText.split(', ')}
            horizon={simOptions.horizon}
            level={effectiveResolved.allyLevel}
            difficultyLabel={difficultyLabel}
          />
          <InstabilityBlock meta={instabilityMeta} />
        </div>
      ));

      addBlock(numSection, { kind: 'atomic', id: 'num-metrics', units: 10.2 }, () => (
        <>
          <div className="pb-metrics">
            {isClear ? (
              <>
                <div>
                  <span>Damage to clear</span>
                  <strong>{formatDamage(e.totalDamage)}</strong>
                  <em>{formatDamage(simResult.worst.totalDamage)} – {formatDamage(simResult.best.totalDamage)} bounds · target HP {formatDamage(e.targetHp)} / total {formatDamage(encounterHp)}</em>
                </div>
                <div>
                  <span>Turns to clear</span>
                  <strong>{clearTurns != null ? `${clearTurns} turn${clearTurns === 1 ? '' : 's'}` : 'Not cleared in horizon'}</strong>
                  <em>{wavesCleared}/{wavesTotal} wave{wavesTotal === 1 ? '' : 's'} cleared · {formatNumber(e.enemyHpRemainingPct)}% enemy HP left</em>
                </div>
              </>
            ) : (
              <>
                <div><span>Expected damage</span><strong>{formatDamage(e.totalDamage)}</strong><em>{formatDamage(simResult.worst.totalDamage)} – {formatDamage(simResult.best.totalDamage)} bounds</em></div>
                <div><span>Time to kill</span><strong>{e.ttkTurns != null ? `${e.ttkTurns} turn${e.ttkTurns === 1 ? '' : 's'}` : 'Not in horizon'}</strong><em>target HP {formatDamage(e.targetHp)}</em></div>
              </>
            )}
            <div><span>Team HP left</span><strong>{e.teamHpRemainingPct}%</strong><em>took {formatDamage(e.damageTaken)} · {e.deaths} deaths</em></div>
            <div><span>Consistency</span><strong>{Math.round((simResult.worst.totalDamage / Math.max(1, e.totalDamage)) * 100)}%</strong></div>
            <div><span>Modeled coverage</span><strong>{simResult.coverage?.pct ?? 0}%</strong><em>{simResult.coverage?.modeled ?? 0}/{simResult.coverage?.total ?? 0} effects</em></div>
          </div>
        </>
      ));

      if (breakdownRows.length > 0) {
        addBlock(numSection, { kind: 'atomic', id: 'num-breakdown', units: 2.6 + breakdownRows.length * 1.16 }, () => (
          <>
            <h3 className="pb-subhead">Damage by source</h3>
            <div className="pb-breakdown pb-v42-breakdown">
              {breakdownRows.map((b) => (
                <div key={b.source} className="pb-v42-break-row">
                  <span>{b.source}</span>
                  <span className="pb-v42-break-track" aria-hidden="true">
                    <span style={{ width: `${Math.max(2, Math.min(100, b.pct))}%` }} />
                  </span>
                  <em>{formatDamage(b.amount)} · {b.pct}%</em>
                </div>
              ))}
            </div>
          </>
        ));
      }

      if (perTurn.length > 0) {
        addBlock(numSection, { kind: 'atomic', id: 'num-chart', units: 15.5 }, () => (
          <>
            <h3 className="pb-subhead">HP across turns</h3>
            <TurnHpChart perTurn={perTurn} wavesTotal={wavesTotal} waveNums={waveNums} />
          </>
        ));
        addBlock(
          numSection,
          {
            kind: 'rows',
            id: 'num-turns',
            headerUnits: 2.3,
            rowUnits: perTurn.map(() => 1.25),
          },
          (slice) => {
            const rows = perTurn.slice(slice.rowStart ?? 0, slice.rowEnd ?? 0);
            return (
              <>
                <h3 className="pb-subhead">Turn-by-turn{slice.continued ? ' (continued)' : ''}</h3>
                <table className="plan-overview-table pb-num-table">
                  <thead>
                    <tr>
                      <th>Turn</th>
                      {wavesTotal > 1 && <th>Wave</th>}
                      <th>Damage</th><th>Damage taken</th><th>Enemy HP</th><th>Team HP</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((pt, idx) => {
                      const absoluteIndex = (slice.rowStart ?? 0) + idx;
                      return (
                        <tr key={pt.turn}>
                          <td>{pt.turn}</td>
                          {wavesTotal > 1 && <td>{waveNums[absoluteIndex] != null ? `Wave ${waveNums[absoluteIndex]}` : '—'}</td>}
                          <td>{formatNumber(pt.damage)}</td><td>{formatNumber(pt.damageTaken)}</td><td>{pt.enemyHpRemainingPct}%</td><td>{pt.teamHpRemainingPct}%</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </>
            );
          },
        );
      }

      const ignored = simResult.coverage?.ignored ?? [];
      const enemyIgnored = enemyCov?.ignored ?? [];
      const hasEnemyCoverage = !!enemyCov && (enemyCov.total > 0 || enemyIgnored.length > 0);
      if (config.detail.coverage === 'brief') {
        const hasAny = ignored.length > 0 || hasEnemyCoverage || scenarioWarnings.length > 0 || scenarioUnmodeled.length > 0;
        if (hasAny) {
          const units = 2.6 + (ignored.length ? 1.0 : 0) + (hasEnemyCoverage ? 1.0 : 0) + (scenarioWarnings.length ? 1.0 : 0) + (scenarioUnmodeled.length ? 1.0 : 0);
          addBlock(numSection, { kind: 'atomic', id: 'num-coverage', units }, () => (
            <div className="pb-coverage">
              <h3 className="pb-subhead">Coverage summary</h3>
              {ignored.length > 0 && (
                <p className="pb-cov-note">
                  <strong>Unmodeled build effects:</strong> {ignored.slice(0, 6).join(', ')}
                  {ignored.length > 6 ? ` (+${ignored.length - 6} more)` : ''}.
                </p>
              )}
              {hasEnemyCoverage && enemyCov && (
                <p className="pb-cov-note">
                  <strong>Enemy coverage:</strong> {enemyCov.pct}% modeled ({enemyCov.modeled}/{enemyCov.total})
                  {enemyIgnored.length > 0 ? ` · unmodeled: ${enemyIgnored.slice(0, 4).join(', ')}${enemyIgnored.length > 4 ? ` (+${enemyIgnored.length - 4} more)` : ''}` : ''}.
                </p>
              )}
              {scenarioWarnings.length > 0 && (
                <p className="pb-cov-note">
                  <strong>Scenario warnings:</strong> {scenarioWarnings.slice(0, 3).join(' · ')}
                  {scenarioWarnings.length > 3 ? ` (+${scenarioWarnings.length - 3} more)` : ''}.
                </p>
              )}
              {scenarioUnmodeled.length > 0 && (
                <p className="pb-cov-note">
                  <strong>Scenario unmodeled notes:</strong> {scenarioUnmodeled.slice(0, 3).join(' · ')}
                  {scenarioUnmodeled.length > 3 ? ` (+${scenarioUnmodeled.length - 3} more)` : ''}.
                </p>
              )}
            </div>
          ));
        }
      } else {
        const coverageLines: { key: string; text: string; strong?: string }[] = [];
        coverageLines.push({ key: 'player-summary', strong: 'Player effects:', text: `${simResult.coverage?.modeled ?? 0}/${simResult.coverage?.total ?? 0} modeled (${simResult.coverage?.pct ?? 0}%)` });
        ignored.forEach((name, i) => coverageLines.push({ key: `ignored-${i}`, strong: 'Unmodeled build effect:', text: name }));
        if (hasEnemyCoverage && enemyCov) {
          coverageLines.push({ key: 'enemy-summary', strong: 'Enemy coverage:', text: `${enemyCov.pct}% modeled (${enemyCov.modeled}/${enemyCov.total})` });
          enemyIgnored.forEach((name, i) => coverageLines.push({ key: `enemy-ignored-${i}`, strong: 'Unmodeled enemy effect:', text: name }));
        }
        scenarioWarnings.forEach((w, i) => coverageLines.push({ key: `warning-${i}`, strong: 'Scenario warning:', text: w }));
        scenarioUnmodeled.forEach((u, i) => coverageLines.push({ key: `unmodeled-${i}`, strong: 'Scenario unmodeled:', text: u }));
        addBlock(
          numSection,
          {
            kind: 'rows',
            id: 'num-coverage',
            headerUnits: 2.2,
            rowUnits: coverageLines.map((line) => 1.0 + textUnits(line.text, 95) * 0.65),
          },
          (slice) => {
            const rows = coverageLines.slice(slice.rowStart ?? 0, slice.rowEnd ?? 0);
            return (
              <div className="pb-coverage">
                <h3 className="pb-subhead">Coverage &amp; unmodeled{slice.continued ? ' (continued)' : ''}</h3>
                <ul className="pb-cov-list">
                  {rows.map((line) => (
                    <li key={line.key} className="pb-cov-note"><strong>{line.strong}</strong> {line.text}</li>
                  ))}
                </ul>
              </div>
            );
          },
        );
      }

      addBlock(numSection, { kind: 'atomic', id: 'num-ladder', units: 16.5 }, () => (
        <BenchmarkLadderDiagram ladder={ladder} />
      ));

      addBlock(numSection, { kind: 'atomic', id: 'num-presets', units: 3.2 + Math.ceil(optimizerPresets.length / 2) * 5.6 }, () => (
        <OptimizerPresetGrid presets={optimizerPresets} defaultId={optimizerDefaultPreset} />
      ));

      addBlock(numSection, { kind: 'atomic', id: 'num-depth', units: 19 }, () => (
        <ScenarioDepthReference
          objectives={objectiveOptions()}
          scenarioCount={scenarioDefs.length}
          categoryCounts={scenarioCategoryCounts}
        />
      ));

      if (config.assumptions === 'summary') {
        addBlock(numSection, { kind: 'atomic', id: 'num-assumptions', units: 2.5 + assumptions.summary.length * 1.55 }, () => (
          <div className="pb-assumptions-block">
            <h3 className="pb-subhead">Modeled formulas &amp; assumptions (summary)</h3>
            <ul className="pb-assumptions">
              {assumptions.summary.map((line, i) => <li key={i}>{line}</li>)}
            </ul>
            <p className="pb-cov-note">Set Assumptions to Full for registry-backed rules.</p>
          </div>
        ));
      } else if (config.assumptions === 'full') {
        addBlock(numSection, { kind: 'atomic', id: 'num-assumptions-head', units: 2.6 }, () => (
          <div className="pb-section-lead pb-assumptions-head">
            <h3 className="pb-subhead">Modeled formulas &amp; assumptions (full appendix)</h3>
            <p className="pb-cov-note">Categorized registry-backed modeling rules used by the deterministic simulator ({assumptions.totalCount} entries).</p>
          </div>
        ));
        for (const category of assumptions.full) {
          addBlock(
            numSection,
            {
              kind: 'rows',
              id: `num-assumption-${category.category}`,
              headerUnits: 2.2,
              rowUnits: category.entries.map((entry) => 2.1 + textUnits(`${entry.headline ?? ''} ${entry.headline && entry.headline !== entry.text ? entry.text : ''}`, 92) * 0.8),
            },
            (slice) => {
              const rows = category.entries.slice(slice.rowStart ?? 0, slice.rowEnd ?? 0);
              return (
                <div className="pb-assumption-cat">
                  <h4 className="pb-subhead pb-assumption-cat-title">{category.label}{slice.continued ? ' (continued)' : ''}</h4>
                  <ul className="pb-assumptions pb-assumption-list">
                    {rows.map((entry) => (
                      <li key={entry.id}>
                        <strong>{entry.headline || entry.text}</strong>
                        {entry.headline && entry.headline !== entry.text && <> — {entry.text}</>}
                        <span className="pb-assumption-meta"> ({ASSUMPTION_CONFIDENCE_LABELS[entry.confidence] ?? entry.confidence} · {entry.source})</span>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            },
          );
        }
        if (assumptions.extras.length > 0) {
          addBlock(
            numSection,
            {
              kind: 'rows',
              id: 'num-assumption-extras',
              headerUnits: 2.0,
              rowUnits: assumptions.extras.map((line) => 1.6 + textUnits(line, 95) * 0.7),
            },
            (slice) => {
              const rows = assumptions.extras.slice(slice.rowStart ?? 0, slice.rowEnd ?? 0);
              return (
                <div className="pb-assumption-cat">
                  <h4 className="pb-subhead pb-assumption-cat-title">Additional simulation notes{slice.continued ? ' (continued)' : ''}</h4>
                  <ul className="pb-assumptions pb-assumption-list">
                    {rows.map((line, i) => <li key={i}>{line}</li>)}
                  </ul>
                </div>
              );
            },
          );
        }
      }

      if (config.detail.turnLog && logLines.length > 0) {
        addBlock(
          numSection,
          {
            kind: 'rows',
            id: 'num-turnlog',
            headerUnits: 2.2,
            rowUnits: logLines.map((line) => 1.1 + textUnits(line, 100) * 0.65),
          },
          (slice) => {
            const rows = logLines.slice(slice.rowStart ?? 0, slice.rowEnd ?? 0);
            return (
              <div className="pb-turnlog-block">
                <h3 className="pb-subhead">Full turn log{slice.continued ? ' (continued)' : ''}</h3>
                <ol className="pb-turnlog" start={(slice.rowStart ?? 0) + 1}>
                  {rows.map((line, i) => <li key={i}>{line}</li>)}
                </ol>
              </div>
            );
          },
        );
      }
    }
  }

  /* ------------------------------ Colophon (appended to last section) ------------------------------ */
  if (sections.length > 0) {
    const last = sections[sections.length - 1];
    const baselineText = (() => {
      const parts: string[] = [];
      if (simOptions.baseline?.guildBonuses) parts.push('Guild bonuses');
      if (simOptions.baseline?.mastery) parts.push('Max Mastery');
      if (simOptions.baseline?.knowledge) parts.push('Knowledge rank C');
      if (simOptions.baseline?.personality) parts.push('Optimal Personality');
      return parts.length ? parts.join(', ') : 'Neutral baselines';
    })();
    const colophonUnits = 7.0;
    addBlock(last, { kind: 'atomic', id: 'colophon', units: colophonUnits }, () => (
      <section className="pb-colophon" aria-label="Colophon and metadata">
        <h2 className="pb-cover-h2">Colophon &amp; metadata</h2>
        <dl className="pb-colophon-list">
          <div><dt>Build</dt><dd>{build.name || 'Untitled build'} · updated {formatDateTime(build.updatedAt)}</dd></div>
          <div><dt>Data snapshot</dt><dd>{data.meta.snapshot} · game build {data.meta.steamBuildId || '—'} · ruleset {data.meta.ruleset || '2.0'}</dd></div>
          <div><dt>Snapshot</dt><dd>{snapshotMeta?.capturedAt ? `Captured ${formatDateTime(snapshotMeta.capturedAt)} (${snapshotMeta.source})` : 'Captured when printing, sharing or exporting.'}</dd></div>
          <div><dt>Output</dt><dd>{PLAYBOOK_PRESETS[config.preset].label} preset · {config.pageSize === 'letter' ? 'US Letter' : 'A4'} · {config.margins === 'narrow' ? '9 mm narrow' : '12 mm standard'} margins · {config.colorMode === 'ink' ? 'ink-friendly' : 'colour'} · assumptions {config.assumptions}</dd></div>
          <div><dt>Simulator</dt><dd>{simSummary.label} ({simResolved.kind}) · {simOptions.horizon} turns · {simOptions.gearMode === 'max' ? 'max gear' : 'benchmark gear (T50 Artifact, max gems, no Relics/cards/Guilds/Nether)'} · {baselineText} · ally Lv {simResolved.allyLevel} / enemy Lv {simResolved.enemyLevel} · RD {simResolved.realmDepth} · Instability {resolveInstabilityMetadata(simOptions.instability ?? 0).level === 0 ? '0 (Off)' : `${resolveInstabilityMetadata(simOptions.instability ?? 0).level} / 5`} · Difficulty {describeDifficultySetting(simOptions.difficulty ?? 0)}</dd></div>
          <div><dt>Credits</dt><dd>Siralim Atlas — deterministic simulator and Playbook · gameplay data from the installed 2.0 game files and the Siralim Wiki.</dd></div>
        </dl>
      </section>
    ));
  }

  return { sections, renderers };
}


/* --------------------------------------------------------------------------
   Component
   -------------------------------------------------------------------------- */

export function PlaybookPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const sheetMenu = useContextMenu();
  const { data, index } = useAppData();
  const build = useBuild(id);
  const { patchBuild } = useBuilds();

  const [selection, setSelection] = useState<PlaybookConfigSelection>(() => (
    build ? readBuildConfig(build.id) : { config: normalizePlaybookConfig(null), isOverride: false }
  ));
  const config = selection.config;
  const [progress, setProgress] = useState<PlaybookProgress>({ steps: [], shop: [] });
  const [notice, setNotice] = useState<string | null>(null);
  const [undoProgress, setUndoProgress] = useState<PlaybookProgress | null>(null);
  const [resetConfirm, setResetConfirm] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [markdownOpen, setMarkdownOpen] = useState(false);
  const [markdownText, setMarkdownText] = useState('');
  const [matchSelection, setMatchSelection] = useState(true);
  const [exportSheetOpen, setExportSheetOpen] = useState(false);
  const [snapshot, setSnapshot] = useState<CapturedSnapshot | null>(null);
  const [printing, setPrinting] = useState(false);
  const [exportRendering, setExportRendering] = useState(false);
  const [activePageKey, setActivePageKey] = useState<string | null>(null);
  const [collapsedPages, setCollapsedPages] = useState<Set<string>>(() => new Set());
  const [snapshotTick, setSnapshotTick] = useState(0);
  const isMobileViewport = useMediaQuery('(max-width: 720px)');
  const isDesktopRail = useMediaQuery('(min-width: 1180px)');
  const printMedia = useMediaQuery('print');
  const showAllPages = printMedia || printing || exportRendering;
  const [inlineOptionsOpen, setInlineOptionsOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toolbarHeight, setToolbarHeight] = useState(33);
  const [pagerHeight, setPagerHeight] = useState(30);
  const generatedAt = useMemo(() => new Date().toISOString(), [id]);
  const rootRef = useRef<HTMLDivElement>(null);
  const toolbarRef = useRef<HTMLElement>(null);
  const railRef = useRef<HTMLElement>(null);
  const pagesRef = useRef<HTMLDivElement>(null);
  const pagerRef = useRef<HTMLDivElement>(null);
  const pagerAnchorRef = useRef<HTMLDivElement>(null);
  const mobileMenuRef = useRef<HTMLDivElement>(null);
  const pageNavRef = useRef<Array<{ key: string; sectionId: string; pageInSection: number }>>([]);
  const pendingJumpRef = useRef<{ domId: string; sectionId: PlaybookSectionId } | null>(null);
  const toggleStepRef = useRef<(key: string) => void>(() => {});
  const toggleShopRef = useRef<(key: string) => void>(() => {});
  const toolbarHeightRef = useRef(33);
  toolbarHeightRef.current = toolbarHeight;

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 3200);
    return () => window.clearTimeout(t);
  }, [notice]);

  useEffect(() => {
    if (!undoProgress) return;
    const t = window.setTimeout(() => setUndoProgress(null), 12000);
    return () => window.clearTimeout(t);
  }, [undoProgress]);

  useEffect(() => {
    if (!inlineOptionsOpen) return;
    const onKey = (ev: KeyboardEvent) => { if (isEscapeKeyEvent(ev)) setInlineOptionsOpen(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [inlineOptionsOpen]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKey = (ev: KeyboardEvent) => { if (isEscapeKeyEvent(ev)) setMobileMenuOpen(false); };
    const onPointer = (ev: PointerEvent) => {
      if (mobileMenuRef.current && !mobileMenuRef.current.contains(ev.target as Node)) setMobileMenuOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, [mobileMenuOpen]);

  useEffect(() => {
    if (!isMobileViewport) setMobileMenuOpen(false);
  }, [isMobileViewport]);

  /* Force all sheets into the DOM synchronously for native print (Ctrl+P) and print media. */
  useEffect(() => {
    const onBefore = () => {
      try { flushSync(() => setPrinting(true)); } catch { setPrinting(true); }
    };
    const onAfter = () => setPrinting(false);
    window.addEventListener('beforeprint', onBefore);
    window.addEventListener('afterprint', onAfter);
    return () => {
      window.removeEventListener('beforeprint', onBefore);
      window.removeEventListener('afterprint', onAfter);
    };
  }, []);

  useEffect(() => {
    if (!build) return;
    const previous = document.title;
    const apply = () => { document.title = build.name || 'Untitled build'; };
    apply();
    window.addEventListener('beforeprint', apply);
    return () => {
      window.removeEventListener('beforeprint', apply);
      document.title = previous;
    };
  }, [build?.name]);

  useEffect(() => {
    const styleId = 'pb-print-page-style';
    let el = document.getElementById(styleId) as HTMLStyleElement | null;
    if (!el) {
      el = document.createElement('style');
      el.id = styleId;
      document.head.appendChild(el);
    }
    el.textContent = `@page { size: ${config.pageSize === 'letter' ? 'letter' : 'A4'} portrait; margin: 0; }`;
    return () => {
      const current = document.getElementById(styleId);
      if (current) current.remove();
    };
  }, [config.pageSize]);

  const simOptions = useMemo(() => {
    try {
      return resolveDefaultSimOptions(loadSimOptions(), build, data);
    } catch {
      return loadSimOptions();
    }
  }, [build, data]);
  const simResolved = useMemo(() => resolveSimScenario(simOptions, data, index), [simOptions, data, index]);
  const simSummary = useMemo(() => describeScenario(simResolved), [simResolved]);

  const guide = useMemo(() => (build ? buildAcquisitionGuide(build, data, index) : null), [build, data, index]);
  const keyIndex = useMemo(() => (guide ? buildGuideKeyIndex(guide) : null), [guide]);
  const issues = useMemo(() => (build ? validateBuild(build, data, index) : []), [build, data, index]);
  const groupedIssues = useMemo(() => groupIssues(issues), [issues]);
  const sources = useMemo(() => (build ? collectSourceItems(build, data, index) : null), [build, data, index]);

  const simResult = useMemo(() => {
    if (!build || !config.sections.includes('numbers')) return null;
    try {
      return evaluateBuild(build, data, index, simOptions, 'playbook');
    } catch {
      return null;
    }
  }, [build, data, index, config.sections, simOptions]);

  // Load config/progress/snapshot when navigating to a build or when the guide's stable keys change.
  useEffect(() => {
    if (!build) return;
    setSelection(readBuildConfig(build.id));
    const stored = readStoredSnapshot(build.id);
    setSnapshot(stored);
    setCollapsedPages(new Set());
    setResetConfirm(false);
    setUndoProgress(null);
    setActivePageKey(null);
    setInlineOptionsOpen(false);
    setMobileMenuOpen(false);
    pendingJumpRef.current = null;
  }, [build?.id]);

  useEffect(() => {
    if (!build || !keyIndex) return;
    const valid = progressValidity(keyIndex);
    const reconciled = loadReconciledPlaybookProgress(build.id, valid);
    setProgress(reconciled);
  }, [build?.id, keyIndex]);

  useEffect(() => {
    toggleStepRef.current = (key: string) => {
      if (!build) return;
      setProgress(togglePlaybookProgress(build.id, 'steps', key));
    };
    toggleShopRef.current = (key: string) => {
      if (!build) return;
      setProgress(togglePlaybookProgress(build.id, 'shop', key));
    };
  }, [build?.id]);

  const shared = useMemo(() => (
    build && guide ? resolveSharedOrigin(build, data, guide.origin) : {
      record: null, isShared: false, isEdited: false, approved: false, badgeLabel: null,
    }
  ), [build, data, guide]);
  const pilotNotes = useMemo(() => (guide ? sharedPilotNotes(guide.origin) : []), [guide]);
  const hasPilotNotes = pilotNotes.length > 0;
  const hasBuildNotes = useMemo(() => {
    if (!build) return false;
    const split = splitBuildNotes(build.notes);
    return split.localParagraphs.length > 0 || split.optimizerLines.length > 0;
  }, [build]);
  const effectiveConfig = useMemo(() => applyPlaybookContentDefaults(config, {
    hasBuildNotes,
    hasPilotNotes,
    isOverride: selection.isOverride,
  }), [config, hasBuildNotes, hasPilotNotes, selection.isOverride]);
  const sections = effectiveConfig.sections;
  const progressSummary = useMemo<ProgressSummary>(() => {
    if (!guide || !keyIndex) {
      return { phases: [], doneSteps: 0, totalSteps: 0, doneShop: 0, totalShop: 0, doneTotal: 0, totalTotal: 0, pct: 0 };
    }
    return summarizeProgress(guide, keyIndex, progress);
  }, [guide, keyIndex, progress]);

  const nextUnchecked = useMemo(() => (
    guide && keyIndex ? findNextUnchecked(keyIndex, guide, progress) : null
  ), [guide, keyIndex, progress]);

  const snapshotStale = useMemo(() => (
    build ? isSnapshotStale(snapshot?.meta ?? null, build, effectiveConfig) : false
  ), [snapshot, build, effectiveConfig]);

  // Hooks must be called before early return.
  const saveNotes = useCallback((notes: string) => {
    if (!build) return;
    patchBuild(build.id, { notes }, { coalesceKey: `notes:${build.id}` });
    setNotice('Build notes saved.');
  }, [build, patchBuild]);

  const jumpToSection = useCallback((sectionId: string) => {
    const el = document.getElementById(`pb-section-${sectionId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    const target = pageNavRef.current.find((p) => p.sectionId === sectionId && p.pageInSection === 1)
      ?? pageNavRef.current.find((p) => p.sectionId === sectionId);
    if (target) setActivePageKey(target.key);
  }, []);

  const jumpToNext = useCallback(() => {
    if (!nextUnchecked) return;
    const el = document.getElementById(nextUnchecked.domId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (el instanceof HTMLElement) el.focus({ preventScroll: true });
      return;
    }
    const sectionId: PlaybookSectionId = nextUnchecked.kind === 'step' ? 'route' : 'shopping';
    const target = pageNavRef.current.find((p) => p.sectionId === sectionId);
    if (target) {
      pendingJumpRef.current = { domId: nextUnchecked.domId, sectionId };
      setActivePageKey(target.key);
    } else {
      setNotice('The next unchecked item is in a hidden section; enable Acquisition route or Shopping list to see it.');
    }
  }, [nextUnchecked]);

  const docModel = useMemo(() => {
    if (!build || !guide || !keyIndex || !sources) return null;
    const makeModel = (cfg: PlaybookConfig) => {
      const args: DocBuilderArgs = {
        build,
        config: cfg,
        data,
        index,
        guide,
        keyIndex,
        sources,
        issues,
        groupedIssues,
        simResult,
        simOptions,
        simResolved,
        simSummary,
        shared,
        progress,
        progressSummary,
        snapshotMeta: snapshot?.meta ?? null,
        generatedAt,
        onToggleStep: toggleStepRef.current,
        onToggleShop: toggleShopRef.current,
        onSaveNotes: saveNotes,
        onJumpToSection: jumpToSection,
      };
      const built = buildDocumentModel(args);
      const budget = pageBudgetForPaper(cfg);
      const plan = planDocument(built.sections.map((s) => s.input), budget);
      return { built, plan, cfg };
    };
    const current = makeModel(effectiveConfig);
    const compactCfg = applyPlaybookPreset(effectiveConfig, 'compact');
    const fullCfg = applyPlaybookPreset(effectiveConfig, 'full');
    const compactPlan = planDocument(buildDocumentModel({
      build, config: compactCfg, data, index, guide, keyIndex, sources, issues, groupedIssues, simResult, simOptions,
      simResolved, simSummary, shared, progress, progressSummary, snapshotMeta: snapshot?.meta ?? null, generatedAt,
      onToggleStep: toggleStepRef.current, onToggleShop: toggleShopRef.current, onSaveNotes: saveNotes, onJumpToSection: jumpToSection,
    }).sections.map((s) => s.input), pageBudgetForPaper(compactCfg));
    const fullPlan = planDocument(buildDocumentModel({
      build, config: fullCfg, data, index, guide, keyIndex, sources, issues, groupedIssues, simResult, simOptions,
      simResolved, simSummary, shared, progress, progressSummary, snapshotMeta: snapshot?.meta ?? null, generatedAt,
      onToggleStep: toggleStepRef.current, onToggleShop: toggleShopRef.current, onSaveNotes: saveNotes, onJumpToSection: jumpToSection,
    }).sections.map((s) => s.input), pageBudgetForPaper(fullCfg));
    const sectionById = new Map(current.built.sections.map((s) => [s.input.sectionId, s]));
    const pageCountBySection = new Map(current.plan.toc.map((t) => [t.sectionId, t.pageCount]));
    const renderCtx: RenderContext = {
      toc: current.plan.toc,
      totalPages: current.plan.pages.length,
      snapshotMeta: snapshot?.meta ?? null,
      generatedAt,
    };
    const pages = current.plan.pages.map((page) => {
      const section = sectionById.get(page.sectionId);
      const count = pageCountBySection.get(page.sectionId) ?? 1;
      const label = pageLabel(section?.input.tocLabel ?? page.sectionId, page.pageInSection, count);
      const kind = section?.kind ?? page.kind;
      const blocks = page.blocks.map((slice) => {
        const render = current.built.renderers.get(slice.blockId);
        const key = `${slice.blockId}-${slice.rowStart ?? 'x'}-${slice.rowEnd ?? 'x'}`;
        return <Fragment key={key}>{render ? render(slice, renderCtx) : null}</Fragment>;
      });
      return {
        key: page.key,
        sectionId: page.sectionId,
        kind,
        extraClass: section?.extraClass ?? '',
        label,
        pageInSection: page.pageInSection,
        continued: page.continued,
        blocks,
      };
    });
    return {
      pages,
      toc: current.plan.toc,
      pageCount: current.plan.pages.length,
      compactCount: compactPlan.pages.length,
      fullCount: fullPlan.pages.length,
    };
    // toggleStepRef/toggleShopRef are stable refs; progressSummary depends on progress.
  }, [build, effectiveConfig, data, index, guide, keyIndex, sources, issues, groupedIssues, simResult, simOptions, simResolved, simSummary, shared, progress, progressSummary, snapshot?.meta, generatedAt, saveNotes, jumpToSection]);

  useEffect(() => {
    pageNavRef.current = (docModel?.pages ?? []).map((p) => ({ key: p.key, sectionId: p.sectionId, pageInSection: p.pageInSection }));
  }, [docModel]);

  const scrollToPageTop = useCallback(() => {
    const anchor = pagerAnchorRef.current;
    if (!anchor) return;
    const rootEl = rootRef.current;
    // --pb-workspace-h is 34px while the workspace nav is sticky (desktop/tablet) and 0px
    // when the Playbook mobile layout lets the nav scroll away so only toolbar + pager stick.
    const rawWorkspace = rootEl ? getComputedStyle(rootEl).getPropertyValue('--pb-workspace-h') : '';
    const parsedWorkspace = Number.parseFloat(rawWorkspace);
    const workspaceH = Number.isFinite(parsedWorkspace) ? parsedWorkspace : 34;
    const top = anchor.getBoundingClientRect().top + window.scrollY - (workspaceH + toolbarHeightRef.current);
    window.scrollTo({ top: Math.max(0, top), behavior: 'auto' });
  }, []);

  useEffect(() => {
    if (!activePageKey) return;
    scrollToPageTop();
  }, [activePageKey, scrollToPageTop]);

  // Measure the sticky toolbar/pager so the pager offset, rail offset and jump scroll margins
  // stay accurate when the toolbar wraps (small screens) or the snapshot note appears.
  useEffect(() => {
    const tool = toolbarRef.current;
    if (!tool) return;
    const measure = () => {
      const next = Math.round(tool.getBoundingClientRect().height);
      if (next > 0) setToolbarHeight((prev) => (prev === next ? prev : next));
    };
    measure();
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(measure);
      ro.observe(tool);
    }
    window.addEventListener('resize', measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [build?.id, Boolean(snapshot), snapshotStale, isDesktopRail]);

  useEffect(() => {
    const pager = pagerRef.current;
    if (!pager) return;
    const measure = () => {
      const next = Math.round(pager.getBoundingClientRect().height);
      if (next > 0) setPagerHeight((prev) => (prev === next ? prev : next));
    };
    measure();
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(measure);
      ro.observe(pager);
    }
    window.addEventListener('resize', measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [build?.id, docModel?.pageCount, isDesktopRail, config.preset, config.pageSize]);

  useEffect(() => {
    const pending = pendingJumpRef.current;
    if (!pending || showAllPages) return;
    const el = document.getElementById(pending.domId);
    if (el) {
      pendingJumpRef.current = null;
      window.requestAnimationFrame(() => {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        if (el instanceof HTMLElement) el.focus({ preventScroll: true });
      });
      return;
    }
    const list = docModel?.pages ?? [];
    const currentIndex = Math.max(0, list.findIndex((p) => p.key === activePageKey));
    const next = list.find((p, idx) => idx > currentIndex && p.sectionId === pending.sectionId);
    if (next && next.key !== activePageKey) setActivePageKey(next.key);
    else pendingJumpRef.current = null;
  }, [activePageKey, docModel, showAllPages]);

  // Stable refs for toggle callbacks let the model memo call the latest implementation without extra rebuilds.
  const persistConfig = useCallback((next: PlaybookConfig) => {
    if (!build) return;
    const normalized = normalizePlaybookConfig(next, effectiveConfig);
    setSelection({ config: normalized, isOverride: true });
    saveBuildConfig(build.id, normalized);
  }, [build, effectiveConfig]);

  const updateConfig = useCallback((patch: Partial<PlaybookConfig> | ((cfg: PlaybookConfig) => PlaybookConfig)) => {
    const next = typeof patch === 'function' ? patch(effectiveConfig) : { ...effectiveConfig, ...patch };
    persistConfig(next);
  }, [effectiveConfig, persistConfig]);

  const toggleSection = (sid: PlaybookSectionId) => {
    const next = sections.includes(sid) ? sections.filter((x) => x !== sid) : [...sections, sid];
    updateConfig((cfg) => ({ ...cfg, sections: normalizeSectionOrder(next, cfg.sections) }));
  };
  const moveSection = (sid: PlaybookSectionId, delta: -1 | 1) => {
    const idx = sections.indexOf(sid);
    const target = idx + delta;
    if (idx < 0 || target < 0 || target >= sections.length) return;
    const next = [...sections];
    [next[idx], next[target]] = [next[target], next[idx]];
    updateConfig((cfg) => ({ ...cfg, sections: normalizeSectionOrder(next, cfg.sections) }));
  };
  const applyPreset = (preset: PlaybookPreset) => {
    updateConfig((cfg) => applyPlaybookPreset(cfg, preset));
  };
  const useGlobalDefault = () => {
    if (!build) return;
    const global = readGlobalConfig();
    setSelection({ config: global, isOverride: false });
    saveBuildConfig(build.id, null);
    setNotice('Using the global default for this build.');
  };

  const captureSnapshot = useCallback((source: SnapshotSource): CapturedSnapshot | null => {
    if (!build) return null;
    const snapBuild = cloneJson(build);
    const snapConfig = normalizePlaybookConfig(cloneJson(effectiveConfig), effectiveConfig);
    const meta = createPlaybookSnapshotMeta({
      build: snapBuild,
      config: snapConfig,
      data,
      simOptions,
      resolvedSim: simResolved,
      simSummary: { label: simSummary.label, detail: simSummary.detail },
      source,
    });
    const captured: CapturedSnapshot = { meta, build: snapBuild, config: snapConfig };
    setSnapshot(captured);
    writeStoredSnapshot(build.id, captured);
    setSnapshotTick((n) => n + 1);
    return captured;
  }, [build, effectiveConfig, data, simOptions, simResolved, simSummary]);

  const refreshSnapshot = () => {
    if (!snapshot) return;
    captureSnapshot(snapshot.meta.source);
    setNotice('Snapshot refreshed from the current build.');
  };

  const resetProgressConfirmed = () => {
    if (!build) return;
    const previous = progress;
    resetPlaybookProgress(build.id);
    setProgress({ steps: [], shop: [] });
    setUndoProgress(previous);
    setResetConfirm(false);
    setNotice('All check-offs reset.');
  };
  const undoReset = () => {
    if (!build || !undoProgress) return;
    writePlaybookProgress(build.id, undoProgress);
    setProgress(undoProgress);
    setUndoProgress(null);
    setNotice('Check-offs restored.');
  };

  const buildMarkdownForSelection = (matching: boolean, meta: PlaybookSnapshotMeta | null): string => {
    if (!build) return '';
    return buildToMarkdown(build, data, index, issues, {
      config: effectiveConfig,
      matchSelection: matching,
      guide,
      simResult,
      simOptions,
      progress,
      snapshotMeta: meta,
    });
  };

  const openMarkdown = async () => {
    if (!build) return;
    const captured = captureSnapshot('markdown');
    await new Promise((resolve) => setTimeout(resolve, 0));
    setMarkdownText(buildMarkdownForSelection(matchSelection, captured?.meta ?? null));
    setExportSheetOpen(false);
    setMarkdownOpen(true);
  };

  const snapshotMetaForExport = (source: SnapshotSource): PlaybookSnapshotMeta | null => {
    if (!build) return null;
    return createPlaybookSnapshotMeta({
      build,
      config: effectiveConfig,
      data,
      simOptions,
      resolvedSim: simResolved,
      simSummary: { label: simSummary.label, detail: simSummary.detail },
      source,
    });
  };

  const exportMarkdownFile = () => {
    if (!build) return;
    captureSnapshot('markdown');
    const md = buildMarkdownForSelection(matchSelection, snapshotMetaForExport('markdown'));
    downloadPlaybookMarkdown(build, md);
    setNotice('Markdown downloaded (.playbook.md).');
  };

  const exportHtmlFile = async () => {
    if (!build) return;
    const captured = captureSnapshot('html');
    setExportRendering(true);
    try {
      await waitForPaint();
      const pagesEl = pagesRef.current?.querySelector('.plan-sheet-wrap') ?? pagesRef.current;
      const bodyHtml = pagesEl ? pagesEl.outerHTML : '';
      const html = buildStandalonePlaybookHtml({
        title: `${build.name || 'Siralim Atlas build'} — Playbook`,
        bodyHtml,
        css: `${planCssRaw}\n${playbookCssRaw}`,
        pageSize: effectiveConfig.pageSize,
        margins: effectiveConfig.margins,
        colorMode: effectiveConfig.colorMode,
        printTicks: effectiveConfig.detail.printTicks,
        capturedAt: captured?.meta.capturedAt ?? null,
        buildUpdatedAt: build.updatedAt,
      });
      downloadPlaybookHtml(build, html);
      setNotice('Standalone Playbook HTML downloaded (.playbook.html).');
    } finally {
      setExportRendering(false);
    }
  };

  const exportPlaybookBundleFile = () => {
    if (!build) return;
    const captured = captureSnapshot('json');
    const exportBuild = prunePerkOrderForSpec(build, data);
    downloadPlaybookBundle(exportBuild, effectiveConfig, captured?.meta ?? snapshotMetaForExport('json'));
    setNotice('Playbook bundle downloaded (.playbook.json).');
  };

  const runExportOption = (optionId: PlaybookExportOptionId) => {
    if (optionId === 'markdown') {
      exportMarkdownFile();
      setExportSheetOpen(false);
      return;
    }
    if (optionId === 'html') {
      setExportSheetOpen(false);
      void exportHtmlFile();
      return;
    }
    exportPlaybookBundleFile();
    setExportSheetOpen(false);
  };

  const printPlaybook = async () => {
    if (!build) return;
    captureSnapshot('print');
    setPrinting(true);
    await waitForPaint();
    window.print();
    window.setTimeout(() => setPrinting(false), 250);
  };

  const openShare = async () => {
    if (!build) return;
    captureSnapshot('share');
    setMobileMenuOpen(false);
    setExportSheetOpen(false);
    setShareOpen(true);
  };

  const sheetMenuCtx = useContextMenuDelegation(sheetMenu, (target) => {
    if (target.closest('input,textarea,select,label')) return null;
    const toc = target.closest<HTMLElement>('.pb-toc-row[data-section]');
    if (toc) {
      const sectionId = toc.dataset.section ?? '';
      const label = toc.querySelector('.pb-toc-label')?.textContent?.trim() ?? '';
      return {
        label: `Section actions: ${label}`,
        anchor: toc,
        items: [
          menuItem('pb-toc-jump', 'Jump to section', () => jumpToSection(sectionId)),
          menuItem('pb-toc-copy', 'Copy section name', () => { void copyTextToClipboard(label); }),
        ],
      };
    }
    const stepRow = target.closest<HTMLElement>('.pb-step-row[data-check-key]');
    if (stepRow) {
      const key = stepRow.dataset.checkKey ?? '';
      const checked = stepRow.classList.contains('is-done');
      const title = stepRow.querySelector('.pb-step-main strong')?.textContent?.trim() ?? '';
      const meta = stepRow.querySelector('.pb-step-meta')?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
      const no = stepRow.querySelector('.pb-step-no')?.textContent?.trim() ?? '';
      const text = `${no ? `${no}. ` : ''}${title}${meta ? ` · ${meta}` : ''}`.trim();
      return {
        label: `Step actions: ${title}`,
        anchor: stepRow,
        items: [
          menuItem('pb-step-toggle', checked ? 'Mark not done' : 'Mark done', () => toggleStepRef.current(key)),
          menuItem('pb-step-copy', 'Copy step text', () => { void copyTextToClipboard(text); }),
        ],
      };
    }
    const shopRow = target.closest<HTMLElement>('.pb-shop-row[data-check-key]');
    if (shopRow) {
      const key = shopRow.dataset.checkKey ?? '';
      const checked = shopRow.classList.contains('is-done');
      const name = shopRow.querySelector('.pb-shop-name')?.textContent?.trim() ?? '';
      const qty = shopRow.querySelector('.pb-shop-qty')?.textContent?.trim() ?? '';
      const where = shopRow.querySelector('.pb-shop-where')?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
      const text = `${name}${qty ? ` ${qty}` : ''}${where ? ` — ${where}` : ''}`.trim();
      return {
        label: `Shopping item actions: ${name}`,
        anchor: shopRow,
        items: [
          menuItem('pb-shop-toggle', checked ? 'Mark not done' : 'Mark done', () => toggleShopRef.current(key)),
          menuItem('pb-shop-copy', 'Copy shopping item', () => { void copyTextToClipboard(text); }),
        ],
      };
    }
    const claim = target.closest<HTMLElement>('.pb-full-claim');
    if (claim && claim.closest('.plan-source-item')) {
      const item = claim.closest<HTMLElement>('.plan-source-item');
      const title = item?.querySelector('.plan-source-item-title')?.textContent?.trim() ?? 'Source';
      const text = (claim.innerText || claim.textContent || '').replace(/[ \t]+/g, ' ').trim();
      const link = claim.querySelector<HTMLAnchorElement>('a[href]');
      const items: ContextMenuEntry[] = [
        menuItem('pb-claim-copy-text', 'Copy source text', () => { void copyTextToClipboard(text); }),
        menuItem('pb-claim-copy-title', 'Copy item name', () => { void copyTextToClipboard(title); }),
      ];
      if (link?.href) items.push(menuItem('pb-claim-copy-link', 'Copy link', () => { void copyTextToClipboard(link.href); }));
      return { label: `Source actions: ${title}`, anchor: claim, items };
    }
    const sourceItem = target.closest<HTMLElement>('.plan-source-item');
    if (sourceItem) {
      const title = sourceItem.querySelector('.plan-source-item-title')?.textContent?.trim() ?? 'Source';
      const text = (sourceItem.innerText || sourceItem.textContent || '').replace(/[ \t]+/g, ' ').trim();
      const link = sourceItem.querySelector<HTMLAnchorElement>('a[href]');
      const items: ContextMenuEntry[] = [
        menuItem('pb-source-copy-name', 'Copy item name', () => { void copyTextToClipboard(title); }),
        menuItem('pb-source-copy-text', 'Copy source text', () => { void copyTextToClipboard(text); }),
      ];
      if (link?.href) items.push(menuItem('pb-source-copy-link', 'Copy link', () => { void copyTextToClipboard(link.href); }));
      return { label: `Source actions: ${title}`, anchor: sourceItem, items };
    }
    const slotCard = target.closest<HTMLElement>('.plan-slot, .pb-compact-slot');
    if (slotCard) {
      const creatureName = slotCard.dataset.creatureName ?? '';
      const fusionName = slotCard.dataset.fusionName ?? '';
      const creatureId = slotCard.dataset.creatureId ?? '';
      const items: ContextMenuEntry[] = [];
      if (creatureName) {
        items.push(menuItem('pb-slot-copy-creature', 'Copy creature name', () => { void copyTextToClipboard(creatureName); }));
      }
      if (fusionName) {
        items.push(menuItem('pb-slot-copy-fusion', 'Copy fusion name', () => { void copyTextToClipboard(fusionName); }));
      }
      if (creatureId) {
        items.push(menuItem('pb-slot-open-codex', 'Open in Codex', () => navigate(`/codex?entry=${encodeURIComponent(creatureId)}`)));
      }
      if (items.length === 0) return null;
      return { label: 'Party card actions', anchor: slotCard, items };
    }
    return null;
  });

  if (!build || !guide || !keyIndex || !sources || !docModel) {
    return (
      <div className="playbook-page pb-missing">
        <div className="pb-missing-wrap">
          <EmptyDiorama
            icon={<FileText size={20} />}
            title="Build not found"
            line="Build not in Saved builds."
            embers={false}
            actions={<Link to="/builds" className="btn btn-primary"><ArrowLeft size={15} aria-hidden="true" /> Back to builds</Link>}
          />
        </div>
      </div>
    );
  }

  const origin = guide.origin;
  const totalPages = docModel.pageCount;
  const pages = docModel.pages;
  const activeIndexRaw = activePageKey ? pages.findIndex((pg) => pg.key === activePageKey) : 0;
  const activeIndex = activeIndexRaw >= 0 ? activeIndexRaw : 0;
  const activePage = pages[activeIndex] ?? null;
  const renderedPages = showAllPages
    ? pages.map((pg, pi) => ({ pg, pi }))
    : (activePage ? [{ pg: activePage, pi: activeIndex }] : []);
  const goToPage = (index: number) => {
    const clamped = Math.max(0, Math.min(pages.length - 1, index));
    const target = pages[clamped];
    if (target) setActivePageKey(target.key);
  };
  const selectedSet = new Set(sections);
  const pageCountFor = (sid: PlaybookSectionId): number => {
    if (sid === 'summary' || sid === 'overview') {
      if (!selectedSet.has('summary') && !selectedSet.has('overview')) return 0;
      return docModel.toc.find((t) => t.sectionId === 'cover')?.pageCount ?? 0;
    }
    return docModel.toc.find((t) => t.sectionId === sid)?.pageCount ?? 0;
  };
  const sourceMode = effectiveConfig.detail.sources;
  const orderedOptionSections = [
    ...sections.map((sid) => PLAYBOOK_SECTIONS.find((s) => s.id === sid)).filter((s): s is NonNullable<typeof s> => !!s),
    ...PLAYBOOK_SECTIONS.filter((s) => !selectedSet.has(s.id)),
  ];

  const paperClass = [
    'playbook-page',
    effectiveConfig.pageSize === 'letter' ? 'pb-letter' : 'pb-a4',
    effectiveConfig.margins === 'narrow' ? 'pb-narrow' : 'pb-margins-standard',
    effectiveConfig.colorMode === 'ink' ? 'pb-ink' : 'pb-color',
    effectiveConfig.detail.printTicks ? 'is-print-ticks' : '',
  ].filter(Boolean).join(' ');
  const paperStyle = {
    '--pb-paper-w': effectiveConfig.pageSize === 'letter' ? '8.5in' : '210mm',
    '--pb-paper-h': effectiveConfig.pageSize === 'letter' ? '11in' : '297mm',
    '--pb-pad-x': effectiveConfig.margins === 'narrow' ? '9mm' : '12mm',
    '--pb-pad-y': effectiveConfig.margins === 'narrow' ? '9mm' : '12mm',
    '--pb-toolbar-h': `${toolbarHeight}px`,
    '--pb-pager-h': `${pagerHeight}px`,
  } as CSSProperties;
  const pageSizeLabel = effectiveConfig.pageSize === 'letter' ? 'Letter' : 'A4';
  const openOptionsPanel = () => {
    setMobileMenuOpen(false);
    if (isDesktopRail) {
      railRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    setInlineOptionsOpen(true);
  };

  const jumpFromOptions = (index: number) => {
    const target = pages[index];
    setMobileMenuOpen(false);
    setInlineOptionsOpen(false);
    if (!target) return;
    goToPage(index);
    // Same-page jumps do not change activePageKey, so scroll explicitly once the sheet closes.
    if (target.key === activePageKey) {
      window.requestAnimationFrame(() => scrollToPageTop());
    }
  };

  const progressPanel = (
    <section className="pb-options-progress" aria-label="Checklist progress">
      <div className="pb-progress-overall" aria-label={`Overall progress ${progressSummary.pct}%`}>
        <span className="pb-progress-track" aria-hidden="true"><span className="pb-progress-fill" style={{ width: `${progressSummary.pct}%` }} /></span>
        <span className="pb-progress-pct">{progressSummary.pct}%</span>
      </div>
      <div className="pb-progress-counts">
        <span><strong>{progressSummary.doneSteps}</strong>/{progressSummary.totalSteps} steps</span>
        <span><strong>{progressSummary.doneShop}</strong>/{progressSummary.totalShop} shopping</span>
      </div>
      <div className="pb-progress-actions">
        <button
          type="button"
          className="btn btn-sm pb-next-btn"
          onClick={jumpToNext}
          disabled={!nextUnchecked}
          aria-label={nextUnchecked ? `Next unchecked — ${nextUnchecked.label}` : 'Next unchecked — all checklist items are checked'}
        >
          <ListChecks size={12} aria-hidden="true" /> Next unchecked
        </button>
        {resetConfirm ? (
          <div className="pb-reset-confirm">
            <span>Reset check-offs?</span>
            <button type="button" className="btn btn-sm btn-danger" onClick={resetProgressConfirmed}>Reset</button>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setResetConfirm(false)}>Cancel</button>
          </div>
        ) : (
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setResetConfirm(true)} disabled={progress.steps.length === 0 && progress.shop.length === 0}>
            <RotateCcw size={12} aria-hidden="true" /> Reset
          </button>
        )}
      </div>
      {undoProgress && (
        <button type="button" className="btn btn-sm pb-undo-btn" onClick={undoReset}>Undo reset</button>
      )}
    </section>
  );

  const paperPrintGroup = (
    <details className="pb-opt-group">
      <summary className="pb-opt-summary">
        <span className="pb-opt-label">Paper &amp; print</span>
        <span className="pb-opt-summary-meta">{pageSizeLabel} · {effectiveConfig.margins === 'narrow' ? '9 mm' : '12 mm'}</span>
        <ChevronDown size={12} className="pb-opt-chevron" aria-hidden="true" />
      </summary>
      <div className="pb-opt-body">
        <div className="pb-opt-row">
          <label className="pb-opt-field">
            <span>Page size</span>
            <select className="obs-field obs-field-sm" value={effectiveConfig.pageSize} onChange={(e) => updateConfig({ pageSize: e.target.value as PlaybookPageSize })} aria-label="Page size">
              <option value="a4">A4 (210 × 297 mm)</option>
              <option value="letter">US Letter (8.5 × 11 in)</option>
            </select>
          </label>
          <label className="pb-opt-field">
            <span>Margins</span>
            <select className="obs-field obs-field-sm" value={effectiveConfig.margins} onChange={(e) => updateConfig({ margins: e.target.value as PlaybookMargins })} aria-label="Page margins">
              <option value="standard">Standard · 12 mm</option>
              <option value="narrow">Narrow · 9 mm</option>
            </select>
          </label>
        </div>
        <div className="pb-opt-row">
          <label className="pb-opt-field">
            <span>Style</span>
            <select className="obs-field obs-field-sm" value={effectiveConfig.colorMode} onChange={(e) => updateConfig({ colorMode: e.target.value as PlaybookColorMode })} aria-label="Print colour style">
              <option value="color">Colour paper</option>
              <option value="ink">Ink-friendly</option>
            </select>
          </label>
          <label className="pb-opt-field">
            <span>Assumptions</span>
            <select className="obs-field obs-field-sm" value={effectiveConfig.assumptions} onChange={(e) => updateConfig({ assumptions: e.target.value as PlaybookAssumptionDepth })} aria-label="Assumption depth">
              <option value="summary">Summary</option>
              <option value="full">Full appendix</option>
              <option value="none">None</option>
            </select>
          </label>
        </div>
        <label className="pb-opt-check">
          <input type="checkbox" checked={effectiveConfig.detail.printTicks} onChange={(e) => updateConfig((cfg) => ({ ...cfg, detail: { ...cfg.detail, printTicks: e.target.checked } }))} />
          <span>Print current ticks</span>
          <span className="sr-only"> — printed boxes stay blank by default; enable to print current ticks.</span>
        </label>
        <label className="pb-opt-check">
          <input type="checkbox" checked={effectiveConfig.hideCompleted} onChange={(e) => updateConfig({ hideCompleted: e.target.checked })} />
          <span>Hide completed rows</span>
        </label>
      </div>
    </details>
  );

  const detailLevelsGroup = (
    <details className="pb-opt-group">
      <summary className="pb-opt-summary">
        <span className="pb-opt-label">Detail levels</span>
        <span className="pb-opt-summary-meta">
          {effectiveConfig.detail.slots === 'compact' ? 'Compact slots' : 'Full slots'} · {effectiveConfig.detail.sources === 'off' ? 'No sources' : effectiveConfig.detail.sources === 'index' ? 'Index (capped)' : 'Full sources'}
        </span>
        <ChevronDown size={12} className="pb-opt-chevron" aria-hidden="true" />
      </summary>
      <div className="pb-opt-body">
        <div className="pb-opt-row">
          <label className="pb-opt-field">
            <span>Slots</span>
            <select className="obs-field obs-field-sm" value={effectiveConfig.detail.slots} onChange={(e) => updateConfig((cfg) => ({ ...cfg, detail: { ...cfg.detail, slots: e.target.value as 'compact' | 'full' } }))} aria-label="Slot detail">
              <option value="compact">Compact cards</option>
              <option value="full">Full slot pages</option>
            </select>
          </label>
          <label className="pb-opt-field">
            <span>Sources</span>
            <select className="obs-field obs-field-sm" value={effectiveConfig.detail.sources} onChange={(e) => updateConfig((cfg) => ({ ...cfg, detail: { ...cfg.detail, sources: e.target.value as PlaybookSourcesMode } }))} aria-label="Sources mode">
              <option value="off">Off</option>
              <option value="index">Index (citation numbers)</option>
              <option value="full">Full claim cards</option>
            </select>
          </label>
        </div>
        <div className="pb-opt-row">
          <label className="pb-opt-field">
            <span>Coverage</span>
            <select className="obs-field obs-field-sm" value={effectiveConfig.detail.coverage} onChange={(e) => updateConfig((cfg) => ({ ...cfg, detail: { ...cfg.detail, coverage: e.target.value as 'brief' | 'full' } }))} aria-label="Coverage detail">
              <option value="brief">Brief</option>
              <option value="full">Full</option>
            </select>
          </label>
          <label className="pb-opt-check pb-opt-check-inline">
            <input type="checkbox" checked={effectiveConfig.detail.turnLog} onChange={(e) => updateConfig((cfg) => ({ ...cfg, detail: { ...cfg.detail, turnLog: e.target.checked } }))} />
            <span>Turn log appendix</span>
          </label>
        </div>
      </div>
    </details>
  );

  const sectionsOrderGroup = (
    <details className="pb-opt-group pb-sections-group">
      <summary className="pb-opt-summary">
        <span className="pb-opt-label">Sections &amp; order</span>
        <span className="pb-opt-summary-meta">{sections.length} on · {totalPages}p</span>
        <ChevronDown size={12} className="pb-opt-chevron" aria-hidden="true" />
      </summary>
      <div className="pb-opt-body">
        <div className="pb-options-list" role="group" aria-label="Sections to include">
          {orderedOptionSections.map((s) => {
            const checked = selectedSet.has(s.id);
            const count = pageCountFor(s.id);
            const empty = checked && count === 0;
            const commentaryEmpty = s.id === 'commentary' && !hasPilotNotes;
            const orderIndex = sections.indexOf(s.id);
            const hintText = commentaryEmpty ? 'No author commentary on this build.' : s.hint;
            return (
              <div className={`pb-option${checked ? ' is-on' : ''}${commentaryEmpty ? ' is-unavailable' : ''}`} key={s.id}>
                <input
                  id={`pb-sec-${s.id}`}
                  type="checkbox"
                  checked={checked}
                  disabled={commentaryEmpty}
                  aria-label={`Include ${s.label}`}
                  aria-describedby={`pb-sec-hint-${s.id}`}
                  onChange={() => toggleSection(s.id)}
                />
                <label className="pb-option-text" htmlFor={`pb-sec-${s.id}`}>
                  <strong>{s.label}</strong>
                </label>
                <span id={`pb-sec-hint-${s.id}`} className="sr-only">{hintText}</span>
                {checked && !commentaryEmpty && (
                  <span className="pb-option-order">
                    <button type="button" className="pb-order-btn" aria-label={`Move ${s.label} up`} disabled={orderIndex <= 0} onClick={() => moveSection(s.id, -1)}>
                      <ArrowUp size={11} aria-hidden="true" />
                    </button>
                    <button type="button" className="pb-order-btn" aria-label={`Move ${s.label} down`} disabled={orderIndex < 0 || orderIndex >= sections.length - 1} onClick={() => moveSection(s.id, 1)}>
                      <ArrowDown size={11} aria-hidden="true" />
                    </button>
                  </span>
                )}
                {commentaryEmpty ? (
                  <span className="pb-option-pages is-empty">off</span>
                ) : checked ? (
                  <span className={`pb-option-pages${empty ? ' is-empty' : ''}`}>{empty ? (s.id === 'sources' && sourceMode === 'off' ? 'off' : 'empty') : `${count}p`}</span>
                ) : null}
              </div>
            );
          })}
        </div>
        <p className="pb-opt-hint">
          Sources: {sourceMode === 'off' ? 'off' : sourceMode === 'index' ? 'citation index (capped)' : 'full claim cards'}.
        </p>
      </div>
    </details>
  );

  const defaultsGroup = (
    <details className="pb-opt-group">
      <summary className="pb-opt-summary">
        <span className="pb-opt-label">Defaults</span>
        <span className="pb-opt-summary-meta">{selection.isOverride ? 'Build override' : 'Global default'}</span>
        <ChevronDown size={12} className="pb-opt-chevron" aria-hidden="true" />
      </summary>
      <div className="pb-opt-body">
        <div className="pb-options-actions">
          <button type="button" className="btn btn-sm" onClick={useGlobalDefault} disabled={!selection.isOverride} aria-label="Clear override — clear this build’s override and use the global default">
            <RotateCcw size={13} aria-hidden="true" /> Clear override
          </button>
          <span className="pb-options-state">
            {selection.isOverride ? 'Build override active.' : 'Follows Settings › Playbook.'}
          </span>
        </div>
      </div>
    </details>
  );

  const optionsMeta = (
    <div className="pb-rail-head-meta">
      {selection.isOverride ? (
        <span className="pb-override-chip" data-testid="pb-override-chip">
          Build override
          <button type="button" className="pb-override-clear" onClick={useGlobalDefault} aria-label="Clear build override and use the global default">Clear</button>
        </span>
      ) : (
        <span className="pb-default-chip">Global default</span>
      )}
      <button
        type="button"
        className="pb-settings-link"
        onClick={() => navigate('/settings?section=playbook')}
        data-testid="pb-settings-link"
      >
        Settings › Playbook <ExternalLink size={11} aria-hidden="true" />
      </button>
    </div>
  );

  const optionsHead = (
    <div className="pb-rail-head">
      <div className="pb-rail-head-top">
        <span className="pb-options-eyebrow">Sheet options</span>
        <span className="pb-options-size" data-testid="pb-page-count">{totalPages} {pageSizeLabel} page{totalPages === 1 ? '' : 's'}</span>
      </div>
      {optionsMeta}
    </div>
  );

  const sheetPresetGroup = (
    <section className="pb-sheet-presets" aria-label="Playbook preset" data-testid="pb-sheet-presets">
      <div className="pb-sheet-presets-head">
        <span className="pb-opt-label">Preset</span>
        <span className="pb-opt-summary-meta">{effectiveConfig.preset === 'compact' ? 'Field guide' : 'Complete reference'}</span>
      </div>
      <div
        className="pb-preset-chips pb-preset-chips-sheet"
        data-preset={effectiveConfig.preset}
        role="group"
        aria-label="Playbook preset"
      >
        <span className="pb-preset-glider" aria-hidden="true" />
        <button
          type="button"
          className={`pb-preset-chip${effectiveConfig.preset === 'compact' ? ' is-active' : ''}`}
          aria-pressed={effectiveConfig.preset === 'compact'}
          onClick={() => applyPreset('compact')}
          data-testid="pb-sheet-preset-compact"
        >
          Compact · {docModel.compactCount}<span className="pb-preset-pages"> page{docModel.compactCount === 1 ? '' : 's'}</span>
        </button>
        <button
          type="button"
          className={`pb-preset-chip${effectiveConfig.preset === 'full' ? ' is-active' : ''}`}
          aria-pressed={effectiveConfig.preset === 'full'}
          onClick={() => applyPreset('full')}
          data-testid="pb-sheet-preset-full"
        >
          Full · {docModel.fullCount}<span className="pb-preset-pages"> page{docModel.fullCount === 1 ? '' : 's'}</span>
        </button>
      </div>
    </section>
  );

  const sheetJumpGroup = (
    <section className="pb-jump-group" aria-label="Jump to section" data-testid="pb-jump-group">
      <div className="pb-jump-head">
        <span className="pb-opt-label">Jump to section</span>
        <span className="pb-jump-meta">Page {activeIndex + 1} / {totalPages}</span>
      </div>
      <div className="pb-jump-list" data-testid="pb-jump-list">
        {docModel.toc.map((entry) => {
          const pageIndex = Math.max(0, Math.min(totalPages - 1, entry.page - 1));
          const current = pageIndex === activeIndex;
          return (
            <button
              key={`${entry.sectionId}-${entry.page}`}
              type="button"
              className={`pb-jump-item${current ? ' is-active' : ''}`}
              aria-current={current ? 'page' : undefined}
              onClick={() => jumpFromOptions(pageIndex)}
              data-testid="pb-jump-item"
            >
              <span className="pb-jump-label">{entry.label}</span>
              <span className="pb-jump-page">p. {entry.page}</span>
            </button>
          );
        })}
      </div>
    </section>
  );

  const optionsNote = (
    <p className="pb-options-note">Live preview · check-offs stay on this device.</p>
  );

  const railNode = (
    <aside className="pb-rail" id="pb-options-rail" aria-label="Playbook sheet options" ref={railRef}>
      <div className="pb-rail-pinned">
        {optionsHead}
        {progressPanel}
      </div>
      {paperPrintGroup}
      {detailLevelsGroup}
      {sectionsOrderGroup}
      {defaultsGroup}
      {optionsNote}
    </aside>
  );

  const inlineOptionsNode = (
    <div className="pb-inline-options">
      <button
        type="button"
        className="pb-inline-options-summary"
        aria-expanded={inlineOptionsOpen}
        aria-haspopup="dialog"
        onClick={() => setInlineOptionsOpen(true)}
        data-testid="pb-inline-options-toggle"
      >
        <span className="pb-inline-options-title">
          <SlidersHorizontal size={13} aria-hidden="true" /> Options
        </span>
        <span className="pb-inline-options-meta">{sections.length} on · {totalPages} page{totalPages === 1 ? '' : 's'}</span>
        <ChevronDown size={13} className="pb-inline-options-chevron" aria-hidden="true" />
      </button>
    </div>
  );

  const inlineOptionsSheet = !isDesktopRail && inlineOptionsOpen ? (
    <div
      className="pb-options-sheet-layer"
      role="presentation"
      onPointerDown={(ev) => { if (ev.target === ev.currentTarget) setInlineOptionsOpen(false); }}
    >
      <section className="pb-options-sheet" role="dialog" aria-modal="true" aria-label="Playbook sheet options" data-testid="pb-options-sheet">
        <header className="pb-options-sheet-head">
          <span className="pb-options-sheet-title"><SlidersHorizontal size={13} aria-hidden="true" /> Sheet options</span>
          <span className="pb-options-size" data-testid="pb-page-count">{totalPages} {pageSizeLabel} page{totalPages === 1 ? '' : 's'}</span>
          <button type="button" className="btn btn-sm btn-ghost pb-options-sheet-close" onClick={() => setInlineOptionsOpen(false)} aria-label="Close options">
            <X size={16} aria-hidden="true" />
          </button>
        </header>
        <div className="pb-options-sheet-body">
          <div className="pb-rail-head pb-rail-head-sheet">{optionsMeta}</div>
          {sheetPresetGroup}
          {sheetJumpGroup}
          {progressPanel}
          {paperPrintGroup}
          {detailLevelsGroup}
          {sectionsOrderGroup}
          {defaultsGroup}
          {optionsNote}
        </div>
      </section>
    </div>
  ) : null;

  const primaryActions = (
    <button
      type="button"
      className="btn btn-sm btn-primary pb-print-btn"
      onClick={() => void printPlaybook()}
      disabled={totalPages === 0}
      aria-label={`Print / Save PDF — Print ${totalPages} page${totalPages === 1 ? '' : 's'} (${pageSizeLabel})`}
    >
      <Printer size={14} aria-hidden="true" /> <span className="pb-print-label">Print / Save PDF</span>
    </button>
  );

  const mobileActions = (
    <div className="pb-toolbar-actions pb-toolbar-actions-mobile">
      <button
        type="button"
        className="btn btn-sm pb-mobile-options-btn"
        aria-haspopup="dialog"
        aria-expanded={inlineOptionsOpen}
        onClick={openOptionsPanel}
        data-testid="pb-inline-options-toggle"
      >
        <SlidersHorizontal size={15} aria-hidden="true" /> <span>Options</span>
      </button>
      <button
        type="button"
        className="btn btn-sm btn-primary pb-print-btn"
        onClick={() => void printPlaybook()}
        disabled={totalPages === 0}
        aria-label="Print / Save PDF"
      >
        <Printer size={15} aria-hidden="true" /> <span>Print / PDF</span>
      </button>
      <div className="pb-overflow" ref={mobileMenuRef}>
        <button
          type="button"
          className={`btn btn-sm pb-overflow-toggle${mobileMenuOpen ? ' is-open' : ''}`}
          aria-haspopup="menu"
          aria-expanded={mobileMenuOpen}
          aria-controls="pb-mobile-actions-menu"
          onClick={() => setMobileMenuOpen((open) => !open)}
          data-testid="pb-mobile-menu-toggle"
        >
          <Ellipsis size={16} aria-hidden="true" /> <span>More</span>
        </button>
        {mobileMenuOpen && (
          <div className="pb-overflow-menu" id="pb-mobile-actions-menu" role="menu" aria-label="Playbook actions" data-testid="pb-mobile-menu">
            <button
              type="button"
              role="menuitem"
              className="pb-overflow-item"
              onClick={() => { setMobileMenuOpen(false); void openShare(); }}
            >
              <Share2 size={15} aria-hidden="true" />
              <span className="pb-overflow-item-text"><strong>Share</strong><em>Copy link or share code</em></span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="pb-overflow-item"
              aria-haspopup="dialog"
              onClick={() => { setMobileMenuOpen(false); setExportSheetOpen(true); }}
            >
              <Download size={15} aria-hidden="true" />
              <span className="pb-overflow-item-text"><strong>Export</strong><em>HTML, Markdown, JSON</em></span>
            </button>
            <div className="pb-overflow-sep" role="separator" />
            <div className={`pb-overflow-snapshot${snapshotStale ? ' is-stale' : ''}`} data-testid="pb-mobile-snapshot">
              <span className="pb-snapshot-dot" aria-hidden="true" />
              <span className="pb-overflow-snapshot-text">
                {snapshot ? (
                  <>
                    <strong>{snapshotChipLabel(snapshot.meta, snapshotStale)}</strong>
                    <em>{snapshotStale ? 'Build or output changed since capture.' : `Source: ${snapshotSourceName(snapshot.meta.source)} · frozen for print and export.`}</em>
                  </>
                ) : (
                  <>
                    <strong>No snapshot yet</strong>
                    <em>Captured on print, share or export.</em>
                  </>
                )}
              </span>
              {snapshotStale && (
                <button type="button" className="btn btn-sm pb-refresh-snapshot" onClick={refreshSnapshot}>
                  <RefreshCw size={13} aria-hidden="true" /> Refresh from build
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div ref={rootRef} className={paperClass} style={paperStyle} {...sheetMenuCtx}>
      <BuildWorkspaceNav
        build={build}
        extra={(
          <span className="pb-updated-chip pb-toolbar-updated">
            Updated {formatUpdatedClock(build.updatedAt)}
            <span className="sr-only"> (build updated {formatDateTime(build.updatedAt)})</span>
          </span>
        )}
      />
      <header className="pb-toolbar" ref={toolbarRef}>
        <div className="pb-toolbar-inner">
          {!isMobileViewport && (
            <div
              className="pb-preset-chips"
              data-preset={effectiveConfig.preset}
              role="group"
              aria-label="Playbook preset"
            >
              <span className="pb-preset-glider" aria-hidden="true" />
              <button
                type="button"
                className={`pb-preset-chip${effectiveConfig.preset === 'compact' ? ' is-active' : ''}`}
                aria-pressed={effectiveConfig.preset === 'compact'}
                onClick={() => applyPreset('compact')}
                data-testid="pb-preset-compact"
              >
                Compact · {docModel.compactCount}<span className="pb-preset-pages"> page{docModel.compactCount === 1 ? '' : 's'}</span>
                <span className="sr-only"> — {PLAYBOOK_PRESETS.compact.hint}</span>
              </button>
              <button
                type="button"
                className={`pb-preset-chip${effectiveConfig.preset === 'full' ? ' is-active' : ''}`}
                aria-pressed={effectiveConfig.preset === 'full'}
                onClick={() => applyPreset('full')}
                data-testid="pb-preset-full"
              >
                Full · {docModel.fullCount}<span className="pb-preset-pages"> page{docModel.fullCount === 1 ? '' : 's'}</span>
                <span className="sr-only"> — {PLAYBOOK_PRESETS.full.hint}</span>
              </button>
            </div>
          )}
          {isMobileViewport ? mobileActions : (
            <div className="pb-toolbar-actions">
              <span className={`pb-snapshot-chip${snapshotStale ? ' is-stale' : ''}`} data-testid="pb-snapshot-chip">
                <InfoTip
                  variant="dialog"
                  placement="bottom"
                  plain
                  triggerClassName="pb-snapshot-trigger"
                  className="pb-snapshot-tip"
                  label={snapshot
                    ? `Snapshot captured ${formatClockTime(snapshot.meta.capturedAt)} · ${snapshotSourceName(snapshot.meta.source)}`
                    : 'Snapshot is captured on print, share or export'}
                  content={(
                    <div className="pb-snapshot-pop" role="status">
                      {snapshot ? (
                        <>
                          <strong>Snapshot captured {formatClockTime(snapshot.meta.capturedAt)}</strong>
                          <span>Source: {snapshotSourceName(snapshot.meta.source)} · frozen metadata for print and export.</span>
                          {snapshotStale ? (
                            <>
                              <span className="pb-snapshot-state">Build or output changed since capture.</span>
                              <button type="button" className="btn btn-sm pb-refresh-snapshot" onClick={refreshSnapshot}>
                                <RefreshCw size={12} aria-hidden="true" /> Refresh from build
                              </button>
                            </>
                          ) : null}
                        </>
                      ) : (
                        <span>No snapshot yet — captured on print, share or export.</span>
                      )}
                    </div>
                  )}
                >
                  <span className="pb-snapshot-dot" aria-hidden="true" />
                  <span className="pb-snapshot-chip-label">{snapshotChipLabel(snapshot?.meta, snapshotStale)}</span>
                </InfoTip>
              </span>
              <button type="button" className="btn btn-sm pb-share-btn" onClick={() => void openShare()} aria-label="Share">
                <Share2 size={14} aria-hidden="true" /> <span className="pb-btn-label">Share</span>
              </button>
              <button
                type="button"
                className="btn btn-sm pb-export-btn"
                aria-haspopup="dialog"
                aria-expanded={exportSheetOpen}
                aria-label="Export Playbook"
                onClick={() => setExportSheetOpen(true)}
              >
                <Download size={14} aria-hidden="true" /> <span className="pb-btn-label">Export</span>
              </button>
              {primaryActions}
            </div>
          )}
        </div>
      </header>

      <div className="pb-layout">
        {!isDesktopRail && !isMobileViewport && inlineOptionsNode}
        <main className="pb-main">
          {totalPages === 0 ? (
            <div className="pb-empty">
              <EmptyDiorama
                compact
                icon={<FileText size={20} />}
                title="No sections selected"
                line={<>Tick at least one section in <strong>Sheet options</strong> to build the printable Playbook.</>}
                actions={(
                  <button type="button" className="btn btn-sm btn-primary" onClick={openOptionsPanel}>
                    <SlidersHorizontal size={13} aria-hidden="true" /> Open options
                  </button>
                )}
              />
            </div>
          ) : (
            <>
              <div className="pb-pager-anchor" ref={pagerAnchorRef} aria-hidden="true" />
              <div className="pb-pager" ref={pagerRef} role="navigation" aria-label="Playbook pages">
                <span className="pb-pager-progress" aria-hidden="true">
                  <span style={{ width: `${totalPages > 0 ? ((activeIndex + 1) / totalPages) * 100 : 0}%` }} />
                </span>
                <div className="pb-pager-buttons">
                  <button
                    type="button"
                    className="btn btn-sm pb-pager-btn"
                    onClick={() => goToPage(activeIndex - 1)}
                    disabled={activeIndex <= 0}
                    aria-label="Previous page"
                  >
                    <ChevronLeft size={14} aria-hidden="true" /> Prev
                  </button>
                  <span className="pb-pager-count" aria-live="polite">
                    <span className="pb-pager-page">Page <b key={activeIndex}>{activeIndex + 1}</b> / {totalPages}</span>
                    <span className="pb-pager-section">{activePage?.label ?? ''}</span>
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm pb-pager-btn"
                    onClick={() => goToPage(activeIndex + 1)}
                    disabled={activeIndex >= totalPages - 1}
                    aria-label="Next page"
                  >
                    Next <ChevronRight size={14} aria-hidden="true" />
                  </button>
                </div>
                <label className="pb-pager-jump">
                  <span>Section</span>
                  <select
                    className="obs-field obs-field-sm pb-pager-select"
                    aria-label="Jump to section"
                    defaultValue=""
                    onChange={(e) => {
                      const raw = e.target.value;
                      e.target.value = '';
                      if (raw === '') return;
                      const index = Number(raw);
                      if (Number.isFinite(index)) goToPage(index);
                    }}
                  >
                    <option value="">Jump to section…</option>
                    {docModel.toc.map((entry) => (
                      <option key={`${entry.sectionId}-${entry.page}`} value={entry.page - 1}>
                        {entry.label} (p. {entry.page})
                      </option>
                    ))}
                  </select>
                </label>
                <span className="pb-pager-meta" data-testid="pb-pager-meta">{totalPages} page{totalPages === 1 ? '' : 's'} · {PLAYBOOK_PRESETS[effectiveConfig.preset].label} · {effectiveConfig.pageSize === 'letter' ? 'US Letter' : 'A4'}</span>
              </div>
              <div className="plan-sheet-wrap" ref={pagesRef}>
                {renderedPages.map(({ pg, pi }) => {
                  const collapsed = isMobileViewport && collapsedPages.has(pg.key);
                  const extra = pg.extraClass ? ` ${pg.extraClass}` : '';
                  return (
                    <article
                      className={`plan-doc plan-page-sheet pb-sheet pb-page plan-sheet-${pg.kind}${extra}${pg.continued ? ' is-continued' : ''}${collapsed ? ' is-collapsed' : ''}`}
                      key={pg.key}
                      id={pg.pageInSection === 1 ? `pb-section-${pg.sectionId}` : `pb-page-${pg.key}`}
                      aria-label={`${build.name} — ${pg.label} (page ${pi + 1} of ${totalPages})`}
                      data-page-key={pg.key}
                    >
                      {isMobileViewport && (
                        <button
                          type="button"
                          className="pb-sheet-toggle"
                          aria-expanded={!collapsed}
                          onClick={() => {
                            setCollapsedPages((prev) => {
                              const next = new Set(prev);
                              if (next.has(pg.key)) next.delete(pg.key);
                              else next.add(pg.key);
                              return next;
                            });
                          }}
                        >
                          {collapsed ? <ChevronRight size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
                          {collapsed ? 'Expand page' : 'Collapse page'}
                        </button>
                      )}
                      <div className="plan-page-body">{pg.blocks}</div>
                      <footer className="plan-page-foot">
                        <span className="plan-page-foot-label">{pg.label}</span>
                        <span className="plan-page-foot-meta">{build.name}</span>
                        <span className="plan-page-foot-num">Page {pi + 1} / {totalPages}</span>
                      </footer>
                    </article>
                  );
                })}
              </div>
            </>
          )}
          <p className="pb-attribution pb-screen-only">
            Siralim Atlas · Playbook — unofficial fan-made planner, not affiliated with Thylacine Studios.
          </p>
        </main>

        {isDesktopRail && railNode}
      </div>
      {inlineOptionsSheet}

      <ShareBuildModal
        build={snapshot?.build ?? build}
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        onNotice={(message) => setNotice(message)}
      />

      <Modal
        open={exportSheetOpen}
        onClose={() => setExportSheetOpen(false)}
        title="Export Playbook"
        subtitle="Choose a format to download."
        size="md"
      >
        <div className="pb-export-sheet" data-testid="pb-export-sheet">
          <label className="pb-opt-check">
            <input type="checkbox" checked={matchSelection} onChange={(e) => setMatchSelection(e.target.checked)} />
            <span>Match current Playbook selection &amp; settings for documents</span>
          </label>
          <div className="pb-export-options">
            {PLAYBOOK_EXPORT_OPTIONS.map((option) => (
              <div className="pb-export-option" key={option.id} data-export-option={option.id}>
                <div className="pb-export-option-main">
                  <strong>{option.label} <span className="pb-export-ext">{option.extension}</span></strong>
                  <span>{option.description}</span>
                </div>
                <div className="pb-export-option-actions">
                  {option.id === 'markdown' && (
                    <button type="button" className="btn btn-sm pb-md-preview-btn" onClick={() => void openMarkdown()}>
                      <FileText size={13} aria-hidden="true" /> Preview
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-sm btn-primary pb-export-download-btn"
                    onClick={() => runExportOption(option.id)}
                    data-export-action={option.id}
                  >
                    <Download size={13} aria-hidden="true" /> {option.actionLabel}
                  </button>
                </div>
              </div>
            ))}
          </div>
          <p className="pb-cov-note">Shared links and exported files never include local check-off progress; printed checkboxes stay blank unless Print current ticks is enabled.</p>
        </div>
      </Modal>

      <Modal
        open={markdownOpen}
        onClose={() => setMarkdownOpen(false)}
        title="Markdown preview"
        subtitle="Copy the Markdown, or download it from the Export sheet."
        size="lg"
      >
        <div className="pb-export-modal">
          <label className="pb-opt-check">
            <input
              type="checkbox"
              checked={matchSelection}
              onChange={(e) => {
                setMatchSelection(e.target.checked);
                setMarkdownText(buildMarkdownForSelection(e.target.checked, snapshot?.meta ?? snapshotMetaForExport('markdown')));
              }}
            />
            <span>Match current Playbook selection &amp; settings</span>
          </label>
          <textarea className="input pb-export-textarea" readOnly rows={16} value={markdownText} aria-label="Markdown export" onFocus={(e) => e.currentTarget.select()} />
          <div className="pb-export-actions">
            <button type="button" className="btn btn-sm btn-primary" onClick={async () => { const ok = await copyText(markdownText); setNotice(ok ? 'Markdown copied.' : 'Clipboard blocked — select the text and copy it manually.'); }}>
              <Copy size={13} aria-hidden="true" /> Copy Markdown
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => { setMarkdownOpen(false); setExportSheetOpen(true); }}
            >
              Back to Export
            </button>
          </div>
        </div>
      </Modal>

      {notice && (
        <div className="toast pb-toast" role="status">
          <CheckCircle2 size={14} aria-hidden="true" /> {notice}
          {undoProgress && (
            <button type="button" className="pb-toast-undo" onClick={undoReset}>Undo</button>
          )}
        </div>
      )}
      {sheetMenu.menu}
    </div>
  );
}
