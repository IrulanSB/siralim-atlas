import { useMemo } from 'react';
import type { ReactNode } from 'react';
import {
  AlertTriangle, Check, Footprints, HardHat, Hexagon, PanelRightClose, PanelRightOpen, Shield as ShieldIcon,
  ShieldCheck, Sparkles, Sword, Trash2, Wand2, XCircle, Hammer,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { AppData, Build, DataIndexes, PartySlot, SharedBuildRecord, ValidationIssue } from '../../lib/types';
import type { SubmissionReceiptStatus } from '../../lib/submissions';
import { buildAcquisitionTasks } from '../../lib/acquisition';
import { summarizeIssues, validateBuild } from '../../lib/build';
import { formatDate, formatNumber } from '../../lib/format';
import { hasGameIcon } from '../../lib/gameIcons';
import { selectedPerksInOrder } from '../../lib/perkOrder';
import { sharedSpecLabel, stageFilterFor } from '../../lib/sharedBuilds';
import { CreatureSprite } from '../../components/ui';
import { GameIcon } from '../../components/GameIcon';
import { InfoTip } from '../../components/InfoTip';
import { ROMAN_SLOTS } from './PartyStrip';
import { ReactionBreakdown, RevisionBadge, VoteBadge } from './SharedCommunity';
import { sharedRecordCredit } from './sharedLibrary';
import { tagLabel, type VoteView } from './communityHelpers';

const ARTIFACT_TYPE_ICONS: Record<string, LucideIcon> = {
  helmet: HardHat,
  sword: Sword,
  staff: Wand2,
  shield: ShieldIcon,
  boots: Footprints,
};

interface SavedOriginView {
  chipLabel: string | null;
  edited: boolean;
  tooltip?: string;
}

function PreviewSection({ title, meta, children, className = '' }: {
  title: string;
  meta?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`bp-sec${className ? ` ${className}` : ''}`} aria-label={title}>
      <header className="bp-sec-head">
        <h4 className="bp-sec-kicker">{title}</h4>
        {meta !== undefined && meta !== null && meta !== '' ? <span className="bp-sec-meta">{meta}</span> : null}
      </header>
      {children}
    </section>
  );
}

function TraitChip({ cap, name, iconId, tone }: {
  cap: string;
  name: string | null | undefined;
  iconId?: string | null;
  tone: 'innate' | 'fused' | 'artifact' | 'nether';
}) {
  if (!name) return null;
  const icon = iconId && hasGameIcon('material', iconId)
    ? <GameIcon kind="material" id={iconId} size={11} decorative />
    : null;
  return (
    <span className={`bp-chip is-${tone}`}>
      {icon}
      <span className="bp-chip-cap">{cap}</span>
      <span className="bp-chip-name">{name}</span>
    </span>
  );
}

function SpellChip({ spellId, spell, cap }: {
  spellId: string;
  spell: { name: string; klass: string } | null | undefined;
  cap?: string;
}) {
  return (
    <span className="bp-chip is-spell">
      <GameIcon kind="class" id={spell?.klass || 'unknown'} size={11} decorative />
      {cap ? <span className="bp-chip-cap">{cap}</span> : null}
      <span className="bp-chip-name">{spell?.name ?? spellId}</span>
    </span>
  );
}

function traitMaterial(index: DataIndexes, traitId: string | null | undefined, fallback?: string | null): string | null {
  if (traitId) {
    const trait = index.traitById.get(traitId);
    if (trait?.materialId || trait?.materialName) return trait.materialId || trait.materialName;
  }
  return fallback ?? null;
}

function PartySection({ build, data, index }: { build: Build; data: AppData; index: DataIndexes }) {
  const filled = build.party.filter((slot) => !!slot?.creatureId).length;
  return (
    <PreviewSection title="Party" meta={`${filled}/6`}>
      <div className="bp-party-grid">
        {Array.from({ length: 6 }, (_, i) => {
          const slot = build.party[i];
          const creature = slot?.creatureId ? index.creatureById.get(slot.creatureId) ?? null : null;
          const fusion = slot?.fusionId ? index.creatureById.get(slot.fusionId) ?? null : null;
          if (!creature || !slot) {
            return (
              <article key={i} className="bp-party-tile is-empty">
                <span className="bp-party-slot">
                  <span className="bp-slot-no">{ROMAN_SLOTS[i]}</span>
                </span>
                <span className="bp-party-empty">{slot?.creatureId ? 'Unknown creature' : 'Empty slot'}</span>
              </article>
            );
          }
          const innateTrait = (creature.traitId ? index.traitById.get(creature.traitId)?.name : null) || creature.traitName || null;
          const fusedTrait = fusion
            ? ((fusion.traitId ? index.traitById.get(fusion.traitId)?.name : null) || fusion.traitName || null)
            : null;
          const artifactTrait = slot.artifactTraitId ? index.traitById.get(slot.artifactTraitId)?.name ?? null : null;
          return (
            <PartyTile
              key={i}
              slotNo={i + 1}
              slot={slot}
              creature={creature}
              fusion={fusion}
              innateTrait={innateTrait}
              fusedTrait={fusedTrait}
              artifactTrait={artifactTrait}
              data={data}
              index={index}
            />
          );
        })}
      </div>
    </PreviewSection>
  );
}

function PartyTile({ slotNo, slot, creature, fusion, innateTrait, fusedTrait, artifactTrait, data, index }: {
  slotNo: number;
  slot: PartySlot;
  creature: { name: string; sprite: string | null; klass: string; traitId?: string; materialId?: string; materialName?: string };
  fusion: { name: string; sprite: string | null; klass: string; traitId?: string; materialId?: string; materialName?: string } | null;
  innateTrait: string | null;
  fusedTrait: string | null;
  artifactTrait: string | null;
  data: AppData | null;
  index: DataIndexes;
}) {
  return (
    <article className={`bp-party-tile${fusion ? ' has-fusion' : ''}`}>
      <div className="bp-party-top">
        <span className="bp-party-slot">
          <span className="bp-slot-no">{ROMAN_SLOTS[slotNo - 1]}</span>
          <GameIcon kind="class" id={creature.klass || 'unknown'} size={12} decorative />
        </span>
        <span className="bp-party-sprites">
          <CreatureSprite name={creature.name} sprite={creature.sprite} klass={creature.klass} size="md" />
          {fusion ? (
            <span className="bp-party-fusion">
              <CreatureSprite name={fusion.name} sprite={fusion.sprite} klass={fusion.klass} size="xs" />
            </span>
          ) : null}
        </span>
        <span className="bp-party-names">
          <strong className="bp-party-name">{creature.name}</strong>
          {fusion ? <span className="bp-party-fusion-name">+ {fusion.name}</span> : <span className="bp-party-no-fusion">No fusion</span>}
        </span>
      </div>
      <div className="bp-party-traits">
        <TraitChip cap="Innate" name={innateTrait} iconId={traitMaterial(index, creature.traitId, creature.materialId || creature.materialName)} tone="innate" />
        {fusion ? (
          <TraitChip cap="Fused" name={fusedTrait} iconId={traitMaterial(index, fusion.traitId, fusion.materialId || fusion.materialName)} tone="fused" />
        ) : null}
        {slot.artifactTraitId ? (
          <TraitChip cap="Artifact" name={artifactTrait ?? slot.artifactTraitId} iconId={traitMaterial(index, slot.artifactTraitId)} tone="artifact" />
        ) : null}
        {slot.personality ? <PersonalityChip personalityId={slot.personality} data={data} /> : null}
      </div>
    </article>
  );
}

function PersonalityChip({ personalityId, data }: { personalityId: string; data: AppData | null }) {
  const rule = data?.rules.personalities?.find((p) => p.id === personalityId) ?? null;
  const name = rule?.name ?? personalityId.replace(/^personality:/, '');
  return (
    <span className="bp-chip is-personality">
      {rule ? <GameIcon kind="stat" id={rule.boostStat} size={11} decorative /> : null}
      <span className="bp-chip-cap">Pers</span>
      <span className="bp-chip-name">{name}</span>
    </span>
  );
}

function ArtifactsSection({ build, index }: { build: Build; index: DataIndexes }) {
  const rows: {
    slotNo: number;
    owner: string;
    typeId: string | null;
    typeName: string | null;
    typeMeta: string | null;
    tier: number;
    extraUpgrade: boolean;
    statMods: { id: string; name: string; category: string; stats: string[]; materialName: string }[];
    trickMods: { id: string; name: string; category: string; stats: string[]; materialName: string }[];
    trait: { id: string; name: string; materialId?: string; materialName?: string } | null;
    spell: { id: string; name: string; klass: string } | null;
  }[] = [];
  build.party.forEach((slot, i) => {
    if (!slot?.creatureId) return;
    const creature = index.creatureById.get(slot.creatureId) ?? null;
    const art = slot.artifact;
    if (!art) return;
    const artType = art.typeId ? index.artifactTypeById.get(art.typeId) ?? null : null;
    const statMods = art.statSlots
      .filter((id): id is string => !!id)
      .map((id) => index.artModById.get(id) ?? { id, name: id, category: 'stat', stats: [], materialName: '' });
    const trickMods = art.trickSlots
      .filter((id): id is string => !!id)
      .map((id) => index.artModById.get(id) ?? { id, name: id, category: 'trick', stats: [], materialName: '' });
    const trait = slot.artifactTraitId ? index.traitById.get(slot.artifactTraitId) ?? null : null;
    const spell = art.spellSlotId ? index.spellById.get(art.spellSlotId) ?? null : null;
    const planned = !!art.typeId || art.tier > 1 || !!art.extraUpgrade || !!slot.artifactTraitId
      || statMods.length > 0 || trickMods.length > 0 || !!art.spellSlotId;
    if (!planned) return;
    rows.push({
      slotNo: i + 1,
      owner: creature?.name ?? 'Unknown creature',
      typeId: art.typeId,
      typeName: artType?.name ?? null,
      typeMeta: artType ? `${artType.stat} · ${artType.proc}% ${artType.trigger.toLowerCase()}` : null,
      tier: art.tier,
      extraUpgrade: !!art.extraUpgrade,
      statMods,
      trickMods,
      trait: trait ? { id: trait.id, name: trait.name, materialId: trait.materialId, materialName: trait.materialName } : (slot.artifactTraitId ? { id: slot.artifactTraitId, name: slot.artifactTraitId } : null),
      spell: spell ? { id: spell.id, name: spell.name, klass: spell.klass } : (art.spellSlotId ? { id: art.spellSlotId, name: art.spellSlotId, klass: 'unknown' } : null),
    });
  });
  return (
    <PreviewSection title="Artifacts" meta={rows.length > 0 ? `${rows.length} planned` : undefined}>
      {rows.length === 0 ? <p className="bp-muted">No artifacts planned.</p> : (
        <div className="bp-item-list">
          {rows.map((row) => {
            const TypeIcon = row.typeId ? ARTIFACT_TYPE_ICONS[row.typeId] ?? Hammer : Hammer;
            return (
              <div className="bp-item-row" key={row.slotNo}>
                <span className="bp-item-slot" aria-hidden="true">{ROMAN_SLOTS[row.slotNo - 1]}</span>
                <span className="bp-item-ico" aria-hidden="true"><TypeIcon size={15} /></span>
                <div className="bp-item-main">
                  <div className="bp-item-head">
                    <span className="bp-item-title">{row.typeName ?? 'Artifact'}</span>
                    <span className="bp-mini-tag">T{row.tier}{row.extraUpgrade ? '+' : ''}</span>
                    {row.typeMeta ? <span className="bp-item-inline">{row.typeMeta}</span> : null}
                  </div>
                  <div className="bp-item-sub">{row.owner}</div>
                  <div className="bp-chips">
                    {row.statMods.map((mod) => (
                      <ArtModChip key={`stat-${mod.id}`} cap="Stat" mod={mod} />
                    ))}
                    {row.trickMods.map((mod) => (
                      <ArtModChip key={`trick-${mod.id}`} cap="Trick" mod={mod} />
                    ))}
                    {row.trait ? <TraitChip cap="Trait" name={row.trait.name} iconId={traitMaterial(index, row.trait.id, row.trait.materialId || row.trait.materialName)} tone="artifact" /> : null}
                    {row.spell ? <SpellChip spellId={row.spell.id} spell={row.spell} cap="Spell" /> : null}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </PreviewSection>
  );
}

function ArtModChip({ cap, mod }: { cap: string; mod: { name: string; category: string; stats: string[]; materialName: string } }) {
  const stat = mod.category === 'stat' ? mod.stats[0] : null;
  const icon = stat && hasGameIcon('stat', stat)
    ? <GameIcon kind="stat" id={stat} size={11} decorative />
    : (mod.materialName && hasGameIcon('material', mod.materialName)
      ? <GameIcon kind="material" id={mod.materialName} size={11} decorative />
      : null);
  return (
    <span className="bp-chip">
      {icon}
      <span className="bp-chip-cap">{cap}</span>
      <span className="bp-chip-name">{mod.name}</span>
    </span>
  );
}

function NetherSection({ build, index }: { build: Build; index: DataIndexes }) {
  const rows: {
    slotNo: number;
    owner: string;
    rarity: number;
    extraGemSlots: number;
    note: string;
    traits: string[];
    spells: string[];
  }[] = [];
  build.party.forEach((slot, i) => {
    if (!slot?.creatureId || !slot.nether?.enabled) return;
    const creature = index.creatureById.get(slot.creatureId) ?? null;
    rows.push({
      slotNo: i + 1,
      owner: creature?.name ?? 'Unknown creature',
      rarity: Math.max(0, Math.round(slot.nether.rarity ?? 0)),
      extraGemSlots: Math.max(0, Math.round(slot.nether.extraGemSlots ?? 0)),
      note: (slot.nether.note ?? '').trim(),
      traits: (slot.nether.traitIds ?? []).filter((id): id is string => !!id),
      spells: (slot.nether.spellIds ?? []).filter((id): id is string => !!id),
    });
  });
  return (
    <PreviewSection title="Netherstones" meta={rows.length > 0 ? `${rows.length} active` : undefined}>
      {rows.length === 0 ? <p className="bp-muted">No Netherstones enabled.</p> : (
        <div className="bp-item-list">
          {rows.map((row) => (
            <div className="bp-item-row" key={row.slotNo}>
              <span className="bp-item-slot" aria-hidden="true">{ROMAN_SLOTS[row.slotNo - 1]}</span>
              <span className="bp-item-ico is-nether" aria-hidden="true"><Hexagon size={15} /></span>
              <div className="bp-item-main">
                <div className="bp-item-head">
                  <span className="bp-item-title">{row.owner}</span>
                  <span className="bp-mini-tag">Rarity {formatNumber(row.rarity)}</span>
                  {row.extraGemSlots > 0 ? <span className="bp-mini-tag is-gold">+{row.extraGemSlots} gem slots</span> : null}
                </div>
                {(row.traits.length > 0 || row.spells.length > 0) ? (
                  <div className="bp-chips">
                    {row.traits.map((id) => {
                      const trait = index.traitById.get(id);
                      return (
                        <TraitChip
                          key={`t-${id}`}
                          cap="Trait"
                          name={trait?.name ?? id}
                          iconId={trait ? traitMaterial(index, trait.id, trait.materialId || trait.materialName) : null}
                          tone="nether"
                        />
                      );
                    })}
                    {row.spells.map((id) => {
                      const spell = index.spellById.get(id) ?? null;
                      return <SpellChip key={`s-${id}`} spellId={id} spell={spell} />;
                    })}
                  </div>
                ) : <div className="bp-item-sub">No trait or spell targets.</div>}
                {row.note ? <p className="bp-item-note">{row.note}</p> : null}
              </div>
            </div>
          ))}
        </div>
      )}
    </PreviewSection>
  );
}

function GemsSection({ build, index }: { build: Build; index: DataIndexes }) {
  const blocks: {
    slotNo: number;
    owner: string;
    gems: { key: string; spellId: string; spell: { name: string; klass: string } | null; tier: number; props: { id: string; name: string; god: string }[] }[];
  }[] = [];
  let total = 0;
  build.party.forEach((slot, i) => {
    if (!slot?.creatureId) return;
    const creature = index.creatureById.get(slot.creatureId) ?? null;
    const gems = (slot.gems ?? [])
      .filter((gem) => !!gem.spellId)
      .map((gem, gi) => {
        const spell = index.spellById.get(gem.spellId!) ?? null;
        const props = (gem.propertyIds ?? [])
          .filter((id): id is string => !!id)
          .map((id) => {
            const prop = index.gemPropById.get(id);
            return { id, name: prop?.name ?? id, god: prop?.god ?? '' };
          });
        return { key: `${gem.spellId}-${gi}`, spellId: gem.spellId!, spell: spell ? { name: spell.name, klass: spell.klass } : null, tier: gem.tier, props };
      });
    if (gems.length === 0) return;
    total += gems.length;
    blocks.push({ slotNo: i + 1, owner: creature?.name ?? 'Unknown creature', gems });
  });
  return (
    <PreviewSection title="Spell Gems" meta={total > 0 ? `${total} socketed` : undefined}>
      {blocks.length === 0 ? <p className="bp-muted">No Spell Gems socketed.</p> : (
        <div className="bp-gem-blocks">
          {blocks.map((block) => (
            <div className="bp-gem-block" key={block.slotNo}>
              <div className="bp-gem-owner">
                <span className="bp-item-slot" aria-hidden="true">{ROMAN_SLOTS[block.slotNo - 1]}</span>
                <span>{block.owner}</span>
              </div>
              <div className="bp-gem-list">
                {block.gems.map((gem) => (
                  <div className="bp-gem" key={gem.key}>
                    <div className="bp-gem-head">
                      <GameIcon kind="class" id={gem.spell?.klass || 'unknown'} size={13} decorative />
                      <span className="bp-gem-name">{gem.spell?.name ?? gem.spellId}</span>
                      <span className="bp-mini-tag">T{gem.tier}</span>
                    </div>
                    {gem.props.length > 0 ? (
                      <div className="bp-chips">
                        {gem.props.map((prop) => (
                          <span className="bp-chip is-prop" key={prop.id}>
                            {prop.god ? <GameIcon kind="emblem" id={prop.god} size={11} decorative /> : null}
                            <span className="bp-chip-name">{prop.name}</span>
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </PreviewSection>
  );
}

function RelicsSection({ build, index }: { build: Build; index: DataIndexes }) {
  const planned = (build.relics ?? []).filter((rp) => !!rp.relicId);
  return (
    <PreviewSection title="Relics" meta={planned.length > 0 ? `${planned.length} planned` : undefined}>
      {planned.length === 0 ? <p className="bp-muted">No Relics planned.</p> : (
        <div className="bp-item-list">
          {planned.map((rp) => {
            const relic = index.relicById.get(rp.relicId!) ?? null;
            const rank = Math.max(1, Math.min(100, Math.round(rp.rank || 1)));
            const bearerSlot = rp.bearer != null ? build.party[rp.bearer] : null;
            const bearer = bearerSlot?.creatureId ? index.creatureById.get(bearerSlot.creatureId) ?? null : null;
            const bearerLabel = rp.bearer == null
              ? 'Unattuned'
              : bearer
                ? `Slot ${ROMAN_SLOTS[rp.bearer] ?? rp.bearer + 1} · ${bearer.name}`
                : `Slot ${(rp.bearer ?? 0) + 1} · Empty`;
            return (
              <div className="bp-item-row" key={rp.id}>
                <span className="bp-item-ico is-relic" aria-hidden="true">
                  <GameIcon kind="relic" id={relic?.id ?? rp.relicId!} size={24} decorative />
                </span>
                <div className="bp-item-main">
                  <div className="bp-item-head">
                    <span className="bp-item-title">{relic?.name ?? rp.relicId}</span>
                    <span className="bp-mini-tag">R{rank}</span>
                  </div>
                  <div className="bp-item-sub">{bearerLabel}{relic?.statBonus ? ` · +${relic.statBonus}` : ''}</div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </PreviewSection>
  );
}

function CardsSection({ build, index }: { build: Build; index: DataIndexes }) {
  const entries = Object.entries(build.cardTargets ?? {})
    .filter(([, tier]) => (tier ?? 0) > 0)
    .map(([id, tier]) => {
      const set = index.cardById.get(id) ?? null;
      const safeTier = Math.max(0, Math.min(3, Math.round(tier ?? 0)));
      return { id, name: set?.family ?? id, tier: safeTier };
    });
  return (
    <PreviewSection title="Cards" meta={entries.length > 0 ? `${entries.length} set${entries.length === 1 ? '' : 's'}` : undefined}>
      {entries.length === 0 ? <p className="bp-muted">No card sets targeted.</p> : (
        <div className="bp-mini-grid">
          {entries.map((entry) => (
            <div className="bp-mini-tile" key={entry.id}>
              <span className="bp-mini-ico" aria-hidden="true"><GameIcon kind="emblem" id="card" size={16} decorative /></span>
              <span className="bp-mini-main">
                <span className="bp-mini-name">{entry.name}</span>
                <span className="bp-mini-sub">Tier {['', 'I', 'II', 'III'][entry.tier] ?? entry.tier}</span>
              </span>
            </div>
          ))}
        </div>
      )}
    </PreviewSection>
  );
}

function GuildsSection({ build, data }: { build: Build; data: AppData }) {
  const entries = Object.entries(build.guildTargets ?? {})
    .filter(([, rank]) => (rank ?? 0) > 0)
    .map(([id, rank]) => {
      const guild = data.reference.guilds.find((g) => g.id === id) ?? null;
      const safeRank = Math.max(0, Math.min(50, Math.round(rank ?? 0)));
      return { id, name: guild?.name ?? id, currency: (guild?.currency ?? 'Brimstone').toLowerCase(), rank: safeRank };
    });
  return (
    <PreviewSection title="Guilds" meta={entries.length > 0 ? `${entries.length} targeted` : undefined}>
      {entries.length === 0 ? <p className="bp-muted">No Guild targets.</p> : (
        <div className="bp-mini-grid">
          {entries.map((entry) => (
            <div className="bp-mini-tile" key={entry.id}>
              <span className="bp-mini-ico" aria-hidden="true">
                <GameIcon kind="resource" id={entry.currency} size={16} decorative />
              </span>
              <span className="bp-mini-main">
                <span className="bp-mini-name">{entry.name}</span>
                <span className="bp-mini-sub">Rank {entry.rank} / 50</span>
              </span>
            </div>
          ))}
        </div>
      )}
    </PreviewSection>
  );
}

function SpecPerksSection({ build, data, index, specName }: {
  build: Build;
  data: AppData;
  index: DataIndexes;
  specName: string;
}) {
  const ranked = selectedPerksInOrder(build, data);
  const anointmentIds = (build.anointments ?? []).filter(Boolean);
  const anointed = new Set(anointmentIds);
  return (
    <PreviewSection title="Spec & perks" meta={specName}>
      {ranked.length > 0 ? (
        <div className="bp-chips bp-perk-chips">
          {ranked.map(({ perk, rank, orderIndex }) => (
            <span key={perk.id} className={`bp-chip is-perk${anointed.has(perk.id) ? ' is-anointed' : ''}`}>
              <span className="bp-chip-rank">{orderIndex + 1}</span>
              <span className="bp-chip-name">{perk.name}</span>
              <span className="bp-chip-val">{rank}/{perk.ranks}</span>
            </span>
          ))}
        </div>
      ) : <p className="bp-muted">No perks ranked.</p>}
      <div className="bp-subrow">
        <span className="bp-subcap">Anointments</span>
        {anointmentIds.length > 0 ? (
          <div className="bp-chips">
            {anointmentIds.map((id) => (
              <span key={id} className="bp-chip is-anointment">
                <span className="bp-chip-name">{index.perkById.get(id)?.name ?? id.replace(/^perk:/, '')}</span>
              </span>
            ))}
          </div>
        ) : <span className="bp-muted-inline">None</span>}
      </div>
    </PreviewSection>
  );
}

function NotesSection({ build }: { build: Build }) {
  const notes = (build.notes ?? '').trim();
  return (
    <PreviewSection title="Notes">
      {notes ? <p className="bp-prose bp-notes">{notes}</p> : <p className="bp-muted">No notes.</p>}
    </PreviewSection>
  );
}

function ChecksSection({ issues }: { issues: ValidationIssue[] }) {
  const sum = useMemo(() => summarizeIssues(issues), [issues]);
  const order: Record<string, number> = { error: 0, warning: 1, info: 2 };
  const top = [...issues].sort((a, b) => (order[a.severity] ?? 3) - (order[b.severity] ?? 3)).slice(0, 4);
  return (
    <PreviewSection
      title="Checks"
      meta={issues.length > 0 ? `${issues.length} issue${issues.length === 1 ? '' : 's'}` : undefined}
    >
      <div className="bp-badges">
        {sum.error > 0 ? (
          <span className="bp-badge is-danger"><XCircle size={10} aria-hidden="true" /> {sum.error} error{sum.error === 1 ? '' : 's'}</span>
        ) : (
          <span className="bp-badge is-ok"><Check size={10} aria-hidden="true" /> No errors</span>
        )}
        {sum.warning > 0 ? <span className="bp-badge is-warn"><AlertTriangle size={10} aria-hidden="true" /> {sum.warning} warning{sum.warning === 1 ? '' : 's'}</span> : null}
        {sum.info > 0 ? <span className="bp-badge is-info">{sum.info} info</span> : null}
      </div>
      {top.length > 0 ? (
        <ul className="bp-issues">
          {top.map((issue) => (
            <li key={issue.id} className={`bp-issue is-${issue.severity}`}>
              <span className="bp-issue-sev">{issue.severity === 'error' ? 'Error' : issue.severity === 'warning' ? 'Warning' : 'Info'}</span>
              <span className="bp-issue-msg">{issue.message}</span>
            </li>
          ))}
        </ul>
      ) : <p className="bp-muted">No legality issues.</p>}
    </PreviewSection>
  );
}

function AcquisitionSection({ build, data, index }: { build: Build; data: AppData; index: DataIndexes }) {
  const tasks = useMemo(() => buildAcquisitionTasks(build, data, index), [build, data, index]);
  const doneSet = useMemo(() => new Set(build.acquisitionDone ?? []), [build.acquisitionDone]);
  const total = tasks.length;
  const done = tasks.filter((task) => doneSet.has(task.id)).length;
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  return (
    <PreviewSection title="Acquisition" meta={total > 0 ? `${done}/${total}` : undefined}>
      {total === 0 ? <p className="bp-muted">No acquisition tasks.</p> : (
        <div className="bp-acq">
          <div className="bp-acq-head">
            <span className="bp-acq-label">Checklist progress</span>
            <strong>{done} / {total} ({pct}%)</strong>
          </div>
          <div
            className="bp-acq-bar"
            role="progressbar"
            aria-label="Acquisition checklist progress"
            aria-valuemin={0}
            aria-valuemax={total}
            aria-valuenow={done}
          >
            <span style={{ width: `${pct}%` }} />
          </div>
        </div>
      )}
    </PreviewSection>
  );
}

function BuildSheet({ build, data, index, issues, specName }: {
  build: Build;
  data: AppData;
  index: DataIndexes;
  issues: ValidationIssue[];
  specName: string;
}) {
  return (
    <>
      <PartySection build={build} data={data} index={index} />
      <ArtifactsSection build={build} index={index} />
      <NetherSection build={build} index={index} />
      <GemsSection build={build} index={index} />
      <RelicsSection build={build} index={index} />
      <CardsSection build={build} index={index} />
      <GuildsSection build={build} data={data} />
      <SpecPerksSection build={build} data={data} index={index} specName={specName} />
      <NotesSection build={build} />
      <ChecksSection issues={issues} />
      <AcquisitionSection build={build} data={data} index={index} />
    </>
  );
}

export interface SavedPreviewProps {
  build: Build;
  data: AppData;
  index: DataIndexes;
  originInfo?: SavedOriginView | null;
  submissionStatus?: SubmissionReceiptStatus | 'In review' | 'Approved' | 'Needs changes' | 'Declined' | null;
  /** Header kicker; defaults to "Saved build". Curated showcase pages pass their own label. */
  kicker?: string;
}

export function SavedBuildPreviewBody({ build, data, index, originInfo = null, submissionStatus = null, kicker = 'Saved build' }: SavedPreviewProps) {
  const issues = useMemo(() => validateBuild(build, data, index), [build, data, index]);
  const sum = useMemo(() => summarizeIssues(issues), [issues]);
  const spec = build.specializationId ? index.specById.get(build.specializationId) ?? null : null;
  const specId = spec?.id ?? build.specializationId ?? null;
  const specName = spec?.name ?? 'No specialization';
  const statusKey = String(submissionStatus ?? '').toLowerCase().replace(/\s+/g, '-');
  const statusTone = statusKey ? `is-${statusKey === 'in-review' ? 'in-review' : statusKey}` : '';
  return (
    <div className="bp-body">
      <header className="bp-head">
        <span className="bp-head-seal" aria-hidden="true">
          <GameIcon kind="spec" id={specId || 'spec:deprived'} size={30} decorative />
        </span>
        <div className="bp-head-main">
          <span className="bp-kicker">{kicker}</span>
          <h3 className="bp-title">{build.name}</h3>
          <div className="bp-sub">
            <span>{specName}</span>
            <span className="bp-sep" aria-hidden="true">·</span>
            <span>Updated {formatDate(build.updatedAt)}</span>
          </div>
          <div className="bp-badges">
            {sum.error > 0 ? (
              <span className="bp-badge is-danger"><XCircle size={10} aria-hidden="true" /> {sum.error} error{sum.error === 1 ? '' : 's'}</span>
            ) : (
              <span className="bp-badge is-ok"><Check size={10} aria-hidden="true" /> No errors</span>
            )}
            {sum.warning > 0 ? (
              <span className="bp-badge is-warn"><AlertTriangle size={10} aria-hidden="true" /> {sum.warning} warning{sum.warning === 1 ? '' : 's'}</span>
            ) : null}
            {submissionStatus ? (
              <span className={`bp-badge is-sub ${statusTone}`}>
                <ShieldCheck size={10} aria-hidden="true" /> {submissionStatus}
              </span>
            ) : null}
            {originInfo?.chipLabel ? (
              <span className="bp-badge is-gold"><Sparkles size={10} aria-hidden="true" /> {originInfo.chipLabel}</span>
            ) : null}
            {originInfo?.edited ? <span className="bp-badge is-warn">Locally edited</span> : null}
          </div>
        </div>
      </header>
      <BuildSheet build={build} data={data} index={index} issues={issues} specName={specName} />
    </div>
  );
}

export interface SharedPreviewProps {
  rec: SharedBuildRecord;
  data: AppData;
  index: DataIndexes;
  vote?: VoteView | null;
}

export function SharedBuildPreviewBody({ rec, data, index, vote = null }: SharedPreviewProps) {
  const build = rec.build ?? null;
  const issues = useMemo(
    () => (build && Array.isArray(build.party) ? validateBuild(build, data, index) : []),
    [build, data, index],
  );
  const specId = rec.specId ?? build?.specializationId ?? null;
  const specName = sharedSpecLabel(rec);
  const credit = sharedRecordCredit(rec);
  const stageInfo = stageFilterFor(rec.stage);
  const stageLabel = rec.stageLabel || stageInfo.label || rec.stage;
  const approvedDate = rec.approvedAt || rec.reviewedAt || '';
  const tags = (rec.tags ?? []).filter((tag): tag is string => typeof tag === 'string' && tag.trim().length > 0);
  const summary = (rec.description ?? '').trim();
  const strategy = (rec.setup ?? '').trim();
  return (
    <div className="bp-body">
      <header className="bp-head">
        <span className="bp-head-seal" aria-hidden="true">
          <GameIcon kind="spec" id={specId || 'spec:deprived'} size={30} decorative />
        </span>
        <div className="bp-head-main">
          <span className="bp-kicker">Shared build</span>
          <h3 className="bp-title">{rec.name}</h3>
          <div className="bp-sub">
            <span>{specName}</span>
            <span className="bp-sep" aria-hidden="true">·</span>
            <span className={`stage-tag stage-${stageInfo.id}`}>{stageLabel}</span>
            {rec.rd != null ? (
              <>
                <span className="bp-sep" aria-hidden="true">·</span>
                <span className="depth-tag"><span className="sr-only">Reported Realm Depth </span>RD {rec.rd}</span>
              </>
            ) : null}
          </div>
          <div className="bp-sub bp-sub-meta">
            <span className="shared-credit" data-shared-credit={credit.source}>By {credit.name}</span>
            {approvedDate ? (
              <>
                <span className="bp-sep" aria-hidden="true">·</span>
                <span>Approved {formatDate(approvedDate)}</span>
              </>
            ) : null}
          </div>
          <div className="bp-badges">
            <span className="bp-badge is-ok"><ShieldCheck size={10} aria-hidden="true" /> Approved</span>
            <RevisionBadge rec={rec} />
            {rec.experimental ? <span className="shared-exp-tag">Experimental</span> : null}
            {tags.map((tag) => <span className="shared-tag" key={tag}>{tagLabel(tag)}</span>)}
          </div>
          <div className="bp-vote-block">
            <VoteBadge vote={vote} />
            {vote ? <ReactionBreakdown vote={vote} className="bp-vote-breakdown" /> : <span className="bp-muted-inline">No votes yet</span>}
          </div>
        </div>
      </header>
      {summary ? (
        <PreviewSection title="Summary">
          <p className="bp-prose">{summary}</p>
        </PreviewSection>
      ) : null}
      {strategy ? (
        <PreviewSection title="Strategy">
          <p className="bp-prose">{strategy}</p>
        </PreviewSection>
      ) : null}
      {build ? (
        <BuildSheet build={build} data={data} index={index} issues={issues} specName={specName} />
      ) : (
        <p className="bp-muted">No readable build data.</p>
      )}
    </div>
  );
}

export interface PreviewRailProps {
  collapsed: boolean;
  onExpand: () => void;
  onCollapse: () => void;
  label?: string;
  footer?: ReactNode;
  children: ReactNode;
}

/** Sticky collapsible preview rail chrome matching the Codex/Compare rails. */
export function PreviewRail({
  collapsed, onExpand, onCollapse, label = 'Build preview', footer, children,
}: PreviewRailProps) {
  return (
    <aside className={`builds-rail-pane${collapsed ? ' is-collapsed' : ''}`} aria-label={label}>
      {collapsed ? (
        <div className="builds-rail-collapsed">
          <button
            type="button"
            className="builds-rail-expand"
            onClick={onExpand}
            aria-label={`Show ${label.toLowerCase()} rail`}
            aria-expanded={false}
            aria-controls="builds-rail-detail"
          >
            <PanelRightOpen size={14} aria-hidden="true" />
            <span>Preview</span>
          </button>
          <InfoTip content="Show the build preview rail" label="Build preview rail help" />
        </div>
      ) : (
        <>
          <div className="builds-rail-bar">
            <span className="builds-rail-bar-label">Preview</span>
            <InfoTip content="Hide the preview rail. Selecting a row opens it again." label="Build preview rail help" />
            <button
              type="button"
              className="icon-btn builds-rail-toggle"
              onClick={onCollapse}
              aria-label="Hide build preview rail"
              aria-expanded={true}
              aria-controls="builds-rail-detail"
            >
              <PanelRightClose size={14} aria-hidden="true" />
            </button>
          </div>
          <div id="builds-rail-detail" className="builds-rail-body">
            {children}
          </div>
          {footer ? <div className="builds-rail-foot">{footer}</div> : null}
        </>
      )}
    </aside>
  );
}
