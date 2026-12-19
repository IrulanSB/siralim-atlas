import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowLeft, Check, CheckCircle2, Copy, Download, FileText, Info, ListChecks, Printer, Share2, XCircle,
} from 'lucide-react';
import type { AppData, Build, DataIndexes, PartySlot, Trait, ValidationIssue } from '../../lib/types';
import { useAppData } from '../../lib/data';
import { useBuild } from '../../lib/store';
import {
  activePerkPoints,
  anointmentCap,
  artifactCost,
  fusedTraitId,
  gemSlotCount,
  isRoyalPerkActive,
  primaryTraitId,
  relicCostTotal,
  specPerks,
  summarizeIssues,
  validateBuild,
} from '../../lib/build';
import { buildShareUrl, encodeBuild } from '../../lib/codec';
import { COMMUNITY_DIRECTORY_LABEL, COMMUNITY_DIRECTORY_URL, communityOriginOf, confidenceShort } from '../../lib/community';
import { formatDate, formatDateTime, formatNumber } from '../../lib/format';
import { ClassBadge, CreatureSprite, EmptyState, Modal } from '../../components/ui';
import { SourceList } from '../../components/SourceCard';
import {
  buildToMarkdown,
  collectSourceItems,
  downloadBuildJson,
  GUILD_WIKI_URL,
  roman,
  slotIsEmpty,
  type BuildSourceGroups,
  type SourceItem,
} from './export';
import './plan.css';

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the legacy path below
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-1000px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

function selectField(el: HTMLTextAreaElement | null, value: string): void {
  if (!el) return;
  el.focus();
  el.select();
  el.setSelectionRange(0, value.length);
}

// ---------------------------------------------------------------------------
// Party slot card
// ---------------------------------------------------------------------------

function TraitRow({
  label, name, text, warn, muted = false,
}: { label: string; name: string; text?: string | null; warn?: string; muted?: boolean }) {
  return (
    <div className={`plan-trait${muted ? ' is-muted' : ''}`}>
      <div className="plan-trait-head">
        <span className="plan-trait-tag">{label}</span>
        <strong className="plan-trait-name">{name}</strong>
        {warn && <span className="mini-tag mini-red">{warn}</span>}
      </div>
      {text && <p className="plan-trait-text">{text}</p>}
    </div>
  );
}

function PartySlotCard({ slot, slotIndex, data, index }: { slot: PartySlot; slotIndex: number; data: AppData; index: DataIndexes }) {
  const creature = slot.creatureId ? index.creatureById.get(slot.creatureId) ?? null : null;
  const partner = slot.fusionId ? index.creatureById.get(slot.fusionId) ?? null : null;
  // The offspring takes the secondary (fusion) parent's class.
  const effectiveClass = partner?.klass || creature?.klass || '';
  const innateId = primaryTraitId(slot, index);
  const innate = innateId ? index.traitById.get(innateId) ?? null : null;
  const fusedId = fusedTraitId(slot, index);
  const fused = fusedId ? index.traitById.get(fusedId) ?? null : null;
  const artTrait: Trait | null = slot.artifactTraitId ? index.traitById.get(slot.artifactTraitId) ?? null : null;

  const art = slot.artifact;
  const artType = art.typeId ? index.artifactTypeById.get(art.typeId) ?? null : null;
  const artSpell = art.spellSlotId ? index.spellById.get(art.spellSlotId) ?? null : null;
  const hasArtifact = !!art.typeId || art.tier !== 1 || art.extraUpgrade || art.spellSlotId != null
    || art.statSlots.some(Boolean) || art.trickSlots.some(Boolean) || slot.artifactTraitId != null;
  const cost = artifactCost(art.tier, art.extraUpgrade, data);
  const statTiers = [3, 10, 35];
  const trickTiers = [5, 25];

  const nether = slot.nether;
  const netherTraitIds = nether.traitIds.filter((x): x is string => !!x);
  const netherSpellIds = nether.spellIds.filter((x): x is string => !!x);
  const hasNether = nether.enabled || netherTraitIds.length > 0 || netherSpellIds.length > 0 || nether.extraGemSlots > 0 || !!nether.note.trim();

  const hasGemContent = slot.gems.some((g) => g.spellId != null || g.tier !== 1 || g.propertyIds.some(Boolean));
  const gemSlots = gemSlotCount(slot, data, index);

  const statPairs: [string, number][] = creature?.baseStats
    ? [
      ['Health', creature.baseStats.health],
      ['Attack', creature.baseStats.attack],
      ['Intelligence', creature.baseStats.intelligence],
      ['Defense', creature.baseStats.defense],
      ['Speed', creature.baseStats.speed],
      ['Total', creature.baseStats.total],
    ]
    : [];

  return (
    <article className="plan-slot">
      <div className="plan-slot-head">
        <div className="plan-slot-no">Slot {slotIndex + 1}</div>
        {creature && <CreatureSprite name={creature.name} sprite={creature.sprite} klass={creature.klass} size="md" />}
        <div className="plan-slot-id">
          <h3>{creature ? creature.name : slot.creatureId ? 'Unknown creature' : 'No creature chosen'}</h3>
          {creature ? (
            <div className="plan-slot-tags">
              <ClassBadge klass={effectiveClass || undefined} />
              {partner && partner.klass && partner.klass !== creature.klass && (
                <span className="mini-tag mini-gold">class from fusion: {partner.name}</span>
              )}
              <span>{creature.race} race</span>
              <span aria-hidden="true">·</span>
              <span>{creature.family} family</span>
              {creature.isNew2_0 && <span className="mini-tag mini-gold">New in 2.0</span>}
            </div>
          ) : slot.creatureId ? (
            <p className="plan-error-line">
              <AlertTriangle size={14} aria-hidden="true" /> Creature id “{slot.creatureId}” is not in this data snapshot.
            </p>
          ) : (
            <p className="plan-muted-line">No creature assigned to this slot yet.</p>
          )}
        </div>
      </div>

      {creature && (
        creature.hasStats && statPairs.length > 0 ? (
          <dl className="plan-stats" aria-label={`${creature.name} base stats`}>
            {statPairs.map(([label, value]) => (
              <div key={label} className={label === 'Total' ? 'is-total' : undefined}>
                <dt>{label}</dt>
                <dd>{formatNumber(value)}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="plan-muted-line">Base stats are not documented for this creature in the 2.0 snapshot.</p>
        )
      )}

      {/* Fusion */}
      <div className="plan-fusion">
        <span className="plan-label">Fusion partner</span>
        {slot.fusionId ? (
          partner ? (
            <div className="plan-fusion-body">
              <div className="plan-fusion-main">
                <strong>{partner.name}</strong>{' '}
                <span className="plan-muted-inline">{partner.klass} · {partner.race} race · {partner.family} family</span>
              </div>
              <div className="plan-fusion-trait">
                <span className="plan-trait-tag">Fused trait</span>
                {fused ? (
                  <span><strong>{fused.name}</strong> — {fused.text}</span>
                ) : partner.traitName ? (
                  <span><strong>{partner.traitName}</strong></span>
                ) : (
                  <em>Unknown trait</em>
                )}
              </div>
            </div>
          ) : (
            <p className="plan-error-line">
              <AlertTriangle size={14} aria-hidden="true" /> Fusion partner id “{slot.fusionId}” is not in this data snapshot.
            </p>
          )
        ) : (
          <span className="plan-muted-inline">None planned — unfused.</span>
        )}
      </div>

      {/* Traits */}
      {(innateId || slot.artifactTraitId || netherTraitIds.length > 0) && (
        <div className="plan-traits">
          {innateId && (
            <TraitRow
              label="Innate trait"
              name={innate ? innate.name : 'Unknown trait'}
              text={innate ? innate.text : 'This trait is not in the current data snapshot.'}
              warn={!innate ? 'Missing from snapshot' : undefined}
            />
          )}
          {slot.artifactTraitId && (
            <TraitRow
              label="Artifact trait"
              name={artTrait ? artTrait.name : 'Unknown trait'}
              text={artTrait ? artTrait.text : 'This trait is not in the current data snapshot.'}
              warn={artTrait && art.tier < 15 ? 'Needs Artifact tier 15' : !artTrait ? 'Missing from snapshot' : undefined}
            />
          )}
          {netherTraitIds.map((tid, ti) => {
            const t = index.traitById.get(tid);
            return (
              <TraitRow
                key={`${tid}-${ti}`}
                label="Nether Stone trait"
                name={t ? t.name : 'Unknown trait'}
                text={t ? t.text : 'This trait is not in the current data snapshot.'}
                warn={!nether.enabled ? 'Nether Slot not enabled' : !t ? 'Missing from snapshot' : undefined}
              />
            );
          })}
        </div>
      )}

      {/* Artifact */}
      <div className="plan-panel">
        <div className="plan-panel-head">
          <h4>Artifact</h4>
          {hasArtifact && (
            <span className="plan-panel-meta">
              {artType ? artType.name : art.typeId ? 'Unknown type' : 'No type chosen'} · Tier {art.tier}{art.extraUpgrade ? ' + extra upgrade' : ''} · {formatNumber(cost.total)} Brimstone
            </span>
          )}
        </div>
        {!hasArtifact ? (
          <p className="plan-none">No Artifact planned.</p>
        ) : (
          <>
            {artType ? (
              <p className="plan-prose">
                <strong>{artType.name}</strong> — base stat <strong>{artType.stat}</strong> · Spell Slot trigger: <strong>{artType.trigger}</strong> ({artType.proc}% chance){art.extraUpgrade ? ' · extra post-50 upgrade owned' : ''}.{' '}
                <span className="plan-muted-inline">{artType.note}</span>
              </p>
            ) : art.typeId ? (
              <p className="plan-error-line"><AlertTriangle size={14} aria-hidden="true" /> Unknown Artifact type entry ({art.typeId}).</p>
            ) : (
              <p className="plan-warn-line"><AlertTriangle size={14} aria-hidden="true" /> No Artifact type chosen, so the base stat and Spell Slot trigger are undefined.</p>
            )}
            <p className="plan-cost-line">
              Cost: <strong>{formatNumber(cost.total)} Brimstone</strong>{' '}
              <span className="plan-muted-inline">
                ({formatNumber(cost.tierCost)} craft + tier upgrades{cost.extraUpgrade ? ` + ${formatNumber(cost.extraUpgrade)} extra upgrade` : ''})
              </span>
            </p>
            {art.extraUpgrade && art.tier < 50 && (
              <p className="plan-error-line">
                <AlertTriangle size={14} aria-hidden="true" /> The extra upgrade requires Artifact tier 50 (currently tier {art.tier}).
              </p>
            )}
            <div className="plan-mat-list">
              {art.statSlots.map((modId, si) => {
                const mod = modId ? index.artModById.get(modId) ?? null : null;
                const locked = art.tier < statTiers[si];
                return (
                  <div key={`stat-${si}`} className={`plan-mat${modId ? '' : ' is-empty'}${modId && locked ? ' is-locked' : ''}`}>
                    <span className="plan-mat-slot">Stat Slot {roman(si + 1)} <em>tier {statTiers[si]}</em></span>
                    {modId ? (
                      mod ? (
                        <div className="plan-mat-body">
                          <div className="plan-mat-main">
                            <strong>{mod.name}</strong>{' '}
                            <span className="plan-muted-inline">material: {mod.materialName}</span>
                          </div>
                          {mod.text && <p className="plan-mat-text">{mod.text}</p>}
                          {locked && <span className="mini-tag mini-red">Locked below tier {statTiers[si]}</span>}
                        </div>
                      ) : (
                        <span className="plan-error-line">Unknown material entry</span>
                      )
                    ) : (
                      <span className="plan-muted-inline">Empty</span>
                    )}
                  </div>
                );
              })}
              {art.trickSlots.map((modId, si) => {
                const mod = modId ? index.artModById.get(modId) ?? null : null;
                const locked = art.tier < trickTiers[si];
                return (
                  <div key={`trick-${si}`} className={`plan-mat${modId ? '' : ' is-empty'}${modId && locked ? ' is-locked' : ''}`}>
                    <span className="plan-mat-slot">Trick Slot {roman(si + 1)} <em>tier {trickTiers[si]}</em></span>
                    {modId ? (
                      mod ? (
                        <div className="plan-mat-body">
                          <div className="plan-mat-main">
                            <strong>{mod.name}</strong>{' '}
                            <span className="plan-muted-inline">material: {mod.materialName}</span>
                          </div>
                          {mod.text && <p className="plan-mat-text">{mod.text}</p>}
                          {locked && <span className="mini-tag mini-red">Locked below tier {trickTiers[si]}</span>}
                        </div>
                      ) : (
                        <span className="plan-error-line">Unknown material entry</span>
                      )
                    ) : (
                      <span className="plan-muted-inline">Empty</span>
                    )}
                  </div>
                );
              })}
              <div className={`plan-mat${slot.artifactTraitId ? '' : ' is-empty'}${slot.artifactTraitId && art.tier < 15 ? ' is-locked' : ''}`}>
                <span className="plan-mat-slot">Trait Slot <em>tier 15</em></span>
                {slot.artifactTraitId ? (
                  artTrait ? (
                    <div className="plan-mat-body">
                      <div className="plan-mat-main">
                        <strong>{artTrait.name}</strong>{' '}
                        <span className="plan-muted-inline">trait material: {artTrait.materialName}</span>
                      </div>
                      {art.tier < 15 && <span className="mini-tag mini-red">Locked below tier 15</span>}
                    </div>
                  ) : (
                    <span className="plan-error-line">Unknown trait entry</span>
                  )
                ) : (
                  <span className="plan-muted-inline">Empty</span>
                )}
              </div>
              <div className={`plan-mat${art.spellSlotId ? '' : ' is-empty'}${art.spellSlotId && art.tier < 50 ? ' is-locked' : ''}`}>
                <span className="plan-mat-slot">Spell Slot <em>tier 50</em></span>
                {art.spellSlotId ? (
                  artSpell ? (
                    <div className="plan-mat-body">
                      <div className="plan-mat-main">
                        <strong>{artSpell.name}</strong>{' '}
                        <ClassBadge klass={artSpell.klass} muted />{' '}
                        <span className="plan-muted-inline">{artSpell.charges != null ? `${artSpell.charges} charges` : 'charges —'}</span>
                      </div>
                      <p className="plan-mat-text">{artSpell.text}</p>
                      {art.tier < 50 && <span className="mini-tag mini-red">Locked below tier 50</span>}
                    </div>
                  ) : (
                    <span className="plan-error-line">Unknown spell entry</span>
                  )
                ) : (
                  <span className="plan-muted-inline">Empty</span>
                )}
              </div>
            </div>
          </>
        )}
      </div>

      {/* Nether Stone blueprint */}
      {hasNether && (
        <div className="plan-panel">
          <div className="plan-panel-head">
            <h4>Nether Stone blueprint</h4>
            <span className={`plan-panel-meta${nether.enabled ? '' : ' is-warn'}`}>
              {nether.enabled ? 'Nether Slot enabled' : 'Nether Slot not enabled'}
            </span>
          </div>
          <dl className="plan-kv-list">
            <div><dt>Rarity budget</dt><dd>{formatNumber(nether.rarity)}</dd></div>
            <div>
              <dt>Traits</dt>
              <dd>{netherTraitIds.length ? netherTraitIds.map((id) => index.traitById.get(id)?.name ?? 'Unknown trait').join(', ') : 'None'}</dd>
            </div>
            <div>
              <dt>Spells</dt>
              <dd>{netherSpellIds.length ? netherSpellIds.map((id) => index.spellById.get(id)?.name ?? 'Unknown spell').join(', ') : 'None'}</dd>
            </div>
            <div><dt>Extra Spell Gem slots</dt><dd>{nether.extraGemSlots}</dd></div>
            {nether.note.trim() && <div><dt>Note</dt><dd>{nether.note}</dd></div>}
          </dl>
          <p className="plan-rule-note">
            Nether Stones are random rolls — this records a target blueprint only. Up to {data.rules.netherStoneRules.maxTraits} traits and {data.rules.netherStoneRules.maxSpells} spells; the Nether Slot needs Artifact tier 50 plus the extra upgrade.
          </p>
        </div>
      )}

      {/* Spell Gems */}
      <div className="plan-panel">
        <div className="plan-panel-head">
          <h4>Spell Gems</h4>
          <span className="plan-panel-meta">{gemSlots} slot{gemSlots === 1 ? '' : 's'} available · {slot.gems.length} listed</span>
        </div>
        {!hasGemContent ? (
          <p className="plan-none">No Spell Gems planned.</p>
        ) : (
          <div className="plan-table-wrap">
            <table className="plan-table plan-gem-table">
              <thead>
                <tr>
                  <th scope="col">#</th>
                  <th scope="col">Spell</th>
                  <th scope="col">Class</th>
                  <th scope="col">Charges</th>
                  <th scope="col">Tier</th>
                  <th scope="col">Properties</th>
                </tr>
              </thead>
              <tbody>
                {slot.gems.map((gem, gi) => {
                  const spell = gem.spellId ? index.spellById.get(gem.spellId) ?? null : null;
                  const props = gem.propertyIds
                    .filter((x): x is string => !!x)
                    .map((pid) => index.gemPropById.get(pid) ?? null);
                  return (
                    <tr key={gi}>
                      <td className="plan-num">{gi + 1}</td>
                      <td>
                        {gem.spellId ? (
                          spell ? (
                            <>
                              <strong>{spell.name}</strong>
                              {spell.isNew2_0 && <> <span className="mini-tag mini-gold">New in 2.0</span></>}
                            </>
                          ) : (
                            <em>Unknown spell</em>
                          )
                        ) : (
                          <span className="plan-muted-inline">Empty</span>
                        )}
                      </td>
                      <td>{spell ? <ClassBadge klass={spell.klass} muted /> : '—'}</td>
                      <td className="plan-num">{spell ? (spell.charges != null ? formatNumber(spell.charges) : '—') : '—'}</td>
                      <td className="plan-num">{gem.tier}</td>
                      <td>
                        {props.length ? props.map((prop, pi) => (
                          <div key={pi} title={prop?.text}>
                            {prop ? prop.name : <em>Unknown property</em>}
                          </div>
                        )) : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {slot.notes.trim() && (
        <p className="plan-slot-notes"><strong>Slot notes:</strong> {slot.notes}</p>
      )}
    </article>
  );
}

// ---------------------------------------------------------------------------
// Team & rules document section
// ---------------------------------------------------------------------------

function TeamRulesSection({ build, data, index, part = 'all' }: { build: Build; data: AppData; index: DataIndexes; part?: 'all' | 'first' | 'second' }) {
  const spec = build.specializationId ? index.specById.get(build.specializationId) ?? null : null;
  const perks = specPerks(build, data);
  const { spent, ranks } = activePerkPoints(build, data);
  const selectedPerks = perks.filter((p) => (ranks[p.id] ?? 0) > 0);

  const ar = data.rules.anointmentRules;
  const cap = anointmentCap(build, data);
  const highborn = isRoyalPerkActive(build, data, 'Highborn');
  const master = isRoyalPerkActive(build, data, 'Master of All');
  const capParts = [`base ${ar.baseCap}`];
  if (highborn) capParts.push(`Highborn +${build.ascensionAllSpecs ? ar.royal.highbornAscensionExtra : ar.royal.highbornExtra}`);
  if (master) capParts.push(`Master of All +${ar.royal.masterOfAllExtra}`);
  const overCap = build.anointments.length > cap;

  const seen = new Set<string>();
  const anointRows = build.anointments.map((pid, i) => {
    const perk = index.perkById.get(pid) ?? null;
    let issue: string | null = null;
    if (!perk) issue = 'Unknown perk — not in snapshot';
    else if (!perk.anointmentEligible) issue = perk.anointmentExcludedBy2_0 ? 'Ineligible — excluded in 2.0' : 'Ineligible as an Anointment';
    else if (seen.has(pid)) issue = 'Duplicate selection';
    if (perk) seen.add(pid);
    return { pid, i, perk, issue };
  });

  const relicRules = data.rules.relicRules;
  const relicTotal = build.relics.reduce((acc, rp) => acc + (rp.relicId ? relicCostTotal(rp.rank, data).total : 0), 0);
  const cardEntries = Object.entries(build.cardTargets).filter(([, tier]) => tier > 0);
  const guildEntries = Object.entries(build.guildTargets).filter(([, rank]) => rank > 0);

  return (
    <section className="plan-section" aria-labelledby="plan-team-title">
      <div className="plan-section-head">
        <div>
          <div className="plan-kicker">Section 2{part === 'second' ? ' (continued)' : ''}</div>
          <h2 id="plan-team-title">{part === 'second' ? 'Team & rules — Relics, cards & Guilds' : part === 'first' ? 'Team & rules — perks & Anointments' : 'Team & rules'}</h2>
          <p className="plan-section-sub">
            {part === 'second' ? 'Relics, card targets and Guild goals — checked against 2.0 rules.' : part === 'first' ? 'Specialization, perks and Anointments — checked against 2.0 rules.' : 'Specialization, perks, Anointments, Relics, card targets and Guild goals — checked against 2.0 rules.'}
          </p>
        </div>
      </div>

      {part !== 'second' && (<>
      {/* Specialization */}
      <div className="plan-panel">
        <div className="plan-panel-head">
          <h3>Specialization</h3>
          {spec && <span className="plan-inline-badge">{spec.abbreviation} · {spec.name}</span>}
        </div>
        {spec ? (
          <>
            <div className="plan-tag-row">
              {spec.isChallenge && <span className="mini-tag mini-red">Challenge</span>}
              {spec.isNew2_0 && <span className="mini-tag mini-gold">New in 2.0</span>}
              {spec.starterAllowed && <span className="mini-tag mini-green">Starter-eligible</span>}
              {!spec.isChallenge && !spec.isNew2_0 && !spec.starterAllowed && <span className="mini-tag">Advanced</span>}
              <span className="plan-muted-inline">{perks.length} perks in tree</span>
            </div>
            <p className="plan-prose">{spec.description}</p>
            {spec.unlockText && <p className="plan-rule-note"><strong>Unlock:</strong> {spec.unlockText}</p>}
          </>
        ) : build.specializationId ? (
          <p className="plan-error-line"><AlertTriangle size={14} aria-hidden="true" /> The chosen specialization is not in this data snapshot.</p>
        ) : (
          <p className="plan-none">No specialization chosen yet.</p>
        )}
      </div>

      {/* Perks */}
      <div className="plan-panel">
        <div className="plan-panel-head">
          <h3>Perks{spec ? ` — ${spec.name}` : ''}</h3>
          <span className="plan-count-pill">{formatNumber(spent)} points spent</span>
        </div>
        <p className="plan-rule-note">{data.rules.teamRules.perkPointRule}</p>
        {selectedPerks.length === 0 ? (
          <p className="plan-none">
            {spec ? `No ${spec.name} perks selected.` : 'Choose a specialization to activate its perk tree.'}
          </p>
        ) : (
          <div className="plan-table-wrap">
            <table className="plan-table plan-perk-table">
              <thead>
                <tr>
                  <th scope="col">Perk</th>
                  <th scope="col">Ranks</th>
                  <th scope="col">Cost</th>
                  <th scope="col">Effect</th>
                </tr>
              </thead>
              <tbody>
                {selectedPerks.map((p) => {
                  const r = ranks[p.id] ?? 0;
                  return (
                    <tr key={p.id}>
                      <td>
                        <strong>{p.name}</strong>
                        <div className="plan-trait-tags">
                          {p.ascension && <span className="mini-tag mini-violet">Ascension</span>}
                          {p.anointmentEligible
                            ? <span className="mini-tag mini-green">Anointment eligible</span>
                            : <span className="mini-tag">Not anointment</span>}
                        </div>
                      </td>
                      <td className="plan-num">{r} / {p.ranks}</td>
                      <td className="plan-num">{formatNumber(p.costPerRank)} × {r} = <strong>{formatNumber(r * p.costPerRank)}</strong></td>
                      <td>{p.text}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Anointments */}
      <div className="plan-panel">
        <div className="plan-panel-head">
          <h3>Anointments</h3>
          <span className={`plan-count-pill${overCap ? ' is-bad' : ''}`}>{build.anointments.length} / {cap} cap</span>
        </div>
        <p className="plan-rule-note">
          Effective cap: {capParts.join(' + ')} = <strong>{cap}</strong>.
          {spec?.name === 'Royal' && build.ascensionAllSpecs ? ' Highborn ascension mode is on: all other non-challenge specializations are treated as ascended.' : ''}
        </p>
        {overCap && (
          <p className="plan-error-line" role="alert">
            <AlertTriangle size={14} aria-hidden="true" /> {build.anointments.length} Anointments are equipped, but the cap for this setup is {cap}.
          </p>
        )}
        {anointRows.length === 0 ? (
          <p className="plan-none">No Anointments equipped.</p>
        ) : (
          <ul className="plan-anoint-list">
            {anointRows.map(({ pid, i, perk, issue }) => (
              <li key={`${pid}-${i}`} className={`plan-anoint${issue ? ' is-bad' : ''}`}>
                <div className="plan-anoint-head">
                  <strong>{perk ? perk.name : 'Unknown perk'}</strong>
                  {perk && <span className="plan-home-spec">{perk.specName}</span>}
                  {issue && <span className="mini-tag mini-red">{issue}</span>}
                </div>
                {perk && <p className="plan-anoint-text">{perk.text}</p>}
              </li>
            ))}
          </ul>
        )}
        <p className="plan-rule-note">
          <strong>Where they come from:</strong> {ar.sources} {ar.sourceKind}
        </p>
      </div>

      </>)}
      {part !== 'first' && (<>
      {/* Relics */}
      <div className="plan-panel">
        <div className="plan-panel-head">
          <h3>Relics</h3>
          <span className="plan-count-pill">{build.relics.length} planned · {formatNumber(relicTotal)} Piety</span>
        </div>
        <p className="plan-rule-note">
          Unlock {formatNumber(relicRules.unlockCostPiety)} Piety; upgrades: {relicRules.upgradeCostFormula}. {relicRules.attunement}
        </p>
        {build.relics.length === 0 ? (
          <p className="plan-none">No Relics planned.</p>
        ) : (
          <div className="plan-relic-list">
            {build.relics.map((rp) => {
              const relic = rp.relicId ? index.relicById.get(rp.relicId) ?? null : null;
              if (!relic) {
                return (
                  <div key={rp.id} className="plan-relic">
                    <p className="plan-error-line">
                      <AlertTriangle size={14} aria-hidden="true" /> {rp.relicId ? 'Unknown Relic entry' : 'Relic not chosen'} (rank {rp.rank}).
                    </p>
                  </div>
                );
              }
              const relicCost = relicCostTotal(rp.rank, data);
              let bearerLabel: string;
              if (rp.bearer == null) bearerLabel = 'Unattuned';
              else if (rp.bearer < 0 || rp.bearer > 5) bearerLabel = `Invalid bearer (${rp.bearer})`;
              else {
                const bearerSlot = build.party[rp.bearer];
                const bearerCreature = bearerSlot?.creatureId ? index.creatureById.get(bearerSlot.creatureId) ?? null : null;
                bearerLabel = `Slot ${rp.bearer + 1} — ${bearerCreature ? bearerCreature.name : 'Empty'}`;
              }
              const rankRows = [...relic.ranks].sort((a, b) => a.rank - b.rank);
              const unlocked = rankRows.filter((rr) => rr.rank <= rp.rank);
              const newestRank = unlocked.length ? unlocked[unlocked.length - 1].rank : null;
              return (
                <div key={rp.id} className="plan-relic">
                  <div className="plan-relic-head">
                    <strong className="plan-relic-name">{relic.name}</strong>
                    <span className="plan-relic-title">{relic.title}</span>
                    <span className="mini-tag mini-gold">Rank {rp.rank}</span>
                  </div>
                  <div className="plan-relic-meta">
                    <span><em>God</em> {relic.god}</span>
                    <span><em>Stat bonus</em> {relic.statBonus} (+{relicRules.statBonusPerRankPct}% per rank)</span>
                    <span><em>Bearer</em> {bearerLabel}</span>
                    <span>
                      <em>Piety</em> Awaken {formatNumber(relicCost.unlock)} + upgrades {formatNumber(relicCost.upgrades)} = <strong>{formatNumber(relicCost.total)}</strong>
                    </span>
                  </div>
                  {unlocked.length === 0 ? (
                    <p className="plan-muted-line">No rank effects unlocked yet — the first unlocks at rank {rankRows[0]?.rank ?? 10}.</p>
                  ) : (
                    <ul className="plan-effect-list">
                      {unlocked.map((rr) => (
                        <li key={rr.rank} className={rr.rank === newestRank ? 'is-newest' : undefined}>
                          <span className="plan-rank-badge">Rank {rr.rank}</span>
                          <span>{rr.text}</span>
                          {rr.rank === newestRank && <span className="mini-tag mini-gold">Newest</span>}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Card targets */}
      <div className="plan-panel">
        <div className="plan-panel-head">
          <h3>Card targets</h3>
          <span className="plan-count-pill">{cardEntries.length} set{cardEntries.length === 1 ? '' : 's'} targeted</span>
        </div>
        <p className="plan-rule-note">
          Card drops come from battles against that family&apos;s creatures; higher creature Knowledge improves drop odds. Card set bonuses are account-wide.
        </p>
        {cardEntries.length === 0 ? (
          <p className="plan-none">No card set targets.</p>
        ) : (
          <div className="plan-cardset-list">
            {cardEntries.map(([cid, rawTier]) => {
              const set = index.cardById.get(cid);
              if (!set) {
                return (
                  <div key={cid} className="plan-cardset">
                    <p className="plan-error-line">
                      <AlertTriangle size={14} aria-hidden="true" /> Unknown card set entry ({cid}) — target Tier {roman(rawTier)}.
                    </p>
                  </div>
                );
              }
              const tiers = [...set.tiers].sort((a, b) => a.tier - b.tier);
              const target = Math.round(rawTier);
              return (
                <div key={cid} className="plan-cardset">
                  <div className="plan-cardset-head">
                    <strong>{set.family} cards</strong>
                    <span className="mini-tag mini-gold">Target Tier {roman(target)}</span>
                    {target > tiers.length && <span className="mini-tag mini-red">Beyond {tiers.length} tiers</span>}
                  </div>
                  <ul className="plan-tier-list">
                    {tiers.map((t) => {
                      const reached = target >= t.tier;
                      const isTarget = target === t.tier;
                      return (
                        <li key={t.tier} className={`${reached ? 'is-reached' : ''}${isTarget ? ' is-target' : ''}`.trim() || undefined}>
                          <span className="plan-tier-name">Tier {roman(t.tier)} <em>{t.required > 0 ? `${t.required} cards` : 'card count unlisted'}</em></span>
                          <span className="plan-tier-text">{t.text}</span>
                          <span className={`mini-tag${isTarget ? ' mini-gold' : reached ? ' mini-green' : ''}`}>
                            {isTarget ? 'Target' : reached ? 'Reached' : 'Not reached'}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Guild targets */}
      <div className="plan-panel">
        <div className="plan-panel-head">
          <h3>Guild targets</h3>
          <span className="plan-count-pill">{guildEntries.length} target{guildEntries.length === 1 ? '' : 's'}</span>
        </div>
        <p className="plan-rule-note">{data.reference.guildNotes}</p>
        {guildEntries.length === 0 ? (
          <p className="plan-none">No Guild targets set.</p>
        ) : (
          <div className="plan-guild-list">
            {guildEntries.map(([gid, rank]) => {
              const guild = data.reference.guilds.find((g) => g.id === gid);
              if (!guild) {
                return (
                  <p key={gid} className="plan-error-line">
                    <AlertTriangle size={14} aria-hidden="true" /> Unknown Guild entry ({gid}) — target rank {rank}.
                  </p>
                );
              }
              return (
                <div key={gid} className="plan-guild">
                  <div className="plan-guild-head">
                    <strong>{guild.name}</strong>
                    <span className="mini-tag mini-gold">Target rank {rank} / 50</span>
                  </div>
                  <p className="plan-guild-meta"><em>Currency</em> {guild.currency} · <em>Receptionist</em> {guild.receptionist}</p>
                  <p className="plan-guild-bonuses"><em>Bonuses</em> {guild.bonuses.join(' · ')}</p>
                  <p className="plan-guild-unlock"><em>Unlock</em> {guild.unlock}</p>
                </div>
              );
            })}
          </div>
        )}
        <p className="plan-rule-note">
          Guild reference: <a href={GUILD_WIKI_URL} target="_blank" rel="noreferrer noopener">Siralim Ultimate Wiki — Guilds (community)</a>
        </p>
      </div>

      </>)}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Sources document section
// ---------------------------------------------------------------------------

function SourceItemCard({ item }: { item: SourceItem }) {
  return (
    <div className="plan-source-item">
      <h4 className="plan-source-item-title">{item.title}</h4>
      <SourceList claims={item.claims} emptyText="Unknown — no source recorded for this item in the 2.0 snapshot." />
    </div>
  );
}

function SourcesSection({ sources }: { sources: BuildSourceGroups }) {
  return (
    <section className="plan-section plan-sources" aria-labelledby="plan-sources-title">
      <div className="plan-section-head">
        <div>
          <div className="plan-kicker">Section 3</div>
          <h2 id="plan-sources-title">Sources</h2>
          <p className="plan-section-sub">
            Every selected piece and where it comes from in the 2.0 snapshot. Community claims are marked Community; items with no recorded source say Unknown rather than guessing.
          </p>
        </div>
      </div>

      {sources.party.length === 0 && sources.team.length === 0 && (
        <p className="plan-none">Nothing selected yet — pick a specialization, creatures, and gear to build the source trail.</p>
      )}

      {sources.party.map((group) => (
        <div className="plan-source-group" key={group.slotIndex}>
          <h3 className="plan-source-group-title">Party — {group.heading}</h3>
          {group.items.length === 0 ? (
            <p className="plan-muted-line">No sourceable items selected in this slot yet.</p>
          ) : (
            group.items.map((item, idx) => <SourceItemCard key={`${item.key}-${idx}`} item={item} />)
          )}
        </div>
      ))}

      {sources.team.length > 0 && (
        <div className="plan-source-group">
          <h3 className="plan-source-group-title">Team &amp; rules</h3>
          {sources.team.map((item, idx) => <SourceItemCard key={`${item.key}-${idx}`} item={item} />)}
        </div>
      )}
    </section>
  );
}

function CompactSourceItem({ item }: { item: SourceItem }) {
  return (
    <div className="plan-source-item is-compact">
      <h4 className="plan-source-item-title">{item.title}</h4>
      {item.claims.length === 0 ? (
        <p className="plan-muted-line">Unknown — no source recorded for this item in the 2.0 snapshot.</p>
      ) : (
        <ul className="plan-compact-claims">
          {item.claims.map((c, i) => (
            <li key={i} className={`is-${c.confidence}`}>
              <strong>{c.label}</strong>
              {c.cost ? ` · ${c.cost}` : ''}
              {c.prerequisites ? ` · Needs: ${c.prerequisites}` : ''}
              <span className="plan-compact-ev"> [{c.evidence}]</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export function PlanSheetPage() {
  const { id } = useParams<{ id: string }>();
  const { data, index } = useAppData();
  const build = useBuild(id);

  // Community copies keep originCommunityId: show where the build comes from and link the author's post + planner link.
  const community = useMemo(() => communityOriginOf(data, build), [data, build]);

  const [shareOpen, setShareOpen] = useState(false);
  const [shareCopied, setShareCopied] = useState<'url' | 'code' | null>(null);
  const [shareFallback, setShareFallback] = useState<'url' | 'code' | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const urlRef = useRef<HTMLTextAreaElement | null>(null);
  const codeRef = useRef<HTMLTextAreaElement | null>(null);

  const issues = useMemo<ValidationIssue[]>(
    () => (build ? validateBuild(build, data, index) : []),
    [build, data, index],
  );
  const sources = useMemo<BuildSourceGroups | null>(
    () => (build ? collectSourceItems(build, data, index) : null),
    [build, data, index],
  );
  const shareUrl = useMemo(() => (shareOpen && build ? buildShareUrl(build) : ''), [shareOpen, build]);
  const shareCode = useMemo(() => (shareOpen && build ? encodeBuild(build) : ''), [shareOpen, build]);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 3200);
    return () => window.clearTimeout(t);
  }, [notice]);

  useEffect(() => {
    if (!copiedKey) return;
    const t = window.setTimeout(() => setCopiedKey(null), 2200);
    return () => window.clearTimeout(t);
  }, [copiedKey]);

  useEffect(() => {
    if (!shareCopied) return;
    const t = window.setTimeout(() => setShareCopied(null), 2200);
    return () => window.clearTimeout(t);
  }, [shareCopied]);

  if (!build) {
    return (
      <div className="plan-page">
        <div className="plan-missing">
          <EmptyState
            icon={<FileText size={20} />}
            title="This build isn’t in your library"
            action={<Link to="/" className="btn btn-primary"><ArrowLeft size={15} aria-hidden="true" /> Back to builds</Link>}
          >
            It may have been deleted, or it was saved in another browser. Builds save locally — import the share link, share code, or exported <code>.atlas.json</code> file on the home page to open it here.
          </EmptyState>
        </div>
      </div>
    );
  }

  const sum = summarizeIssues(issues);
  const spec = build.specializationId ? index.specById.get(build.specializationId) ?? null : null;
  const slotEntries = build.party.map((slot, i) => ({ slot, i }));
  const filledSlots = slotEntries.filter(({ slot }) => !slotIsEmpty(slot));
  const emptySlotLabels = slotEntries.filter(({ slot }) => slotIsEmpty(slot)).map(({ i }) => `Slot ${i + 1}`);
  const generatedAt = new Date().toISOString();
  const hasErrors = sum.error > 0;
  const hasWarnings = sum.warning > 0;

  // Group repeated slot warnings ("Slot 1: choose an Artifact type…" ×6) so the summary page never clips them.
  const groupedIssues = (() => {
    const groups = new Map<string, { severity: ValidationIssue['severity']; base: string; slots: number[]; message: string }>();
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
  })();

  // ---- A4 pages: summary -> one page per filled slot -> team rules -> sources ----
  const specPerkNames = spec ? specPerks(build, data).filter((pk) => (build.perkRanks[pk.id] ?? 0) > 0).map((pk) => pk.name) : [];
  const anointNames = build.anointments.map((pid) => index.perkById.get(pid)?.name ?? pid);
  const relicNames = build.relics.filter((rp) => rp.relicId).map((rp) => `${index.relicById.get(rp.relicId!)?.name ?? '?'} (rank ${rp.rank})`);
  const cardsText = Object.entries(build.cardTargets).filter(([, tier]) => tier > 0).map(([cid, tier]) => `${index.cardById.get(cid)?.family ?? cid} Tier ${tier}`).join(', ');
  const guildsText = Object.entries(build.guildTargets).filter(([, rank]) => rank > 0).map(([gid, rank]) => `${gid} rank ${rank}`).join(', ');
  const spentPerkPoints = activePerkPoints(build, data).spent;
  const hasTeamFirst = !!spec || specPerkNames.length > 0 || anointNames.length > 0;
  const hasTeamSecond = relicNames.length > 0 || cardsText.length > 0 || guildsText.length > 0;
  const communityOriginBlock = community ? (
    <p className="plan-origin">
      <strong>Where this build comes from:</strong> community build “{community.name}” by {community.author} ({community.sourceLabel}
      {community.rd != null ? `, mentioned RD ${community.rd}` : ''}; {confidenceShort(community.confidence)}).{' '}
      <a href={community.sourceUrl} target="_blank" rel="noreferrer noopener">Original post</a> ·{' '}
      <a href={community.plannerUrl} target="_blank" rel="noreferrer noopener">Siralim Planner link</a> ·{' '}
      <a href={community.directoryUrl} target="_blank" rel="noreferrer noopener">Community Build Directory</a>
    </p>
  ) : (
    <p className="plan-origin"><strong>Where this build comes from:</strong> your build, sourced from the installed 2.0 game files and the Siralim Wiki. <a href={COMMUNITY_DIRECTORY_URL} target="_blank" rel="noreferrer noopener">{COMMUNITY_DIRECTORY_LABEL}</a></p>
  );

  type PlanPage = { key: string; kind: string; label: string; node: ReactNode };
  const pages: PlanPage[] = [];

  const overviewRows = slotEntries.map(({ slot, i }) => {
    const c = slot.creatureId ? index.creatureById.get(slot.creatureId) : null;
    const f = slot.fusionId ? index.creatureById.get(slot.fusionId) : null;
    const at = slot.artifactTraitId ? index.traitById.get(slot.artifactTraitId) : null;
    const nt = slot.nether.enabled ? slot.nether.traitIds.filter(Boolean).map((tid) => index.traitById.get(tid!)?.name ?? '').filter(Boolean) : [];
    const rp = build.relics.find((r) => r.bearer === i && r.relicId);
    const relic = rp?.relicId ? index.relicById.get(rp.relicId) : null;
    const artType = slot.artifact.typeId ? index.artifactTypeById.get(slot.artifact.typeId) : null;
    const artText = artType || slot.artifact.tier > 1
      ? `${artType?.name ?? 'Artifact'} · T${slot.artifact.tier}${slot.artifact.extraUpgrade ? '+' : ''}`
      : '—';
    const traitText = [at?.name, nt.length ? `Nether: ${nt.join(', ')}` : ''].filter(Boolean).join(' · ');
    return (
      <tr key={i}>
        <td className="plan-num">{i + 1}</td>
        <td>{c ? <><strong>{c.name}</strong>{f ? <> + {f.name}</> : null}</> : <span className="plan-muted-inline">empty</span>}</td>
        <td>{artText}</td>
        <td>{traitText || <span className="plan-muted-inline">—</span>}</td>
        <td>{relic ? relic.name : <span className="plan-muted-inline">—</span>}</td>
      </tr>
    );
  });

  pages.push({
    key: 'summary',
    kind: 'summary',
    label: 'Summary · legality · party & team at a glance',
    node: (
      <>
        <header className="plan-head">
          <div className="plan-head-top">
            <div className="plan-doc-eyebrow">Siralim Atlas — Plan sheet</div>
            <div className="plan-head-snapshot">Snapshot {data.meta.snapshot} · game build {data.meta.steamBuildId || '—'} · ruleset 2.0</div>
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
              <span className="plan-pill-muted">No specialization selected</span>
            )}
            {community && <span className="plan-pill-muted">Community · {community.stageLabel}</span>}
            <span className="plan-pill-muted">Generated {formatDate(generatedAt)}</span>
          </div>

          <div className={`plan-legality ${hasErrors ? 'is-error' : hasWarnings ? 'is-warn' : 'is-ok'}`}>
            <div className="plan-legality-head">
              {hasErrors
                ? <XCircle size={18} aria-hidden="true" />
                : hasWarnings
                  ? <AlertTriangle size={18} aria-hidden="true" />
                  : <CheckCircle2 size={18} aria-hidden="true" />}
              <strong>
                {hasErrors || hasWarnings
                  ? `${sum.error} error${sum.error === 1 ? '' : 's'} · ${sum.warning} warning${sum.warning === 1 ? '' : 's'}`
                  : 'No legality issues'}
              </strong>
              {sum.info > 0 && <span className="plan-legality-info">{sum.info} note{sum.info === 1 ? '' : 's'}</span>}
            </div>
            {issues.length > 0 && (
              <ul className="plan-legality-list">
                {groupedIssues.map((issue) => (
                  <li key={issue.key} className={`plan-issue is-${issue.severity}`}>
                    {issue.severity === 'error'
                      ? <XCircle size={14} aria-hidden="true" />
                      : issue.severity === 'warning'
                        ? <AlertTriangle size={14} aria-hidden="true" />
                        : <Info size={14} aria-hidden="true" />}
                    <span>{issue.text}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <p className="plan-disclaimer">
            This sheet checks legality and sourcing. It does not calculate damage or combat strength.
          </p>
          {communityOriginBlock}
          {build.notes.trim() && (
            <div className="plan-head-notes">
              <span className="plan-label">Build notes</span>
              <p>{build.notes}</p>
            </div>
          )}
        </header>

        <section className="plan-section plan-overview" aria-labelledby="plan-overview-title">
          <div className="plan-section-head">
            <div>
              <div className="plan-kicker">At a glance</div>
              <h2 id="plan-overview-title">Party &amp; team</h2>
            </div>
          </div>
          {filledSlots.length === 0 ? (
            <p className="plan-none">No creatures or gear planned in the six party slots yet. Fill the workbench slots, then return here for the printable sheet.</p>
          ) : (
            <>
              <table className="plan-overview-table">
                <thead><tr><th>Slot</th><th>Creature + fusion</th><th>Artifact</th><th>Artifact trait / Nether</th><th>Relic</th></tr></thead>
                <tbody>{overviewRows}</tbody>
              </table>
              {emptySlotLabels.length > 0 && <p className="plan-empty-slots">Empty slots ({emptySlotLabels.length} of 6): {emptySlotLabels.join(', ')}.</p>}
            </>
          )}
          <div className="plan-overview-team">
            <span><strong>Specialization</strong> {spec ? spec.name : 'none'}</span>
            <span><strong>Perks</strong> {specPerkNames.length ? `${specPerkNames.length} chosen · ${formatNumber(spentPerkPoints)} pts` : 'none'}</span>
            <span><strong>Anointments</strong> {anointNames.length ? anointNames.join(', ') : 'none'}</span>
            <span><strong>Relics</strong> {relicNames.length ? relicNames.join(', ') : 'none'}</span>
            <span><strong>Card targets</strong> {cardsText || 'none'}</span>
            <span><strong>Guild targets</strong> {guildsText || 'none'}</span>
          </div>
        </section>
      </>
    ),
  });

  filledSlots.forEach(({ slot, i }, fi) => {
    const c = slot.creatureId ? index.creatureById.get(slot.creatureId) : null;
    pages.push({
      key: `slot-${i}`,
      kind: 'slot',
      label: `Slot ${i + 1}${c ? ` · ${c.name}` : ''} · full loadout`,
      node: (
        <>
          <div className="plan-page-heading">
            <div className="plan-kicker">Section 1 · Party · slot {fi + 1} of {filledSlots.length}</div>
            <h2>Slot {i + 1}{c ? ` — ${c.name}` : ''}</h2>
            <p>Base stats come from the Siralim Wiki; item sources for this slot are on its Sources page.</p>
          </div>
          <div className="plan-slots">
            <PartySlotCard slot={slot} slotIndex={i} data={data} index={index} />
          </div>
        </>
      ),
    });
  });

  if (hasTeamFirst) {
    pages.push({ key: 'team-perks', kind: 'team', label: 'Specialization, perks & Anointments', node: <TeamRulesSection build={build} data={data} index={index} part="first" /> });
  }
  if (hasTeamSecond) {
    pages.push({ key: 'team-gear', kind: 'team', label: 'Relics, cards & Guilds', node: <TeamRulesSection build={build} data={data} index={index} part="second" /> });
  }

  if (sources) {
    const renderItems = (items: SourceItem[]) => items.map((item, idx) => <CompactSourceItem key={`${item.key}-${idx}`} item={item} />);
    for (const group of sources.party) {
      if (group.items.length === 0) continue;
      const coreItems = group.items.filter((it) => !it.key.startsWith('gem-') && !it.key.startsWith('nether-'));
      const gemItems = group.items.filter((it) => it.key.startsWith('gem-') || it.key.startsWith('nether-'));
      if (coreItems.length) {
        pages.push({
          key: `src-${group.slotIndex}-core`, kind: 'sources', label: `Sources · ${group.slotIndex + 1}${group.heading.includes('·') ? group.heading.slice(group.heading.indexOf('·')) : ''} · creature, traits & Artifact`,
          node: (
            <>
              <div className="plan-page-heading">
                <div className="plan-kicker">Section 3 · Sources</div>
                <h2>{group.heading}</h2>
                <p>Creature, fusion, innate / fused / Artifact traits, Artifact materials and Artifact spell.</p>
              </div>
              <div className="plan-source-group">{renderItems(coreItems)}</div>
            </>
          ),
        });
      }
      if (gemItems.length) {
        pages.push({
          key: `src-${group.slotIndex}-gems`, kind: 'sources', label: `Sources · slot ${group.slotIndex + 1} · gems & Nether`,
          node: (
            <>
              <div className="plan-page-heading">
                <div className="plan-kicker">Section 3 · Sources (continued)</div>
                <h2>{group.heading} — Spell Gems &amp; Nether</h2>
                <p>Nether Stone targets, Spell Gems, gem properties and their sources.</p>
              </div>
              <div className="plan-source-group">{renderItems(gemItems)}</div>
            </>
          ),
        });
      }
    }
    if (sources.team.length > 0) {
      const chunkSize = 6;
      const chunks: SourceItem[][] = [];
      for (let ci = 0; ci < sources.team.length; ci += chunkSize) chunks.push(sources.team.slice(ci, ci + chunkSize));
      chunks.forEach((chunk, ci) => {
        pages.push({
          key: `src-team-${ci}`, kind: 'sources', label: `Sources · team & rules${chunks.length > 1 ? ` (${ci + 1}/${chunks.length})` : ''}`,
          node: (
            <>
              <div className="plan-page-heading">
                <div className="plan-kicker">Section 3 · Sources{chunks.length > 1 ? ` (${ci + 1}/${chunks.length})` : ''}</div>
                <h2>Team &amp; rules</h2>
                <p>Specialization, Anointments, Relics, cards and Guilds.</p>
              </div>
              <div className="plan-source-group">{renderItems(chunk)}</div>
            </>
          ),
        });
      });
    }
  }
  const totalPages = pages.length;
  const generatedFooter = `Siralim Atlas · ${build.name} · snapshot ${data.meta.snapshot} · game build ${data.meta.steamBuildId || '—'} · generated ${formatDateTime(generatedAt)}`;

  const openShare = () => {
    setShareCopied(null);
    setShareFallback(null);
    setShareOpen(true);
  };

  const exportJson = () => {
    downloadBuildJson(build);
    setNotice('Exported .atlas.json file');
  };

  const copyMarkdown = async () => {
    const md = buildToMarkdown(build, data, index, issues);
    const ok = await copyText(md);
    if (ok) {
      setCopiedKey('md');
      setNotice('Markdown copied to clipboard');
    } else {
      setNotice('Clipboard is blocked — try Export JSON or Print / Save PDF instead.');
    }
  };

  const copyShare = async (kind: 'url' | 'code') => {
    const value = kind === 'url' ? shareUrl : shareCode;
    const ok = await copyText(value);
    if (ok) {
      setShareCopied(kind);
      setShareFallback(null);
      setNotice(kind === 'url' ? 'Share link copied' : 'Share code copied');
    } else {
      setShareCopied(null);
      setShareFallback(kind);
      if (kind === 'url') selectField(urlRef.current, value);
      else selectField(codeRef.current, value);
    }
  };

  return (
    <div className="plan-page">
      <header className="plan-toolbar">
        <div className="plan-toolbar-inner">
          <Link to={`/build/${build.id}`} className="btn btn-ghost btn-sm plan-back">
            <ArrowLeft size={15} aria-hidden="true" /> Edit build
          </Link>
          <Link to={`/build/${build.id}/guide`} className="btn btn-sm btn-gold plan-guide-link" title="Acquisition guide: what to get and in what order">
            <ListChecks size={15} aria-hidden="true" /> Acquisition guide
          </Link>
          <span className="plan-toolbar-title">Plan sheet</span>
          <span className="plan-snapshot-pill">Data snapshot · 2.0 · {data.meta.snapshot}</span>
          <div className="plan-toolbar-actions">
            <button
              type="button"
              className={`btn btn-sm ${copiedKey === 'md' ? 'btn-gold' : 'btn-primary'}`}
              onClick={copyMarkdown}
            >
              {copiedKey === 'md' ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
              {copiedKey === 'md' ? 'Copied' : 'Copy Markdown'}
            </button>
            <button type="button" className="btn btn-sm btn-secondary" onClick={() => window.print()}>
              <Printer size={15} aria-hidden="true" /> Print / Save PDF
            </button>
            <button type="button" className="btn btn-sm btn-secondary" onClick={exportJson}>
              <Download size={15} aria-hidden="true" /> Export JSON
            </button>
            <button type="button" className={`btn btn-sm ${shareOpen ? 'btn-primary' : 'btn-gold'}`} onClick={openShare}>
              <Share2 size={15} aria-hidden="true" /> Share
            </button>
          </div>
        </div>
      </header>

      <div className="plan-sheet-wrap">
        {pages.map((pg, pi) => (
          <article className={`plan-doc plan-page-sheet plan-sheet-${pg.kind}`} key={pg.key} aria-label={`${build.name} — ${pg.label} (page ${pi + 1} of ${totalPages})`}>
            <div className="plan-page-body">{pg.node}</div>
            <footer className="plan-page-foot">
              <span className="plan-page-foot-label">{pg.label}</span>
              <span className="plan-page-foot-meta">{generatedFooter}</span>
              <span className="plan-page-foot-num">Page {pi + 1} / {totalPages}</span>
            </footer>
          </article>
        ))}
      </div>

      {notice && <div className="plan-toast" role="status" aria-live="polite"><CheckCircle2 size={15} aria-hidden="true" /> {notice}</div>}

      {/* Share modal */}
      <Modal
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        title="Share this build"
        subtitle="Builds stay in this browser. Sending the link, code, or file is how you move one to another device."
        size="md"
        footer={(
          <>
            <button type="button" className="btn btn-sm btn-secondary" onClick={exportJson}>
              <Download size={14} aria-hidden="true" /> Export .atlas.json
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => setShareOpen(false)}>Close</button>
          </>
        )}
      >
        <div className="plan-share">
          <p className="plan-share-copy">
            Saves are local to this browser — nothing is uploaded to a server. To move this build to another device, copy the share link or share code and use <strong>Import</strong> on the home page there, or export the <code>.atlas.json</code> file and import it.
          </p>

          <div className="plan-share-field">
            <div className="plan-share-field-head">
              <label htmlFor="plan-share-url">Share link</label>
              <button type="button" className="btn btn-sm btn-secondary" onClick={() => copyShare('url')}>
                {shareCopied === 'url' ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                {shareCopied === 'url' ? 'Copied' : 'Copy link'}
              </button>
            </div>
            <textarea
              id="plan-share-url"
              ref={urlRef}
              className="input plan-share-text"
              readOnly
              rows={3}
              value={shareUrl}
              onFocus={(e) => e.currentTarget.select()}
              spellCheck={false}
              aria-label="Share link"
            />
            <p className="plan-share-hint">
              Share links can be long — the whole build is compressed into the link itself.
              {shareFallback === 'url' && <strong> Clipboard is blocked; the link is selected above — copy it with Ctrl/Cmd+C.</strong>}
            </p>
          </div>

          <div className="plan-share-field">
            <div className="plan-share-field-head">
              <label htmlFor="plan-share-code">Share code</label>
              <button type="button" className="btn btn-sm btn-secondary" onClick={() => copyShare('code')}>
                {shareCopied === 'code' ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                {shareCopied === 'code' ? 'Copied' : 'Copy code'}
              </button>
            </div>
            <textarea
              id="plan-share-code"
              ref={codeRef}
              className="input plan-share-text is-code"
              readOnly
              rows={4}
              value={shareCode}
              onFocus={(e) => e.currentTarget.select()}
              spellCheck={false}
              aria-label="Share code"
            />
            <p className="plan-share-hint">
              Paste the code into the Import dialog on another device.
              {shareFallback === 'code' && <strong> Clipboard is blocked; the code is selected above — copy it with Ctrl/Cmd+C.</strong>}
            </p>
          </div>
        </div>
      </Modal>
    </div>
  );
}
