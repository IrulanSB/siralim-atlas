import type { AppData, Build, DataIndexes, PartySlot } from '../../lib/types';
import {
  activePerkPoints, effectiveBaseStats, effectiveCreatureClass, fusedTraitId, primaryTraitId,
} from '../../lib/build';
import { selectedPerksInOrder } from '../../lib/perkOrder';
import { CreatureSprite, ClassBadge } from '../../components/ui';

function traitName(index: DataIndexes, traitId: string | null | undefined): string | null {
  if (!traitId) return null;
  return index.traitById.get(traitId)?.name ?? traitId;
}

function spellName(index: DataIndexes, spellId: string | null | undefined): string | null {
  if (!spellId) return null;
  return index.spellById.get(spellId)?.name ?? spellId;
}

function modName(index: DataIndexes, modId: string | null | undefined): string | null {
  if (!modId) return null;
  return index.artModById.get(modId)?.name ?? modId;
}

function propertyName(index: DataIndexes, propId: string | null | undefined): string | null {
  if (!propId) return null;
  return index.gemPropById.get(propId)?.name ?? propId;
}

function hasArtifactContent(slot: PartySlot): boolean {
  const art = slot.artifact;
  return !!art.typeId || art.tier > 1 || art.extraUpgrade || art.spellSlotId != null
    || art.statSlots.some(Boolean) || art.trickSlots.some(Boolean) || slot.artifactTraitId != null;
}

function hasNetherContent(slot: PartySlot): boolean {
  const n = slot.nether;
  return n.enabled || n.rarity > 0 || n.extraGemSlots > 0 || n.traitIds.some(Boolean) || n.spellIds.some(Boolean) || !!n.note?.trim();
}

function gemHasContent(gem: PartySlot['gems'][number]): boolean {
  return !!gem.spellId || gem.tier > 1 || gem.propertyIds.some(Boolean);
}

export interface GuideSlotCardProps {
  slot: PartySlot | undefined;
  slotIndex: number;
  index: DataIndexes;
}

/** Compact PoB-style card for one party slot in a guide stage snapshot. */
export function GuideSlotCard({ slot, slotIndex, index }: GuideSlotCardProps) {
  const slotNo = slotIndex + 1;
  if (!slot || !slot.creatureId) {
    const notes = slot?.notes?.trim();
    return (
      <article className="guide-slot is-empty" data-slot={slotNo}>
        <div className="guide-slot-head">
          <span className="guide-slot-no">Slot {slotNo}</span>
          <span className="guide-slot-empty-label">Empty slot</span>
        </div>
        {notes && <p className="guide-slot-notes">{notes}</p>}
      </article>
    );
  }

  const creature = index.creatureById.get(slot.creatureId) ?? null;
  const fusion = slot.fusionId ? index.creatureById.get(slot.fusionId) ?? null : null;
  const effectiveClass = effectiveCreatureClass(slot, index) ?? creature?.klass ?? null;
  const stats = effectiveBaseStats(slot, index);
  const innateTraitId = primaryTraitId(slot, index) ?? creature?.traitId ?? null;
  const innateTrait = innateTraitId ? index.traitById.get(innateTraitId) ?? null : null;
  const fusedTraitIdValue = fusedTraitId(slot, index);
  const fusedTrait = fusedTraitIdValue ? index.traitById.get(fusedTraitIdValue) ?? null : null;
  const creatureName = creature?.name ?? `Unknown creature (${slot.creatureId})`;
  const art = slot.artifact;
  const artType = art.typeId ? index.artifactTypeById.get(art.typeId) ?? null : null;
  const statSlotNames = art.statSlots.map((id) => modName(index, id));
  const trickSlotNames = art.trickSlots.map((id) => modName(index, id));
  const artifactTrait = traitName(index, slot.artifactTraitId);
  const artifactSpell = spellName(index, art.spellSlotId);
  const gems = slot.gems.map((gem, gi) => ({ gem, gi })).filter(({ gem }) => gemHasContent(gem));
  const nether = slot.nether;
  const netherTraits = nether.traitIds.map((id) => traitName(index, id)).filter(Boolean) as string[];
  const netherSpells = nether.spellIds.map((id) => spellName(index, id)).filter(Boolean) as string[];
  const notes = slot.notes?.trim();

  return (
    <article className="guide-slot" data-slot={slotNo}>
      <header className="guide-slot-head">
        <span className="guide-slot-no">Slot {slotNo}</span>
        <CreatureSprite name={creatureName} sprite={creature?.sprite ?? null} klass={effectiveClass} size="sm" />
        <div className="guide-slot-title">
          <strong className="guide-slot-creature">{creatureName}</strong>
          <span className="guide-slot-sub">
            {effectiveClass && <ClassBadge klass={effectiveClass} />}
            <span>{creature?.race || creature?.family || 'Unknown race'}</span>
            {creature?.family && creature.race && <span>· {creature.family}</span>}
            {fusion && (
              <span className="guide-slot-fusion">
                + fused with <strong>{fusion.name}</strong>
              </span>
            )}
          </span>
        </div>
      </header>

      <div className="guide-slot-traits">
        <div className="guide-trait-line">
          <span className="guide-trait-source">Innate</span>
          <span className="guide-trait-name">{innateTrait?.name ?? creature?.traitName ?? '—'}</span>
          {innateTrait?.text && <span className="guide-trait-text" title={innateTrait.text}>{innateTrait.text}</span>}
        </div>
        {fusion && (
          <div className="guide-trait-line">
            <span className="guide-trait-source">Fused</span>
            <span className="guide-trait-name">{fusedTrait?.name ?? fusion.traitName ?? '—'}</span>
            {fusedTrait?.text && <span className="guide-trait-text" title={fusedTrait.text}>{fusedTrait.text}</span>}
          </div>
        )}
        {slot.fusionId && (
          <div className="guide-slot-fusion-meta">
            Fusion partner {fusion?.name ?? slot.fusionId} · effective class {effectiveClass ?? '—'}
            {stats && (
              <span className="guide-stats" title="Effective base stats after fusion">
                {' '}· HP {stats.health} · ATK {stats.attack} · INT {stats.intelligence} · DEF {stats.defense} · SPD {stats.speed}
              </span>
            )}
          </div>
        )}
        {!slot.fusionId && stats && (
          <div className="guide-slot-fusion-meta">
            Base stats <span className="guide-stats">HP {stats.health} · ATK {stats.attack} · INT {stats.intelligence} · DEF {stats.defense} · SPD {stats.speed}</span>
          </div>
        )}
      </div>

      <div className="guide-slot-section guide-slot-artifact">
        <div className="guide-block-label">Artifact</div>
        {hasArtifactContent(slot) ? (
          <>
            <div className="guide-art-line">
              {artType ? <strong>{artType.name}</strong> : <strong>Artifact</strong>}
              <span>Tier {art.tier}</span>
              {art.extraUpgrade && <span className="guide-chip">Extra upgrade</span>}
              {artType?.trigger && <span className="guide-art-trigger" title={artType.trigger}>{artType.trigger}</span>}
            </div>
            <div className="guide-art-grid">
              <span className="guide-art-label">Stat slots</span>
              <span className="guide-art-value">
                {statSlotNames.some(Boolean)
                  ? statSlotNames.map((name, i) => (name ? <span className="guide-art-slot" key={i}>{name}</span> : null))
                  : <span className="guide-muted">Empty</span>}
              </span>
              <span className="guide-art-label">Trick slots</span>
              <span className="guide-art-value">
                {trickSlotNames.some(Boolean)
                  ? trickSlotNames.map((name, i) => (name ? <span className="guide-art-slot" key={i}>{name}</span> : null))
                  : <span className="guide-muted">Empty</span>}
              </span>
              <span className="guide-art-label">Artifact trait</span>
              <span className="guide-art-value">{artifactTrait ?? <span className="guide-muted">None</span>}</span>
              <span className="guide-art-label">Spell slot</span>
              <span className="guide-art-value">{artifactSpell ?? <span className="guide-muted">Empty</span>}</span>
            </div>
          </>
        ) : (
          <p className="guide-muted">No Artifact planned.</p>
        )}
      </div>

      <div className="guide-slot-section guide-slot-nether">
        <div className="guide-block-label">Nether Stone</div>
        {hasNetherContent(slot) ? (
          <div className="guide-nether">
            <div className="guide-art-line">
              <span>{nether.enabled ? 'Enabled' : 'Blueprint only'}</span>
              <span>Rarity {nether.rarity}</span>
              {nether.extraGemSlots > 0 && <span className="guide-chip">+{nether.extraGemSlots} gem slot{nether.extraGemSlots === 1 ? '' : 's'}</span>}
            </div>
            <div className="guide-nether-lines">
              {netherTraits.length > 0 && <span><em>Traits:</em> {netherTraits.join(', ')}</span>}
              {netherSpells.length > 0 && <span><em>Spells:</em> {netherSpells.join(', ')}</span>}
              {nether.note?.trim() && <span className="guide-muted">{nether.note.trim()}</span>}
            </div>
          </div>
        ) : (
          <p className="guide-muted">Not planned in this stage.</p>
        )}
      </div>

      <div className="guide-slot-section guide-slot-gems">
        <div className="guide-block-label">Spell Gems</div>
        {gems.length > 0 ? (
          <ul className="guide-gem-list">
            {gems.map(({ gem, gi }) => {
              const spell = gem.spellId ? index.spellById.get(gem.spellId) ?? null : null;
              const props = gem.propertyIds.map((id) => propertyName(index, id)).filter(Boolean) as string[];
              return (
                <li className="guide-gem" key={gi}>
                  <span className="guide-gem-no">Gem {gi + 1}</span>
                  <span className="guide-gem-main">
                    <strong>{spell?.name ?? (gem.spellId ? gem.spellId : 'Empty gem slot')}</strong>
                    <span className="guide-gem-meta">
                      <span>Tier {gem.tier}</span>
                      {spell && <span>{spell.klass} · {spell.charges ?? '?'} charges</span>}
                    </span>
                    <span className="guide-gem-props">
                      {props.length > 0
                        ? props.map((name, pi) => <span className="guide-chip" key={pi}>{name}</span>)
                        : <span className="guide-muted">No properties</span>}
                    </span>
                  </span>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="guide-muted">No Spell Gems planned.</p>
        )}
      </div>

      {notes && (
        <p className="guide-slot-notes">
          <span className="guide-art-label">Slot commentary</span> {notes}
        </p>
      )}
    </article>
  );
}

export interface GuideLoadoutProps {
  build: Build;
  index: DataIndexes;
}

export function GuideLoadout({ build, index }: GuideLoadoutProps) {
  const filled = build.party.filter((s) => !!s?.creatureId).length;
  return (
    <section className="guide-section guide-loadout" aria-label="Stage loadout">
      <div className="guide-section-head">
        <h2>Stage loadout</h2>
        <span className="guide-section-meta">{filled}/6 creatures · six party slots</span>
      </div>
      <div className="guide-slots">
        {Array.from({ length: 6 }, (_, i) => (
          <GuideSlotCard key={i} slot={build.party[i]} slotIndex={i} index={index} />
        ))}
      </div>
    </section>
  );
}

export interface GuideTeamSummaryProps {
  build: Build;
  data: AppData;
  index: DataIndexes;
  commentary?: { anointNotes?: string; relicNotes?: string };
}

/** Team rules summary: spec, perks (pick order/ranks/points), anointments, relics, cards, guilds, ascension. */
export function GuideTeamSummary({ build, data, index, commentary }: GuideTeamSummaryProps) {
  const spec = build.specializationId ? index.specById.get(build.specializationId) ?? null : null;
  const perks = selectedPerksInOrder(build, data);
  const spent = activePerkPoints(build, data).spent;
  const anointments = build.anointments.map((id) => {
    const perk = index.perkById.get(id);
    return { id, name: perk?.name ?? id, meta: perk?.specName ?? '', text: perk?.text ?? '' };
  });
  const relics = build.relics
    .filter((r) => !!r.relicId)
    .map((r) => {
      const relic = r.relicId ? index.relicById.get(r.relicId) ?? null : null;
      const bearerCreature = r.bearer != null ? build.party[r.bearer]?.creatureId : null;
      const bearerName = bearerCreature ? index.creatureById.get(bearerCreature)?.name ?? null : null;
      return {
        key: r.id,
        name: relic?.name ?? r.relicId ?? 'Relic',
        bearerLabel: r.bearer != null ? `Slot ${r.bearer + 1}${bearerName ? ` · ${bearerName}` : ''}` : 'No bearer',
        rank: r.rank,
        meta: relic?.statBonus ?? '',
      };
    });
  const cards = Object.entries(build.cardTargets)
    .filter(([, tier]) => typeof tier === 'number' && tier > 0)
    .map(([cardId, tier]) => {
      const card = index.cardById.get(cardId);
      return { key: cardId, name: card?.family ?? cardId, tier };
    });
  const guilds = Object.entries(build.guildTargets)
    .filter(([, rank]) => typeof rank === 'number' && rank > 0)
    .map(([guildId, rank]) => {
      const guild = data.reference.guilds.find((g) => g.id === guildId);
      return { key: guildId, name: guild?.name ?? guildId, rank };
    });
  const ascensionPerks = perks.filter((p) => p.perk.ascension);

  return (
    <section className="guide-section guide-team" aria-label="Team rules">
      <div className="guide-section-head">
        <h2>Team rules</h2>
        <span className="guide-section-meta">
          {perks.length} perk{perks.length === 1 ? '' : 's'} · {spent.toLocaleString('en-US')} pts · {relics.length} relic{relics.length === 1 ? '' : 's'}
        </span>
      </div>
      <div className="guide-team-grid">
        <div className="guide-team-block" data-team="spec">
          <div className="guide-block-label">Specialization</div>
          {spec ? (
            <>
              <div className="guide-team-title"><strong>{spec.name}</strong> <span className="guide-chip">{spec.abbreviation}</span>{spec.isChallenge && <span className="guide-chip">Challenge</span>}</div>
              {spec.description && <p className="guide-team-text">{spec.description}</p>}
            </>
          ) : (
            <p className="guide-muted">{build.specializationId ? `Unknown specialization (${build.specializationId})` : 'No specialization chosen.'}</p>
          )}
        </div>

        <div className="guide-team-block guide-team-perks" data-team="perks">
          <div className="guide-block-label">Perks · pick order ({spent.toLocaleString('en-US')} pts)</div>
          {perks.length > 0 ? (
            <ol className="guide-perk-list">
              {perks.map(({ perk, rank, cost, orderIndex }) => (
                <li key={perk.id} className="guide-perk-item">
                  <span className="guide-perk-order">#{orderIndex + 1}</span>
                  <span className="guide-perk-main">
                    <strong>{perk.name}</strong>
                    {perk.ascension && <span className="guide-chip">Ascension</span>}
                    <span className="guide-perk-meta">Rank {rank}/{perk.ranks} · {cost.toLocaleString('en-US')} pts</span>
                    {perk.text && <span className="guide-perk-text" title={perk.text}>{perk.text}</span>}
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="guide-muted">No perks selected.</p>
          )}
        </div>

        <div className="guide-team-block" data-team="anointments">
          <div className="guide-block-label">Anointments</div>
          {anointments.length > 0 ? (
            <ul className="guide-team-list">
              {anointments.map((a) => (
                <li key={a.id}>
                  <strong>{a.name}</strong>
                  {a.meta && <span className="guide-muted"> · {a.meta}</span>}
                  {a.text && <span className="guide-team-text" title={a.text}> — {a.text}</span>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="guide-muted">No Anointments planned.</p>
          )}
          {commentary?.anointNotes && (
            <p className="guide-team-commentary"><span className="guide-art-label">Anointment notes</span> {commentary.anointNotes}</p>
          )}
        </div>

        <div className="guide-team-block" data-team="relics">
          <div className="guide-block-label">Relics</div>
          {relics.length > 0 ? (
            <ul className="guide-team-list">
              {relics.map((r) => (
                <li key={r.key}>
                  <strong>{r.name}</strong> · rank {r.rank} · {r.bearerLabel}
                  {r.meta && <span className="guide-muted"> · {r.meta}</span>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="guide-muted">No Relics planned.</p>
          )}
          {commentary?.relicNotes && (
            <p className="guide-team-commentary"><span className="guide-art-label">Relic notes</span> {commentary.relicNotes}</p>
          )}
        </div>

        <div className="guide-team-block" data-team="cards">
          <div className="guide-block-label">Card targets</div>
          {cards.length > 0 ? (
            <ul className="guide-team-list">
              {cards.map((c) => <li key={c.key}><strong>{c.name}</strong> · Tier {c.tier}</li>)}
            </ul>
          ) : (
            <p className="guide-muted">No card targets planned.</p>
          )}
        </div>

        <div className="guide-team-block" data-team="guilds">
          <div className="guide-block-label">Guild targets</div>
          {guilds.length > 0 ? (
            <ul className="guide-team-list">
              {guilds.map((g) => <li key={g.key}><strong>{g.name}</strong> · rank {g.rank}</li>)}
            </ul>
          ) : (
            <p className="guide-muted">No Guild targets planned.</p>
          )}
        </div>

        <div className="guide-team-block" data-team="ascension">
          <div className="guide-block-label">Ascension</div>
          {build.ascensionAllSpecs ? (
            <p>Royal Ascension enabled — all non-challenge specs are treated as ascended.</p>
          ) : ascensionPerks.length > 0 ? (
            <p>Ascension perk{ascensionPerks.length === 1 ? '' : 's'} selected: {ascensionPerks.map((p) => p.perk.name).join(', ')}.</p>
          ) : (
            <p className="guide-muted">Not ascended in this stage.</p>
          )}
        </div>
      </div>
    </section>
  );
}
