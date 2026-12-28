import { useEffect, useState } from 'react';
import {
  AlertTriangle, CheckCircle2, ExternalLink, MapPin, Coins, LockKeyhole, BookOpen, Dices, Info,
} from 'lucide-react';
import type { AppData, Build, DataIndexes, PartySlot, SourceClaim, SourceRegistryEntry, Trait } from '../../lib/types';
import {
  activePerkPoints,
  anointmentCap,
  artifactCost,
  artifactSlotUnlocked,
  artifactTierRules,
  effectiveBaseStats,
  effectiveCreatureClass,
  fusedTraitId,
  gemSlotCount,
  isRoyalPerkActive,
  netherSlotUnlocked,
  primaryTraitId,
  relicCostTotal,
  specPerks,
} from '../../lib/build';
import { selectedPerksInOrder } from '../../lib/perkOrder';
import { personalityEffectText, personalityRuleOf, personalityStatShort } from '../../lib/personality';
import { EVIDENCE_KINDS, formatNumber, titleCase } from '../../lib/format';
import { formatSourceRegistry, neutralizeWording, safeSourceUrl, sourceLabel } from '../../lib/sourceLabels';
import { cardNoteKey, getItemNote, guildNoteKey, relicNoteKey, slotNoteKey } from '../../lib/itemNotes';
import { MACRO_MAX_LINES, renderMacroLine } from '../../lib/macros';
import { MACRO_LABELS } from '../../data/macroReference';
import { ClassBadge, CreatureSprite } from '../../components/ui';
import {
  GUILD_WIKI_LABEL,
  GUILD_WIKI_URL,
  roman,
  slotIsEmpty,
  type SourceItem,
} from '../plan/export';

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

function hasArtifactPlan(slot: PartySlot): boolean {
  const art = slot.artifact;
  return !!art.typeId || art.tier !== 1 || art.extraUpgrade || art.spellSlotId != null
    || art.statSlots.some(Boolean) || art.trickSlots.some(Boolean) || slot.artifactTraitId != null;
}

function hasNetherPlan(slot: PartySlot): boolean {
  const nether = slot.nether;
  return nether.enabled || nether.rarity !== 0 || nether.traitIds.some(Boolean) || nether.spellIds.some(Boolean)
    || nether.extraGemSlots !== 0 || !!nether.note.trim();
}

function hasGemPlan(slot: PartySlot): boolean {
  return slot.gems.some((g) => g.spellId != null || g.tier !== 1 || g.propertyIds.some(Boolean));
}

function evidenceRegistry(data: AppData): SourceRegistryEntry[] {
  return data.meta.sourceRegistry ?? data.rules.sourceRegistry ?? data.rules.meta.sources ?? [];
}

// ---------------------------------------------------------------------------
// Party slot card (full)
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

export function PartySlotCard({ slot, slotIndex, build, data, index }: { slot: PartySlot; slotIndex: number; build: Build; data: AppData; index: DataIndexes }) {
  const creature = slot.creatureId ? index.creatureById.get(slot.creatureId) ?? null : null;
  const partner = slot.fusionId ? index.creatureById.get(slot.fusionId) ?? null : null;
  const effectiveClass = effectiveCreatureClass(slot, index) || '';
  const innateId = primaryTraitId(slot, index);
  const innate = innateId ? index.traitById.get(innateId) ?? null : null;
  const fusedId = fusedTraitId(slot, index);
  const fused = fusedId ? index.traitById.get(fusedId) ?? null : null;
  const artTrait: Trait | null = slot.artifactTraitId ? index.traitById.get(slot.artifactTraitId) ?? null : null;
  const personalityRule = personalityRuleOf(data, slot.personality);

  const tierRules = artifactTierRules(data);
  const statTiers = tierRules.statSlotTiers;
  const trickTiers = tierRules.trickSlotTiers;

  const art = slot.artifact;
  const artType = art.typeId ? index.artifactTypeById.get(art.typeId) ?? null : null;
  const artSpell = art.spellSlotId ? index.spellById.get(art.spellSlotId) ?? null : null;
  const hasArtifact = hasArtifactPlan(slot);
  const cost = artifactCost(art.tier, art.extraUpgrade, data);

  const nether = slot.nether;
  const netherTraitIds = nether.traitIds.filter((x): x is string => !!x);
  const netherSpellIds = nether.spellIds.filter((x): x is string => !!x);
  const hasNether = hasNetherPlan(slot);
  const netherReady = netherSlotUnlocked(art.tier, art.extraUpgrade, data);

  const hasGemContent = hasGemPlan(slot);
  const gemSlots = gemSlotCount(slot, data, index, build, slotIndex);

  const primaryStats = creature?.baseStats ?? null;
  const partnerStats = partner?.baseStats ?? null;
  const eff = effectiveBaseStats(slot, index);
  const fusedStats = !!(primaryStats && partnerStats);
  const statKeys: [string, keyof NonNullable<typeof eff>][] = [
    ['Health', 'health'], ['Attack', 'attack'], ['Intelligence', 'intelligence'],
    ['Defense', 'defense'], ['Speed', 'speed'], ['Total', 'total'],
  ];
  const primaryStatValues: Record<string, number> | null = primaryStats
    ? { Health: primaryStats.health, Attack: primaryStats.attack, Intelligence: primaryStats.intelligence, Defense: primaryStats.defense, Speed: primaryStats.speed, Total: primaryStats.total }
    : null;

  return (
    <article className="plan-slot" data-slot={slotIndex + 1}>
      <div className="plan-slot-head">
        <div className="plan-slot-no">Slot {slotIndex + 1}</div>
        {creature && <CreatureSprite name={creature.name} sprite={creature.sprite} klass={effectiveClass || creature.klass} size="md" />}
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
              {personalityRule && (
                <span className="pb-personality">Personality: {personalityRule.name} ({personalityEffectText(personalityRule)})</span>
              )}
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
        eff ? (
          <div className="pb-stat-block">
            <span className="plan-label">{fusedStats ? 'Fused base stats (effective)' : 'Base stats'}</span>
            <dl className="plan-stats" aria-label={`${creature.name} ${fusedStats ? 'fused ' : ''}base stats`}>
              {statKeys.map(([label, key]) => {
                const value = eff[key];
                const baseValue = primaryStatValues?.[label];
                return (
                  <div key={label} className={label === 'Total' ? 'is-total' : undefined}>
                    <dt>{label}</dt>
                    <dd>
                      {fusedStats && baseValue != null && baseValue !== value ? (
                        <>
                          <span className="pb-stat-base">{formatNumber(baseValue)}</span>
                          <span className="pb-stat-arrow" aria-hidden="true"> → </span>
                          <strong>{formatNumber(value)}</strong>
                        </>
                      ) : formatNumber(value)}
                    </dd>
                  </div>
                );
              })}
            </dl>
          </div>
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
              warn={artTrait && art.tier < tierRules.artifactTraitTier
                ? `Needs Artifact tier ${tierRules.artifactTraitTier}`
                : !artTrait ? 'Missing from snapshot' : undefined}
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
            {art.extraUpgrade && !netherSlotUnlocked(art.tier, art.extraUpgrade, data) && (
              <p className="plan-error-line">
                <AlertTriangle size={14} aria-hidden="true" /> The extra upgrade requires Artifact tier {tierRules.netherTier} (currently tier {art.tier}).
              </p>
            )}
            <div className="plan-mat-list">
              {art.statSlots.map((modId, si) => {
                const mod = modId ? index.artModById.get(modId) ?? null : null;
                const unlockTier = statTiers[si] ?? statTiers[statTiers.length - 1] ?? 3;
                const locked = !artifactSlotUnlocked({ tier: unlockTier, requiresExtraUpgrade: false }, art.tier, art.extraUpgrade);
                return (
                  <div key={`stat-${si}`} className={`plan-mat${modId ? '' : ' is-empty'}${modId && locked ? ' is-locked' : ''}`}>
                    <span className="plan-mat-slot">Stat Slot {roman(si + 1)} <em>tier {unlockTier}</em></span>
                    {modId ? (
                      mod ? (
                        <div className="plan-mat-body">
                          <div className="plan-mat-main">
                            <strong>{mod.name}</strong>{' '}
                            <span className="plan-muted-inline">material: {mod.materialName}</span>
                          </div>
                          {mod.text && <p className="plan-mat-text">{mod.text}</p>}
                          {locked && <span className="mini-tag mini-red">Locked below tier {unlockTier}</span>}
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
                const unlockTier = trickTiers[si] ?? trickTiers[trickTiers.length - 1] ?? 5;
                const locked = !artifactSlotUnlocked({ tier: unlockTier, requiresExtraUpgrade: false }, art.tier, art.extraUpgrade);
                return (
                  <div key={`trick-${si}`} className={`plan-mat${modId ? '' : ' is-empty'}${modId && locked ? ' is-locked' : ''}`}>
                    <span className="plan-mat-slot">Trick Slot {roman(si + 1)} <em>tier {unlockTier}</em></span>
                    {modId ? (
                      mod ? (
                        <div className="plan-mat-body">
                          <div className="plan-mat-main">
                            <strong>{mod.name}</strong>{' '}
                            <span className="plan-muted-inline">material: {mod.materialName}</span>
                          </div>
                          {mod.text && <p className="plan-mat-text">{mod.text}</p>}
                          {locked && <span className="mini-tag mini-red">Locked below tier {unlockTier}</span>}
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
              <div className={`plan-mat${slot.artifactTraitId ? '' : ' is-empty'}${slot.artifactTraitId && art.tier < tierRules.artifactTraitTier ? ' is-locked' : ''}`}>
                <span className="plan-mat-slot">Trait Slot <em>tier {tierRules.artifactTraitTier}</em></span>
                {slot.artifactTraitId ? (
                  artTrait ? (
                    <div className="plan-mat-body">
                      <div className="plan-mat-main">
                        <strong>{artTrait.name}</strong>{' '}
                        <span className="plan-muted-inline">trait material: {artTrait.materialName}</span>
                      </div>
                      {art.tier < tierRules.artifactTraitTier && <span className="mini-tag mini-red">Locked below tier {tierRules.artifactTraitTier}</span>}
                    </div>
                  ) : (
                    <span className="plan-error-line">Unknown trait entry</span>
                  )
                ) : (
                  <span className="plan-muted-inline">Empty</span>
                )}
              </div>
              <div className={`plan-mat${art.spellSlotId ? '' : ' is-empty'}${art.spellSlotId && art.tier < tierRules.artifactSpellTier ? ' is-locked' : ''}`}>
                <span className="plan-mat-slot">Spell Slot <em>tier {tierRules.artifactSpellTier}</em></span>
                {art.spellSlotId ? (
                  artSpell ? (
                    <div className="plan-mat-body">
                      <div className="plan-mat-main">
                        <strong>{artSpell.name}</strong>{' '}
                        <ClassBadge klass={artSpell.klass} muted />{' '}
                        <span className="plan-muted-inline">{artSpell.charges != null ? `${artSpell.charges} charges` : 'charges —'}</span>
                      </div>
                      <p className="plan-mat-text">{artSpell.text}</p>
                      {art.tier < tierRules.artifactSpellTier && <span className="mini-tag mini-red">Locked below tier {tierRules.artifactSpellTier}</span>}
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
              {!netherReady ? ` · needs Artifact tier ${tierRules.netherTier}${tierRules.netherRequiresExtraUpgrade ? ' + extra upgrade' : ''}` : ''}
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
            {(getItemNote(build, slotNoteKey('nether', slotIndex)) || nether.note).trim() && (
              <div><dt>Note</dt><dd>{getItemNote(build, slotNoteKey('nether', slotIndex)) || nether.note}</dd></div>
            )}
          </dl>
          <p className="plan-rule-note">
            Nether Stones are random rolls — this records a target blueprint only. Up to {data.rules.netherStoneRules.maxTraits} traits and {data.rules.netherStoneRules.maxSpells} spells; the Nether Slot needs Artifact tier {tierRules.netherTier}{tierRules.netherRequiresExtraUpgrade ? ' plus the extra upgrade' : ''}.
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
                          <div key={pi}>
                            {prop ? prop.name : <em>Unknown property</em>}
                            {prop?.text ? <span className="sr-only"> — {prop.text}</span> : null}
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

      {(() => {
        const noteLines: [string, string][] = [
          ['Artifact note', getItemNote(build, slotNoteKey('artifact', slotIndex))],
          ['Spell Gems note', getItemNote(build, slotNoteKey('gems', slotIndex))],
        ].filter((entry): entry is [string, string] => !!entry[1].trim());
        return noteLines.map(([label, text]) => (
          <p className="plan-slot-notes" key={label}><strong>{label}:</strong> {text}</p>
        ));
      })()}
      {(getItemNote(build, slotNoteKey('slot', slotIndex)) || slot.notes).trim() && (
        <p className="plan-slot-notes"><strong>Slot commentary:</strong> {getItemNote(build, slotNoteKey('slot', slotIndex)) || slot.notes}</p>
      )}
    </article>
  );
}

// ---------------------------------------------------------------------------
// Compact party checklist card
// ---------------------------------------------------------------------------

export function CompactSlotCard({ slot, slotIndex, build, data, index }: { slot: PartySlot; slotIndex: number; build?: Build; data: AppData; index: DataIndexes }) {
  const creature = slot.creatureId ? index.creatureById.get(slot.creatureId) ?? null : null;
  const partner = slot.fusionId ? index.creatureById.get(slot.fusionId) ?? null : null;
  const effectiveClass = effectiveCreatureClass(slot, index) || '';
  const innateId = primaryTraitId(slot, index);
  const innate = innateId ? index.traitById.get(innateId) ?? null : null;
  const fusedId = fusedTraitId(slot, index);
  const fused = fusedId ? index.traitById.get(fusedId) ?? null : null;
  const artTrait: Trait | null = slot.artifactTraitId ? index.traitById.get(slot.artifactTraitId) ?? null : null;
  const personalityRule = personalityRuleOf(data, slot.personality);

  const tierRules = artifactTierRules(data);
  const art = slot.artifact;
  const artType = art.typeId ? index.artifactTypeById.get(art.typeId) ?? null : null;
  const artSpell = art.spellSlotId ? index.spellById.get(art.spellSlotId) ?? null : null;
  const hasArtifact = hasArtifactPlan(slot);

  const primaryStats = creature?.baseStats ?? null;
  const partnerStats = partner?.baseStats ?? null;
  const eff = effectiveBaseStats(slot, index);
  const fusedStats = !!(primaryStats && partnerStats);

  const nether = slot.nether;
  const netherTraitIds = nether.traitIds.filter((x): x is string => !!x);
  const netherSpellIds = nether.spellIds.filter((x): x is string => !!x);
  const hasNether = hasNetherPlan(slot);

  const gemLines = slot.gems
    .map((gem, gi) => {
      const spell = gem.spellId ? index.spellById.get(gem.spellId) ?? null : null;
      const props = gem.propertyIds.filter((x): x is string => !!x).map((pid) => index.gemPropById.get(pid)?.name ?? 'Unknown property');
      if (!gem.spellId && gem.tier === 1 && props.length === 0) return null;
      const spellText = gem.spellId ? (spell?.name ?? 'Unknown spell') : 'Empty spell';
      const propText = props.length ? ` · ${props.join(', ')}` : '';
      return { gi, text: `Gem ${gi + 1}: ${spellText} (T${gem.tier}${propText})` };
    })
    .filter((x): x is { gi: number; text: string } => !!x);

  const traitBits: string[] = [];
  if (innate) traitBits.push(`Innate ${innate.name}`);
  if (fused) traitBits.push(`Fused ${fused.name}`);
  if (slot.artifactTraitId) {
    const locked = art.tier < tierRules.artifactTraitTier ? ` (needs T${tierRules.artifactTraitTier})` : '';
    traitBits.push(`Artifact ${artTrait?.name ?? 'Unknown trait'}${locked}`);
  }
  for (const tid of netherTraitIds) {
    traitBits.push(`Nether ${index.traitById.get(tid)?.name ?? 'Unknown trait'}`);
  }

  const artifactBits: string[] = [];
  if (hasArtifact) {
    const typeName = artType?.name ?? (art.typeId ? 'Unknown type' : 'Artifact');
    artifactBits.push(`${typeName} T${art.tier}/${tierRules.maxTier}${art.extraUpgrade ? ' + extra' : ''}`);
    const statMats = art.statSlots
      .map((modId, si) => (modId ? `${index.artModById.get(modId)?.name ?? 'Unknown material'} (Stat ${roman(si + 1)})` : null))
      .filter((x): x is string => !!x);
    const trickMats = art.trickSlots
      .map((modId, si) => (modId ? `${index.artModById.get(modId)?.name ?? 'Unknown material'} (Trick ${roman(si + 1)})` : null))
      .filter((x): x is string => !!x);
    if (statMats.length) artifactBits.push(statMats.join(', '));
    if (trickMats.length) artifactBits.push(trickMats.join(', '));
    if (slot.artifactTraitId) artifactBits.push(`Trait: ${artTrait?.name ?? 'Unknown trait'}`);
    if (artSpell) {
      const locked = art.tier < tierRules.artifactSpellTier ? ` (needs T${tierRules.artifactSpellTier})` : '';
      artifactBits.push(`Spell: ${artSpell.name}${locked}`);
    }
    if (!art.typeId) artifactBits.push('No type chosen');
  }

  const netherBits: string[] = [];
  if (hasNether) {
    netherBits.push(nether.enabled ? 'enabled' : 'slot off');
    if (netherTraitIds.length) netherBits.push(`Traits: ${netherTraitIds.map((id) => index.traitById.get(id)?.name ?? 'Unknown').join(', ')}`);
    if (netherSpellIds.length) netherBits.push(`Spells: ${netherSpellIds.map((id) => index.spellById.get(id)?.name ?? 'Unknown').join(', ')}`);
    if (nether.extraGemSlots > 0) netherBits.push(`+${nether.extraGemSlots} gem slot${nether.extraGemSlots === 1 ? '' : 's'}`);
    const netherNote = (build ? getItemNote(build, slotNoteKey('nether', slotIndex)) : nether.note) || nether.note;
    if (netherNote.trim()) netherBits.push(netherNote.trim());
  }
  const compactSlotNote = ((build ? getItemNote(build, slotNoteKey('slot', slotIndex)) : '') || slot.notes || '').trim();
  const compactExtraNotes: [string, string][] = build ? [
    ['Artifact note', getItemNote(build, slotNoteKey('artifact', slotIndex))],
    ['Spell Gems note', getItemNote(build, slotNoteKey('gems', slotIndex))],
  ].filter((entry): entry is [string, string] => !!entry[1].trim()) : [];

  return (
    <article className="pb-compact-slot" data-slot={slotIndex + 1}>
      <header className="pb-compact-slot-head">
        <span className="pb-slot-index">Slot {slotIndex + 1}</span>
        {creature && <CreatureSprite name={creature.name} sprite={creature.sprite} klass={effectiveClass || creature.klass} size="sm" />}
        <div className="pb-compact-slot-title">
          <h3>
            {creature ? creature.name : slot.creatureId ? 'Unknown creature' : 'No creature chosen'}
            {partner && <> <span className="pb-fusion-plus">+</span> {partner.name}</>}
          </h3>
          <div className="pb-compact-tags">
            {creature && <ClassBadge klass={effectiveClass || undefined} />}
            {creature && <span>{creature.race} race · {creature.family} family</span>}
            {personalityRule && (
              <span className="pb-personality">Personality: {personalityRule.name} ({personalityStatShort(personalityRule)})</span>
            )}
            {partner && partner.klass && partner.klass !== creature?.klass && (
              <span className="mini-tag mini-gold">class from fusion: {partner.name}</span>
            )}
            {slot.fusionId && !partner && <span className="plan-error-line">Fusion partner missing from snapshot</span>}
            {slot.creatureId && !creature && <span className="plan-error-line">Creature missing from snapshot</span>}
          </div>
        </div>
      </header>
      {eff && (
        <div className="pb-compact-stats">
          <span className="plan-label">{fusedStats ? 'Fused base stats' : 'Base stats'}</span>
          <span className="pb-compact-stat-line">
            HP {formatNumber(eff.health)} · Atk {formatNumber(eff.attack)} · Int {formatNumber(eff.intelligence)} · Def {formatNumber(eff.defense)} · Spd {formatNumber(eff.speed)} · Total <strong>{formatNumber(eff.total)}</strong>
            {fusedStats && primaryStats && primaryStats.total !== eff.total && (
              <em> (base {formatNumber(primaryStats.total)} → fused {formatNumber(eff.total)})</em>
            )}
          </span>
        </div>
      )}
      {traitBits.length > 0 && (
        <p className="pb-compact-line"><span className="plan-label">Traits</span> {traitBits.join(' · ')}</p>
      )}
      {hasArtifact && (
        <p className="pb-compact-line"><span className="plan-label">Artifact</span> {artifactBits.join(' · ')}</p>
      )}
      {hasNether && (
        <p className="pb-compact-line"><span className="plan-label">Nether Stone</span> {netherBits.join(' · ')}</p>
      )}
      {gemLines.length > 0 && (
        <div className="pb-compact-line pb-compact-gems">
          <span className="plan-label">Spell Gems</span>{' '}
          {gemLines.map((g) => <span key={g.gi} className="pb-compact-gem">{g.text}</span>)}
        </div>
      )}
      {compactExtraNotes.map(([label, text]) => (
        <p key={label} className="pb-compact-line pb-compact-notes"><span className="plan-label">{label}</span> {text.trim()}</p>
      ))}
      {compactSlotNote && <p className="pb-compact-line pb-compact-notes"><span className="plan-label">Slot commentary</span> {compactSlotNote}</p>}
    </article>
  );
}

// ---------------------------------------------------------------------------
// Team & rules panels
// ---------------------------------------------------------------------------

export function TeamSpecPanel({ build, data, index }: { build: Build; data: AppData; index: DataIndexes }) {
  const spec = build.specializationId ? index.specById.get(build.specializationId) ?? null : null;
  const perks = specPerks(build, data);
  return (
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
  );
}

export function TeamPerksPanel({ build, data, index }: { build: Build; data: AppData; index: DataIndexes }) {
  const spec = build.specializationId ? index.specById.get(build.specializationId) ?? null : null;
  const { spent } = activePerkPoints(build, data);
  const selectedPerks = selectedPerksInOrder(build, data);
  return (
    <div className="plan-panel">
      <div className="plan-panel-head">
        <h3>Perks{spec ? ` — ${spec.name}` : ''}</h3>
        <span className="plan-count-pill">{formatNumber(spent)} points spent</span>
      </div>
      <p className="plan-rule-note">{data.rules.teamRules.perkPointRule} Perks are listed in the author&apos;s pick order.</p>
      {selectedPerks.length === 0 ? (
        <p className="plan-none">
          {spec ? `No ${spec.name} perks selected.` : 'Choose a specialization to activate its perk tree.'}
        </p>
      ) : (
        <div className="plan-table-wrap">
          <table className="plan-table plan-perk-table">
            <thead>
              <tr>
                <th scope="col">Order</th>
                <th scope="col">Perk</th>
                <th scope="col">Ranks</th>
                <th scope="col">Cost</th>
                <th scope="col">Effect</th>
              </tr>
            </thead>
            <tbody>
              {selectedPerks.map(({ perk: p, rank: r, orderIndex }) => {
                return (
                  <tr key={p.id}>
                    <td className="plan-num plan-perk-order">#{orderIndex + 1}</td>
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
  );
}

function anointRowsFor(build: Build, index: DataIndexes) {
  const seen = new Set<string>();
  return build.anointments.map((pid, i) => {
    const perk = index.perkById.get(pid) ?? null;
    let issue: string | null = null;
    if (!perk) issue = 'Unknown perk — not in snapshot';
    else if (!perk.anointmentEligible) issue = perk.anointmentExcludedBy2_0 ? 'Ineligible — excluded in 2.0' : 'Ineligible as an Anointment';
    else if (seen.has(pid)) issue = 'Duplicate selection';
    if (perk) seen.add(pid);
    return { pid, i, perk, issue };
  });
}

export function TeamAnointmentsPanel({ build, data, index }: { build: Build; data: AppData; index: DataIndexes }) {
  const spec = build.specializationId ? index.specById.get(build.specializationId) ?? null : null;
  const ar = data.rules.anointmentRules;
  const cap = anointmentCap(build, data);
  const highborn = isRoyalPerkActive(build, data, 'Highborn');
  const master = isRoyalPerkActive(build, data, 'Master of All');
  const capParts = [`base ${ar.baseCap}`];
  if (highborn) capParts.push(`Highborn +${build.ascensionAllSpecs ? ar.royal.highbornAscensionExtra : ar.royal.highbornExtra}`);
  if (master) capParts.push(`Master of All +${ar.royal.masterOfAllExtra}`);
  const overCap = build.anointments.length > cap;
  const anointRows = anointRowsFor(build, index);
  return (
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
  );
}

export function TeamRelicsPanel({ build, data, index }: { build: Build; data: AppData; index: DataIndexes }) {
  const relicRules = data.rules.relicRules;
  const relicTotal = build.relics.reduce((acc, rp) => acc + (rp.relicId ? relicCostTotal(rp.rank, data).total : 0), 0);
  return (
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
                {getItemNote(build, relicNoteKey(relic.id)).trim() && (
                  <p className="plan-slot-notes"><strong>Relic note:</strong> {getItemNote(build, relicNoteKey(relic.id))}</p>
                )}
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
  );
}

export function TeamCardsPanel({ build, index }: { build: Build; index: DataIndexes }) {
  const cardEntries = Object.entries(build.cardTargets).filter(([, tier]) => tier > 0);
  return (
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
                {getItemNote(build, cardNoteKey(cid)).trim() && (
                  <p className="plan-slot-notes"><strong>Card note:</strong> {getItemNote(build, cardNoteKey(cid))}</p>
                )}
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
  );
}

export function TeamGuildsPanel({ build, data }: { build: Build; data: AppData }) {
  const guildEntries = Object.entries(build.guildTargets).filter(([, rank]) => rank > 0);
  return (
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
                {getItemNote(build, guildNoteKey(gid)).trim() && (
                  <p className="plan-slot-notes"><strong>Guild note:</strong> {getItemNote(build, guildNoteKey(gid))}</p>
                )}
              </div>
            );
          })}
        </div>
      )}
      <p className="plan-rule-note">
        Guild reference: <a href={GUILD_WIKI_URL} target="_blank" rel="noreferrer noopener">{GUILD_WIKI_LABEL}</a>
      </p>
    </div>
  );
}

/**
 * Per-build macro plans: verbatim game-wording lines for the in-game Macro Editor.
 * Planning reference only — the app never executes macros.
 */
export function TeamMacrosPanel({ build, data, index }: { build: Build; data: AppData; index: DataIndexes }) {
  const macros = build.macros ?? [];
  const ctx = { data, index };
  return (
    <div className="plan-panel" data-plan-macros>
      <div className="plan-panel-head">
        <h3>Macros</h3>
        <span className="plan-count-pill">{macros.length} macro{macros.length === 1 ? '' : 's'}</span>
      </div>
      <p className="plan-rule-note">Planning reference — recreate these lines in the in-game Macro Editor. Atlas does not run macros.</p>
      {macros.length === 0 ? (
        <p className="plan-none">No macros planned for this build.</p>
      ) : (
        <div className="plan-macro-list">
          {macros.map((macro) => (
            <div className="plan-macro" key={macro.id}>
              <div className="plan-macro-head">
                <strong>{macro.name.trim() || MACRO_LABELS.title.text}</strong>
                <span className="mini-tag">{macro.lines.length} / {MACRO_MAX_LINES} lines</span>
              </div>
              {macro.lines.length === 0 ? (
                <p className="plan-none">{MACRO_LABELS.emptyMacro.text}</p>
              ) : (
                <ol className="plan-macro-lines">
                  {macro.lines.map((line, i) => {
                    const rendered = renderMacroLine(line, ctx);
                    return (
                      <li key={i} className={rendered.complete ? undefined : 'is-incomplete'}>
                        {rendered.text}
                        {!rendered.complete ? <span className="plan-macro-missing"> (needs {rendered.missing.join(', ')})</span> : null}
                      </li>
                    );
                  })}
                </ol>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Full team reference section (kept for compatibility; composed from the panels above). */
export function TeamRulesSection({ build, data, index, part = 'all' }: { build: Build; data: AppData; index: DataIndexes; part?: 'all' | 'first' | 'second' }) {
  const heading = part === 'second'
    ? 'Team & rules — Relics, cards & Guilds'
    : part === 'first'
      ? 'Team & rules — perks & Anointments'
      : 'Team & rules';
  const sub = part === 'second'
    ? 'Relics, card targets and Guild goals — checked against 2.0 rules.'
    : part === 'first'
      ? 'Specialization, perks and Anointments — checked against 2.0 rules.'
      : 'Specialization, perks, Anointments, Relics, card targets and Guild goals — checked against 2.0 rules.';
  return (
    <section className="plan-section" aria-labelledby="plan-team-title">
      <div className="plan-section-head">
        <div>
          <div className="plan-kicker">Section · Team rules{part === 'second' ? ' (continued)' : ''}</div>
          <h2 id="plan-team-title">{heading}</h2>
          <p className="plan-section-sub">{sub}</p>
        </div>
      </div>
      {part !== 'second' && (<>
        <TeamSpecPanel build={build} data={data} index={index} />
        <TeamPerksPanel build={build} data={data} index={index} />
        <TeamAnointmentsPanel build={build} data={data} index={index} />
      </>)}
      {part !== 'first' && (<>
        <TeamRelicsPanel build={build} data={data} index={index} />
        <TeamCardsPanel build={build} index={index} />
        <TeamGuildsPanel build={build} data={data} />
        <TeamMacrosPanel build={build} data={data} index={index} />
      </>)}
    </section>
  );
}

/** Compact team summary: only selected perks/Anointments/Relics/card and Guild targets. */
export function CompactTeamSummary({ build, data, index }: { build: Build; data: AppData; index: DataIndexes }) {
  const spec = build.specializationId ? index.specById.get(build.specializationId) ?? null : null;
  const perks = selectedPerksInOrder(build, data);
  const cap = anointmentCap(build, data);
  const anoints = build.anointments
    .map((pid) => index.perkById.get(pid) ?? null)
    .filter((p): p is NonNullable<typeof p> => !!p);
  const relics = build.relics
    .filter((rp) => !!rp.relicId)
    .map((rp) => {
      const relic = index.relicById.get(rp.relicId!) ?? null;
      return relic ? { name: relic.name, rank: rp.rank, bearer: rp.bearer } : null;
    })
    .filter((r): r is { name: string; rank: number; bearer: number | null } => !!r);
  const cards = Object.entries(build.cardTargets)
    .filter(([, tier]) => tier > 0)
    .map(([cid, tier]) => {
      const set = index.cardById.get(cid);
      return set ? `${set.family} Tier ${roman(tier)}` : `${cid} Tier ${roman(tier)}`;
    });
  const guilds = Object.entries(build.guildTargets)
    .filter(([, rank]) => rank > 0)
    .map(([gid, rank]) => {
      const guild = data.reference.guilds.find((g) => g.id === gid);
      return `${guild?.name ?? gid} rank ${rank}`;
    });

  const rows: { key: string; label: string; text: string }[] = [];
  rows.push({ key: 'spec', label: 'Specialization', text: spec ? `${spec.name}${spec.isChallenge ? ' (Challenge)' : ''}` : build.specializationId ? 'Unknown specialization' : 'Any specialization' });
  if (perks.length) {
    rows.push({
      key: 'perks',
      label: `Perks (${perks.length})`,
      text: perks.map(({ perk, rank, orderIndex }) => `#${orderIndex + 1} ${perk.name} ${rank}/${perk.ranks}`).join(' · '),
    });
  }
  if (anoints.length) {
    rows.push({
      key: 'anointments',
      label: `Anointments (${build.anointments.length}/${cap})`,
      text: anoints.map((p) => `${p.name} (${p.specName})`).join(' · '),
    });
  }
  if (relics.length) {
    rows.push({
      key: 'relics',
      label: 'Relics',
      text: relics.map((r) => `${r.name} rank ${r.rank}${r.bearer != null ? ` · Slot ${r.bearer + 1}` : ''}`).join(' · '),
    });
  }
  if (cards.length) rows.push({ key: 'cards', label: 'Card targets', text: cards.join(' · ') });
  if (guilds.length) rows.push({ key: 'guilds', label: 'Guild targets', text: guilds.join(' · ') });
  const macroNames = (build.macros ?? []).map((m) => `${m.name.trim() || 'Macro'} (${m.lines.length} / ${MACRO_MAX_LINES} lines)`);
  if (macroNames.length) rows.push({ key: 'macros', label: 'Macros', text: macroNames.join(' · ') });

  return (
    <div className="pb-team-compact">
      {rows.map((row) => (
        <p key={row.key}><strong>{row.label}</strong> <span>{row.text}</span></p>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Sources
// ---------------------------------------------------------------------------

export function claimCitationKey(claim: SourceClaim): string {
  return JSON.stringify([
    claim.kind, claim.label, claim.detail ?? '', claim.evidence ?? '', claim.confidence,
    claim.evidenceUrl ?? '', claim.location ?? '', claim.cost ?? '', claim.prerequisites ?? '',
  ]);
}

/** Global citation number map across all source items (deduped claims get one number). */
export function buildCitationMap(items: SourceItem[]): Map<string, number> {
  const map = new Map<string, number>();
  let next = 1;
  for (const item of items) {
    for (const claim of item.claims) {
      const key = claimCitationKey(claim);
      if (!map.has(key)) {
        map.set(key, next);
        next += 1;
      }
    }
  }
  return map;
}

export function CompactSourceItem({
  item,
  citationNumbers,
}: {
  item: SourceItem;
  citationNumbers?: Map<string, number>;
}) {
  return (
    <div className="plan-source-item is-compact" data-source-key={item.key}>
      <h4 className="plan-source-item-title">{item.title}</h4>
      {item.claims.length === 0 ? (
        <p className="plan-muted-line pb-source-unknown">Unknown — no source recorded for this item in the 2.0 snapshot.</p>
      ) : (
        <ul className="plan-compact-claims">
          {item.claims.map((c, i) => {
            const num = citationNumbers?.get(claimCitationKey(c)) ?? i + 1;
            const source = sourceLabel(c.evidence && c.evidence !== 'none' ? c.evidence : c.confidence);
            return (
              <li key={i} className={`is-${c.confidence}`}>
                <span className="pb-cite-num">[{num}]</span>{' '}
                <strong>{neutralizeWording(c.label)}</strong>
                {c.cost ? ` · ${neutralizeWording(c.cost)}` : ''}
                {c.prerequisites ? ` · Needs: ${neutralizeWording(c.prerequisites)}` : ''}
                <span className="plan-compact-ev"> [{source}]</span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Full source claim card with explicit confidence, evidence and the actual source URL. */
export function FullSourceClaim({ claim, data }: { claim: SourceClaim; data: AppData }) {
  const registry = formatSourceRegistry(evidenceRegistry(data));
  const entry = claim.evidence ? registry.find((s) => s.id === claim.evidence) : undefined;
  const evidenceInput = claim.evidence && claim.evidence !== 'none' ? claim.evidence : claim.confidence;
  const source = sourceLabel(evidenceInput);
  const url = safeSourceUrl(claim.evidenceUrl) ?? entry?.url ?? '';
  const kind = neutralizeWording(EVIDENCE_KINDS[claim.kind] ?? titleCase(claim.kind || 'unknown'));
  const label = neutralizeWording(claim.label);
  const detail = neutralizeWording(claim.detail);
  const location = neutralizeWording(claim.location);
  const cost = neutralizeWording(claim.cost);
  const prerequisites = neutralizeWording(claim.prerequisites);
  return (
    <article className={`claim claim-${claim.confidence} pb-full-claim`}>
      <div className="claim-head">
        <span className="claim-kind">
          {claim.kind === 'realm' || claim.kind === 'exotic' ? <MapPin size={13} /> : claim.kind === 'unknown' ? <Info size={13} /> : <BookOpen size={13} />}
          {kind}
        </span>
        <span className={`conf-badge conf-${claim.confidence}`}>{source}</span>
      </div>
      <div className="claim-label">{label}</div>
      {detail && <p className="claim-detail">{detail}</p>}
      {(location || cost || prerequisites) && (
        <dl className="claim-meta">
          {location && <div><dt><MapPin size={11} />Where</dt><dd>{location}</dd></div>}
          {cost && <div><dt><Coins size={11} />Cost</dt><dd>{cost}</dd></div>}
          {prerequisites && <div><dt><LockKeyhole size={11} />Requires</dt><dd>{prerequisites}</dd></div>}
        </dl>
      )}
      <div className="claim-foot pb-claim-foot">
        {url ? (
          <a href={url} target="_blank" rel="noreferrer noopener" className="evidence-link">
            {entry?.label ?? source} <ExternalLink size={11} aria-hidden="true" />
          </a>
        ) : (
          <span className="evidence-name">{entry?.label ?? (claim.evidence && claim.evidence !== 'none' ? source : 'No source recorded')}</span>
        )}
        {url && <span className="pb-claim-url">{url}</span>}
      </div>
    </article>
  );
}

export function FullSourceItem({ item, data }: { item: SourceItem; data: AppData }) {
  return (
    <div className="plan-source-item is-full" data-source-key={item.key}>
      <h4 className="plan-source-item-title">{item.title}</h4>
      {item.claims.length === 0 ? (
        <div className="source-empty"><Dices size={15} aria-hidden="true" /> Unknown — no source recorded for this item in the 2.0 snapshot.</div>
      ) : (
        <div className="source-list pb-full-claim-list">
          {item.claims.map((c, i) => <FullSourceClaim key={`${c.kind}-${i}`} claim={c} data={data} />)}
        </div>
      )}
    </div>
  );
}

// Compatibility alias used by older markup paths.
export function SourcesSection({ sources, data }: { sources: { party: { slotIndex: number; heading: string; items: SourceItem[] }[]; team: SourceItem[] }; data: AppData }) {
  return (
    <section className="plan-section plan-sources" aria-labelledby="plan-sources-title">
      <div className="plan-section-head">
        <div>
          <div className="plan-kicker">Section · Sources</div>
          <h2 id="plan-sources-title">Sources</h2>
          <p className="plan-section-sub">
            Every selected piece and where it comes from in the 2.0 snapshot. Wiki-sourced claims are marked Wiki; items with no recorded source say Unknown rather than guessing.
          </p>
        </div>
      </div>
      {sources.party.map((group) => (
        <div className="plan-source-group" key={group.slotIndex}>
          <h3 className="plan-source-group-title">Party — {group.heading}</h3>
          {group.items.map((item, idx) => <FullSourceItem key={`${item.key}-${idx}`} item={item} data={data} />)}
        </div>
      ))}
      {sources.team.length > 0 && (
        <div className="plan-source-group">
          <h3 className="plan-source-group-title">Team &amp; rules</h3>
          {sources.team.map((item, idx) => <FullSourceItem key={`${item.key}-${idx}`} item={item} data={data} />)}
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Inline notes editor (uses build.notes — no duplicate free-text store)
// ---------------------------------------------------------------------------

export function InlineNotesEditor({
  notes,
  onSave,
  readOnlyHint,
}: {
  notes: string;
  onSave: (next: string) => void;
  readOnlyHint?: string;
}) {
  const [draft, setDraft] = useState(notes);
  const [editing, setEditing] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  useEffect(() => {
    if (!editing) setDraft(notes);
  }, [notes, editing]);

  const save = () => {
    const next = draft.trim();
    if (next !== notes.trim()) onSave(next);
    setEditing(false);
    setSavedAt(Date.now());
  };
  const cancel = () => {
    setDraft(notes);
    setEditing(false);
  };

  return (
    <div className="pb-notes-editor pb-screen-only" data-notes-editor>
      <div className="pb-notes-editor-head">
        <span className="plan-label">Build notes</span>
        {savedAt && !editing && <span className="pb-notes-saved"><CheckCircle2 size={12} aria-hidden="true" /> Saved to build</span>}
        {readOnlyHint && !editing && <span className="pb-notes-hint">{readOnlyHint}</span>}
      </div>
      {editing ? (
        <>
          <textarea
            className="input pb-notes-textarea"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            rows={4}
            aria-label="Edit build notes"
            placeholder="Pilot notes, turn order, swap instructions…"
          />
          <div className="pb-notes-actions">
            <button type="button" className="btn btn-sm btn-primary" onClick={save}>Save notes</button>
            <button type="button" className="btn btn-sm btn-ghost" onClick={cancel}>Cancel</button>
          </div>
        </>
      ) : (
        <div className="pb-notes-actions">
          <button type="button" className="btn btn-sm" onClick={() => setEditing(true)}>
            {notes.trim() ? 'Edit build notes' : 'Add build notes'}
          </button>
        </div>
      )}
    </div>
  );
}

export { hasArtifactPlan, hasGemPlan, hasNetherPlan, slotIsEmpty };
