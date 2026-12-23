import React, { useEffect, useRef, useState } from 'react';
import type { DragEvent as ReactDragEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  FileText, Gem, GripVertical, Plus, Sparkles,
} from 'lucide-react';
import type { AppData, Build, DataIndexes, PartySlot, Trait, ValidationIssue } from '../../lib/types';
import { effectiveCreatureClass } from '../../lib/build';
import { formatNumber } from '../../lib/format';
import { CreatureSprite } from '../../components/ui';
import { GameIcon } from '../../components/GameIcon';
import { InfoTip, useTipPosition, type TipLayout } from '../../components/InfoTip';
import { prefersReducedMotionNow } from './animManifest';
import type { PickerRequest, TraitSlotKind } from './types';

export interface RosterFlash {
  slotIndex: number;
  kind: TraitSlotKind;
  key: string;
}

export interface RosterProps {
  build: Build;
  data: AppData;
  index: DataIndexes;
  issues: ValidationIssue[];
  activeSlot: number;
  activeTrait: TraitSlotKind;
  flash: RosterFlash | null;
  hoverTrait: { slotIndex: number; kind: TraitSlotKind } | null;
  onSelectSlot: (slotIndex: number, kind?: TraitSlotKind) => void;
  onHoverTrait: (slotIndex: number, kind: TraitSlotKind | null) => void;
  onOpenPicker: (req: PickerRequest) => void;
  onReorderSlot: (from: number, to: number) => void;
  onChooseSpec?: () => void;
  hasSpec: boolean;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export interface SlotIssueCounts {
  errors: number;
  warnings: number;
  infos: number;
}

/** Per-slot issue counts (computed once per build change in the parent). */
export function slotIssueCountsMap(party: PartySlot[], issues: ValidationIssue[]): SlotIssueCounts[] {
  const out: SlotIssueCounts[] = party.map(() => ({ errors: 0, warnings: 0, infos: 0 }));
  for (const issue of issues) {
    if (issue.scope !== 'slot' || issue.slotIndex == null) continue;
    const bucket = out[issue.slotIndex];
    if (!bucket) continue;
    if (issue.severity === 'error') bucket.errors += 1;
    else if (issue.severity === 'warning') bucket.warnings += 1;
    else bucket.infos += 1;
  }
  return out;
}

export const MAX_SUMMON_RINGS = 2;
/** Lifetime of a roster summon ring element: phone CSS animation (1150ms) + margin. */
export const SUMMON_RING_MS = 1400;

/**
 * Cap concurrent one-shot summon rings (default <=2) and stamp newly changed
 * slots with a fresh key so their CSS animation remounts. When more slots change
 * than the cap allows, the newly changed slots win; untouched active rings keep
 * their existing key.
 */
export function capSummonRings(
  current: Readonly<Record<string, number>>,
  changed: readonly string[],
  stamp: number,
  max: number = MAX_SUMMON_RINGS,
): Record<string, number> {
  const limit = Math.max(1, Math.floor(max));
  const ids: string[] = [];
  for (const id of [...Object.keys(current), ...changed]) {
    if (!ids.includes(id)) ids.push(id);
  }
  const kept = ids.slice(Math.max(0, ids.length - limit));
  const next: Record<string, number> = {};
  kept.forEach((id) => {
    const prev = current[id];
    const changedAt = changed.indexOf(id);
    next[id] = changedAt >= 0 ? Math.max(stamp + changedAt, (prev ?? 0) + 1) : (prev ?? stamp);
  });
  return next;
}

/** One-shot cue target: the first empty row, otherwise the first unfused creature. */
export function nextStepCue(build: Build): { slotIndex: number; kind: 'creature' | 'fused' } | null {
  const empty = build.party.findIndex((s) => !s.creatureId);
  if (empty >= 0) return { slotIndex: empty, kind: 'creature' };
  const unfused = build.party.findIndex((s) => !!s.creatureId && (!s.fusionId || s.fusionId === s.creatureId));
  if (unfused >= 0) return { slotIndex: unfused, kind: 'fused' };
  return null;
}

// ---------------------------------------------------------------------------
// Fixed peek card (full creature / trait / gear info; never shifts layout)
// ---------------------------------------------------------------------------

interface PeekState {
  slotIndex: number;
  /** Trigger element the portaled card is anchored to (re-measured on scroll/resize). */
  anchor: HTMLElement;
}

function PeekCard({
  slot, slotIndex, data, index, layout, popRef, onPointerEnter, onPointerLeave,
}: {
  slot: PartySlot;
  slotIndex: number;
  data: AppData;
  index: DataIndexes;
  layout: TipLayout | null;
  popRef: React.RefObject<HTMLDivElement | null>;
  onPointerEnter: () => void;
  onPointerLeave: () => void;
}) {
  const creature = slot.creatureId ? index.creatureById.get(slot.creatureId) ?? null : null;
  const fusion = slot.fusionId ? index.creatureById.get(slot.fusionId) ?? null : null;
  const hasFusion = !!creature && !!fusion && fusion.id !== creature.id;
  const innate = creature ? index.traitById.get(creature.traitId) ?? null : null;
  const fused = hasFusion && fusion ? index.traitById.get(fusion.traitId) ?? null : null;
  const artTrait = slot.artifactTraitId ? index.traitById.get(slot.artifactTraitId) ?? null : null;
  const artType = slot.artifact.typeId ? index.artifactTypeById.get(slot.artifact.typeId) ?? null : null;
  const statMods = slot.artifact.statSlots.filter(Boolean).map((id) => index.artModById.get(id!)?.name ?? id);
  const trickMods = slot.artifact.trickSlots.filter(Boolean).map((id) => index.artModById.get(id!)?.name ?? id);
  const artSpell = slot.artifact.spellSlotId ? index.spellById.get(slot.artifact.spellSlotId) ?? null : null;
  const gemLines = slot.gems.map((g) => {
    const spell = g.spellId ? index.spellById.get(g.spellId) ?? null : null;
    const props = g.propertyIds.filter(Boolean).map((pid) => index.gemPropById.get(pid!)?.name ?? pid).join(', ');
    return { spell: spell?.name ?? null, tier: g.tier, props };
  }).filter((g) => g.spell);
  const netherTraitNames = slot.nether.traitIds.filter(Boolean).map((id) => index.traitById.get(id!)?.name ?? 'Unknown trait');
  const netherSpellNames = slot.nether.spellIds.filter(Boolean).map((id) => index.spellById.get(id!)?.name ?? 'Unknown spell');
  const stats = creature?.baseStats ?? null;
  const style: React.CSSProperties = layout
    ? ({
      top: layout.pos.top,
      left: layout.pos.left,
      '--tip-max-w': `${layout.maxWidth}px`,
      '--tip-max-h': `${layout.maxHeight}px`,
    } as React.CSSProperties)
    : { visibility: 'hidden' };

  return (
    <div
      ref={popRef}
      className="info-tip-pop is-rich wb-peek"
      role="tooltip"
      data-peek-slot={slotIndex}
      style={style}
      onMouseEnter={onPointerEnter}
      onMouseLeave={onPointerLeave}
    >
      <div className="wb-peek-head">
        <span className="wb-peek-idx">Slot {pad2(slotIndex + 1)}</span>
        <strong>{creature?.name ?? (slot.creatureId ? 'Unknown creature' : 'Empty slot')}</strong>
        {creature ? (
          <span className="wb-peek-meta">
            {creature.klass} · {creature.family}{creature.race !== creature.family ? ` · ${creature.race}` : ''}
            {creature.realmDepth != null ? ` · RD ${creature.realmDepth}` : ''}
          </span>
        ) : null}
      </div>
      {stats ? (
        <div className="wb-peek-stats" aria-label="Base stats">
          <span>HP <b>{formatNumber(stats.health)}</b></span>
          <span>ATK <b>{formatNumber(stats.attack)}</b></span>
          <span>INT <b>{formatNumber(stats.intelligence)}</b></span>
          <span>DEF <b>{formatNumber(stats.defense)}</b></span>
          <span>SPD <b>{formatNumber(stats.speed)}</b></span>
          <span>Total <b>{formatNumber(stats.total)}</b></span>
        </div>
      ) : null}
      {creature ? (
        <div className="wb-peek-row">
          <span className="wb-peek-k">Innate trait</span>
          <b>{innate?.name ?? creature.traitName}{innate?.doesNotStack ? <span className="wb-peek-nostack">Does not stack</span> : null}</b>
          <p>{innate?.text ?? 'Trait text is not documented in this snapshot.'}</p>
        </div>
      ) : null}
      {hasFusion && fusion ? (
        <div className="wb-peek-row">
          <span className="wb-peek-k">Fused trait · via {fusion.name}</span>
          <b>{fused?.name ?? fusion.traitName}{fused?.doesNotStack ? <span className="wb-peek-nostack">Does not stack</span> : null}</b>
          <p>{fused?.text ?? 'Trait text is not documented in this snapshot.'}</p>
        </div>
      ) : null}
      <div className="wb-peek-row">
        <span className="wb-peek-k">Artifact</span>
        <b>
          {artType ? `${artType.name} · Tier ${slot.artifact.tier}${slot.artifact.extraUpgrade ? ' + post-50' : ''}` : 'No artifact type'}
          {artTrait ? ` · ${artTrait.name}` : ''}
          {artTrait?.doesNotStack ? <span className="wb-peek-nostack">Does not stack</span> : null}
        </b>
        <p>{artTrait?.text ?? 'No Artifact trait planned.'}</p>
        {statMods.length > 0 || trickMods.length > 0 || artSpell ? (
          <p>
            {statMods.length ? `Stat: ${statMods.join(', ')}` : ''}
            {trickMods.length ? `${statMods.length ? ' · ' : ''}Trick: ${trickMods.join(', ')}` : ''}
            {artSpell ? `${statMods.length || trickMods.length ? ' · ' : ''}Spell: ${artSpell.name}` : ''}
          </p>
        ) : null}
      </div>
      <div className="wb-peek-row">
        <span className="wb-peek-k">Nether stone</span>
        <b>{slot.nether.enabled ? `On · rarity ${formatNumber(slot.nether.rarity)} · +${slot.nether.extraGemSlots} gem slot${slot.nether.extraGemSlots === 1 ? '' : 's'}` : 'Off'}</b>
        {slot.nether.enabled && (netherTraitNames.length > 0 || netherSpellNames.length > 0) ? (
          <p>
            {netherTraitNames.length ? `Traits: ${netherTraitNames.join(', ')}` : ''}
            {netherSpellNames.length ? `${netherTraitNames.length ? ' · ' : ''}Spells: ${netherSpellNames.join(', ')}` : ''}
          </p>
        ) : null}
        {slot.nether.note ? <p>Note: {slot.nether.note}</p> : null}
      </div>
      <div className="wb-peek-row">
        <span className="wb-peek-k">Spell Gems</span>
        {gemLines.length > 0 ? (
          <ul className="wb-peek-gems">
            {gemLines.map((g, i) => (
              <li key={i}><b>{g.spell}</b> T{g.tier}{g.props ? ` · ${g.props}` : ''}</li>
            ))}
          </ul>
        ) : <p>No Spell Gems socketed.</p>}
      </div>
      {slot.notes.trim() ? (
        <div className="wb-peek-row">
          <span className="wb-peek-k">Slot notes</span>
          <p>{slot.notes.trim()}</p>
        </div>
      ) : null}
    </div>
  );
}

interface TraitSlotProps {
  kind: TraitSlotKind;
  name: string;
  subline: string;
  tag?: string | null;
  cue?: boolean;
  active: boolean;
  empty?: boolean;
  missing?: boolean;
  noStack?: boolean;
  disabled?: boolean;
  onActivate: () => void;
  onHover: () => void;
  onLeave: () => void;
  onPeek: (el: HTMLElement | null) => void;
}

function TraitSlot({
  kind, name, subline, tag, cue = false, active, empty = false, missing = false, noStack = false, disabled = false,
  onActivate, onHover, onLeave, onPeek,
}: TraitSlotProps) {
  const kicker = kind === 'innate' ? 'Innate' : kind === 'fused' ? 'Fused' : 'Artifact';
  return (
    <button
      type="button"
      className={`wb-tslot is-${kind}${active ? ' is-active' : ''}${empty ? ' is-empty' : ''}${missing ? ' is-missing' : ''}${cue ? ' is-cue' : ''}`}
      data-trait-slot={kind}
      aria-pressed={active}
      aria-label={`${kicker} trait: ${name}${subline ? ` — ${subline}` : ''}${noStack ? ' (does not stack)' : ''}`}
      disabled={disabled}
      onClick={(e) => { e.stopPropagation(); onActivate(); }}
      onMouseEnter={(e) => { onHover(); onPeek(e.currentTarget); }}
      onMouseLeave={() => { onLeave(); onPeek(null); }}
      onFocus={(e) => { onHover(); onPeek(e.currentTarget); }}
      onBlur={() => { onLeave(); onPeek(null); }}
    >
      <span className="wb-tslot-head">
        <span className="wb-tslot-kicker">{kicker}</span>
        {tag ? <span className={`wb-tslot-tag${tag === 'FUSE' ? ' is-fuse' : ''}${tag === 'NEXT' ? ' is-next' : ''}`}>{tag}</span> : null}
        {noStack ? <span className="wb-tslot-tag is-warn">NS</span> : null}
      </span>
      <span className="wb-tslot-name">{name}</span>
      <span className="wb-tslot-sub">{subline}</span>
    </button>
  );
}

interface RosterRowProps {
  slot: PartySlot;
  slotIndex: number;
  data: AppData;
  index: DataIndexes;
  selected: boolean;
  activeTrait: TraitSlotKind | null;
  hoverTrait: TraitSlotKind | null;
  counts: SlotIssueCounts;
  flashKind: TraitSlotKind | null;
  flashKey: string | null;
  cue: 'creature' | 'fused' | null;
  isDragging: boolean;
  isDropTarget: boolean;
  isFirst: boolean;
  isLast: boolean;
  summonKey: number | null;
  onSelectSlot: (slotIndex: number, kind?: TraitSlotKind) => void;
  onHoverTrait: (slotIndex: number, kind: TraitSlotKind | null) => void;
  onOpenPicker: (req: PickerRequest) => void;
  onReorderSlot: (from: number, to: number) => void;
  onPeek: (slotIndex: number, el: HTMLElement | null) => void;
  onClosePeek: () => void;
  onDragStart: (slotIndex: number, e: ReactDragEvent<HTMLElement>) => void;
  onDragOver: (slotIndex: number, e: ReactDragEvent<HTMLDivElement>) => void;
  onDrop: (slotIndex: number, e: ReactDragEvent<HTMLDivElement>) => void;
  onDragEnd: () => void;
}

const RosterRow = React.memo(function RosterRow({
  slot, slotIndex, data, index, selected, activeTrait, hoverTrait, counts, flashKind, flashKey, cue,
  isDragging, isDropTarget, onSelectSlot, onHoverTrait, onOpenPicker, onReorderSlot, onPeek, onClosePeek,
  onDragStart, onDragOver, onDrop, onDragEnd, summonKey,
}: RosterRowProps) {
  const number = pad2(slotIndex + 1);
  const creature = slot.creatureId ? index.creatureById.get(slot.creatureId) ?? null : null;
  const fusion = slot.fusionId ? index.creatureById.get(slot.fusionId) ?? null : null;
  const hasFusion = !!creature && !!fusion && fusion.id !== creature.id;
  const fusionMissing = !!slot.fusionId && (!fusion || fusion.id === slot.creatureId);
  const effectiveKlass = creature ? effectiveCreatureClass(slot, index) ?? creature.klass ?? '' : '';
  const innateTrait: Trait | null = creature ? index.traitById.get(creature.traitId) ?? null : null;
  const fusedTrait: Trait | null = hasFusion && fusion ? index.traitById.get(fusion.traitId) ?? null : null;
  const artTrait: Trait | null = slot.artifactTraitId ? index.traitById.get(slot.artifactTraitId) ?? null : null;
  const artType = slot.artifact.typeId ? index.artifactTypeById.get(slot.artifact.typeId) ?? null : null;

  const familyLine = creature ? (creature.family === creature.race ? creature.family : `${creature.family} · ${creature.race}`) : '';
  const rd = creature && typeof creature.realmDepth === 'number' && Number.isFinite(creature.realmDepth)
    ? `RD ${creature.realmDepth}`
    : '';
  const gemCount = slot.gems.filter((g) => !!g.spellId).length;
  const netherOn = slot.nether.enabled;
  const netherEntries = slot.nether.traitIds.some(Boolean) || slot.nether.spellIds.some(Boolean) || (slot.nether.extraGemSlots || 0) > 0;
  const hasNotes = slot.notes.trim().length > 0;
  const tone = counts.errors > 0 ? 'error' : counts.warnings > 0 ? 'warn' : creature ? 'ok' : 'idle';
  const legalTitle = counts.errors > 0
    ? `${counts.errors} error${counts.errors === 1 ? '' : 's'}${counts.warnings ? `, ${counts.warnings} warning${counts.warnings === 1 ? '' : 's'}` : ''} in Slot ${number}`
    : counts.warnings > 0
      ? `${counts.warnings} warning${counts.warnings === 1 ? '' : 's'} in Slot ${number}`
      : creature ? `Slot ${number}: no issues flagged` : `Slot ${number}: empty`;

  const hover = (kind: TraitSlotKind) => () => onHoverTrait(slotIndex, kind);
  const leave = () => onHoverTrait(slotIndex, null);
  const peek = (el: HTMLElement | null) => onPeek(slotIndex, el);

  const openCreature = () => { onClosePeek(); onOpenPicker({ kind: 'creature', slotIndex }); };
  const openFusion = () => {
    onClosePeek();
    if (!creature) {
      openCreature();
      return;
    }
    onOpenPicker({ kind: 'fusion', slotIndex });
  };
  const openArtifactTrait = () => { onClosePeek(); onOpenPicker({ kind: 'artifactTrait', slotIndex }); };

  // --- Trait slot content ---
  const innateName = creature
    ? (innateTrait?.name || creature.traitName || 'Innate trait')
    : (slot.creatureId ? 'Unknown creature' : 'No creature');
  const innateSub = creature ? (innateTrait?.doesNotStack ? 'innate · does not stack' : 'class trait') : '＋ Choose creature';

  let fusedName: string;
  let fusedSub: string;
  let fusedTag: string | null = null;
  let fusedEmpty = false;
  let fusedMissing = false;
  if (hasFusion && fusion) {
    fusedName = fusedTrait?.name || fusion.traitName || 'Fused trait';
    fusedSub = `via ${fusion.name}`;
    fusedTag = 'FUSE';
  } else if (fusionMissing) {
    fusedName = 'Partner missing';
    fusedSub = '＋ Choose a partner';
    fusedEmpty = true;
    fusedMissing = true;
  } else if (!creature) {
    fusedName = 'No creature';
    fusedSub = 'Pick a creature first';
    fusedEmpty = true;
  } else if (cue === 'fused') {
    fusedName = '＋ Fusion';
    fusedSub = 'Choose a partner';
    fusedTag = 'NEXT';
  } else {
    fusedName = '＋ Choose partner';
    fusedSub = 'inherits innate trait';
  }

  const artifactName = artTrait?.name ?? (slot.artifactTraitId ? 'Unknown trait' : 'Not set');
  const artifactSub = artTrait
    ? `T${slot.artifact.tier}${artType ? ` · ${artType.name.toLowerCase()}` : ' · artifact trait'}`
    : (slot.artifactTraitId ? 'missing in snapshot' : '＋ Choose trait');
  const artifactEmpty = !artTrait;

  return (
    <div
      className={`wb-row${selected ? ' is-selected' : ''}${creature ? '' : ' is-empty'}${isDragging ? ' is-dragging' : ''}${isDropTarget ? ' is-drop-target' : ''}${cue === 'creature' ? ' is-start' : ''}`}
      data-slot-index={slotIndex}
      data-slot-id={slot.id}
      onClick={() => { onSelectSlot(slotIndex); onClosePeek(); }}
      onDragOver={(e) => onDragOver(slotIndex, e)}
      onDrop={(e) => onDrop(slotIndex, e)}
    >
      <div className="wb-row-main">
        <span
          className="wb-row-grip"
          draggable
          role="button"
          tabIndex={0}
          aria-label={`Reorder Slot ${number}. Drag, or press Alt+Arrow Up or Down.`}
          onClick={(e) => e.stopPropagation()}
          onDragStart={(e) => onDragStart(slotIndex, e)}
          onDragEnd={onDragEnd}
          onKeyDown={(e) => {
            if (!e.altKey) return;
            if (e.key === 'ArrowUp' && slotIndex > 0) { e.preventDefault(); onReorderSlot(slotIndex, slotIndex - 1); }
            else if (e.key === 'ArrowDown' && slotIndex < 5) { e.preventDefault(); onReorderSlot(slotIndex, slotIndex + 1); }
          }}
        >
          <GripVertical size={13} aria-hidden="true" />
        </span>
        <span className="wb-row-idx" aria-hidden="true">{number}</span>

        <button
          type="button"
          className="wb-row-creature"
          onClick={(e) => { e.stopPropagation(); openCreature(); }}
          onMouseEnter={(e) => peek(e.currentTarget)}
          onMouseLeave={() => peek(null)}
          onFocus={(e) => peek(e.currentTarget)}
          onBlur={() => peek(null)}
          aria-label={creature
            ? `Slot ${number} creature ${creature.name}${hasFusion && fusion ? ` fused with ${fusion.name}` : ''}. Replace creature`
            : `Slot ${number}: choose a creature`}
        >
          <span className={`wb-row-sprite-wrap${creature ? '' : ' is-empty'}`}>
            {creature ? (
              <>
                <CreatureSprite name={creature.name} sprite={creature.sprite} klass={creature.klass} size="sm" />
                {hasFusion && fusion ? (
                  <span className="wb-row-fusion-sprite">
                    <CreatureSprite name={fusion.name} sprite={fusion.sprite} klass={fusion.klass} size="xs" />
                  </span>
                ) : null}
                {summonKey != null ? <span key={summonKey} className="wb-row-sprite-ring" aria-hidden="true" /> : null}
              </>
            ) : (
              <span className="wb-row-sprite-empty" aria-hidden="true"><Plus size={15} /></span>
            )}
          </span>
          <span className="wb-row-creature-text">
            {creature ? (
              <>
                <span className="wb-row-name">{creature.name}</span>
                <span className="wb-row-meta">
                  {effectiveKlass ? <GameIcon kind="class" id={effectiveKlass} size={11} label={effectiveKlass} decorative /> : null}
                  <span className="wb-row-meta-text">
                    {effectiveKlass || 'Unknown'}{familyLine ? ` · ${familyLine}` : ''}{rd ? ` · ${rd}` : ''}
                  </span>
                </span>
              </>
            ) : (
              <>
                <span className="wb-row-name is-empty">
                  {slot.creatureId ? 'Replace unknown creature' : cue === 'creature' ? 'Start here · Choose a creature' : 'Choose a creature'}
                </span>
                <span className="wb-row-meta"><span className="wb-row-meta-text">{slot.creatureId ? 'Not in this snapshot' : 'Empty slot'} · click to pick</span></span>
              </>
            )}
          </span>
        </button>

        <div className="wb-row-traits" role="group" aria-label={`Slot ${number} trait slots`}>
          <TraitSlot
            kind="innate"
            name={innateName}
            subline={innateSub}
            empty={!creature}
            missing={!!slot.creatureId && !creature}
            noStack={!!innateTrait?.doesNotStack}
            active={selected && activeTrait === 'innate'}
            onActivate={() => { onSelectSlot(slotIndex, 'innate'); openCreature(); }}
            onHover={hover('innate')}
            onLeave={leave}
            onPeek={peek}
          />
          <TraitSlot
            kind="fused"
            name={fusedName}
            subline={fusedSub}
            tag={fusedTag}
            cue={cue === 'fused'}
            empty={fusedEmpty}
            missing={fusedMissing}
            noStack={!!fusedTrait?.doesNotStack}
            active={selected && activeTrait === 'fused'}
            onActivate={() => { onSelectSlot(slotIndex, 'fused'); openFusion(); }}
            onHover={hover('fused')}
            onLeave={leave}
            onPeek={peek}
          />
          <TraitSlot
            kind="artifact"
            name={artifactName}
            subline={artifactSub}
            empty={artifactEmpty}
            missing={!!slot.artifactTraitId && !artTrait}
            noStack={!!artTrait?.doesNotStack}
            active={selected && activeTrait === 'artifact'}
            onActivate={() => { onSelectSlot(slotIndex, 'artifact'); openArtifactTrait(); }}
            onHover={hover('artifact')}
            onLeave={leave}
            onPeek={peek}
          />
        </div>

        <span className="wb-row-markers" aria-label={`Slot ${number} state`}>
          {netherOn || netherEntries ? (
            <InfoTip
              plain
              placement="top"
              triggerClassName={`wb-marker is-nether${netherOn ? '' : ' is-off'}`}
              label={netherOn ? `Nether blueprint on${netherEntries ? ' · entries planned' : ''}` : 'Nether blueprint off · entries kept'}
              content={netherOn ? `Nether blueprint on${netherEntries ? ' · entries planned' : ''}` : 'Nether blueprint off · entries kept'}
            >
              <Sparkles size={12} aria-hidden="true" />
            </InfoTip>
          ) : null}
          {gemCount > 0 ? (
            <InfoTip
              plain
              placement="top"
              triggerClassName="wb-marker is-gems"
              label={`${gemCount} Spell Gem${gemCount === 1 ? '' : 's'} with a spell`}
              content={`${gemCount} Spell Gem${gemCount === 1 ? '' : 's'} with a spell socketed.`}
            >
              <Gem size={12} aria-hidden="true" /><span>{gemCount}</span>
            </InfoTip>
          ) : null}
          {hasNotes ? (
            <InfoTip
              plain
              placement="top"
              triggerClassName="wb-marker is-notes"
              label="Slot note"
              content="This slot has a note. Open Slot → Notes to read or edit it."
            >
              <FileText size={12} aria-hidden="true" />
            </InfoTip>
          ) : null}
          <span className={`wb-legaldot is-${tone}`} role="img" aria-label={legalTitle} />
        </span>

        {flashKind ? <span key={flashKey ?? `${flashKind}`} className={`wb-row-flash is-${flashKind}`} aria-hidden="true" /> : null}
      </div>
    </div>
  );
});

export function Roster({
  build, data, index, issues, activeSlot, activeTrait, flash, hoverTrait,
  onSelectSlot, onHoverTrait, onOpenPicker, onReorderSlot, onChooseSpec, hasSpec,
}: RosterProps) {
  const dragFromRef = useRef<number | null>(null);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const [peek, setPeek] = useState<PeekState | null>(null);
  const [summonRings, setSummonRings] = useState<Record<string, number>>({});
  const prevCreaturesRef = useRef<Record<string, string | null> | null>(null);
  const ringTimersRef = useRef<Record<string, number>>({});
  const summonRingsRef = useRef<Record<string, number>>({});
  const ringSeqRef = useRef(0);
  const commitSummonRings = (next: Record<string, number>) => {
    summonRingsRef.current = next;
    setSummonRings(next);
  };
  const peekAnchorRef = useRef<HTMLElement | null>(null);
  const peekPopRef = useRef<HTMLDivElement | null>(null);
  const peekTimerRef = useRef<number | null>(null);
  peekAnchorRef.current = peek?.anchor ?? null;

  const cancelPeekClose = () => {
    if (peekTimerRef.current != null) {
      window.clearTimeout(peekTimerRef.current);
      peekTimerRef.current = null;
    }
  };

  const closePeekNow = () => {
    cancelPeekClose();
    setPeek(null);
  };

  const schedulePeekClose = (slotIndex: number) => {
    cancelPeekClose();
    peekTimerRef.current = window.setTimeout(() => {
      peekTimerRef.current = null;
      setPeek((cur) => (cur && cur.slotIndex === slotIndex ? null : cur));
    }, 140);
  };

  const peekLayout = useTipPosition({
    open: !!peek,
    anchorRef: peekAnchorRef,
    popRef: peekPopRef,
    placement: 'right',
    gap: 8,
    padding: 8,
    deps: [peek?.slotIndex, peek?.anchor],
  });

  const counts = slotIssueCountsMap(build.party, issues);
  const cue = nextStepCue(build);
  const filled = build.party.filter((s) => !!s.creatureId).length;
  const fusedCount = build.party.filter((s) => !!s.creatureId && !!s.fusionId && s.fusionId !== s.creatureId).length;

  // One-shot summon ring when a slot's creature changes (not on first render).
  // At most two rings run at once; reduced motion triggers none (CSS hides any).
  useEffect(() => {
    const prev = prevCreaturesRef.current;
    const next: Record<string, string | null> = {};
    for (const slot of build.party) next[slot.id] = slot.creatureId;
    if (prev) {
      const changed = build.party
        .filter((slot) => prev[slot.id] !== undefined && prev[slot.id] !== slot.creatureId && !!slot.creatureId)
        .map((slot) => slot.id);
      if (changed.length > 0) {
        if (prefersReducedMotionNow()) {
          for (const timer of Object.values(ringTimersRef.current)) window.clearTimeout(timer);
          ringTimersRef.current = {};
          if (Object.keys(summonRingsRef.current).length > 0) commitSummonRings({});
        } else {
          ringSeqRef.current += 1;
          const stamp = Date.now() + ringSeqRef.current * 1000;
          const capped = capSummonRings(summonRingsRef.current, changed, stamp);
          const changedSet = new Set(changed);
          for (const id of Object.keys(ringTimersRef.current)) {
            if (!(id in capped)) {
              window.clearTimeout(ringTimersRef.current[id]);
              delete ringTimersRef.current[id];
            }
          }
          for (const id of Object.keys(capped)) {
            if (!changedSet.has(id)) continue;
            if (ringTimersRef.current[id] != null) window.clearTimeout(ringTimersRef.current[id]);
            ringTimersRef.current[id] = window.setTimeout(() => {
              delete ringTimersRef.current[id];
              const cur = summonRingsRef.current;
              if (!(id in cur)) return;
              const copy = { ...cur };
              delete copy[id];
              commitSummonRings(copy);
            }, SUMMON_RING_MS);
          }
          commitSummonRings(capped);
        }
      }
    }
    prevCreaturesRef.current = next;
  }, [build.party]);

  useEffect(() => () => {
    for (const timer of Object.values(ringTimersRef.current)) window.clearTimeout(timer);
    if (peekTimerRef.current != null) window.clearTimeout(peekTimerRef.current);
  }, []);

  // Esc dismisses the hover peek without waiting for pointer leave.
  useEffect(() => {
    if (!peek) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        cancelPeekClose();
        setPeek(null);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [peek]);

  const showPeek = (slotIndex: number, el: HTMLElement | null) => {
    if (!el) {
      if (peekTimerRef.current == null) schedulePeekClose(slotIndex);
      return;
    }
    cancelPeekClose();
    setPeek((cur) => (cur && cur.slotIndex === slotIndex && cur.anchor === el ? cur : { slotIndex, anchor: el }));
  };

  const handleDragStart = (idx: number, e: ReactDragEvent<HTMLElement>) => {
    dragFromRef.current = idx;
    setDragFrom(idx);
    try {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', String(idx));
    } catch {
      // Synthetic events may not expose dataTransfer; state still carries the source.
    }
  };
  const handleDragOver = (idx: number, e: ReactDragEvent<HTMLDivElement>) => {
    if (dragFromRef.current == null) return;
    e.preventDefault();
    try { e.dataTransfer.dropEffect = 'move'; } catch { /* ignore */ }
    if (dragOver !== idx) setDragOver(idx);
  };
  const handleDrop = (idx: number, e: ReactDragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const from = dragFromRef.current;
    dragFromRef.current = null;
    setDragFrom(null);
    setDragOver(null);
    if (from == null || from === idx) return;
    onReorderSlot(from, idx);
  };
  const handleDragEnd = () => {
    dragFromRef.current = null;
    setDragFrom(null);
    setDragOver(null);
  };

  const peekSlot = peek ? build.party[peek.slotIndex] : null;

  return (
    <section className="wb-roster" aria-label="Party roster">
      <header className="wb-roster-head">
        <div className="wb-roster-title-wrap">
          <span className="obs-section-rune" aria-hidden="true" />
          <h2 className="wb-roster-title">Party roster</h2>
        </div>
        <span className="wb-roster-count">
          {filled}/{build.party.length} creatures · {fusedCount}/{build.party.length} fused
        </span>
      </header>

      {!hasSpec && onChooseSpec ? (
        <button type="button" className="wb-roster-spec-cue" onClick={onChooseSpec}>
          <Sparkles size={13} aria-hidden="true" />
          <span><strong>Choose a specialization</strong> — sets perks, Anointments and checks.</span>
          <span className="wb-roster-spec-cue-cta">Choose →</span>
        </button>
      ) : null}

      <div className="wb-roster-list" role="list" aria-label="Slots">
        {build.party.map((slot, idx) => {
          const flashHere = flash && flash.slotIndex === idx ? flash : null;
          return (
            <div key={slot.id} role="listitem">
              <RosterRow
                slot={slot}
                slotIndex={idx}
                data={data}
                index={index}
                selected={activeSlot === idx}
                activeTrait={activeSlot === idx ? activeTrait : null}
                hoverTrait={hoverTrait && hoverTrait.slotIndex === idx ? hoverTrait.kind : null}
                counts={counts[idx] ?? { errors: 0, warnings: 0, infos: 0 }}
                flashKind={flashHere?.kind ?? null}
                flashKey={flashHere?.key ?? null}
                cue={cue && cue.slotIndex === idx ? cue.kind : null}
                isDragging={dragFrom === idx}
                isDropTarget={dragOver === idx && dragFrom != null && dragFrom !== idx}
                isFirst={idx === 0}
                isLast={idx === build.party.length - 1}
                summonKey={summonRings[slot.id] ?? null}
                onSelectSlot={onSelectSlot}
                onHoverTrait={onHoverTrait}
                onOpenPicker={onOpenPicker}
                onReorderSlot={onReorderSlot}
                onPeek={showPeek}
                onClosePeek={closePeekNow}
                onDragStart={handleDragStart}
                onDragOver={handleDragOver}
                onDrop={handleDrop}
                onDragEnd={handleDragEnd}
              />
            </div>
          );
        })}
      </div>

      <footer className="wb-roster-foot">
        <span className="wb-roster-foot-note">
          Click a trait to pick · drag the grip to reorder · gear lives in Team → Gear.
        </span>
      </footer>

      {peek && peekSlot && typeof document !== 'undefined'
        ? createPortal(
          <PeekCard
            slot={peekSlot}
            slotIndex={peek.slotIndex}
            data={data}
            index={index}
            layout={peekLayout}
            popRef={peekPopRef}
            onPointerEnter={cancelPeekClose}
            onPointerLeave={() => schedulePeekClose(peek.slotIndex)}
          />,
          document.body,
        )
        : null}
    </section>
  );
}

export { RosterRow };
