import { Link } from 'react-router-dom';
import {
  AlertTriangle, BookOpen, CheckCircle2, Database, ExternalLink, FileCheck2, Info, Layers, ShieldCheck, Sparkles,
} from 'lucide-react';
import { useAppData } from '../../lib/data';
import { ConfidenceBadge, EmptyState } from '../../components/ui';
import { CONFIDENCE_HELP, CONFIDENCE_LABEL, formatDateTime, formatNumber } from '../../lib/format';
import type { Confidence } from '../../lib/types';
import './data.css';

const COVERAGE_LABELS: Record<string, string> = {
  creatures: 'Creatures', traits: 'Traits', materials: 'Trait materials', spells: 'Spells', specs: 'Specializations',
  perks: 'Perks', relics: 'Relics', cards: 'Card sets', artifactMods: 'Artifact materials', gemProps: 'Spell Gem properties',
  scenarios: 'Scenarios',
};

const CONFIDENCES = Object.keys(CONFIDENCE_LABEL) as Confidence[];

const SOURCE_KIND_LABELS: Record<string, string> = {
  verified: 'Verified',
  official: 'Official',
  wiki: 'Wiki',
};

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
  const sharedBuilds = data.sharedBuilds.builds;
  const sharedBuildMeta = data.sharedBuilds.meta;

  return (
    <div className="data-page">
      <div className="page-wrap">
        <header className="page-head">
          <div>
            <div className="eyebrow">Data ledger · snapshot {meta.snapshot}</div>
            <h1>What Siralim Atlas knows, and how it knows it.</h1>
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
            <div className="data-stat"><span className="eyebrow">Game build</span><strong>{meta.steamBuildId || '20548371'}</strong><span className="muted">Extracted from the installed game</span></div>
            <div className="data-stat"><span className="eyebrow">Creatures</span><strong>{formatNumber(meta.counts.creatures)}</strong><span className="muted">{meta.counts.creaturesNew2_0} new in 2.0 · {meta.counts.creaturesWithStats} with base stats</span></div>
            <div className="data-stat"><span className="eyebrow">Texts verified in game files</span><strong>{formatNumber(verifiedTexts)} / {formatNumber(totalTexts)}</strong><span className="muted">{Math.round((verifiedTexts / Math.max(1, totalTexts)) * 100)}% of extracted texts matched to installed 2.0 strings (build {meta.steamBuildId || '20548371'})</span></div>
            <div className="data-stat"><span className="eyebrow">Scenarios</span><strong>{formatNumber(meta.counts.scenarios ?? data.scenarios.scenarios.length)}</strong><span className="muted">encounter library entries in the snapshot</span></div>
            <div className="data-stat"><span className="eyebrow">Shared builds</span><strong>{formatNumber(sharedBuilds.length)}</strong><span className="muted">owner-approved submissions only</span></div>
          </div>
        </section>

        <section className="data-section data-verify" aria-label="Game-file text verification">
          <div className="data-section-head">
            <div>
              <h2>Matched against the installed 2.0 game files</h2>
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
              <div className={`conf-card conf-card-${CONFIDENCE_LABEL[c].toLowerCase()}`} key={c}>
                <ConfidenceBadge confidence={c} />
                <p>{CONFIDENCE_HELP[c]}</p>
              </div>
            ))}
          </div>
          <div className="data-callout">
            <Info size={16} />
            <p><strong>Never invented.</strong> When no source records where an item comes from, Siralim Atlas shows an Unknown source card and lists the item below. Simulator numbers are modeled estimates built from the documented formulas and assumptions on the Numbers tab; unmodeled effects stay listed as gaps instead of being guessed.</p>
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
              <p>Default 3 gems per creature, own class only, no duplicate spells. Gems cap at tier 15; property slots open at tiers 5, 10 and 15. The workbench warns when a pick breaks a default rule so overrides can be noted.</p>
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
              <p>Random rolls, not fixed items. Hard caps: up to {rules.netherStoneRules.maxTraits} traits and {rules.netherStoneRules.maxSpells} spells. The workbench records a target blueprint (rarity number, planned traits/spells, extra gem slots 0–8) and warns outside stated caps.</p>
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
            {rules.sourceRegistry.map((s) => {
              const kindLabel = SOURCE_KIND_LABELS[s.kind];
              return (
                <article className="registry-card" key={s.id}>
                  <div className="registry-head">
                    <span className={`registry-kind registry-${kindLabel ? s.kind : 'other'}`}>{kindLabel ?? 'Source'}</span>
                    <code>{s.id}</code>
                  </div>
                  <h3>{s.label}</h3>
                  {s.url ? <a href={s.url} target="_blank" rel="noreferrer noopener" className="registry-link">{s.url.replace(/^https?:\/\//, '').split('/')[0]} <ExternalLink size={12} /></a> : <span className="registry-link is-local">Bundled snapshot · committed with the project</span>}
                </article>
              );
            })}
          </div>
        </section>

        <section className="data-section">
          <div className="data-section-head">
            <div>
              <div className="eyebrow">Shared builds</div>
              <h2>{formatNumber(sharedBuilds.length)} approved shared {sharedBuilds.length === 1 ? 'build' : 'builds'}</h2>
              <p className="section-sub">
                Shared builds are player-submitted loadouts published only after owner review and validation against the current snapshot. Each published record keeps its public submitter credit, reviewer, review and approval dates, license and provenance.
              </p>
            </div>
          </div>
          {sharedBuilds.length === 0 && (
            <div className="data-callout">
              <Info size={16} />
              <p>No shared builds approved yet — owner reviews submissions before publication.</p>
            </div>
          )}
          <div className="ledger-grid" style={sharedBuilds.length === 0 ? { marginTop: 12 } : undefined}>
            <div className="ledger-card">
              <h3>Review policy</h3>
              <p className="muted small">Review policy: <code>{sharedBuildMeta.reviewPolicy}</code></p>
              <p className="muted small" style={{ marginTop: 8 }}>{sharedBuildMeta.note}</p>
            </div>
            <div className="ledger-card">
              <h3>Approved-only publication</h3>
              <p className="muted small">Only submissions explicitly reviewed and approved enter Shared builds. Pending, unapproved and private submissions are never published. Shared builds are player submissions, not gameplay data.</p>
              <p className="faint small" style={{ marginTop: 10 }}>Published builds: {formatNumber(sharedBuilds.length)} · ledger count {formatNumber(sharedBuildMeta.count)} · updated {formatDateTime(sharedBuildMeta.generatedAt)}.</p>
            </div>
          </div>
        </section>

        <section className="data-section">
          <div className="data-section-head">
            <div>
              <div className="eyebrow">Snapshot ledger</div>
              <h2>{meta.snapshot} · build {meta.steamBuildId || '20548371'}</h2>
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
              <p className="muted small">English gameplay strings extracted from the installed build&apos;s <code>localization/*.csv</code> files. Text confidence is assigned only when a record&apos;s name and description both match a captured string.</p>
              <div className="table-tags">
                {gameTables.map(([name, t]) => <span className="table-tag" key={name}>{name} <em>{formatNumber(t.entries)}</em></span>)}
              </div>
              <p className="faint small" style={{ marginTop: 10 }}>Captured {formatDateTime(meta.gameCapturedAt)}.</p>
            </div>
          </div>
          <div className="data-callout is-quiet">
            <Info size={16} />
            <p>Counts in this ledger are generated from the 15 data shards. If a number looks wrong, the pipeline is the source of truth: re-run <code>npm run data</code> (<code>python pipeline/wiki_refresh.py &amp;&amp; python pipeline/build_scenarios.py &amp;&amp; python pipeline/build_shared_library.py &amp;&amp; python pipeline/validate_data.py</code>) after refreshing a snapshot. No claim in Siralim Atlas is fetched live from the internet.</p>
          </div>
        </section>

        {coverage.length === 0 && <EmptyState icon={<Database size={18} />} title="No data loaded" />}
      </div>
    </div>
  );
}
