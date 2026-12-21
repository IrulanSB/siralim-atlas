/* Result lists and grids for each Codex category.
   Every result item is one <button> built from phrasing elements so the whole row/card is a
   single keyboard-reachable target; group headers are plain non-interactive elements. */
import type { CSSProperties } from 'react';
import { Anvil, ChevronRight, Compass, Gem, Star } from 'lucide-react';
import { ClassBadge, CreatureSprite } from '../../components/ui';
import { classColor, formatNumber } from '../../lib/format';
import type { ArtifactMod, CardSet, Creature, GemProp, Perk, Relic, Spec, Spell, Trait } from '../../lib/types';
import { creatureHasStats, firstLetter } from './codexSearch';
import { CodexSourceCount, Highlight, PerkBadges, SlotTags } from './CodexBits';
import { spellFacts } from '../../lib/sim/effectTaxonomy';
import { spellCoverageBadge, spellKindBadge, spellRoleBadges } from '../../lib/spellFilters';
import {
  artifactGroupLabel, artifactModGroup, artifactSlotLabel, formatTraitOwnerCell, hashHue, humanizeTag,
  isDuplicateEffectText, perkRankLabel, specStamp, tierLabel, traitOwnerInfo,
  type ArtifactGroup, type DetailRef,
} from './codexUtils';

export interface ResultListProps<T> {
  items: T[];
  tokens: readonly string[];
  favorites: ReadonlySet<string>;
  onOpen: (ref: DetailRef) => void;
}

export type ResultRow<T> =
  | { type: 'group'; key: string; label: string; meta?: string }
  | { type: 'statless'; key: string; label: string; count: number; note?: string; onToggle?: () => void; toggleLabel?: string }
  | { type: 'item'; key: string; item: T };

/** Small stagger used by the entrance animation; capped so long lists never crawl. */
export function stagger(index: number): CSSProperties {
  return { '--i': Math.min(index, 11) } as CSSProperties;
}

function FavMark() {
  return (
    <span className="codex-fav-ind" title="Favorite">
      <Star size={12} fill="currentColor" aria-hidden="true" />
      <span className="sr-only">Favorite</span>
    </span>
  );
}

function GroupHead({ label, meta }: { label: string; meta?: string }) {
  return (
    <div className="codex-grouphead" role="presentation">
      <span className="codex-grouphead-label">{label}</span>
      {meta && <span className="codex-grouphead-meta">{meta}</span>}
    </div>
  );
}

function StatlessHead({
  label, count, note, onToggle, toggleLabel,
}: { label: string; count: number; note?: string; onToggle?: () => void; toggleLabel?: string }) {
  return (
    <div className="codex-grouphead is-statless" role="note">
      <span className="codex-grouphead-label">
        {label}
        <span className="codex-grouphead-count">{formatNumber(count)}</span>
      </span>
      {note && <span className="codex-grouphead-meta">{note}</span>}
      {onToggle && (
        <button type="button" className="chip codex-chip codex-grouphead-toggle" onClick={onToggle}>
          {toggleLabel ?? 'Hide'}
        </button>
      )}
    </div>
  );
}

const MINI_STATS: ReadonlyArray<{ key: 'health' | 'attack' | 'intelligence' | 'defense' | 'speed'; label: string }> = [
  { key: 'health', label: 'HP' },
  { key: 'attack', label: 'ATK' },
  { key: 'intelligence', label: 'INT' },
  { key: 'defense', label: 'DEF' },
  { key: 'speed', label: 'SPD' },
];

/* ------------------------------------------------------------------ */
/* Creatures                                                            */
/* ------------------------------------------------------------------ */

interface CreatureResultsProps {
  rows: ResultRow<Creature>[];
  tokens: readonly string[];
  favorites: ReadonlySet<string>;
  onOpen: (ref: DetailRef) => void;
}

export function CreatureResults({ rows, tokens, favorites, onOpen }: CreatureResultsProps) {
  let itemIndex = 0;
  return (
    <div className="codex-list codex-creature-list">
      {rows.map((row) => {
        if (row.type === 'group') return <GroupHead key={row.key} label={row.label} meta={row.meta} />;
        if (row.type === 'statless') {
          return (
            <StatlessHead
              key={row.key}
              label={row.label}
              count={row.count}
              note={row.note}
              onToggle={row.onToggle}
              toggleLabel={row.toggleLabel}
            />
          );
        }
        const creature = row.item;
        const index = itemIndex;
        itemIndex += 1;
        const stats = creatureHasStats(creature) ? creature.baseStats : null;
        const accent = creature.klass ? classColor(creature.klass) : 'var(--gold)';
        const favorite = favorites.has(creature.id);
        return (
          <button
            key={creature.id}
            type="button"
            data-letter={firstLetter(creature.name)}
            className={`codex-row codex-creature-row${creature.isNew2_0 ? ' is-new' : ''}${stats ? '' : ' is-statless'}`}
            style={{ ...stagger(index), '--row-accent': accent } as CSSProperties}
            onClick={() => onOpen({ tab: 'creatures', id: creature.id })}
            aria-label={`Open creature entry for ${creature.name}`}
          >
            <CreatureSprite name={creature.name} sprite={creature.sprite} klass={creature.klass} size="md" className="codex-creature-sprite" />
            <span className="codex-creature-main">
              <span className="codex-row-top">
                <span className="codex-row-title"><Highlight text={creature.name} tokens={tokens} /></span>
                {favorite && <FavMark />}
                {creature.isNew2_0 && <span className="mini-tag mini-gold">New in 2.0</span>}
                {!stats && <span className="mini-tag mini-warn">No stats</span>}
                {creature.klass
                  ? <ClassBadge klass={creature.klass} />
                  : <span className="mini-tag">Class not documented</span>}
              </span>
              <span className="codex-row-sub">
                <span><span className="codex-k">Family</span> <Highlight text={creature.family || 'Not documented'} tokens={tokens} /></span>
                {creature.realmDepth != null && (
                  <span><span className="codex-k">Depth</span> {creature.realmDepth}</span>
                )}
              </span>
              {stats ? (
                <span className="codex-mini-stats" role="group" aria-label="Base stats">
                  {MINI_STATS.map((stat) => (
                    <span key={stat.key}><i>{stat.label}</i>{formatNumber(stats[stat.key])}</span>
                  ))}
                  <span className="is-total"><i>Total</i>{formatNumber(stats.total)}</span>
                </span>
              ) : (
                <span className="codex-mini-stats is-empty">Stats not documented</span>
              )}
            </span>
            <span className="codex-creature-side">
              <span className="codex-side-block">
                <span className="codex-k">Innate trait</span>
                <span className="codex-side-strong"><Highlight text={creature.traitName || 'Not documented'} tokens={tokens} /></span>
              </span>
              <span className="codex-side-block">
                <span className="codex-k">Material</span>
                <span className="codex-side-text"><Highlight text={creature.materialName || 'No material recorded'} tokens={tokens} /></span>
              </span>
              <span className="codex-side-foot">
                <CodexSourceCount claims={creature.acquisition} />
                <ChevronRight size={15} className="codex-chev" aria-hidden="true" />
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Traits                                                               */
/* ------------------------------------------------------------------ */

interface TraitResultsProps {
  rows: ResultRow<Trait>[];
  tokens: readonly string[];
  favorites: ReadonlySet<string>;
  onOpen: (ref: DetailRef) => void;
  isKnownCreature: (name: string) => boolean;
}

export function TraitResults({ rows, tokens, favorites, onOpen, isKnownCreature }: TraitResultsProps) {
  let itemIndex = 0;
  return (
    <div className="codex-list">
      {rows.map((row) => {
        if (row.type === 'group') return <GroupHead key={row.key} label={row.label} meta={row.meta} />;
        if (row.type === 'statless') return null;
        const trait = row.item;
        const index = itemIndex;
        itemIndex += 1;
        const owner = traitOwnerInfo(trait.creature, isKnownCreature);
        const favorite = favorites.has(trait.id);
        return (
          <button
            key={trait.id}
            type="button"
            className="codex-row codex-trait-row"
            style={{ ...stagger(index), '--row-accent': trait.class ? classColor(trait.class) : 'var(--faint)' } as CSSProperties}
            onClick={() => onOpen({ tab: 'traits', id: trait.id })}
            aria-label={`Open trait entry for ${trait.name}`}
          >
            <span className="codex-row-top">
              <span className="codex-row-title"><Highlight text={trait.name} tokens={tokens} /></span>
              {favorite && <FavMark />}
              {trait.doesNotStack && <span className="mini-tag mini-red">No-stack</span>}
              {trait.class ? <ClassBadge klass={trait.class} /> : <span className="mini-tag">Any class</span>}
              <SlotTags slots={trait.slots} />
            </span>
            <span className="codex-row-text clamp-2"><Highlight text={trait.text} tokens={tokens} /></span>
            <span className="codex-row-foot">
              <span className="codex-meta-item">
                <span className="codex-k">Owner</span>
                <Highlight text={formatTraitOwnerCell(owner, trait.family)} tokens={tokens} />
              </span>
              {trait.materialName && (
                <span className="codex-meta-item">
                  <span className="codex-k">Material</span>
                  <Highlight text={trait.materialName} tokens={tokens} />
                </span>
              )}
              <span className="codex-row-foot-right">
                <CodexSourceCount claims={trait.acquisition} />
                <ChevronRight size={15} className="codex-chev" aria-hidden="true" />
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Spells                                                               */
/* ------------------------------------------------------------------ */

export function SpellResults({ items, tokens, favorites, onOpen }: ResultListProps<Spell>) {
  return (
    <div className="codex-list">
      {items.map((spell, index) => {
        const verbs = (spell.tags?.verbs ?? []).slice(0, 3).map(humanizeTag);
        const facts = spellFacts(spell);
        const roleBadges = spellRoleBadges(facts, 3);
        const coverageBadge = spellCoverageBadge(facts);
        const kindBadge = spellKindBadge(facts);
        return (
          <button
            key={spell.id}
            type="button"
            className="codex-row codex-spell-row"
            style={{ ...stagger(index), '--row-accent': classColor(spell.klass) } as CSSProperties}
            onClick={() => onOpen({ tab: 'spells', id: spell.id })}
            aria-label={`Open spell entry for ${spell.name}`}
          >
            <span className="codex-row-top">
              <span className="codex-row-title"><Highlight text={spell.name} tokens={tokens} /></span>
              {favorites.has(spell.id) && <FavMark />}
              {spell.isNew2_0 && <span className="mini-tag mini-gold">New in 2.0</span>}
              {kindBadge && <span className={`mini-tag mini-${kindBadge.tone}`}>{kindBadge.label}</span>}
              <ClassBadge klass={spell.klass} />
              <span className={`codex-charges${spell.charges == null ? ' is-unknown' : ''}`}>
                {spell.charges != null ? `${formatNumber(spell.charges)} charges` : 'Charges: Not documented'}
              </span>
              <span className="codex-spell-badges">
                {roleBadges.map((badge) => (
                  <span key={badge.label} className={`mini-tag mini-${badge.tone}`}>{badge.label}</span>
                ))}
                <span className={`mini-tag mini-${coverageBadge.tone}`} title={coverageBadge.title}>{coverageBadge.label}</span>
              </span>
            </span>
            <span className="codex-row-text clamp-2"><Highlight text={spell.text} tokens={tokens} /></span>
            <span className="codex-row-foot">
              {verbs.length > 0 && (
                <span className="codex-meta-item">
                  <span className="codex-k">Effect</span>
                  {verbs.join(' · ')}
                </span>
              )}
              <span className="codex-row-foot-right">
                <CodexSourceCount claims={spell.acquisition} />
                <ChevronRight size={15} className="codex-chev" aria-hidden="true" />
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Artifact properties (materials tab)                                  */
/* ------------------------------------------------------------------ */

const GROUP_TONE: Record<ArtifactGroup, string> = {
  stat: 'mini-gold',
  trick: 'mini-violet',
  slot: 'mini-blue',
};

export function MaterialResults({ items, tokens, favorites, onOpen }: ResultListProps<ArtifactMod>) {
  return (
    <div className="codex-card-grid codex-mat-grid">
      {items.map((mod, index) => {
        const group = artifactModGroup(mod);
        return (
          <button
            key={mod.id}
            type="button"
            className={`codex-card codex-mat-card is-${group}`}
            style={stagger(index)}
            onClick={() => onOpen({ tab: 'materials', id: mod.id })}
            aria-label={`Open artifact property ${mod.name}`}
          >
            <span className="codex-card-top">
              <span className={`mini-tag ${GROUP_TONE[group]}`}>{artifactGroupLabel(group)}</span>
              <span className="codex-card-top-right">
                {favorites.has(mod.id) && <FavMark />}
                <span className="codex-card-kicker"><Anvil size={12} aria-hidden="true" />{artifactSlotLabel(mod)}</span>
              </span>
            </span>
            <span className="codex-card-title"><Highlight text={mod.name} tokens={tokens} /></span>
            {group !== 'slot' && (
              <span className="codex-card-sub">
                <span className="codex-k">Material</span>
                <b>{mod.materialName || 'Not documented'}</b>
              </span>
            )}
            <span className="codex-card-text"><Highlight text={mod.text} tokens={tokens} /></span>
            {group === 'slot' && (
              <span className="codex-slot-note">Artifact slot rule — open for how this slot works and the Artifact rules.</span>
            )}
            {mod.stats.length > 0 && (
              <span className="codex-inline-tags">
                {mod.stats.map((stat) => <span className="mini-tag" key={stat}>{stat}</span>)}
              </span>
            )}
            <span className="codex-card-foot">
              <CodexSourceCount claims={mod.acquisition} />
              <ChevronRight size={15} className="codex-chev" aria-hidden="true" />
            </span>
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Gem properties                                                       */
/* ------------------------------------------------------------------ */

export function GemResults({ items, tokens, favorites, onOpen }: ResultListProps<GemProp>) {
  return (
    <div className="codex-card-grid codex-gem-grid">
      {items.map((gem, index) => (
        <button
          key={gem.id}
          type="button"
          className="codex-card codex-gem-card"
          style={{ ...stagger(index), '--gem-hue': hashHue(gem.materialName || gem.name) } as CSSProperties}
          onClick={() => onOpen({ tab: 'gems', id: gem.id })}
          aria-label={`Open gem property ${gem.name}`}
        >
          <span className="codex-card-top">
            <span className="codex-card-top-left">
              <span className="codex-gem-emblem" aria-hidden="true"><Gem size={14} /></span>
              <span className="codex-gem-stone">
                {gem.materialName || 'Material not documented'}{gem.god ? ` · ${gem.god}` : ''}
              </span>
            </span>
            {favorites.has(gem.id) && <FavMark />}
          </span>
          <span className="codex-card-title"><Highlight text={gem.name} tokens={tokens} /></span>
          {!isDuplicateEffectText(gem.name, gem.text) && (
            <span className="codex-card-text"><Highlight text={gem.text} tokens={tokens} /></span>
          )}
          <span className="codex-card-foot">
            <CodexSourceCount claims={gem.acquisition} />
            <span className="codex-card-more">Where to get it <ChevronRight size={13} className="codex-chev" aria-hidden="true" /></span>
          </span>
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Relics                                                               */
/* ------------------------------------------------------------------ */

/** Pick first, middle and last rank so cards preview real effects instead of an identical ladder. */
export function representativeRanks<T extends { rank: number }>(ranks: readonly T[]): T[] {
  if (ranks.length <= 3) return [...ranks];
  const picks = [ranks[0], ranks[Math.floor((ranks.length - 1) / 2)], ranks[ranks.length - 1]];
  const seen = new Set<number>();
  return picks.filter((rank) => {
    if (seen.has(rank.rank)) return false;
    seen.add(rank.rank);
    return true;
  });
}

export function RelicResults({ items, tokens, favorites, onOpen }: ResultListProps<Relic>) {
  return (
    <div className="codex-card-grid codex-relic-grid">
      {items.map((relic, index) => (
        <button
          key={relic.id}
          type="button"
          className="codex-card codex-relic-card"
          style={stagger(index)}
          onClick={() => onOpen({ tab: 'relics', id: relic.id })}
          aria-label={`Open relic ${relic.name}`}
        >
          <span className="codex-card-top">
            <span className="codex-relic-god">God · {relic.god || 'Not documented'}</span>
            <span className="codex-card-top-right">
              {favorites.has(relic.id) && <FavMark />}
              <span className="mini-tag mini-gold">{relic.statBonus || 'No bonus recorded'} bonus</span>
            </span>
          </span>
          <span className="codex-card-title"><Highlight text={relic.name} tokens={tokens} /></span>
          {relic.title && <span className="codex-relic-title"><Highlight text={relic.title} tokens={tokens} /></span>}
          {relic.ranks.length > 0 && (
            <span className="codex-relic-preview" aria-label="Representative rank effects">
              {representativeRanks(relic.ranks).map((rank) => (
                <span className="codex-relic-preview-row" key={rank.rank} title={rank.text}>
                  <b>R{rank.rank}</b>
                  <span className="clamp-2"><Highlight text={rank.text} tokens={tokens} /></span>
                </span>
              ))}
            </span>
          )}
          <span className="codex-relic-ranks-line">
            {relic.ranks.length} rank effects
            {relic.ranks.length > 0 ? ` · ranks ${relic.ranks[0].rank}–${relic.ranks[relic.ranks.length - 1].rank}` : ''}
          </span>
          <span className="codex-card-foot">
            <CodexSourceCount claims={relic.acquisition} />
            <ChevronRight size={15} className="codex-chev" aria-hidden="true" />
          </span>
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Specializations                                                      */
/* ------------------------------------------------------------------ */

export function SpecResults({ items, tokens, favorites, onOpen }: ResultListProps<Spec>) {
  return (
    <div className="codex-card-grid codex-spec-grid">
      {items.map((spec, index) => (
        <button
          key={spec.id}
          type="button"
          className="codex-card codex-spec-card"
          style={stagger(index)}
          onClick={() => onOpen({ tab: 'specs', id: spec.id })}
          aria-label={`Open specialization ${spec.name}`}
        >
          <span className="codex-spec-head">
            <span className="codex-spec-stamp" aria-hidden="true">{specStamp(spec)}</span>
            <span className="codex-spec-headmain">
              <span className="codex-card-title">
                <Highlight text={spec.name} tokens={tokens} />
                {favorites.has(spec.id) && <FavMark />}
              </span>
              <span className="codex-badges">
                {spec.isNew2_0 && <span className="mini-tag mini-gold">New in 2.0</span>}
                {spec.isChallenge && <span className="mini-tag mini-red">Challenge</span>}
                {!spec.starterAllowed && <span className="mini-tag">Not starter-eligible</span>}
              </span>
            </span>
          </span>
          <span className="codex-card-text clamp-3">
            <Highlight text={spec.description} tokens={tokens} />
          </span>
          <span className="codex-card-foot">
            <span className="codex-foot-count">
              <Compass size={13} aria-hidden="true" />
              {spec.perkIds.length} {spec.perkIds.length === 1 ? 'perk' : 'perks'} in tree
            </span>
            <span className="codex-card-foot-right">
              <CodexSourceCount claims={spec.unlock} />
              <ChevronRight size={15} className="codex-chev" aria-hidden="true" />
            </span>
          </span>
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Perks                                                                */
/* ------------------------------------------------------------------ */

export function PerkResults({ items, tokens, favorites, onOpen }: ResultListProps<Perk>) {
  return (
    <div className="codex-list">
      {items.map((perk, index) => (
        <button
          key={perk.id}
          type="button"
          className="codex-row codex-perk-row"
          style={stagger(index)}
          onClick={() => onOpen({ tab: 'perks', id: perk.id })}
          aria-label={`Open perk ${perk.name}`}
        >
          <span className="codex-row-top">
            <span className="codex-row-title"><Highlight text={perk.name} tokens={tokens} /></span>
            {favorites.has(perk.id) && <FavMark />}
            <span className="mini-tag codex-cost">{perkRankLabel(perk)}</span>
            <PerkBadges perk={perk} />
          </span>
          <span className="codex-row-text clamp-3"><Highlight text={perk.text} tokens={tokens} /></span>
          <span className="codex-row-foot">
            <span className="codex-spec-tag"><Compass size={12} aria-hidden="true" />{perk.specName}</span>
            <span className="codex-row-foot-right">
              <CodexSourceCount claims={perk.acquisition} />
              <ChevronRight size={15} className="codex-chev" aria-hidden="true" />
            </span>
          </span>
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Card sets                                                            */
/* ------------------------------------------------------------------ */

export function CardResults({ items, tokens, favorites, onOpen }: ResultListProps<CardSet>) {
  return (
    <div className="codex-card-grid codex-cardset-grid">
      {items.map((set, index) => (
        <button
          key={set.id}
          type="button"
          className="codex-card codex-cardset-card"
          style={stagger(index)}
          onClick={() => onOpen({ tab: 'cards', id: set.id })}
          aria-label={`Open card set ${set.family}`}
        >
          <span className="codex-cardset-head">
            <span className="codex-cardset-eyebrow">
              Card set
              {favorites.has(set.id) && <FavMark />}
            </span>
            <span className="codex-card-title"><Highlight text={set.family} tokens={tokens} /></span>
          </span>
          <span className="codex-tiers">
            {set.tiers.map((tier) => (
              <span className="codex-tier" key={tier.tier}>
                <span className="codex-tier-stamp" aria-hidden="true">
                  <b>{tier.required > 0 ? formatNumber(tier.required) : '—'}</b>
                  <i>{tier.required > 0 ? 'cards' : 'n/a'}</i>
                </span>
                <span className="codex-tier-body">
                  <span className="codex-tier-label">
                    {tierLabel(tier.tier)}{tier.required > 0 ? ` · ${formatNumber(tier.required)} cards` : ' · count not documented'}
                  </span>
                  <span className="codex-tier-text"><Highlight text={tier.text} tokens={tokens} /></span>
                </span>
              </span>
            ))}
          </span>
          <span className="codex-card-foot">
            <CodexSourceCount claims={set.acquisition} />
            <ChevronRight size={15} className="codex-chev" aria-hidden="true" />
          </span>
        </button>
      ))}
    </div>
  );
}
