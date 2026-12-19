/* Result lists and grids for each Codex category. Every item is a single <button>
   built from phrasing elements, so the whole card is one keyboard-reachable target. */
import type { CSSProperties } from 'react';
import { Anvil, ChevronRight, Compass, Gem, Medal } from 'lucide-react';
import { ClassBadge, CreatureSprite } from '../../components/ui';
import { SourceCount } from '../../components/SourceCard';
import { classColor, formatNumber } from '../../lib/format';
import type { ArtifactMod, CardSet, Creature, GemProp, Perk, Relic, Spec, Spell, Trait } from '../../lib/types';
import { PerkBadges, SlotTags } from './CodexBits';
import {
  hashHue, humanizeTag, perkRankLabel, specStamp, tierLabel,
  type DetailRef,
} from './codexUtils';

export interface ResultListProps<T> {
  items: T[];
  onOpen: (ref: DetailRef) => void;
}

/** Small stagger used by the entrance animation; capped so long lists never crawl. */
export function stagger(index: number): CSSProperties {
  return { '--i': Math.min(index, 11) } as CSSProperties;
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

export function CreatureResults({ items, onOpen }: ResultListProps<Creature>) {
  return (
    <div className="codex-list codex-creature-list">
      {items.map((creature, index) => {
        const stats = creature.hasStats ? creature.baseStats : null;
        const accent = creature.klass ? classColor(creature.klass) : 'var(--gold)';
        return (
          <button
            key={creature.id}
            type="button"
            className={`codex-row codex-creature-row${creature.isNew2_0 ? ' is-new' : ''}`}
            style={{ ...stagger(index), '--row-accent': accent } as CSSProperties}
            onClick={() => onOpen({ tab: 'creatures', id: creature.id })}
            aria-label={`Open creature entry for ${creature.name}`}
          >
            <CreatureSprite name={creature.name} sprite={creature.sprite} klass={creature.klass} size="md" className="codex-creature-sprite" />
            <span className="codex-creature-main">
              <span className="codex-row-top">
                <span className="codex-row-title">{creature.name}</span>
                {creature.isNew2_0 && <span className="mini-tag mini-gold">New in 2.0</span>}
                {creature.klass ? <ClassBadge klass={creature.klass} /> : <span className="mini-tag">Unlisted class</span>}
              </span>
              <span className="codex-row-sub">
                {creature.race}
                <span className="codex-dot" aria-hidden="true">·</span>
                {creature.family} family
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
                <span className="codex-side-strong">{creature.traitName || '—'}</span>
              </span>
              <span className="codex-side-block">
                <span className="codex-k">Material</span>
                <span className="codex-side-text">{creature.materialName || '—'}</span>
              </span>
              <span className="codex-side-foot">
                <SourceCount claims={creature.acquisition} />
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

export function TraitResults({ items, onOpen }: ResultListProps<Trait>) {
  return (
    <div className="codex-list">
      {items.map((trait, index) => (
        <button
          key={trait.id}
          type="button"
          className="codex-row codex-trait-row"
          style={{ ...stagger(index), '--row-accent': trait.class ? classColor(trait.class) : 'var(--faint)' } as CSSProperties}
          onClick={() => onOpen({ tab: 'traits', id: trait.id })}
          aria-label={`Open trait entry for ${trait.name}`}
        >
          <span className="codex-row-top">
            <span className="codex-row-title">{trait.name}</span>
            {trait.doesNotStack && <span className="mini-tag mini-red">No-stack</span>}
            {trait.class ? <ClassBadge klass={trait.class} /> : <span className="mini-tag">Any class</span>}
            <SlotTags slots={trait.slots} />
          </span>
          <span className="codex-row-text clamp-2">{trait.text}</span>
          <span className="codex-row-foot">
            {trait.creature && (
              <span className="codex-meta-item">
                <span className="codex-k">From</span>
                {trait.creature}{trait.family ? ` · ${trait.family}` : ''}
              </span>
            )}
            {trait.materialName && (
              <span className="codex-meta-item">
                <span className="codex-k">Material</span>
                {trait.materialName}
              </span>
            )}
            <span className="codex-row-foot-right">
              <SourceCount claims={trait.acquisition} />
              <ChevronRight size={15} className="codex-chev" aria-hidden="true" />
            </span>
          </span>
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Spells                                                               */
/* ------------------------------------------------------------------ */

export function SpellResults({ items, onOpen }: ResultListProps<Spell>) {
  return (
    <div className="codex-list">
      {items.map((spell, index) => {
        const verbs = (spell.tags?.verbs ?? []).slice(0, 3).map(humanizeTag);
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
              <span className="codex-row-title">{spell.name}</span>
              {spell.isNew2_0 && <span className="mini-tag mini-gold">New in 2.0</span>}
              <ClassBadge klass={spell.klass} />
              <span className={`codex-charges${spell.charges == null ? ' is-unknown' : ''}`}>
                {spell.charges != null ? `${formatNumber(spell.charges)} charges` : 'Charges not documented'}
              </span>
            </span>
            <span className="codex-row-text clamp-2">{spell.text}</span>
            <span className="codex-row-foot">
              {verbs.length > 0 && (
                <span className="codex-meta-item">
                  <span className="codex-k">Effect</span>
                  {verbs.join(' · ')}
                </span>
              )}
              <span className="codex-row-foot-right">
                <SourceCount claims={spell.acquisition} />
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
/* Artifact materials                                                   */
/* ------------------------------------------------------------------ */

export function MaterialResults({ items, onOpen }: ResultListProps<ArtifactMod>) {
  return (
    <div className="codex-card-grid codex-mat-grid">
      {items.map((mod, index) => {
        const isStat = mod.category === 'stat';
        return (
          <button
            key={mod.id}
            type="button"
            className={`codex-card codex-mat-card ${isStat ? 'is-stat' : 'is-trick'}`}
            style={stagger(index)}
            onClick={() => onOpen({ tab: 'materials', id: mod.id })}
            aria-label={`Open artifact material ${mod.name}`}
          >
            <span className="codex-card-top">
              <span className={`mini-tag ${isStat ? 'mini-gold' : 'mini-violet'}`}>{isStat ? 'Stat' : 'Trick'} material</span>
              <span className="codex-card-kicker"><Anvil size={12} aria-hidden="true" />{mod.slotType} slot</span>
            </span>
            <span className="codex-card-title">{mod.name}</span>
            <span className="codex-card-sub"><span className="codex-k">Material</span><b>{mod.materialName}</b></span>
            <span className="codex-card-text">{mod.text}</span>
            {mod.stats.length > 0 && (
              <span className="codex-inline-tags">
                {mod.stats.map((stat) => <span className="mini-tag" key={stat}>{stat}</span>)}
              </span>
            )}
            <span className="codex-card-foot">
              <SourceCount claims={mod.acquisition} />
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

export function GemResults({ items, onOpen }: ResultListProps<GemProp>) {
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
              <span className="codex-gem-stone">{gem.materialName}{gem.god ? ` · ${gem.god}` : ''}</span>
            </span>
          </span>
          <span className="codex-card-title">{gem.name}</span>
          <span className="codex-card-text">{gem.text}</span>
          <span className="codex-card-foot">
            <SourceCount claims={gem.acquisition} />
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

export function RelicResults({ items, onOpen }: ResultListProps<Relic>) {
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
            <span className="codex-relic-god">God · {relic.god}</span>
            <span className="mini-tag mini-gold">{relic.statBonus} bonus</span>
          </span>
          <span className="codex-card-title">{relic.name}</span>
          <span className="codex-relic-title">{relic.title}</span>
          <span className="codex-relic-ladder" aria-hidden="true">
            {Array.from({ length: 10 }).map((_, tick) => (
              <i key={tick} style={{ height: `${4 + tick}px`, opacity: 0.32 + tick * 0.068 }} />
            ))}
          </span>
          <span className="codex-relic-ranks-line">
            {relic.ranks.length} rank effects{relic.ranks.length > 0 ? ` · ranks ${relic.ranks[0].rank}–${relic.ranks[relic.ranks.length - 1].rank}` : ''}
          </span>
          <span className="codex-card-foot">
            <SourceCount claims={relic.acquisition} />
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

export function SpecResults({ items, onOpen }: ResultListProps<Spec>) {
  const ordered = [
    ...items.filter((spec) => spec.isNew2_0 || spec.isChallenge),
    ...items.filter((spec) => !spec.isNew2_0 && !spec.isChallenge),
  ];
  return (
    <div className="codex-card-grid codex-spec-grid">
      {ordered.map((spec, index) => (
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
              <span className="codex-card-title">{spec.name}</span>
              <span className="codex-badges">
                {spec.isNew2_0 && <span className="mini-tag mini-gold">New in 2.0</span>}
                {spec.isChallenge && <span className="mini-tag mini-red">Challenge</span>}
                {!spec.starterAllowed && <span className="mini-tag">Not starter-eligible</span>}
              </span>
            </span>
          </span>
          <span className="codex-card-text clamp-3">{spec.description}</span>
          <span className="codex-card-foot">
            <span className="codex-foot-count"><Medal size={13} aria-hidden="true" />{spec.perkIds.length} {spec.perkIds.length === 1 ? 'perk' : 'perks'} in tree</span>
            <span className="codex-card-foot-right">
              <SourceCount claims={spec.unlock} />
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

export function PerkResults({ items, onOpen }: ResultListProps<Perk>) {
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
            <span className="codex-row-title">{perk.name}</span>
            <span className="mini-tag codex-cost">{perkRankLabel(perk)}</span>
            <PerkBadges perk={perk} />
          </span>
          <span className="codex-row-text clamp-3">{perk.text}</span>
          <span className="codex-row-foot">
            <span className="codex-spec-tag"><Compass size={12} aria-hidden="true" />{perk.specName}</span>
            <span className="codex-row-foot-right">
              <SourceCount claims={perk.acquisition} />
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

export function CardResults({ items, onOpen }: ResultListProps<CardSet>) {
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
            <span className="codex-cardset-eyebrow">Card set</span>
            <span className="codex-card-title">{set.family}</span>
          </span>
          <span className="codex-tiers">
            {set.tiers.map((tier) => (
              <span className="codex-tier" key={tier.tier}>
                <span className="codex-tier-stamp" aria-hidden="true">
                  <b>{tier.required > 0 ? formatNumber(tier.required) : '—'}</b>
                  <i>{tier.required > 0 ? 'cards' : 'unlisted'}</i>
                </span>
                <span className="codex-tier-body">
                  <span className="codex-tier-label">
                    {tierLabel(tier.tier)}{tier.required > 0 ? ` · ${formatNumber(tier.required)} cards` : ' · count unlisted'}
                  </span>
                  <span className="codex-tier-text">{tier.text}</span>
                </span>
              </span>
            ))}
          </span>
          <span className="codex-card-foot">
            <SourceCount claims={set.acquisition} />
            <ChevronRight size={15} className="codex-chev" aria-hidden="true" />
          </span>
        </button>
      ))}
    </div>
  );
}
