/* Result lists and grids for each Codex category.
   Lists keep one primary keyboard-reachable open target per entry; creature rows add a
   separate trait-preview trigger in the right column and trait rows preview on row
   hover/keyboard focus. Group headers are plain non-interactive elements. */
import { memo, useRef, type CSSProperties } from 'react';
import { Anvil, ChevronRight, Compass, Gem, Star } from 'lucide-react';
import { GameIcon } from '../../components/GameIcon';
import { CreatureSprite } from '../../components/ui';
import { classColor, formatNumber } from '../../lib/format';
import { hasGameIcon } from '../../lib/gameIcons';
import type { ArtifactMod, CardSet, Creature, GemProp, Perk, Relic, Spec, Spell, Trait } from '../../lib/types';
import { creatureHasStats, firstLetter } from './codexSearch';
import { traitPreviewSource } from './codexTraitPreview';
import {
  CodexClassBadge, CodexSourceCount, Highlight, PerkBadges, SlotTags,
} from './CodexBits';
import {
  TraitPreviewCard, TraitPreviewPortal, useTraitPreview,
} from './CodexTraitPreviewView';
import { spellFacts } from '../../lib/sim/effectTaxonomy';
import { spellCoverageBadge, spellKindBadge, spellRoleBadges } from '../../lib/spellFilters';
import {
  artifactGroupLabel, artifactModGroup, artifactSlotLabel, formatTraitOwnerCell, hashHue, humanizeTag,
  isDuplicateEffectText, perkRankLabel, specStamp, statBarPct, tierLabel, traitOwnerInfo,
  type ArtifactGroup, type CreatureStatMax, type DetailRef,
} from './codexUtils';

export interface ResultListProps<T> {
  items: T[];
  tokens: readonly string[];
  favorites: ReadonlySet<string>;
  onOpen: (ref: DetailRef) => void;
}

export type ResultRow<T> =
  | {
    type: 'group';
    key: string;
    label: string;
    meta?: string;
    collapsible?: boolean;
    collapsed?: boolean;
    onToggle?: () => void;
  }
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

function GroupHead({
  label, meta, collapsible, collapsed, onToggle,
}: {
  label: string;
  meta?: string;
  collapsible?: boolean;
  collapsed?: boolean;
  onToggle?: () => void;
}) {
  return (
    <div className={`codex-grouphead${collapsible ? ' is-collapsible' : ''}${collapsed ? ' is-collapsed' : ''}`} role="presentation">
      {collapsible && onToggle ? (
        <button
          type="button"
          className="codex-grouphead-toggle"
          aria-expanded={!collapsed}
          onClick={onToggle}
        >
          <ChevronRight size={12} className="codex-grouphead-chev" aria-hidden="true" />
          <span className="codex-grouphead-label">{label}</span>
        </button>
      ) : (
        <span className="codex-grouphead-label">{label}</span>
      )}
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

const MINI_STATS: ReadonlyArray<{
  key: 'health' | 'attack' | 'intelligence' | 'defense' | 'speed';
  label: string;
  name: string;
}> = [
  { key: 'health', label: 'HP', name: 'Health' },
  { key: 'attack', label: 'ATK', name: 'Attack' },
  { key: 'intelligence', label: 'INT', name: 'Intelligence' },
  { key: 'defense', label: 'DEF', name: 'Defense' },
  { key: 'speed', label: 'SPD', name: 'Speed' },
];

/* ------------------------------------------------------------------ */
/* Creatures                                                            */
/* ------------------------------------------------------------------ */

interface CreatureRowProps {
  creature: Creature;
  index: number;
  tokens: readonly string[];
  favorite: boolean;
  trait?: Trait;
  statMax: CreatureStatMax;
  onOpen: (ref: DetailRef) => void;
}

function CreatureGridHead() {
  return (
    <div className="codex-grid-head" role="row">
      <span role="columnheader" className="codex-cg-h-name">Creature</span>
      {MINI_STATS.map((stat) => (
        <span key={stat.key} role="columnheader" className="codex-cg-h-stat" title={stat.name}>{stat.label}</span>
      ))}
      <span role="columnheader" className="codex-cg-h-stat codex-cg-h-total" title="Total base stats">Total</span>
      <span role="columnheader" className="codex-cg-h-trait">Trait</span>
    </div>
  );
}

function CreatureRow({ creature, index, tokens, favorite, trait, statMax, onOpen }: CreatureRowProps) {
  const preview = useTraitPreview();
  const stats = creatureHasStats(creature) ? creature.baseStats : null;
  const accent = creature.klass ? classColor(creature.klass) : 'var(--gold)';
  const traitName = creature.traitName || trait?.name || '';
  const displayTraitName = traitName || 'Not documented';
  const materialName = creature.materialName || trait?.materialName || '';
  const materialId = creature.materialId || trait?.materialId || '';
  const showMaterialIcon = materialName.length > 0 && hasGameIcon('material', materialId || materialName);
  const source = trait
    ? traitPreviewSource(trait)
    : { label: 'Unknown' as const, tone: 'unknown' as const };
  const openCreature = () => {
    preview.close();
    onOpen({ tab: 'creatures', id: creature.id });
  };
  const openTrait = () => {
    preview.close();
    if (trait) onOpen({ tab: 'traits', id: trait.id });
    else onOpen({ tab: 'creatures', id: creature.id });
  };
  const traitTrigger = preview.triggerHandlers();

  return (
    <>
      <div
        data-letter={firstLetter(creature.name)}
        className={`codex-row codex-creature-row${creature.isNew2_0 ? ' is-new' : ''}${stats ? '' : ' is-statless'}${favorite ? ' is-favorite' : ''}`}
        style={{ ...stagger(index), '--row-accent': accent } as CSSProperties}
        role="row"
      >
        <button
          type="button"
          className="codex-row-open codex-creature-open"
          onClick={openCreature}
          aria-label={`Open creature entry for ${creature.name}`}
        />
        <span className="codex-cg-name" role="cell">
          <CreatureSprite
            name={creature.name}
            sprite={creature.sprite}
            klass={creature.klass}
            size="sm"
            className="codex-creature-sprite"
          />
          <span className="codex-cg-name-text">
            <span className="codex-row-top">
              <span className="codex-row-title"><Highlight text={creature.name} tokens={tokens} /></span>
              {favorite && <FavMark />}
              {creature.isNew2_0 && <span className="mini-tag mini-gold">New</span>}
              {!stats && <span className="mini-tag mini-warn">No stats</span>}
            </span>
            <span className="codex-cg-meta">
              {creature.klass
                ? <CodexClassBadge klass={creature.klass} />
                : <span className="mini-tag">No class</span>}
              {creature.realmDepth != null && (
                <span className="mini-tag codex-rd-chip">RD {creature.realmDepth}</span>
              )}
              {creature.family && (
                <span className="codex-cg-family">
                  <Highlight text={creature.family} tokens={tokens} />
                </span>
              )}
            </span>
          </span>
        </span>
        {stats ? (
          <>
            {MINI_STATS.map((stat) => (
              <span
                key={stat.key}
                role="cell"
                className="codex-cg-stat"
                title={`${stat.name}: ${formatNumber(stats[stat.key])}`}
                aria-label={`${stat.name} ${stats[stat.key]}`}
              >
                <b className="codex-cg-num">{formatNumber(stats[stat.key])}</b>
                <span className="codex-cg-bar" aria-hidden="true">
                  <i style={{ width: `${statBarPct(stats[stat.key], statMax[stat.key])}%` }} />
                </span>
              </span>
            ))}
            <span
              role="cell"
              className="codex-cg-stat is-total"
              title={`Total: ${formatNumber(stats.total)}`}
              aria-label={`Total ${stats.total}`}
            >
              <b className="codex-cg-num">{formatNumber(stats.total)}</b>
              <span className="codex-cg-bar" aria-hidden="true">
                <i style={{ width: `${statBarPct(stats.total, statMax.total)}%` }} />
              </span>
            </span>
          </>
        ) : (
          [...MINI_STATS, { key: 'total', label: 'Total', name: 'Total' }].map((stat) => (
            <span key={stat.key} role="cell" className="codex-cg-stat is-empty" aria-label={`${stat.name} not documented`}>
              &ndash;
            </span>
          ))
        )}
        <button
          type="button"
          className="codex-creature-trait codex-trait-trigger"
          aria-label={`Trait preview for ${displayTraitName} on ${creature.name}`}
          aria-haspopup="dialog"
          aria-expanded={preview.anchor != null}
          aria-controls={preview.anchor ? preview.cardId : undefined}
          onClick={openTrait}
          {...traitTrigger}
        >
          <span className="codex-cg-trait-name">
            <Highlight text={displayTraitName} tokens={tokens} />
          </span>
          <span className="codex-cg-trait-meta">
            {showMaterialIcon && (
              <GameIcon kind="material" id={materialId || materialName} size={12} label={materialName} />
            )}
            <span>
              <Highlight text={materialName || 'No material recorded'} tokens={tokens} />
            </span>
          </span>
        </button>
      </div>

      {preview.anchor ? (
        <TraitPreviewPortal controller={preview} ariaLabel={`Trait preview: ${displayTraitName}`}>
          <TraitPreviewCard
            traitName={displayTraitName}
            traitText={trait?.text}
            creature={creature}
            materialName={materialName}
            materialId={materialId}
            source={source}
            onOpenTrait={trait ? openTrait : undefined}
            onOpenCreature={openCreature}
            onClose={preview.close}
          />
        </TraitPreviewPortal>
      ) : null}
    </>
  );
}

interface CreatureResultsProps {
  rows: ResultRow<Creature>[];
  tokens: readonly string[];
  favorites: ReadonlySet<string>;
  onOpen: (ref: DetailRef) => void;
  traitForCreature?: (creature: Creature) => Trait | undefined;
  statMax: CreatureStatMax;
}

function CreatureResultsInner({
  rows, tokens, favorites, onOpen, traitForCreature, statMax,
}: CreatureResultsProps) {
  let itemIndex = 0;
  return (
    <div className="codex-list codex-creature-list codex-creature-grid" role="table" aria-label="Creature stat grid">
      <CreatureGridHead />
      {rows.map((row) => {
        if (row.type === 'group') {
          return (
            <GroupHead
              key={row.key}
              label={row.label}
              meta={row.meta}
              collapsible={row.collapsible}
              collapsed={row.collapsed}
              onToggle={row.onToggle}
            />
          );
        }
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
        return (
          <CreatureRow
            key={creature.id}
            creature={creature}
            index={index}
            tokens={tokens}
            favorite={favorites.has(creature.id)}
            trait={traitForCreature?.(creature)}
            statMax={statMax}
            onOpen={onOpen}
          />
        );
      })}
    </div>
  );
}
export const CreatureResults = memo(CreatureResultsInner);

/* ------------------------------------------------------------------ */
/* Traits                                                               */
/* ------------------------------------------------------------------ */

interface TraitRowProps {
  trait: Trait;
  index: number;
  tokens: readonly string[];
  favorite: boolean;
  isKnownCreature: (name: string) => boolean;
  ownerCreature?: { id: string; name: string };
  onOpen: (ref: DetailRef) => void;
}

function TraitRow({
  trait, index, tokens, favorite, isKnownCreature, ownerCreature, onOpen,
}: TraitRowProps) {
  const preview = useTraitPreview();
  const titleRef = useRef<HTMLSpanElement>(null);
  const owner = traitOwnerInfo(trait.creature, isKnownCreature);
  const source = traitPreviewSource(trait);
  const materialId = trait.materialId || trait.materialName || '';
  const showMaterialIcon = trait.materialName.length > 0 && hasGameIcon('material', materialId);
  const openTrait = () => {
    preview.close();
    onOpen({ tab: 'traits', id: trait.id });
  };
  const openOwner = ownerCreature
    ? () => {
      preview.close();
      onOpen({ tab: 'creatures', id: ownerCreature.id });
    }
    : undefined;
  const triggerHandlers = preview.triggerHandlers((current) => titleRef.current ?? current);

  return (
    <>
      <button
        type="button"
        className={`codex-row codex-trait-row${favorite ? ' is-favorite' : ''}`}
        style={{ ...stagger(index), '--row-accent': trait.class ? classColor(trait.class) : 'var(--faint)' } as CSSProperties}
        onClick={openTrait}
        aria-label={`Open trait entry for ${trait.name}`}
        aria-haspopup="dialog"
        aria-expanded={preview.anchor != null}
        aria-controls={preview.anchor ? preview.cardId : undefined}
        {...triggerHandlers}
      >
        <span className="codex-row-top">
          <span className="codex-row-title" ref={titleRef}>
            <Highlight text={trait.name} tokens={tokens} />
          </span>
          {favorite && <FavMark />}
          {trait.doesNotStack && <span className="mini-tag mini-red">No-stack</span>}
          {trait.class ? <CodexClassBadge klass={trait.class} /> : <span className="mini-tag">Any class</span>}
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
              {showMaterialIcon && (
                <GameIcon kind="material" id={materialId} size={14} label={trait.materialName} />
              )}
              <Highlight text={trait.materialName} tokens={tokens} />
            </span>
          )}
          <span className="codex-row-foot-right">
            <CodexSourceCount claims={trait.acquisition} />
            <ChevronRight size={15} className="codex-chev" aria-hidden="true" />
          </span>
        </span>
      </button>

      {preview.anchor ? (
        <TraitPreviewPortal controller={preview} ariaLabel={`Trait preview: ${trait.name}`}>
          <TraitPreviewCard
            traitName={trait.name}
            traitText={trait.text}
            materialName={trait.materialName}
            materialId={trait.materialId}
            source={source}
            onOpenTrait={openTrait}
            onOpenCreature={openOwner}
            onClose={preview.close}
          />
        </TraitPreviewPortal>
      ) : null}
    </>
  );
}

interface TraitResultsProps {
  rows: ResultRow<Trait>[];
  tokens: readonly string[];
  favorites: ReadonlySet<string>;
  onOpen: (ref: DetailRef) => void;
  isKnownCreature: (name: string) => boolean;
  ownerCreatureByName?: (name: string) => { id: string; name: string } | undefined;
}

function TraitResultsInner({
  rows, tokens, favorites, onOpen, isKnownCreature, ownerCreatureByName,
}: TraitResultsProps) {
  let itemIndex = 0;
  return (
    <div className="codex-list">
      {rows.map((row) => {
        if (row.type === 'group') return <GroupHead key={row.key} label={row.label} meta={row.meta} />;
        if (row.type === 'statless') return null;
        const trait = row.item;
        const index = itemIndex;
        itemIndex += 1;
        return (
          <TraitRow
            key={trait.id}
            trait={trait}
            index={index}
            tokens={tokens}
            favorite={favorites.has(trait.id)}
            isKnownCreature={isKnownCreature}
            ownerCreature={ownerCreatureByName?.(trait.creature)}
            onOpen={onOpen}
          />
        );
      })}
    </div>
  );
}
export const TraitResults = memo(TraitResultsInner);

/* ------------------------------------------------------------------ */
/* Spells                                                               */
/* ------------------------------------------------------------------ */

function SpellResultsInner({ items, tokens, favorites, onOpen }: ResultListProps<Spell>) {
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
            className={`codex-row codex-spell-row${favorites.has(spell.id) ? ' is-favorite' : ''}`}
            style={{ ...stagger(index), '--row-accent': classColor(spell.klass) } as CSSProperties}
            onClick={() => onOpen({ tab: 'spells', id: spell.id })}
            aria-label={`Open spell entry for ${spell.name}`}
          >
            <span className="codex-row-top">
              <span className="codex-row-title"><Highlight text={spell.name} tokens={tokens} /></span>
              {favorites.has(spell.id) && <FavMark />}
              {spell.isNew2_0 && <span className="mini-tag mini-gold">New in 2.0</span>}
              {kindBadge && <span className={`mini-tag mini-${kindBadge.tone}`}>{kindBadge.label}</span>}
              <CodexClassBadge klass={spell.klass} />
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
export const SpellResults = memo(SpellResultsInner);

/* ------------------------------------------------------------------ */
/* Artifact properties (materials tab)                                  */
/* ------------------------------------------------------------------ */

const GROUP_TONE: Record<ArtifactGroup, string> = {
  stat: 'mini-gold',
  trick: 'mini-violet',
  slot: 'mini-blue',
};

function MaterialResultsInner({ items, tokens, favorites, onOpen }: ResultListProps<ArtifactMod>) {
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
            onClick={() => onOpen({ tab: 'artifacts', id: mod.id })}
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
              <span className="codex-card-sub codex-card-material">
                {mod.materialName && (
                  <GameIcon kind="material" id={mod.materialName} size={16} label={mod.materialName} />
                )}
                <span className="codex-card-material-text">
                  <span className="codex-k">Material</span>
                  <b>{mod.materialName || 'Not documented'}</b>
                </span>
              </span>
            )}
            <span className="codex-card-text"><Highlight text={mod.text} tokens={tokens} /></span>
            {group === 'slot' && (
              <span className="codex-slot-note">Artifact slot rule — open for how this slot works</span>
            )}
            {mod.stats.length > 0 && (
              <span className="codex-inline-tags">
                {mod.stats.map((stat) => (
                  <span className="mini-tag codex-stat-tag" key={stat}>
                    <GameIcon kind="stat" id={stat} size={12} label={stat} />
                    {stat}
                  </span>
                ))}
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
export const ArtifactResults = memo(MaterialResultsInner);
/** @deprecated Artifact properties now open the Artifacts tab; kept as an alias for existing imports. */
export const MaterialResults = ArtifactResults;

/* ------------------------------------------------------------------ */
/* Gem properties                                                       */
/* ------------------------------------------------------------------ */

function GemResultsInner({ items, tokens, favorites, onOpen }: ResultListProps<GemProp>) {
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
                {gem.materialName || 'Material not documented'}
                {gem.god ? (
                  <>
                    {' · '}
                    <GameIcon kind="emblem" id={gem.god} size={14} label={gem.god} animate="hover" className="codex-inline-gi" />
                    {gem.god}
                  </>
                ) : ''}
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
export const GemResults = memo(GemResultsInner);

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

function RelicResultsInner({ items, tokens, favorites, onOpen }: ResultListProps<Relic>) {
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
            <span className="codex-relic-identity">
              <GameIcon kind="relic" id={relic.id} size={28} animate="hover" label={relic.name} />
              <span className="codex-relic-god">
                {relic.god && (
                  <GameIcon kind="emblem" id={relic.god} size={15} animate="hover" label={relic.god} />
                )}
                <span>God · {relic.god || 'Not documented'}</span>
              </span>
            </span>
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
export const RelicResults = memo(RelicResultsInner);

/* ------------------------------------------------------------------ */
/* Specializations                                                      */
/* ------------------------------------------------------------------ */

function SpecResultsInner({ items, tokens, favorites, onOpen }: ResultListProps<Spec>) {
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
            <span className="codex-spec-stamp has-icon" aria-hidden="true">
              <GameIcon kind="spec" id={spec.id} size={30} animate="hover" label={spec.name} />
            </span>
            <span className="codex-spec-headmain">
              <span className="codex-card-title">
                <Highlight text={spec.name} tokens={tokens} />
                {favorites.has(spec.id) && <FavMark />}
              </span>
              <span className="codex-badges">
                {spec.isNew2_0 && <span className="mini-tag mini-gold">New in 2.0</span>}
                {spec.isChallenge && <span className="mini-tag mini-red">Challenge</span>}
                {!spec.starterAllowed && <span className="mini-tag">Not starter-eligible</span>}
                <span className="mini-tag codex-spec-code" title="Specialization stamp">{spec.abbreviation || specStamp(spec)}</span>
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
export const SpecResults = memo(SpecResultsInner);

/* ------------------------------------------------------------------ */
/* Perks                                                                */
/* ------------------------------------------------------------------ */

function PerkResultsInner({ items, tokens, favorites, onOpen }: ResultListProps<Perk>) {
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
            <span className="codex-spec-tag">
              <GameIcon kind="spec" id={perk.specName} size={14} label={perk.specName} />
              {perk.specName}
            </span>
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
export const PerkResults = memo(PerkResultsInner);

/* ------------------------------------------------------------------ */
/* Card sets                                                            */
/* ------------------------------------------------------------------ */

function CardResultsInner({ items, tokens, favorites, onOpen }: ResultListProps<CardSet>) {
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
export const CardResults = memo(CardResultsInner);
