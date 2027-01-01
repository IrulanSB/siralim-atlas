import { useRef } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent, RefObject } from 'react';
import { createPortal } from 'react-dom';
import type { DataIndexes, PickerItem } from '../../lib/types';
import type { CreatureSearchEntry } from '../../lib/pickerUtils';
import { pickerItemExtra } from '../../lib/pickerUtils';
import { formatNumber } from '../../lib/format';
import { useTipPosition } from '../../components/InfoTip';
import { SourcesBlock } from '../../components/SourceCard';
import { GlossaryText } from './glossary';
import { relicRankEffectsOf, type RelicRankEffect } from './pickerConfig';
import { renderPickerStatusText } from './pickerRowBits';

/** Compact scrollable list of a Relic's rank effects (peek card + preview band). */
export function RelicRankList({
  ranks, variant = 'peek',
}: {
  ranks: readonly RelicRankEffect[];
  variant?: 'peek' | 'preview';
}) {
  if (ranks.length === 0) return null;
  return (
    <div
      className={`wb-pick-relic-ranks is-${variant}`}
      role="list"
      aria-label="Rank effects"
      tabIndex={variant === 'preview' ? 0 : undefined}
    >
      {ranks.map((e) => (
        <div className="wb-pick-relic-rank" role="listitem" key={e.rank} data-relic-rank={e.rank}>
          <span className="wb-pick-relic-rank-pill">R{e.rank}</span>
          <span className="wb-pick-relic-rank-text">
            {variant === 'preview'
              ? renderPickerStatusText(e.text, 11)
              : <GlossaryText text={e.text} iconSize={11} />}
          </span>
        </div>
      ))}
    </div>
  );
}

type PickerPeekData =
  | {
    kind: 'creature' | 'fusion';
    anchor: HTMLElement;
    entry: CreatureSearchEntry;
    index: DataIndexes;
    label: string;
  }
  | {
    kind: 'item';
    anchor: HTMLElement;
    item: PickerItem;
    label: string;
  };

export type PickerPeekProps = PickerPeekData & {
  /** Pointer entered the interactive card: keep the row peek mounted. */
  onPointerEnter?: (event: ReactPointerEvent<HTMLDivElement>) => void;
  /** Pointer left the card: let the owner run its cluster/grace close check. */
  onPointerLeave?: (event: ReactPointerEvent<HTMLDivElement>) => void;
  /** Shared ref so the owner can measure the card while bridging row → card. */
  popRef?: RefObject<HTMLDivElement | null>;
};

function CreaturePeek({ kind, entry, index, label }: { kind: 'creature' | 'fusion'; entry: CreatureSearchEntry; index: DataIndexes; label: string }) {
  const creature = index.creatureById.get(entry.id) ?? null;
  const trait = creature ? index.traitById.get(creature.traitId) ?? null : null;
  const stats = creature && creature.hasStats ? creature.baseStats : null;
  const familyLine = entry.family === entry.race ? entry.family : `${entry.family} · ${entry.race}`;
  const traitName = trait?.name ?? entry.traitName ?? 'Trait not documented';
  const peekSources = [
    {
      key: 'creature',
      role: kind === 'fusion' ? 'Fusion partner' : 'Creature',
      title: entry.name,
      subtitle: `${entry.klass || 'Unknown class'} · ${familyLine}${entry.realmDepth != null ? ` · RD ${entry.realmDepth}` : ''}`,
      claims: creature?.acquisition ?? [],
    },
    {
      key: 'trait-innate',
      role: kind === 'fusion' ? 'Fused trait' : 'Innate trait',
      title: traitName,
      subtitle: trait?.materialName ? `Material: ${trait.materialName || 'not documented'}` : undefined,
      claims: trait?.acquisition ?? [],
    },
  ];
  return (
    <>
      <div className="wb-pick-peek-head">
        <span className="wb-pick-peek-kicker">{label}</span>
        <strong>{entry.name}</strong>
        <span className="wb-pick-peek-meta">
          {entry.klass || 'Unknown class'} · {familyLine}{entry.realmDepth != null ? ` · RD ${entry.realmDepth}` : ''}
        </span>
      </div>
      {stats ? (
        <div className="wb-pick-peek-stats" aria-label="Base stats">
          <span>HP <b>{formatNumber(stats.health)}</b></span>
          <span>ATK <b>{formatNumber(stats.attack)}</b></span>
          <span>INT <b>{formatNumber(stats.intelligence)}</b></span>
          <span>DEF <b>{formatNumber(stats.defense)}</b></span>
          <span>SPD <b>{formatNumber(stats.speed)}</b></span>
          <span>TOT <b>{formatNumber(stats.total)}</b></span>
        </div>
      ) : <span className="wb-pick-peek-note">Stats not documented.</span>}
      <div className="wb-pick-peek-trait">
        <span className="wb-pick-peek-trait-k">
          {kind === 'fusion' ? 'Innate · becomes the fused trait' : 'Innate trait'}
        </span>
        <b>
          {trait?.name ?? entry.traitName ?? 'Trait not documented'}
          {entry.traitDoesNotStack ? <span className="wb-pick-peek-nostack">Does not stack</span> : null}
        </b>
        <p>
          {trait?.text
            ? <GlossaryText text={trait.text}  iconSize={11} />
            : 'Trait text is not documented in this snapshot.'}
        </p>
      </div>
      <div className="wb-pick-peek-sources">
        <SourcesBlock entries={peekSources} compact />
      </div>
    </>
  );
}

function ItemPeek({ item, label }: { item: PickerItem; label: string }) {
  const extras = pickerItemExtra(item);
  const descTitle = extras.descriptionTitle;
  const desc = extras.descriptionText ?? item.description;
  const relicRanks = relicRankEffectsOf(item);
  return (
    <>
      <div className="wb-pick-peek-head">
        <span className="wb-pick-peek-kicker">{label}</span>
        <strong>{item.title}</strong>
        {extras.costLabel ? <span className="dp-cost">{extras.costLabel}</span> : null}
        {item.subtitle ? <span className="wb-pick-peek-meta">{item.subtitle}</span> : null}
      </div>
      {item.badges && item.badges.length > 0 ? (
        <div className="wb-pick-peek-badges">
          {item.badges.map((b, i) => (
            <span key={`${b.label}-${i}`} className={`mini-tag mini-${b.tone ?? 'neutral'}`}>{b.label}</span>
          ))}
        </div>
      ) : null}
      {relicRanks.length > 0 ? (
        <div className="wb-pick-peek-trait wb-pick-peek-relic">
          <span className="wb-pick-peek-trait-k">Rank effects · {relicRanks.length}</span>
          <RelicRankList ranks={relicRanks} variant="peek" />
        </div>
      ) : descTitle || desc ? (
        <div className="wb-pick-peek-trait">
          {descTitle ? (
            <span className="wb-pick-peek-trait-k">{item.sprite ? 'Innate' : 'Effect'} · {descTitle}</span>
          ) : null}
          <p>{desc ? <GlossaryText text={desc}  iconSize={11} /> : 'Text is not documented in this snapshot.'}</p>
        </div>
      ) : null}
      {extras.why ? <div className="wb-pick-peek-why">{extras.why}</div> : null}
      {item.meta ? <span className="wb-pick-peek-note">{item.meta}</span> : null}
      <div className="wb-pick-peek-sources">
        <SourcesBlock claims={item.claims ?? []} compact />
      </div>
    </>
  );
}

/**
 * Rich hover card for a picker row (Option A): anchored beside the hovered row,
 * flips/clamps inside the viewport, and never sits on top of the hovered row
 * (side placement + gap). The card is pointer-interactive so glossary terms and
 * deep links inside it work while the owner bridges the row → card gap. The
 * selected creature/spell stays pinned in the preview band above the list.
 */
export function PickerPeek(props: PickerPeekProps) {
  const anchorRef = useRef<HTMLElement | null>(null);
  anchorRef.current = props.anchor;
  const localPopRef = useRef<HTMLDivElement | null>(null);
  const popRef = props.popRef ?? localPopRef;
  const {
    anchor, label,
  } = props;
  const idKey = props.kind === 'item' ? props.item.id : props.entry.id;
  const layout = useTipPosition({
    open: true,
    anchorRef,
    popRef,
    placement: 'right',
    gap: 10,
    padding: 8,
    deps: [anchor, idKey, props.kind],
  });
  if (typeof document === 'undefined') return null;
  const style = layout
    ? ({
      top: layout.pos.top,
      left: layout.pos.left,
      '--tip-max-w': `${layout.maxWidth}px`,
      '--tip-max-h': `${layout.maxHeight}px`,
    } as CSSProperties)
    : ({ visibility: 'hidden' } as CSSProperties);
  return createPortal(
    <div
      ref={popRef}
      className="info-tip-pop is-rich wb-pick-peek"
      role="tooltip"
      data-placement={layout?.pos.placement ?? 'right'}
      data-peek-kind={props.kind}
      style={style}
      onPointerEnter={props.onPointerEnter}
      onPointerLeave={props.onPointerLeave}
    >
      {props.kind === 'item'
        ? <ItemPeek item={props.item} label={label} />
        : <CreaturePeek kind={props.kind} entry={props.entry} index={props.index} label={label} />}
    </div>,
    document.body,
  );
}
