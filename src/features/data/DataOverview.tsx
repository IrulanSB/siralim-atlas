/* Visual trust dashboard for the Data tab.
   Six compact tiles summarise source coverage, simulatable and profile-only scenarios,
   indexed records, creatures and scenarios. Detailed coverage bars, source labels,
   text-match checks, gaps, rules, registry, shared builds and snapshot notes live in
   collapsed Details blocks below the dashboard. All counts are derived from data.meta
   and data.scenarios at render time (never hardcoded). */
import type { CSSProperties } from 'react';
import {
  AlertTriangle, BookOpen, CheckCircle2, Database, ExternalLink, FileCheck2, Info, Layers,
  ShieldCheck, Sparkles, Users,
} from 'lucide-react';
import { EmptyState } from '../../components/ui';
import { SourceBadge } from '../../components/SourceCard';
import { GameIcon } from '../../components/GameIcon';
import { Chip, Panel, SectionHead } from '../../components/obsidian';
import { InfoTip } from '../../components/InfoTip';
import { formatDateTime, formatNumber } from '../../lib/format';
import {
  coveragePartition, formatSourceRegistry, neutralizeWording, type CoverageLike,
} from '../../lib/sourceLabels';
import type { AppData } from '../../lib/types';
import { explorerReferenceCounts } from './explorer';
import type { DataOverviewSectionId } from './dataSections';

const COVERAGE_LABELS: Record<string, string> = {
  creatures: 'Creatures', traits: 'Traits', materials: 'Trait materials', spells: 'Spells', specs: 'Specializations',
  perks: 'Perks', relics: 'Relics', cards: 'Card sets', artifactMods: 'Artifact entries', gemProps: 'Spell Gem properties',
  scenarios: 'Scenarios',
};

const SOURCE_LEGEND: Array<{ source: string; description: string }> = [
  { source: 'game-files', description: 'From the installed 2.0 game files.' },
  { source: 'wiki', description: 'From the Siralim Wiki (wiki.gg).' },
  { source: 'game+wiki', description: 'From both game files and the wiki.' },
  { source: 'none', description: 'No source — explicit Unknown card.' },
];

type CoverageExtra = CoverageLike & {
  withStats?: number | null;
  readiness?: { dataBacked?: number | null; proxy?: number | null; profileOnly?: number | null } | null;
};

function readinessCounts(coverage: CoverageExtra | undefined) {
  const raw = coverage?.readiness;
  if (!raw) return null;
  const dataBacked = Math.max(0, Number(raw.dataBacked ?? 0) || 0);
  const proxy = Math.max(0, Number(raw.proxy ?? 0) || 0);
  const profileOnly = Math.max(0, Number(raw.profileOnly ?? 0) || 0);
  const total = dataBacked + proxy + profileOnly;
  return { dataBacked, proxy, profileOnly, total };
}

function share(part: number, total: number): string {
  if (!total) return '0%';
  return `${Math.round((part / total) * 1000) / 10}%`;
}

/** Snapshot notes minus any legacy Atlas guide entry. */
export function visibleSnapshotNotes(notes: Record<string, string> | null | undefined): Array<[string, string]> {
  return Object.entries(notes ?? {}).filter(([key]) => !/atlas/i.test(key));
}

/** Short single-line teaser used for collapsed prose rows (gaps and snapshot notes). */
export function proseTeaser(text: string | null | undefined, max = 110): string {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const sentenceEnd = clean.search(/\.(?:\s|$)/);
  const base = sentenceEnd > 24 ? clean.slice(0, sentenceEnd + 1) : clean;
  if (base.length <= max) return base;
  const cut = base.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > max * 0.55 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

export interface TrustSummary {
  totalRecords: number;
  sourced: number;
  sourcedPct: number;
  unknownOnly: number;
  gameOnly: number;
  wikiOnly: number;
  gameAndWiki: number;
  catalogRecords: number;
  creatureCount: number;
  creatureWithStats: number;
  creatureNew: number;
  scenarioCount: number;
  dataBacked: number;
  proxy: number;
  mixed: number;
  profileOnly: number;
  /** Scenarios that Numbers can evaluate: data-backed + proxy + mixed. */
  simulatable: number;
  referenceTotal: number;
  referenceCodex: number;
  referenceRealms: number;
}

/** Derive every headline count from the loaded data shards and metadata. */
export function buildTrustSummary(data: AppData): TrustSummary {
  const meta = data.meta;
  const coverageMap = (meta.coverage ?? {}) as unknown as Record<string, CoverageExtra>;
  const coverageRows = Object.entries(coverageMap).map(([key, raw]) => ({
    key,
    raw,
    partition: coveragePartition(raw),
  }));
  const aggregate: CoverageLike = {
    total: coverageRows.reduce((n, r) => n + r.partition.total, 0),
    sourced: coverageRows.reduce((n, r) => n + r.partition.sourced, 0),
    unknownOnly: coverageRows.reduce((n, r) => n + r.partition.unknownOnly, 0),
    bySource: {
      gameOnly: coverageRows.reduce((n, r) => n + r.partition.gameOnly, 0),
      wikiOnly: coverageRows.reduce((n, r) => n + r.partition.wikiOnly, 0),
      gameAndWiki: coverageRows.reduce((n, r) => n + r.partition.gameAndWiki, 0),
      unknownOnly: coverageRows.reduce((n, r) => n + r.partition.unknownOnly, 0),
    },
  };
  const totals = coveragePartition(aggregate);

  const scenarioList = data.scenarios?.scenarios ?? [];
  const policy = { dataBacked: 0, proxy: 0, mixed: 0, profileOnly: 0 };
  for (const scenario of scenarioList) {
    if (scenario.statsPolicy === 'data-backed') policy.dataBacked += 1;
    else if (scenario.statsPolicy === 'proxy') policy.proxy += 1;
    else if (scenario.statsPolicy === 'mixed') policy.mixed += 1;
    else if (scenario.statsPolicy === 'profile-only') policy.profileOnly += 1;
  }
  const scenarioCoverage = coverageMap.scenarios;
  const metaReadiness = readinessCounts(scenarioCoverage);
  const scenarioCount = scenarioList.length || Number(scenarioCoverage?.total) || 0;
  let dataBacked = policy.dataBacked;
  let proxy = policy.proxy;
  let mixed = policy.mixed;
  let profileOnly = policy.profileOnly;
  if (scenarioList.length === 0 && metaReadiness) {
    dataBacked = metaReadiness.dataBacked;
    proxy = metaReadiness.proxy;
    profileOnly = metaReadiness.profileOnly;
    mixed = Math.max(0, scenarioCount - dataBacked - proxy - profileOnly);
  }
  const simulatable = dataBacked + proxy + mixed;

  const creatureList = data.creatures ?? [];
  const creatureCount = creatureList.length
    || Number(meta.counts?.creatures)
    || Number(coverageMap.creatures?.total)
    || 0;
  const creatureWithStats = coverageMap.creatures?.withStats
    ?? (creatureList.length > 0
      ? creatureList.filter((creature) => creature.hasStats).length
      : Number(meta.counts?.creaturesWithStats) || 0);
  const creatureNew = creatureList.length > 0
    ? creatureList.filter((creature) => creature.isNew2_0).length
    : Number(meta.counts?.creaturesNew2_0) || 0;

  const fallbackCatalog = (data.traits?.length ?? 0) + (data.materials?.length ?? 0)
    + (data.spells?.length ?? 0) + (data.specs?.length ?? 0) + (data.perks?.length ?? 0)
    + (data.relics?.length ?? 0) + (data.cards?.length ?? 0) + (data.artifactMods?.length ?? 0)
    + (data.gemProps?.length ?? 0) + creatureCount;
  /* Catalog coverage comes from meta; scenarios always follow the current scenarios shard. */
  const catalogCoverageTotal = coverageRows
    .filter((row) => row.key !== 'scenarios')
    .reduce((sum, row) => sum + row.partition.total, 0);
  const catalogRecords = catalogCoverageTotal || fallbackCatalog;
  const totalRecords = catalogRecords + scenarioCount;
  const sourced = Math.max(0, totalRecords - totals.unknownOnly);
  const sourcedPct = totalRecords ? Math.round((sourced / totalRecords) * 1000) / 10 : 0;
  const ref = explorerReferenceCounts(data);

  return {
    totalRecords,
    sourced,
    sourcedPct,
    unknownOnly: totals.unknownOnly,
    gameOnly: totals.gameOnly,
    wikiOnly: totals.wikiOnly,
    gameAndWiki: totals.gameAndWiki,
    catalogRecords,
    creatureCount,
    creatureWithStats,
    creatureNew,
    scenarioCount,
    dataBacked,
    proxy,
    mixed,
    profileOnly,
    simulatable,
    referenceTotal: ref.total,
    referenceCodex: ref.codex,
    referenceRealms: ref.realms,
  };
}

export function DataOverview({ data, section }: { data: AppData; section?: DataOverviewSectionId }) {
  const { meta, rules } = data;
  const showTiles = !section || section === 'overview';
  const showBlock = (key: DataOverviewSectionId) => !section || section === key;
  const coverageMap = (meta.coverage ?? {}) as unknown as Record<string, CoverageExtra>;
  const coverageRows = Object.entries(coverageMap).map(([key, raw]) => ({
    key,
    raw,
    partition: coveragePartition(raw),
  }));
  const aggregate: CoverageLike = {
    total: coverageRows.reduce((n, r) => n + r.partition.total, 0),
    sourced: coverageRows.reduce((n, r) => n + r.partition.sourced, 0),
    unknownOnly: coverageRows.reduce((n, r) => n + r.partition.unknownOnly, 0),
    bySource: {
      gameOnly: coverageRows.reduce((n, r) => n + r.partition.gameOnly, 0),
      wikiOnly: coverageRows.reduce((n, r) => n + r.partition.wikiOnly, 0),
      gameAndWiki: coverageRows.reduce((n, r) => n + r.partition.gameAndWiki, 0),
      unknownOnly: coverageRows.reduce((n, r) => n + r.partition.unknownOnly, 0),
    },
  };
  const totals = coveragePartition(aggregate);
  const trust = buildTrustSummary(data);

  const unknownRows = coverageRows
    .filter((r) => r.partition.unknownOnly > 0)
    .map((r) => `${COVERAGE_LABELS[r.key] ?? r.key} ${formatNumber(r.partition.unknownOnly)}`);
  const unknownSummary = unknownRows.join(' · ');

  const gameTables = Object.entries(meta.gameTables ?? {});
  const tc = (meta.textConfidence ?? {}) as unknown as Record<string, number | undefined>;
  const num = (value: unknown) => Number(value) || 0;
  const textRows: Array<[string, number, number]> = [
    ['Trait texts', num(tc.traitsVerified), num(tc.traitsTotal)],
    ['Spell texts', num(tc.spellsVerified), num(tc.spellsTotal)],
    ['Perk texts', num(tc.perksVerified), num(tc.perksTotal)],
    ['Card set effects', num(tc.cardEffectsVerified), num(tc.cardEffectsTotal)],
    ['Relic rank effects', num(tc.relicRanksVerified), num(tc.relicRanksTotal)],
    ['Artifact entries', num(tc.artifactModsVerified), num(tc.artifactModsTotal)],
    ['Spell Gem properties', num(tc.gemPropsVerified), num(tc.gemPropsTotal)],
  ];
  const matchedTexts = textRows.reduce((n, [, v]) => n + v, 0);
  const totalTexts = textRows.reduce((n, [, , t]) => n + t, 0);
  const matchedPct = totalTexts ? Math.round((matchedTexts / totalTexts) * 100) : 0;

  const creaturesCoverage = coverageMap.creatures;
  const creatureTotal = creaturesCoverage?.total ?? trust.creatureCount;
  const creatureWithStats = creaturesCoverage?.withStats ?? trust.creatureWithStats;
  const readiness = readinessCounts(coverageMap.scenarios);
  const scenarioTotal = trust.scenarioCount || readiness?.total || 0;

  const artifactEntries = data.artifactMods ?? [];
  const descriptorCount = artifactEntries.filter((m) => m.category === 'trait' || m.category === 'spell').length;
  const materialEntryCount = Math.max(0, artifactEntries.length - descriptorCount);

  const registryEntries = formatSourceRegistry(meta.sourceRegistry ?? rules.sourceRegistry ?? []);
  const sharedBuilds = data.sharedBuilds?.builds ?? [];
  const sharedBuildMeta = data.sharedBuilds?.meta;
  const snapshotNotes = visibleSnapshotNotes(meta.snapshotNotes);
  const unknownFoot = `${formatNumber(totals.unknownOnly)} records have an explicit Unknown source${unknownSummary ? ` (${unknownSummary})` : ''}.`;
  const gaps = meta.gaps ?? [];
  const scenarioList = data.scenarios?.scenarios ?? [];
  const waveTotal = scenarioList.reduce((n, scenario) => n + (scenario.waves?.length ?? 0), 0);

  return (
    <div className="data-overview">
      {showTiles && (
      <section className="data-stats data-dash" aria-label="Data trust summary">
        <article className="data-trust-tile is-sourced">
          <div className="data-trust-head">
            <span className="obs-kicker">Sourced</span>
            <InfoTip
              label="How source coverage is counted"
              content={`Every record lists a Game, Wiki, Game + Wiki or Unknown source. Sourced % is the share of records that are not Unknown. ${unknownFoot}`}
            />
          </div>
          <div className="data-trust-value">{trust.sourcedPct}<span>%</span></div>
          <div
            className="coverage-bar coverage-stack"
            role="img"
            aria-label={`Source split: Game only ${totals.gameOnly}, Wiki only ${totals.wikiOnly}, Game + Wiki ${totals.gameAndWiki}, Unknown ${totals.unknownOnly}`}
          >
            {totals.gameOnly > 0 && <span className="stack-game" style={{ width: share(totals.gameOnly, totals.total) }} />}
            {totals.wikiOnly > 0 && <span className="stack-wiki" style={{ width: share(totals.wikiOnly, totals.total) }} />}
            {totals.gameAndWiki > 0 && <span className="stack-both" style={{ width: share(totals.gameAndWiki, totals.total) }} />}
            {totals.unknownOnly > 0 && <span className="stack-unknown" style={{ width: share(totals.unknownOnly, totals.total) }} />}
          </div>
          <ul className="coverage-legend" aria-label="Source coverage totals">
            <li><i className="legend-dot stack-game-bg" aria-hidden="true" />Game only <strong>{formatNumber(totals.gameOnly)}</strong> <em>{share(totals.gameOnly, totals.total)}</em></li>
            <li><i className="legend-dot stack-wiki-bg" aria-hidden="true" />Wiki only <strong>{formatNumber(totals.wikiOnly)}</strong> <em>{share(totals.wikiOnly, totals.total)}</em></li>
            <li><i className="legend-dot stack-both-bg" aria-hidden="true" />Game + Wiki <strong>{formatNumber(totals.gameAndWiki)}</strong> <em>{share(totals.gameAndWiki, totals.total)}</em></li>
            <li><i className="legend-dot stack-unknown-bg" aria-hidden="true" />Unknown <strong>{formatNumber(totals.unknownOnly)}</strong> <em>{share(totals.unknownOnly, totals.total)}</em></li>
          </ul>
          <p className="data-trust-sub">{formatNumber(trust.sourced)} of {formatNumber(trust.totalRecords)} records list a source.</p>
        </article>

        <article className="data-trust-tile is-simulatable">
          <div className="data-trust-head">
            <span className="obs-kicker">Simulatable</span>
            <InfoTip
              label="About simulatable scenarios"
              content="Scenarios Numbers can evaluate: data-backed waves plus labelled proxy templates. Proxy scenarios carry a warning in the Simulator."
            />
          </div>
          <div className="data-trust-value">{formatNumber(trust.simulatable)}</div>
          <div className="data-trust-meter" aria-hidden="true">
            <span className="is-dataBacked" style={{ width: share(trust.dataBacked, scenarioTotal) }} />
            <span className="is-proxy" style={{ width: share(trust.proxy, scenarioTotal) }} />
            {trust.mixed > 0 && <span className="is-profileOnly" style={{ width: share(trust.mixed, scenarioTotal) }} />}
          </div>
          <p className="data-trust-sub">
            {formatNumber(trust.dataBacked)} data-backed · {formatNumber(trust.proxy)} proxy{trust.mixed > 0 ? ` · ${formatNumber(trust.mixed)} mixed` : ''}
          </p>
        </article>

        <article className="data-trust-tile is-profile">
          <div className="data-trust-head">
            <span className="obs-kicker">Profile-only</span>
            <InfoTip
              label="About profile-only scenarios"
              content="Reference profiles with documented mechanics but no waves. They are not simulator-ready and stay browse-only."
            />
          </div>
          <div className="data-trust-value">{formatNumber(trust.profileOnly)}</div>
          <div className="data-trust-meter" aria-hidden="true">
            <span className="is-profileOnly" style={{ width: share(trust.profileOnly, scenarioTotal) }} />
          </div>
          <p className="data-trust-sub">No waves — browse only</p>
        </article>

        <article className="data-trust-tile is-records">
          <div className="data-trust-head">
            <span className="obs-kicker">Records</span>
          </div>
          <div className="data-trust-value">{formatNumber(trust.totalRecords)}</div>
          <p className="data-trust-sub">
            {formatNumber(trust.catalogRecords)} catalog · {formatNumber(trust.scenarioCount)} scenarios
          </p>
        </article>

        <article className="data-trust-tile is-creatures">
          <div className="data-trust-head">
            <span className="obs-kicker">Creatures</span>
          </div>
          <div className="data-trust-value">{formatNumber(trust.creatureCount)}</div>
          <div className="data-trust-meter is-thin" aria-hidden="true">
            <span className="is-dataBacked" style={{ width: share(trust.creatureWithStats, trust.creatureCount) }} />
          </div>
          <p className="data-trust-sub">
            {formatNumber(trust.creatureWithStats)} with base stats · {formatNumber(trust.creatureNew)} new in 2.0
          </p>
        </article>

        <article className="data-trust-tile is-scenarios">
          <div className="data-trust-head">
            <span className="obs-kicker">Scenarios</span>
          </div>
          <div className="data-trust-value">{formatNumber(trust.scenarioCount)}</div>
          <div className="data-trust-meter" aria-hidden="true">
            <span className="is-dataBacked" style={{ width: share(trust.dataBacked, scenarioTotal) }} />
            <span className="is-proxy" style={{ width: share(trust.proxy, scenarioTotal) }} />
            <span className="is-profileOnly" style={{ width: share(trust.profileOnly, scenarioTotal) }} />
          </div>
          <p className="data-trust-sub">
            {waveTotal > 0 ? `${formatNumber(waveTotal)} documented wave${waveTotal === 1 ? '' : 's'}` : 'Waves and reference profiles'}
          </p>
        </article>
      </section>
      )}

      {(section == null || section !== 'overview') && (
      <div className="data-detail-stack">
        {showBlock('coverage') && (
        <details className="data-details data-detail-block" open={!!section}>
          <summary>
            <span className="data-detail-title"><Layers size={14} aria-hidden="true" /> Coverage by record type</span>
            <span className="data-detail-meta">{formatNumber(totals.total)} indexed records</span>
          </summary>
          <div className="data-detail-body">
            <p className="data-section-sub">Mutually exclusive counts; Sourced % = not Unknown.</p>
            <div className="data-table-scroll">
              <div className="coverage-table" role="table" aria-label="Source coverage by record type">
                <div className="coverage-row coverage-head" role="row">
                  <span role="columnheader">Record type</span>
                  <span role="columnheader">Total</span>
                  <span role="columnheader">Game only</span>
                  <span role="columnheader">Wiki only</span>
                  <span role="columnheader">Game + Wiki</span>
                  <span role="columnheader">Unknown</span>
                  <span role="columnheader">Sourced %</span>
                </div>
                {coverageRows.map(({ key, partition: p }) => (
                  <div className={`coverage-row${p.unknownOnly ? ' has-unknown' : ''}`} role="row" key={key}>
                    <span className="coverage-name" role="rowheader">{COVERAGE_LABELS[key] ?? key}</span>
                    <span className="mono cov-cell" role="cell" data-label="Total">{formatNumber(p.total)}</span>
                    <span className={`mono cov-cell coverage-game${p.hasBreakdown && p.gameOnly ? '' : ' faint'}`} role="cell" data-label="Game only">{p.hasBreakdown ? formatNumber(p.gameOnly) : '—'}</span>
                    <span className={`mono cov-cell coverage-wiki${p.hasBreakdown && p.wikiOnly ? '' : ' faint'}`} role="cell" data-label="Wiki only">{p.hasBreakdown ? formatNumber(p.wikiOnly) : '—'}</span>
                    <span className={`mono cov-cell coverage-both${p.hasBreakdown && p.gameAndWiki ? '' : ' faint'}`} role="cell" data-label="Game + Wiki">{p.hasBreakdown ? formatNumber(p.gameAndWiki) : '—'}</span>
                    <span className={`mono cov-cell ${p.unknownOnly ? 'coverage-unknown' : 'faint'}`} role="cell" data-label="Unknown">{formatNumber(p.unknownOnly)}</span>
                    <span className="coverage-meter cov-cell" role="cell" data-label="Sourced">
                      <span className="coverage-bar is-thin" aria-hidden="true"><span style={{ width: `${p.sourcedPct}%` }} /></span>
                      <em>{p.sourcedPct}%</em>
                    </span>
                  </div>
                ))}
                <div className="coverage-row coverage-total" role="row">
                  <span className="coverage-name" role="rowheader">Overall</span>
                  <span className="mono cov-cell" role="cell" data-label="Total">{formatNumber(totals.total)}</span>
                  <span className="mono cov-cell coverage-game" role="cell" data-label="Game only">{formatNumber(totals.gameOnly)}</span>
                  <span className="mono cov-cell coverage-wiki" role="cell" data-label="Wiki only">{formatNumber(totals.wikiOnly)}</span>
                  <span className="mono cov-cell coverage-both" role="cell" data-label="Game + Wiki">{formatNumber(totals.gameAndWiki)}</span>
                  <span className={`mono cov-cell ${totals.unknownOnly ? 'coverage-unknown' : 'faint'}`} role="cell" data-label="Unknown">{formatNumber(totals.unknownOnly)}</span>
                  <span className="coverage-meter cov-cell" role="cell" data-label="Sourced">
                    <span className="coverage-bar is-thin" aria-hidden="true"><span style={{ width: `${totals.sourcedPct}%` }} /></span>
                    <em>{totals.sourcedPct}%</em>
                  </span>
                </div>
              </div>
            </div>

            <div className="coverage-notes">
              <Panel
                as="article"
                className="coverage-note"
                kicker="Creature stats"
                headActions={<Chip tone="success">{share(creatureWithStats, creatureTotal)}</Chip>}
              >
                <strong>{formatNumber(creatureWithStats)} / {formatNumber(creatureTotal)}</strong>
                <div className="obs-bar"><span className="obs-bar-fill" style={{ width: share(creatureWithStats, creatureTotal) } as CSSProperties} /></div>
                <p className="muted small">Creatures with base stats recorded in the snapshot.</p>
              </Panel>

              <Panel
                as="article"
                className="coverage-note"
                kicker="Scenario readiness"
                headActions={<Chip tone="gold">{formatNumber(readiness?.total ?? scenarioTotal)} scenarios</Chip>}
              >
                {readiness && readiness.total > 0 ? (
                  <>
                    <div className="readiness-bar" role="img" aria-label={`Scenario readiness: data-backed ${readiness.dataBacked}, proxy ${readiness.proxy}, profile-only ${readiness.profileOnly}`}>
                      {readiness.dataBacked > 0 && <span className="readiness-dataBacked" style={{ width: share(readiness.dataBacked, readiness.total) }} />}
                      {readiness.proxy > 0 && <span className="readiness-proxy" style={{ width: share(readiness.proxy, readiness.total) }} />}
                      {readiness.profileOnly > 0 && <span className="readiness-profileOnly" style={{ width: share(readiness.profileOnly, readiness.total) }} />}
                    </div>
                    <ul className="readiness-legend">
                      <li><i className="legend-dot readiness-dataBacked-bg" aria-hidden="true" />Data-backed <strong>{formatNumber(readiness.dataBacked)}</strong> <em>{share(readiness.dataBacked, readiness.total)}</em></li>
                      <li><i className="legend-dot readiness-proxy-bg" aria-hidden="true" />Proxy <strong>{formatNumber(readiness.proxy)}</strong> <em>{share(readiness.proxy, readiness.total)}</em></li>
                      <li><i className="legend-dot readiness-profileOnly-bg" aria-hidden="true" />Profile-only <strong>{formatNumber(readiness.profileOnly)}</strong> <em>{share(readiness.profileOnly, readiness.total)}</em></li>
                    </ul>
                  </>
                ) : (
                  <ul className="readiness-legend">
                    <li><i className="legend-dot readiness-dataBacked-bg" aria-hidden="true" />Data-backed <strong>{formatNumber(trust.dataBacked)}</strong></li>
                    <li><i className="legend-dot readiness-proxy-bg" aria-hidden="true" />Proxy <strong>{formatNumber(trust.proxy)}</strong></li>
                    <li><i className="legend-dot readiness-profileOnly-bg" aria-hidden="true" />Profile-only <strong>{formatNumber(trust.profileOnly)}</strong></li>
                  </ul>
                )}
                <p className="muted small">Readiness is separate from source coverage: proxy scenarios use labeled estimates and profile-only scenarios have no waves, so both fall back with a warning in the Simulator.</p>
              </Panel>

              <Panel
                as="article"
                className="coverage-note"
                kicker="Artifact catalog"
                headActions={<Chip tone="neutral">{formatNumber(artifactEntries.length)} entries</Chip>}
              >
                <strong>{formatNumber(materialEntryCount)} materials + {formatNumber(descriptorCount)} slot descriptors</strong>
                <p className="muted small">Slot descriptors (Trait and Cast Spell) are catalog entries alongside the material entries; all are counted under Artifact entries above.</p>
              </Panel>
            </div>
          </div>
        </details>
        )}

        {showBlock('sources') && (
        <details className="data-details data-detail-block" open={!!section}>
          <summary>
            <span className="data-detail-title"><Info size={14} aria-hidden="true" /> How sources are counted</span>
            <span className="data-detail-meta">Game · Wiki · Game + Wiki · Unknown</span>
          </summary>
          <div className="data-detail-body">
            <div className="source-legend-grid">
              {SOURCE_LEGEND.map((row) => (
                <Panel
                  as="article"
                  className={`source-legend-card source-legend-${row.source === 'none' ? 'none' : row.source}`}
                  key={row.source}
                >
                  <SourceBadge source={row.source} />
                  <p>{row.description}</p>
                </Panel>
              ))}
            </div>
            <p className="data-section-sub">
              Records without a Game or Wiki source are labeled Unknown with an explicit Unknown source card. Simulator numbers are modeled estimates built
              from documented formulas and assumptions on the Numbers tab; unmodeled effects stay listed as open gaps.
            </p>
          </div>
        </details>
        )}

        {showBlock('matches') && (
        <details className="data-details data-detail-block" open={!!section}>
          <summary>
            <span className="data-detail-title"><FileCheck2 size={14} aria-hidden="true" /> Game-file text matches</span>
            <span className="data-detail-meta">{formatNumber(matchedTexts)} / {formatNumber(totalTexts)} matched · {matchedPct}%</span>
          </summary>
          <div className="data-detail-body">
            <Panel className="data-verify-panel">
              <p className="data-panel-sub">English strings from build {meta.steamBuildId || '—'} (localization/*.csv); only actual matches count.</p>
              <div className="verify-grid">
                {textRows.map(([label, matched, total]) => {
                  const p = total ? Math.round((matched / total) * 1000) / 10 : 0;
                  const ok = matched === total && total > 0;
                  return (
                    <div className={`verify-card${ok ? ' is-ok' : ''}`} key={label}>
                      <div className="verify-top"><span>{label}</span><CheckCircle2 size={13} aria-hidden="true" /></div>
                      <strong>{formatNumber(matched)} <span>/ {formatNumber(total)}</span></strong>
                      <div className="coverage-bar is-thin" aria-hidden="true"><span style={{ width: `${p}%` }} /></div>
                    </div>
                  );
                })}
              </div>
            </Panel>
          </div>
        </details>
        )}

        {showBlock('gaps') && (
        <details className="data-details data-detail-block" open={!!section}>
          <summary>
            <span className="data-detail-title"><AlertTriangle size={14} aria-hidden="true" /> Open gaps</span>
            <span className="data-detail-meta">{gaps.length} tracked gaps</span>
          </summary>
          <div className="data-detail-body">
            <p className="data-section-sub">Remaining limits in the snapshot, generated with the data.</p>
            <div className="gap-list">
              {gaps.map((g, i) => (
                <details className={`gap-item${i === 0 ? ' is-wide' : ''}`} key={i}>
                  <summary className="gap-item-summary">
                    <span className="gap-num">{String(i + 1).padStart(2, '0')}</span>
                    <span className="gap-teaser">{proseTeaser(neutralizeWording(g), 104)}</span>
                  </summary>
                  <p>{neutralizeWording(g)}</p>
                </details>
              ))}
            </div>
          </div>
        </details>
        )}

        {showBlock('rules') && (
        <details className="data-details data-detail-block" open={!!section}>
          <summary>
            <span className="data-detail-title"><ShieldCheck size={14} aria-hidden="true" /> System rules &amp; footnotes</span>
            <span className="data-detail-meta">Ruleset 2.0</span>
          </summary>
          <div className="data-detail-body">
            <div className="rules-grid">
              <Panel as="article" className="rule-card">
                <div className="rule-card-head"><ShieldCheck size={16} aria-hidden="true" /><h3>Artifacts</h3></div>
                <p>One Artifact per creature. Socketed slots unlock at tiers: Stat 3, 10, 35 · Trick 5, 25 · Trait 15 · Spell 50 · Nether after the post-50 upgrade.</p>
                <details className="rule-more">
                  <summary>Costs &amp; slot notes</summary>
                  <p>Each creature has one innate artifact stat plus 3 socketable Stat Slots. {neutralizeWording(rules.artifactRules.statSlotExplanation)}</p>
                  <p className="rule-note"><AlertTriangle size={13} aria-hidden="true" /> {neutralizeWording(rules.artifactRules.statSlotDiscrepancy)}</p>
                  <p className="rule-note">
                    <GameIcon kind="resource" id="brimstone" size={15} label="Brimstone" />
                    <span>Costs: {formatNumber(rules.artifactCosts.craft)} Brimstone to craft, {formatNumber(rules.artifactCosts.cumulativeTo50)} cumulative to tier 50, plus {formatNumber(rules.artifactCosts.extraUpgrade)} for the Nether upgrade. {rules.artifactRules.classStrengthCap2_0} {neutralizeWording(rules.artifactRules.unsocketing)}</span>
                  </p>
                </details>
              </Panel>
              <Panel as="article" className="rule-card">
                <div className="rule-card-head"><Sparkles size={16} aria-hidden="true" /><h3>Spell Gems</h3></div>
                <p>Default 3 gems per creature, own class only, no duplicate spells. Gems cap at tier 15; property slots open at tiers 5, 10 and 15.</p>
                <details className="rule-more">
                  <summary>Overrides &amp; artifact casting</summary>
                  <p>The workbench warns when a pick breaks a default rule so overrides can be noted. Limits can be changed by traits, perks, relics or gem properties.</p>
                  <p className="rule-note">Artifact Spell Slot: {neutralizeWording(rules.artifactRules.artifactSpellSlot)}</p>
                </details>
              </Panel>
              <Panel as="article" className="rule-card">
                <div className="rule-card-head"><Database size={16} aria-hidden="true" /><h3>Relics &amp; Piety</h3></div>
                <p>Unlock cost {formatNumber(rules.relicRules.unlockCostPiety)} Piety; every 10 ranks up to 100 unlocks the next listed effect. One Relic per creature, and the same Relic cannot be attuned twice in a party.</p>
                <details className="rule-more">
                  <summary>Rank costs &amp; attunement</summary>
                  <p>{rules.relicRules.upgradeCostFormula}. {rules.relicRules.upgradeNote}</p>
                  <p className="rule-note">{neutralizeWording(rules.relicRules.attunement)}</p>
                  <p className="rule-note">{neutralizeWording(rules.relicRules.pietySources)}</p>
                </details>
              </Panel>
              <Panel as="article" className="rule-card">
                <div className="rule-card-head"><CheckCircle2 size={16} aria-hidden="true" /><h3>Anointments &amp; perks</h3></div>
                <p>Base Anointment cap is {rules.anointmentRules.baseCap}. Royal&apos;s Highborn adds {rules.anointmentRules.royal.highbornExtra} (or {rules.anointmentRules.royal.highbornAscensionExtra} if all other non-challenge specs are ascended); Master of All adds {rules.anointmentRules.royal.masterOfAllExtra}.</p>
                <details className="rule-more">
                  <summary>2.0.36 exclusions &amp; notes</summary>
                  <p>2.0.36 rule: every standard perk is Anointment-eligible except 12 explicit exclusions ({rules.anointmentRules.excludedPerks.join(', ')}) and Royal&apos;s Master of All. Ascension perks are never Anointments. {neutralizeWording(rules.anointmentRules.nonAnointmentNote)}</p>
                  <p className="rule-note">Use of an Anointment does not require the specialization that owns the perk. Perk points are earned from Realm Quests and not tracked here.</p>
                </details>
              </Panel>
              <Panel as="article" className="rule-card">
                <div className="rule-card-head"><Database size={16} aria-hidden="true" /><h3>Nether Stones</h3></div>
                <p>Random rolls, not fixed items. Hard caps: up to {rules.netherStoneRules.maxTraits} traits and {rules.netherStoneRules.maxSpells} spells.</p>
                <details className="rule-more">
                  <summary>Blueprint &amp; source notes</summary>
                  <p>The workbench records a target blueprint (rarity number, planned traits/spells, extra gem slots 0&ndash;8) and warns outside stated caps.</p>
                  <p className="rule-note">All Nether Stone notes, including Zantai&apos;s merchant and 2.0 Nether Synthesis, are shown on the blueprint panel.</p>
                </details>
              </Panel>
              <Panel as="article" className="rule-card">
                <div className="rule-card-head"><FileCheck2 size={16} aria-hidden="true" /><h3>Traits &amp; fusions</h3></div>
                <p>Traits can be innate, inherited through fusion, socketed via an Artifact Trait Slot using the trait&apos;s material, or rolled randomly on a Nether Stone.</p>
                <details className="rule-more">
                  <summary>Material &amp; stacking notes</summary>
                  <p>{neutralizeWording(rules.traitRules.materialUse)}</p>
                  <p className="rule-note">{neutralizeWording(rules.traitRules.stackNote)}</p>
                </details>
              </Panel>
            </div>
          </div>
        </details>
        )}

        {showBlock('registry') && (
        <details className="data-details data-detail-block" open={!!section}>
          <summary>
            <span className="data-detail-title"><BookOpen size={14} aria-hidden="true" /> Where the data comes from</span>
            <span className="data-detail-meta">Source registry</span>
          </summary>
          <div className="data-detail-body">
            <div className="source-registry">
              {registryEntries.map((s) => (
                <Panel as="article" className="registry-card" key={s.id}>
                  <div className="registry-head">
                    <span className={`registry-kind registry-${s.tone}`}>{s.kindLabel}</span>
                    <code>{s.id}</code>
                  </div>
                  <h3>{s.label}</h3>
                  {s.url ? (
                    <a href={s.url} target="_blank" rel="noreferrer noopener" className="registry-link">
                      {s.url.replace(/^https?:\/\//, '').split('/')[0]} <ExternalLink size={12} aria-hidden="true" />
                    </a>
                  ) : (
                    <span className="registry-link is-local">Bundled snapshot · committed with the project</span>
                  )}
                </Panel>
              ))}
            </div>
          </div>
        </details>
        )}

        {showBlock('shared') && (
        <details className="data-details data-detail-block" open={!!section}>
          <summary>
            <span className="data-detail-title"><Users size={14} aria-hidden="true" /> Shared builds</span>
            <span className="data-detail-meta">{formatNumber(sharedBuilds.length)} approved</span>
          </summary>
          <div className="data-detail-body">
            <p className="data-section-sub">Player-submitted loadouts published only after owner review and validation against the current snapshot.</p>
            {sharedBuilds.length === 0 && (
              <div className="data-callout">
                <Info size={16} aria-hidden="true" />
                <p>No shared builds approved yet &mdash; owner reviews submissions before publication.</p>
              </div>
            )}
            <div className="ledger-grid">
              <div className="ledger-card">
                <h3>Review policy</h3>
                <p className="muted small">Review policy: <code>{sharedBuildMeta?.reviewPolicy ?? 'owner-approved-shared-builds'}</code></p>
                <p className="muted small">{neutralizeWording(sharedBuildMeta?.note ?? '')}</p>
              </div>
              <div className="ledger-card">
                <h3>Approved-only publication</h3>
                <p className="muted small">Only submissions explicitly reviewed and approved enter Shared builds. Pending, unapproved and private submissions are not published. Shared builds are player submissions, not gameplay data.</p>
                <p className="faint small">Published builds: {formatNumber(sharedBuilds.length)} · count {formatNumber(sharedBuildMeta?.count ?? sharedBuilds.length)} · updated {formatDateTime(sharedBuildMeta?.generatedAt)}.</p>
              </div>
            </div>
          </div>
        </details>
        )}

        {showBlock('snapshot') && (
        <details className="data-details data-detail-block" open={!!section}>
          <summary>
            <span className="data-detail-title"><FileCheck2 size={14} aria-hidden="true" /> Snapshot details</span>
            <span className="data-detail-meta">{formatNumber(snapshotNotes.length)} notes · {formatNumber(gameTables.length)} tables</span>
          </summary>
          <div className="data-detail-body">
            <p className="data-section-sub">Generated {formatDateTime(meta.generatedAt)} from committed snapshots; no live lookups.</p>
            <div className="ledger-grid">
              <div className="ledger-card">
                <h3>Snapshot notes</h3>
                <div className="snapshot-notes">
                  {snapshotNotes.map(([k, v]) => (
                    <details className="snapshot-note" key={k}>
                      <summary>
                        <strong>{k}</strong>
                        <span className="snapshot-note-teaser">{proseTeaser(neutralizeWording(v), 64)}</span>
                      </summary>
                      <p>{neutralizeWording(v)}</p>
                    </details>
                  ))}
                </div>
              </div>
              <div className="ledger-card">
                <h3>In-game string tables captured</h3>
                <p className="muted small">English gameplay strings extracted from the installed build&apos;s <code>localization/*.csv</code> files. Text matches are counted only when a record&apos;s name and description both match a captured string.</p>
                <div className="table-tags">
                  {gameTables.map(([name, t]) => <span className="table-tag" key={name}>{name} <em>{formatNumber(t.entries)}</em></span>)}
                </div>
                <p className="faint small">Captured {formatDateTime(meta.gameCapturedAt)}.</p>
              </div>
            </div>
            <details className="data-details">
              <summary>Rebuild details</summary>
              <p className="muted small">Counts are generated from the committed JSON shards. Rebuild with <code>npm run data</code> after refreshing a snapshot; nothing is fetched live from the internet.</p>
            </details>
          </div>
        </details>
        )}
      </div>
      )}

      {coverageRows.length === 0 && <EmptyState icon={<Database size={18} aria-hidden="true" />} title="No data loaded" />}
    </div>
  );
}
