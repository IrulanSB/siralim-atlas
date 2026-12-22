import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle, BookOpen, CheckCircle2, Database, ExternalLink, FileCheck2, Info, LayoutDashboard, Layers,
  ShieldCheck, Sparkles, Users,
} from 'lucide-react';
import type { CSSProperties } from 'react';
import { useAppData } from '../../lib/data';
import { EmptyState } from '../../components/ui';
import { SourceBadge } from '../../components/SourceCard';
import { GameIcon } from '../../components/GameIcon';
import { Chip, EmberField, Panel, SectionHead, SegmentedTabs, StatTile } from '../../components/obsidian';
import { formatDateTime, formatNumber } from '../../lib/format';
import {
  coveragePartition, formatSourceRegistry, neutralizeWording, type CoverageLike,
} from '../../lib/sourceLabels';
import type { AppData } from '../../lib/types';
import { DataExplorer } from './DataExplorer';
import './data.css';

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

function DataOverview({ data }: { data: AppData }) {
  const { meta, rules } = data;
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
  const unknownRows = coverageRows
    .filter((r) => r.partition.unknownOnly > 0)
    .map((r) => `${COVERAGE_LABELS[r.key] ?? r.key} ${formatNumber(r.partition.unknownOnly)}`);
  const unknownSummary = unknownRows.join(' · ');

  const gameTables = Object.entries(meta.gameTables ?? {});
  const tc = meta.textConfidence;
  const textRows: Array<[string, number, number]> = [
    ['Trait texts', tc.traitsVerified, tc.traitsTotal],
    ['Spell texts', tc.spellsVerified, tc.spellsTotal],
    ['Perk texts', tc.perksVerified, tc.perksTotal],
    ['Card set effects', tc.cardEffectsVerified, tc.cardEffectsTotal],
    ['Relic rank effects', tc.relicRanksVerified, tc.relicRanksTotal],
    ['Artifact entries', tc.artifactModsVerified, tc.artifactModsTotal],
    ['Spell Gem properties', tc.gemPropsVerified, tc.gemPropsTotal],
  ];
  const matchedTexts = textRows.reduce((n, [, v]) => n + v, 0);
  const totalTexts = textRows.reduce((n, [, , t]) => n + t, 0);
  const matchedPct = totalTexts ? Math.round((matchedTexts / totalTexts) * 100) : 0;

  const creaturesCoverage = coverageMap.creatures;
  const creatureTotal = creaturesCoverage?.total ?? data.creatures.length;
  const creatureWithStats = creaturesCoverage?.withStats ?? data.creatures.filter((c) => c.hasStats).length;
  const scenariosCoverage = coverageMap.scenarios;
  const scenarioTotal = scenariosCoverage?.total ?? data.scenarios.scenarios.length;
  const readiness = readinessCounts(scenariosCoverage);

  const artifactEntries = data.artifactMods ?? [];
  const descriptorCount = artifactEntries.filter((m) => m.category === 'trait' || m.category === 'spell').length;
  const materialEntryCount = Math.max(0, artifactEntries.length - descriptorCount);

  const registryEntries = formatSourceRegistry(meta.sourceRegistry ?? rules.sourceRegistry ?? []);

  const sharedBuilds = data.sharedBuilds.builds;
  const sharedBuildMeta = data.sharedBuilds.meta;
  const atlasGuides = data.atlasGuides?.guides ?? [];
  const atlasStageCount = atlasGuides.reduce((n, g) => n + g.stages.length, 0);
  const unknownFoot = `${formatNumber(totals.unknownOnly)} records carry an explicit Unknown source card${unknownSummary ? ` (${unknownSummary})` : ''}.`;

  return (
    <div className="data-overview">
      <section className="data-stats" aria-label="Coverage summary">
        <Panel className="data-hero obs-ornate" tone="gold">
          <EmberField count={7} variant="gold" seed={11} />
          <div className="data-hero-top">
            <div>
              <div className="obs-kicker">Acquisition source coverage</div>
              <div className="data-big">{totals.sourcedPct}<span>%</span></div>
            </div>
            <p className="data-stat-note">
              {formatNumber(totals.sourced)} of {formatNumber(totals.total)} indexed records list a Game, Wiki, or Game + Wiki source.
            </p>
          </div>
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
          <div className="data-stat-foot" title={unknownFoot}>{unknownFoot}</div>
        </Panel>

        <div className="data-tile-grid" aria-label="Snapshot facts">
          <StatTile
            label="Ruleset"
            value="2.0 only"
            delta="No 1.x toggle"
            icon={<ShieldCheck size={12} aria-hidden="true" />}
          />
          <StatTile
            label="Game build"
            value={meta.steamBuildId || '—'}
            delta="Read from the installed game"
            icon={<Database size={12} aria-hidden="true" />}
          />
          <StatTile
            label="Creatures"
            value={formatNumber(meta.counts.creatures ?? data.creatures.length)}
            delta={`${formatNumber(creatureWithStats)} / ${formatNumber(creatureTotal)} with base stats · ${formatNumber(meta.counts.creaturesNew2_0 ?? 0)} new in 2.0`}
            tone="gold"
            icon={<Sparkles size={12} aria-hidden="true" />}
          />
          <StatTile
            label="Scenarios"
            value={formatNumber(scenarioTotal)}
            delta={readiness
              ? `${formatNumber(readiness.dataBacked)} data-backed · ${formatNumber(readiness.proxy)} proxy · ${formatNumber(readiness.profileOnly)} profile-only`
              : 'encounter library entries in the snapshot'}
            tone="violet"
            icon={<Layers size={12} aria-hidden="true" />}
          />
          <StatTile
            label="Game-file text matches"
            value={`${formatNumber(matchedTexts)} / ${formatNumber(totalTexts)}`}
            delta={`${matchedPct}% matched to installed 2.0 strings (build ${meta.steamBuildId || '—'})`}
            tone="info"
            icon={<FileCheck2 size={12} aria-hidden="true" />}
          />
          <StatTile
            label="Shared builds"
            value={formatNumber(sharedBuilds.length)}
            delta="owner-approved submissions only"
            tone={sharedBuilds.length > 0 ? 'success' : 'neutral'}
            icon={<Users size={12} aria-hidden="true" />}
          />
          <StatTile
            className="is-wide"
            label="Atlas build guides"
            value={formatNumber(atlasGuides.length)}
            delta={`${formatNumber(atlasStageCount)} stage snapshots · Atlas curated, separate from gameplay data and Shared builds`}
            tone="gold"
            icon={<BookOpen size={12} aria-hidden="true" />}
          />
        </div>
      </section>

      <section className="data-section" aria-labelledby="source-labels-title">
        <SectionHead
          id="source-labels-title"
          title="Source labels"
          icon={<Info size={15} aria-hidden="true" />}
          meta="Reading the badges"
        />
        <div className="source-legend-grid obs-stagger">
          {SOURCE_LEGEND.map((row, index) => (
            <Panel
              as="article"
              className={`source-legend-card source-legend-${row.source === 'none' ? 'none' : row.source}`}
              key={row.source}
              style={{ '--i': index } as CSSProperties}
            >
              <SourceBadge source={row.source} />
              <p>{row.description}</p>
            </Panel>
          ))}
        </div>
        <div className="data-callout">
          <Info size={16} aria-hidden="true" />
          <p>
            <strong>Never invented.</strong> Every record counted as Unknown has an explicit Unknown source card. Simulator numbers are modeled estimates built from
            documented formulas and assumptions on the Numbers tab; unmodeled effects stay listed as gaps instead of being guessed.
          </p>
        </div>
      </section>

      <section className="data-section" aria-labelledby="coverage-title">
        <SectionHead
          id="coverage-title"
          title="Coverage by record type"
          icon={<Layers size={15} aria-hidden="true" />}
          meta={`${formatNumber(totals.total)} indexed records`}
        />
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

        <div className="coverage-notes obs-stagger">
          <Panel
            as="article"
            className="coverage-note"
            style={{ '--i': 0 } as CSSProperties}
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
            style={{ '--i': 1 } as CSSProperties}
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
              <p className="muted small">No readiness breakdown in this snapshot.</p>
            )}
            <p className="muted small">Readiness is separate from source coverage: proxy scenarios use labeled estimates and profile-only scenarios have no waves, so both fall back with a warning in the Simulator.</p>
          </Panel>

          <Panel
            as="article"
            className="coverage-note"
            style={{ '--i': 2 } as CSSProperties}
            kicker="Artifact catalog"
            headActions={<Chip tone="neutral">{formatNumber(artifactEntries.length)} entries</Chip>}
          >
            <strong>{formatNumber(materialEntryCount)} materials + {formatNumber(descriptorCount)} slot descriptors</strong>
            <p className="muted small">Slot descriptors (Trait and Cast Spell) are catalog entries alongside the material entries; all are counted under Artifact entries above.</p>
          </Panel>
        </div>
      </section>

      <section className="data-section" aria-label="Game-file text matches">
        <Panel
          className="data-verify-panel"
          kicker="Game-file text matches"
          title="Matched to installed 2.0 files"
          headActions={<Chip tone="success">{formatNumber(matchedTexts)} / {formatNumber(totalTexts)} matched</Chip>}
        >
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
      </section>

      <section className="data-section" aria-labelledby="open-gaps-title">
        <SectionHead
          id="open-gaps-title"
          title="Open gaps"
          icon={<AlertTriangle size={15} aria-hidden="true" />}
          meta={<Chip tone="gold">{meta.gaps.length} tracked gaps</Chip>}
        />
        <p className="data-section-sub">Remaining limits in the snapshot, generated with the data.</p>
        <div className="gap-list obs-stagger">
          {meta.gaps.map((g, i) => (
            <article className={`gap-item${i === 0 ? ' is-wide' : ''}`} key={i} style={{ '--i': i } as CSSProperties}>
              <span className="gap-num">{String(i + 1).padStart(2, '0')}</span>
              <p>{neutralizeWording(g)}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="data-section" aria-labelledby="rules-title">
        <SectionHead
          id="rules-title"
          title="System rules & footnotes"
          icon={<ShieldCheck size={15} aria-hidden="true" />}
          meta="Ruleset 2.0"
        />
        <div className="rules-grid">
          <Panel as="article" className="rule-card">
            <div className="rule-card-head"><ShieldCheck size={16} aria-hidden="true" /><h3>Artifacts</h3></div>
            <p>Each creature can equip one Artifact. Documented slot schedule: Stat at tiers 3, 10 and 35; Trick at 5 and 25; Trait at 15; Spell at 50; Nether after the post-50 extra upgrade.</p>
            <p className="rule-note"><AlertTriangle size={13} aria-hidden="true" /> {neutralizeWording(rules.artifactRules.statSlotDiscrepancy)}</p>
            <p className="rule-note">
              <GameIcon kind="resource" id="brimstone" size={15} label="Brimstone" />
              <span>Costs: {formatNumber(rules.artifactCosts.craft)} Brimstone to craft, {formatNumber(rules.artifactCosts.cumulativeTo50)} cumulative to tier 50, plus {formatNumber(rules.artifactCosts.extraUpgrade)} for the Nether upgrade. Class Strength properties cap at 80% in 2.0. {neutralizeWording(rules.artifactRules.unsocketing)}</span>
            </p>
          </Panel>
          <Panel as="article" className="rule-card">
            <div className="rule-card-head"><Sparkles size={16} aria-hidden="true" /><h3>Spell Gems</h3></div>
            <p>Default 3 gems per creature, own class only, no duplicate spells. Gems cap at tier 15; property slots open at tiers 5, 10 and 15. The workbench warns when a pick breaks a default rule so overrides can be noted.</p>
            <p className="rule-note">Artifact Spell Slot: {neutralizeWording(rules.artifactRules.artifactSpellSlot)}</p>
          </Panel>
          <Panel as="article" className="rule-card">
            <div className="rule-card-head"><Database size={16} aria-hidden="true" /><h3>Relics &amp; Piety</h3></div>
            <p>Unlock cost {formatNumber(rules.relicRules.unlockCostPiety)} Piety; rank upgrades follow (target rank) × 100 Piety. Every 10 ranks up to 100 unlocks the next listed effect. One Relic per creature, and the same Relic cannot be attuned twice in a party.</p>
            <p className="rule-note">{neutralizeWording(rules.relicRules.attunement)}</p>
          </Panel>
          <Panel as="article" className="rule-card">
            <div className="rule-card-head"><CheckCircle2 size={16} aria-hidden="true" /><h3>Anointments &amp; perks</h3></div>
            <p>Base Anointment cap is {rules.anointmentRules.baseCap}. Royal&apos;s Highborn adds {rules.anointmentRules.royal.highbornExtra} (or {rules.anointmentRules.royal.highbornAscensionExtra} if all other non-challenge specs are ascended); Master of All adds {rules.anointmentRules.royal.masterOfAllExtra}. Perk points are earned from Realm Quests and not tracked here.</p>
            <p className="rule-note">2.0.36 rule: every standard perk is Anointment-eligible except 12 explicit exclusions (Inertia, Controlled Anger, Life After Death, Masochistic Tendencies, Hemostasis, Sleight of Hand, Somnus, Superstition, Kill &apos;Em With Kindness, Derelict Blockade, Last of the Ancients, Renounce the Light) and Royal&apos;s Master of All. Ascension perks are never Anointments. {neutralizeWording(rules.anointmentRules.nonAnointmentNote)}</p>
          </Panel>
          <Panel as="article" className="rule-card">
            <div className="rule-card-head"><Database size={16} aria-hidden="true" /><h3>Nether Stones</h3></div>
            <p>Random rolls, not fixed items. Hard caps: up to {rules.netherStoneRules.maxTraits} traits and {rules.netherStoneRules.maxSpells} spells. The workbench records a target blueprint (rarity number, planned traits/spells, extra gem slots 0–8) and warns outside stated caps.</p>
            <p className="rule-note">All Nether Stone notes, including Zantai&apos;s merchant and 2.0 Nether Synthesis, are shown on the blueprint panel.</p>
          </Panel>
          <Panel as="article" className="rule-card">
            <div className="rule-card-head"><FileCheck2 size={16} aria-hidden="true" /><h3>Traits &amp; fusions</h3></div>
            <p>Traits can be innate, inherited through fusion, socketed via an Artifact Trait Slot using the trait&apos;s material, or rolled randomly on a Nether Stone. Trait text saying it does not stack drives duplicate warnings.</p>
            <p className="rule-note">{neutralizeWording(rules.traitRules.materialUse)}</p>
          </Panel>
        </div>
      </section>

      <section className="data-section" aria-labelledby="registry-title">
        <SectionHead
          id="registry-title"
          title="Where the data comes from"
          icon={<BookOpen size={15} aria-hidden="true" />}
          meta="Source registry"
        />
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
      </section>

      <section className="data-section" aria-labelledby="shared-builds-title">
        <SectionHead
          id="shared-builds-title"
          title={`${formatNumber(sharedBuilds.length)} approved shared ${sharedBuilds.length === 1 ? 'build' : 'builds'}`}
          icon={<Users size={15} aria-hidden="true" />}
          meta={<Chip tone={sharedBuilds.length > 0 ? 'success' : 'gold'}>{formatNumber(sharedBuilds.length)} published</Chip>}
        />
        <p className="data-section-sub">Player-submitted loadouts published only after owner review and validation against the current snapshot.</p>
        {sharedBuilds.length === 0 && (
          <div className="data-callout">
            <Info size={16} aria-hidden="true" />
            <p>No shared builds approved yet — owner reviews submissions before publication.</p>
          </div>
        )}
        <details className="data-details">
          <summary>Publication and review details</summary>
          <div className="ledger-grid">
            <div className="ledger-card">
              <h3>Review policy</h3>
              <p className="muted small">Review policy: <code>{sharedBuildMeta.reviewPolicy}</code></p>
              <p className="muted small">{neutralizeWording(sharedBuildMeta.note)}</p>
            </div>
            <div className="ledger-card">
              <h3>Approved-only publication</h3>
              <p className="muted small">Only submissions explicitly reviewed and approved enter Shared builds. Pending, unapproved and private submissions are never published. Shared builds are player submissions, not gameplay data.</p>
              <p className="faint small">Published builds: {formatNumber(sharedBuilds.length)} · ledger count {formatNumber(sharedBuildMeta.count)} · updated {formatDateTime(sharedBuildMeta.generatedAt)}.</p>
            </div>
            <div className="ledger-card">
              <h3>Atlas build guides</h3>
              <p className="muted small"><strong>{formatNumber(atlasGuides.length)}</strong> curated Atlas builds with <strong>{formatNumber(atlasStageCount)}</strong> full stage snapshots (Early → Endgame). Editorial build guides, not gameplay records and not Shared builds.</p>
              <p className="faint small">Source: <code>data/guides/*.json</code> → <code>public/data/atlasGuides.json</code>.</p>
            </div>
          </div>
        </details>
      </section>

      <section className="data-section" aria-labelledby="ledger-title">
        <SectionHead
          id="ledger-title"
          title="Snapshot ledger"
          icon={<FileCheck2 size={15} aria-hidden="true" />}
          meta={`${meta.snapshot} · build ${meta.steamBuildId || '—'}`}
        />
        <p className="data-section-sub">Generated {formatDateTime(meta.generatedAt)} from committed snapshots; no live lookups.</p>
        <div className="ledger-grid">
          <div className="ledger-card">
            <h3>Snapshot notes</h3>
            <ul>
              {Object.entries(meta.snapshotNotes).map(([k, v]) => <li key={k}><strong>{k}</strong> — {neutralizeWording(v)}</li>)}
            </ul>
          </div>
          <div className="ledger-card">
            <h3>Atlas build guides</h3>
            <p className="muted small"><strong>{formatNumber(atlasGuides.length)}</strong> curated Atlas builds with <strong>{formatNumber(atlasStageCount)}</strong> full stage snapshots (Early → Endgame), validated against the current snapshot. Editorial build guides, not gameplay records and not Shared builds.</p>
            <p className="faint small">Source: <code>data/guides/*.json</code> → <code>public/data/atlasGuides.json</code> · review policy <code>{data.atlasGuides?.meta.reviewPolicy ?? 'atlas-curated-build-guides'}</code>.</p>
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
          <p className="muted small">Counts in this ledger are generated from the committed JSON shards. Rebuild with <code>npm run data</code> after refreshing a snapshot; no claim is fetched live from the internet.</p>
        </details>
      </section>

      {coverageRows.length === 0 && <EmptyState icon={<Database size={18} aria-hidden="true" />} title="No data loaded" />}
    </div>
  );
}

type DataTab = 'overview' | 'explorer';

export function DataPage() {
  const { data } = useAppData();
  const { meta } = data;
  const [tab, setTab] = useState<DataTab>('overview');
  const indexedTotal = Object.values(meta.coverage ?? {}).reduce((sum, entry) => sum + (Number(entry.total) || 0), 0);

  return (
    <div className="data-page">
      <div className="page-wrap">
        <header className="page-head data-head">
          <div className="data-head-title">
            <span className="eyebrow">Data ledger · snapshot {meta.snapshot}</span>
            <h1>What Siralim Atlas knows, and how it knows it.</h1>
          </div>
          <details className="data-about">
            <summary className="data-about-btn" title="About this ledger"><Info size={13} aria-hidden="true" /> About</summary>
            <p>Every record is tied to a Game, Wiki, or Game + Wiki source, or carries an explicit Unknown card. This ledger shows the snapshot, acquisition coverage, game-file text matches, and open gaps. Unknown stays Unknown.</p>
          </details>
          <div className="data-head-actions">
            <Link to="/codex" className="btn btn-sm btn-secondary"><BookOpen size={14} aria-hidden="true" /> Open Codex</Link>
            <Link to="/" className="btn btn-sm btn-primary"><Layers size={14} aria-hidden="true" /> Back to builds</Link>
          </div>
        </header>

        <div className="data-toolbar">
          <SegmentedTabs
            tabs={[
              { id: 'overview', label: 'Overview', icon: <LayoutDashboard size={13} aria-hidden="true" /> },
              { id: 'explorer', label: 'Data explorer', icon: <Database size={13} aria-hidden="true" />, count: formatNumber(indexedTotal) },
            ]}
            value={tab}
            onChange={(id) => setTab(id === 'explorer' ? 'explorer' : 'overview')}
            ariaLabel="Data ledger views"
            idPrefix="data-view"
          />
          <span className="data-toolbar-meta">Snapshot {meta.snapshot} · build {meta.steamBuildId || '—'}</span>
        </div>

        <div
          key={tab}
          className="data-tab-panel obs-enter"
          id={`data-view-panel-${tab}`}
          role="tabpanel"
          aria-labelledby={`data-view-tab-${tab}`}
        >
          {tab === 'overview' ? <DataOverview data={data} /> : <DataExplorer data={data} />}
        </div>
      </div>
    </div>
  );
}
