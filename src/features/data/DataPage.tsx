import { Link } from 'react-router-dom';
import {
  AlertTriangle, ArrowRight, BookOpen, CheckCircle2, Database, ExternalLink, FileCheck2, Info, Layers, ShieldCheck, Sparkles,
} from 'lucide-react';
import { useAppData } from '../../lib/data';
import { COMMUNITY_DIRECTORY_LABEL, COMMUNITY_DIRECTORY_URL, COMMUNITY_STAGE_FILTERS } from '../../lib/community';
import { ConfidenceBadge, EmptyState } from '../../components/ui';
import { CONFIDENCE_HELP, formatDateTime, formatNumber, pluralize } from '../../lib/format';
import type { Confidence } from '../../lib/types';
import './data.css';

const COVERAGE_LABELS: Record<string, string> = {
  creatures: 'Creatures', traits: 'Traits', materials: 'Trait materials', spells: 'Spells', specs: 'Specializations',
  perks: 'Perks', relics: 'Relics', cards: 'Card sets', artifactMods: 'Artifact materials', gemProps: 'Spell Gem properties',
};

const CONFIDENCES: Confidence[] = ['verified', 'official', 'community', 'unknown'];

export function DataPage() {
  const { data } = useAppData();
  const { meta, rules } = data;
  const coverage = Object.entries(meta.coverage);
  const totals = coverage.reduce((acc, [, c]) => ({ total: acc.total + c.total, sourced: acc.sourced + c.sourced, unknownOnly: acc.unknownOnly + c.unknownOnly }), { total: 0, sourced: 0, unknownOnly: 0 });
  const pct = totals.total ? Math.round((totals.sourced / totals.total) * 100) : 0;
  const gameTables = Object.entries(meta.gameTables);
  const tc = meta.textConfidence;
  const verifyRows: Array<[string, number, number]> = [
    ['Trait texts', tc.traitsVerified, tc.traitsTotal],
    ['Spell texts', tc.spellsVerified, tc.spellsTotal],
    ['Perk texts', tc.perksVerified, tc.perksTotal],
    ['Card set effects', tc.cardEffectsVerified, tc.cardEffectsTotal],
    ['Relic rank effects', tc.relicRanksVerified, tc.relicRanksTotal],
    ['Artifact materials', tc.artifactModsVerified, tc.artifactModsTotal],
    ['Spell Gem properties', tc.gemPropsVerified, tc.gemPropsTotal],
  ];
  const verifiedTexts = verifyRows.reduce((n, [, v]) => n + v, 0);
  const totalTexts = verifyRows.reduce((n, [, , t]) => n + t, 0);
  const communityBuilds = data.communityBuilds.builds;
  const stageCounts = [
    ...COMMUNITY_STAGE_FILTERS.map((s) => ({ label: s.label, count: communityBuilds.filter((b) => b.stage === s.id).length })),
    { label: 'Stage not stated', count: communityBuilds.filter((b) => b.stage === 'unknown').length },
  ];
  const confCounts = [
    { label: '2.0', count: communityBuilds.filter((b) => b.confidence === '2.0').length },
    { label: '2.0 beta era', count: communityBuilds.filter((b) => b.confidence === '2.0-era').length },
    { label: 'Pre-2.0', count: communityBuilds.filter((b) => b.confidence === 'legacy').length },
  ];

  return (
    <div className="data-page">
      <div className="page-wrap">
        <header className="page-head">
          <div>
            <div className="eyebrow">Data ledger · snapshot {meta.snapshot}</div>
            <h1>What this planner knows, and how it knows it.</h1>
            <p>Every claim in Siralim Atlas carries a confidence level. This page shows the exact 2.0 snapshot, how many records have a source, every known gap, and where each piece of evidence came from. Unknown fields stay unknown.</p>
          </div>
          <div className="data-head-actions">
            <Link to="/codex" className="btn btn-secondary"><BookOpen size={15} /> Open Codex</Link>
            <Link to="/" className="btn btn-primary"><Layers size={15} /> Back to builds</Link>
          </div>
        </header>

        <section className="data-stats">
          <div className="data-stat data-stat-main">
            <div className="eyebrow">Source coverage</div>
            <div className="data-big">{pct}<span>%</span></div>
            <div className="data-stat-note">{formatNumber(totals.sourced)} of {formatNumber(totals.total)} indexed records list at least one non-unknown source or method.</div>
            <div className="coverage-bar"><span style={{ width: `${pct}%` }} /></div>
            <div className="data-stat-foot">{formatNumber(totals.unknownOnly)} records have only an explicit “no verified source yet” card.</div>
          </div>
          <div className="data-stat-grid">
            <div className="data-stat"><span className="eyebrow">Ruleset</span><strong>2.0 only</strong><span className="muted">No 1.x toggle</span></div>
            <div className="data-stat"><span className="eyebrow">Game build</span><strong>{meta.steamBuildId || '20548371'}</strong><span className="muted">Extracted from your install</span></div>
            <div className="data-stat"><span className="eyebrow">Creatures</span><strong>{formatNumber(meta.counts.creatures)}</strong><span className="muted">{meta.counts.creaturesNew2_0} new in 2.0 · {meta.counts.creaturesWithStats} with base stats</span></div>
            <div className="data-stat"><span className="eyebrow">Texts verified in game files</span><strong>{formatNumber(verifiedTexts)} / {formatNumber(totalTexts)}</strong><span className="muted">{Math.round((verifiedTexts / Math.max(1, totalTexts)) * 100)}% of planner texts matched to local 2.0 strings (build {meta.steamBuildId || '20548371'})</span></div>
            <div className="data-stat"><span className="eyebrow">Community builds</span><strong>{formatNumber(communityBuilds.length)}</strong><span className="muted">decoded from public Siralim Planner share links</span></div>
          </div>
        </section>

        <section className="data-section data-verify" aria-label="Game-file text verification">
          <div className="data-section-head">
            <div>
              <h2>Matched against your installed 2.0 game files</h2>
              <p className="section-sub">Every name and effect below was resolved from the English strings of Steam build {meta.steamBuildId || '20548371'} (localization/*.csv, captured {meta.gameCapturedAt ? formatDateTime(meta.gameCapturedAt) : meta.snapshot}). Only text that actually matched a game string is counted.</p>
            </div>
            <span className="pill pill-green">{formatNumber(verifiedTexts)} / {formatNumber(totalTexts)} verified</span>
          </div>
          <div className="verify-grid">
            {verifyRows.map(([label, verified, total]) => {
              const p = total ? Math.round((verified / total) * 100) : 0;
              const ok = verified === total && total > 0;
              return (
                <div className={`verify-card${ok ? ' is-ok' : ''}`} key={label}>
                  <div className="verify-top"><span>{label}</span><CheckCircle2 size={13} aria-hidden="true" /></div>
                  <strong>{formatNumber(verified)} <span>/ {formatNumber(total)}</span></strong>
                  <div className="coverage-bar is-thin"><span style={{ width: `${p}%` }} /></div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="data-section">
          <div className="data-section-head">
            <div>
              <div className="eyebrow">Reading the badges</div>
              <h2>Four levels of confidence</h2>
            </div>
          </div>
          <div className="conf-grid">
            {CONFIDENCES.map((c) => (
              <div className={`conf-card conf-card-${c}`} key={c}>
                <ConfidenceBadge confidence={c} />
                <p>{CONFIDENCE_HELP[c]}</p>
              </div>
            ))}
          </div>
          <div className="data-callout">
            <Info size={16} />
            <p><strong>Never invented.</strong> When no source records where an item comes from, the planner shows an Unknown source card and lists the item below. Artifact percentages, Nether Stone odds and damage numbers are not modelled at all — this is a loadout and sourcing sheet, not a combat calculator.</p>
          </div>
        </section>

        <section className="data-section">
          <div className="data-section-head">
            <div>
              <div className="eyebrow">Coverage by record type</div>
              <h2>{formatNumber(totals.total)} indexed records</h2>
            </div>
          </div>
          <div className="coverage-table" role="table" aria-label="Source coverage by record type">
            <div className="coverage-row coverage-head" role="row">
              <span>Record type</span><span>Total</span><span>Sourced</span><span>Unknown only</span><span aria-hidden="true" />
            </div>
            {coverage.map(([key, c]) => {
              const p = c.total ? Math.round((c.sourced / c.total) * 100) : 0;
              return (
                <div className="coverage-row" role="row" key={key}>
                  <span className="coverage-name">{COVERAGE_LABELS[key] ?? key}</span>
                  <span className="mono">{formatNumber(c.total)}</span>
                  <span className="mono coverage-sourced">{formatNumber(c.sourced)}</span>
                  <span className={`mono ${c.unknownOnly ? 'coverage-unknown' : 'faint'}`}>{formatNumber(c.unknownOnly)}</span>
                  <span className="coverage-meter"><span className="coverage-bar is-thin"><span style={{ width: `${p}%` }} /></span><em>{p}%</em></span>
                </div>
              );
            })}
          </div>
        </section>

        <section className="data-section">
          <div className="data-section-head">
            <div>
              <div className="eyebrow">Open gaps</div>
              <h2>What is still unresolved</h2>
            </div>
            <span className="pill pill-gold">{meta.gaps.length} tracked gaps</span>
          </div>
          <div className="gap-list">
            {meta.gaps.map((g, i) => (
              <div className="gap-item" key={i}><span className="gap-num">{String(i + 1).padStart(2, '0')}</span><p>{g}</p></div>
            ))}
          </div>
        </section>

        <section className="data-section">
          <div className="data-section-head">
            <div>
              <div className="eyebrow">Rules that drive checks and costs</div>
              <h2>System rules &amp; their footnotes</h2>
            </div>
          </div>
          <div className="rules-grid">
            <article className="rule-card">
              <div className="rule-card-head"><ShieldCheck size={17} /><h3>Artifacts</h3></div>
              <p>Each creature can equip one Artifact. Documented slot schedule: Stat at tiers 3, 10 and 35; Trick at 5 and 25; Trait at 15; Spell at 50; Nether after the post-50 extra upgrade.</p>
              <p className="rule-note"><AlertTriangle size={13} /> {rules.artifactRules.statSlotDiscrepancy}</p>
              <p className="rule-note">Costs: {formatNumber(rules.artifactCosts.craft)} Brimstone to craft, {formatNumber(rules.artifactCosts.cumulativeTo50)} cumulative to tier 50, plus {formatNumber(rules.artifactCosts.extraUpgrade)} for the Nether upgrade. Class Strength properties cap at 80% in 2.0. {rules.artifactRules.unsocketing}</p>
            </article>
            <article className="rule-card">
              <div className="rule-card-head"><Sparkles size={17} /><h3>Spell Gems</h3></div>
              <p>Default 3 gems per creature, own class only, no duplicate spells. Gems cap at tier 15; property slots open at tiers 5, 10 and 15. The planner warns when a pick breaks a default rule so you can note the override.</p>
              <p className="rule-note">Artifact Spell Slot: {rules.artifactRules.artifactSpellSlot}</p>
            </article>
            <article className="rule-card">
              <div className="rule-card-head"><Database size={17} /><h3>Relics &amp; Piety</h3></div>
              <p>Unlock cost {formatNumber(rules.relicRules.unlockCostPiety)} Piety; rank upgrades follow (target rank) × 100 Piety. Every 10 ranks up to 100 unlocks the next listed effect. One Relic per creature, and the same Relic cannot be attuned twice in a party.</p>
              <p className="rule-note">{rules.relicRules.attunement}</p>
            </article>
            <article className="rule-card">
              <div className="rule-card-head"><CheckCircle2 size={17} /><h3>Anointments &amp; perks</h3></div>
              <p>Base Anointment cap is {rules.anointmentRules.baseCap}. Royal's Highborn adds {rules.anointmentRules.royal.highbornExtra} (or {rules.anointmentRules.royal.highbornAscensionExtra} if all other non-challenge specs are ascended); Master of All adds {rules.anointmentRules.royal.masterOfAllExtra}. Perk points are earned from Realm Quests and not tracked here.</p>
              <p className="rule-note">2.0.36 rule: every standard perk is Anointment-eligible except 12 explicit exclusions (Inertia, Controlled Anger, Life After Death, Masochistic Tendencies, Hemostasis, Sleight of Hand, Somnus, Superstition, Kill &apos;Em With Kindness, Derelict Blockade, Last of the Ancients, Renounce the Light) and Royal&apos;s Master of All. Ascension perks are never Anointments. {rules.anointmentRules.nonAnointmentNote}</p>
            </article>
            <article className="rule-card">
              <div className="rule-card-head"><Database size={17} /><h3>Nether Stones</h3></div>
              <p>Random rolls, not fixed items. Hard caps: up to {rules.netherStoneRules.maxTraits} traits and {rules.netherStoneRules.maxSpells} spells. The planner records a target blueprint (rarity number, planned traits/spells, extra gem slots 0–8) and warns outside stated caps.</p>
              <p className="rule-note">All Nether Stone notes, including Zantai's merchant and 2.0 Nether Synthesis, are shown on the blueprint panel.</p>
            </article>
            <article className="rule-card">
              <div className="rule-card-head"><FileCheck2 size={17} /><h3>Traits &amp; fusions</h3></div>
              <p>Traits can be innate, inherited through fusion, socketed via an Artifact Trait Slot using the trait's material, or rolled randomly on a Nether Stone. Trait text saying it does not stack drives duplicate warnings.</p>
              <p className="rule-note">{rules.traitRules.materialUse}</p>
            </article>
          </div>
        </section>

        <section className="data-section">
          <div className="data-section-head">
            <div>
              <div className="eyebrow">Source registry</div>
              <h2>Where the data comes from</h2>
            </div>
          </div>
          <div className="source-registry">
            {rules.sourceRegistry.map((s) => (
              <article className="registry-card" key={s.id}>
                <div className="registry-head">
                  <span className={`registry-kind registry-${s.kind}`}>{s.kind}</span>
                  <code>{s.id}</code>
                </div>
                <h3>{s.label}</h3>
                {s.url ? <a href={s.url} target="_blank" rel="noreferrer noopener" className="registry-link">{s.url.replace(/^https?:\/\//, '').split('/')[0]} <ExternalLink size={12} /></a> : <span className="registry-link is-local">Local filesystem · extracted snapshot committed with the project</span>}
              </article>
            ))}
          </div>
        </section>

        <section className="data-section">
          <div className="data-section-head">
            <div>
              <div className="eyebrow">Community build library</div>
              <h2>{formatNumber(communityBuilds.length)} real player builds, decoded — not generated</h2>
              <p className="section-sub">
                Gameplay data on this site comes only from the installed 2.0 game files and the Siralim Wiki. The build library is separate: every entry is a player-published Siralim Planner share link, decoded into creatures, fusions, traits, Nether Stone targets, Anointments and Relics exactly as encoded in the link. Nothing was generated or filled in.
              </p>
            </div>
          </div>
          <div className="ledger-grid">
            <div className="ledger-card">
              <h3>By source era (author-flagged confidence)</h3>
              <div className="table-tags">
                {confCounts.map((c) => <span className="table-tag" key={c.label}>{c.label} <em>{formatNumber(c.count)}</em></span>)}
              </div>
              <p className="muted small" style={{ marginTop: 10 }}>An era is inferred from the source post date, tests and whether Anointments (a 2.0 feature) are encoded. It is a flag for you to judge, not a guarantee that a pre-2.0 build still works in 2.0.</p>
            </div>
            <div className="ledger-card">
              <h3>By stage stated in the source post</h3>
              <div className="table-tags">
                {stageCounts.map((s) => <span className="table-tag" key={s.label}>{s.label} <em>{formatNumber(s.count)}</em></span>)}
              </div>
              <p className="muted small" style={{ marginTop: 10 }}>
                Stage and Realm Depth come from what the author wrote; most posts do not state one. Sources include the{' '}
                <a href={COMMUNITY_DIRECTORY_URL} target="_blank" rel="noreferrer noopener">{COMMUNITY_DIRECTORY_LABEL}</a>{' '}
                and public Reddit, Steam Community, Something Awful, YouTube and wiki posts.
              </p>
            </div>
          </div>
          <div className="data-callout is-quiet">
            <Info size={16} />
            <p><strong>What planner links do not encode:</strong> Artifact type, tier and materials, Spell Gems, cards, scrolls, personalities, Realm Instability and specialization perk ranks. Those fields stay empty on every community build and are listed as soft warnings or notes — read the author&apos;s original guide (linked on each build) for the full plan.</p>
          </div>
        </section>

        <section className="data-section">
          <div className="data-section-head">
            <div>
              <div className="eyebrow">Snapshot ledger</div>
              <h2>2026-12-19 · build {meta.steamBuildId || '20548371'}</h2>
              <p className="section-sub">Generated {formatDateTime(meta.generatedAt)} from committed snapshots. Rebuilding the dataset reads only these snapshots — no live lookups at runtime.</p>
            </div>
          </div>
          <div className="ledger-grid">
            <div className="ledger-card">
              <h3>Snapshot notes</h3>
              <ul>
                {Object.entries(meta.snapshotNotes).map(([k, v]) => <li key={k}><strong>{k}</strong> — {v}</li>)}
              </ul>
            </div>
            <div className="ledger-card">
              <h3>In-game string tables captured</h3>
              <p className="muted small">English gameplay strings extracted from the installed build's <code>localization/*.csv</code> files. Text confidence is assigned only when a record's name and description both match a captured string.</p>
              <div className="table-tags">
                {gameTables.map(([name, t]) => <span className="table-tag" key={name}>{name} <em>{formatNumber(t.entries)}</em></span>)}
              </div>
              <p className="faint small" style={{ marginTop: 10 }}>Captured {formatDateTime(meta.gameCapturedAt)}.</p>
            </div>
          </div>
          <div className="data-callout is-quiet">
            <Info size={16} />
            <p>Counts in this ledger are generated from the data shards. If a number looks wrong, the pipeline is the source of truth: re-run <code>python pipeline/fetch_wiki.py &amp;&amp; python pipeline/wiki_refresh.py &amp;&amp; python pipeline/build_community_library.py</code> after refreshing a snapshot. No claim in the planner is fetched live from the internet.</p>
          </div>
        </section>

        {coverage.length === 0 && <EmptyState icon={<Database size={18} />} title="No data loaded" />}
      </div>
    </div>
  );
}
