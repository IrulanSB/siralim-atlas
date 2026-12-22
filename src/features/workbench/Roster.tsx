import React, { useRef, useState } from 'react';
import type { DragEvent as ReactDragEvent, ReactNode } from 'react';
import {
  ChevronDown, Dna, FileText, Gem, GripVertical, Plus, Sparkles,
} from 'lucide-react';
import type { AppData, Build, DataIndexes, PartySlot, Trait, ValidationIssue } from '../../lib/types';
import { effectiveCreatureClass } from '../../lib/build';
import { CreatureSprite } from '../../components/ui';
import { GameIcon } from '../../components/GameIcon';
import type { OpenPicker, PickerRequest, TraitSlotKind } from './types';
import { pickerContextTitle } from './workbenchHelpers';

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
  expandedSlots: ReadonlySet<string>;
  flash: RosterFlash | null;
  hoverTrait: { slotIndex: number; kind: TraitSlotKind } | null;
  onSelectSlot: (slotIndex: number, kind?: TraitSlotKind) => void;
  onHoverTrait: (slotIndex: number, kind: TraitSlotKind | null) => void;
  onOpenPicker: (req: PickerRequest) => void;
  onToggleMore: (slotId: string) => void;
  onReorderSlot: (from: number, to: number) => void;
  renderMore: (slotIndex: number) => ReactNode;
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

/** One-shot cue target: the first empty row, otherwise the first unfused creature. */
export function nextStepCue(build: Build): { slotIndex: number; kind: 'creature' | 'fused' } | null {
  const empty = build.party.findIndex((s) => !s.creatureId);
  if (empty >= 0) return { slotIndex: empty, kind: 'creature' };
  const unfused = build.party.findIndex((s) => !!s.creatureId && (!s.fusionId || s.fusionId === s.creatureId));
  if (unfused >= 0) return { slotIndex: unfused, kind: 'fused' };
  return null;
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
  title?: string;
  disabled?: boolean;
  onActivate: () => void;
  onHover: () => void;
  onLeave: () => void;
}

function TraitSlot({
  kind, name, subline, tag, cue = false, active, empty = false, missing = false, noStack = false, title, disabled = false,
  onActivate, onHover, onLeave,
}: TraitSlotProps) {
  const kicker = kind === 'innate' ? 'Innate' : kind === 'fused' ? 'Fused' : 'Artifact';
  return (
    <button
      type="button"
      className={`wb-tslot is-${kind}${active ? ' is-active' : ''}${empty ? ' is-empty' : ''}${missing ? ' is-missing' : ''}${cue ? ' is-cue' : ''}`}
      data-trait-slot={kind}
      aria-pressed={active}
      aria-label={`${kicker} trait: ${name}${subline ? ` — ${subline}` : ''}`}
      title={title}
      disabled={disabled}
      onClick={(e) => { e.stopPropagation(); onActivate(); }}
      onMouseEnter={onHover}
      onMouseLeave={onLeave}
      onFocus={onHover}
      onBlur={onLeave}
    >
      <span className="wb-tslot-head">
        <span className="wb-tslot-kicker">{kicker}</span>
        {tag ? <span className={`wb-tslot-tag${tag === 'FUSE' ? ' is-fuse' : ''}${tag === 'NEXT' ? ' is-next' : ''}`}>{tag}</span> : null}
        {noStack ? <span className="wb-tslot-tag is-warn" title="Does not stack with other copies of this trait">NS</span> : null}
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
  expanded: boolean;
  flashKind: TraitSlotKind | null;
  flashKey: string | null;
  cue: 'creature' | 'fused' | null;
  isDragging: boolean;
  isDropTarget: boolean;
  isFirst: boolean;
  isLast: boolean;
  onSelectSlot: (slotIndex: number, kind?: TraitSlotKind) => void;
  onHoverTrait: (slotIndex: number, kind: TraitSlotKind | null) => void;
  onOpenPicker: (req: PickerRequest) => void;
  onToggleMore: (slotId: string) => void;
  onReorderSlot: (from: number, to: number) => void;
  onDragStart: (slotIndex: number, e: ReactDragEvent<HTMLElement>) => void;
  onDragOver: (slotIndex: number, e: ReactDragEvent<HTMLDivElement>) => void;
  onDrop: (slotIndex: number, e: ReactDragEvent<HTMLDivElement>) => void;
  onDragEnd: () => void;
  more?: ReactNode;
}

const RosterRow = React.memo(function RosterRow({
  slot, slotIndex, data, index, selected, activeTrait, hoverTrait, counts, expanded, flashKind, flashKey, cue,
  isDragging, isDropTarget, onSelectSlot, onHoverTrait, onOpenPicker, onToggleMore, onReorderSlot,
  onDragStart, onDragOver, onDrop, onDragEnd, more,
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

  const moreOpen = expanded;
  const hover = (kind: TraitSlotKind) => () => onHoverTrait(slotIndex, kind);
  const leave = () => onHoverTrait(slotIndex, null);

  const openCreature = () => onOpenPicker({ kind: 'creature', slotIndex });
  const openFusion = () => {
    if (!creature) {
      openCreature();
      return;
    }
    onOpenPicker({ kind: 'fusion', slotIndex });
  };
  const openArtifactTrait = () => onOpenPicker({ kind: 'artifactTrait', slotIndex });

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

  // --- Preview titles (shown in the inspector on hover) ---
  const titleFor = (kind: TraitSlotKind) => {
    const trait = kind === 'innate' ? innateTrait : kind === 'fused' ? fusedTrait : artTrait;
    if (!trait) return undefined;
    return `${trait.name} — ${trait.text}`;
  };

  return (
    <div
      className={`wb-row${selected ? ' is-selected' : ''}${creature ? '' : ' is-empty'}${isDragging ? ' is-dragging' : ''}${isDropTarget ? ' is-drop-target' : ''}${expanded ? ' is-expanded' : ''}${cue === 'creature' ? ' is-start' : ''}`}
      data-slot-index={slotIndex}
      data-slot-id={slot.id}
      onClick={() => onSelectSlot(slotIndex)}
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
          title="Drag to reorder slot (or focus + Alt+↑/↓)"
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
          title={creature ? `Slot ${number}: ${creature.name} — click to replace` : `Slot ${number}: choose a primary creature`}
          aria-label={creature ? `Slot ${number} creature ${creature.name}. Replace creature` : `Slot ${number}: choose a creature`}
        >
          <span className={`wb-row-sprite-wrap${creature ? '' : ' is-empty'}`}>
            {creature ? (
              <CreatureSprite name={creature.name} sprite={creature.sprite} klass={creature.klass} size="sm" />
            ) : (
              <span className="wb-row-sprite-empty" aria-hidden="true"><Plus size={15} /></span>
            )}
          </span>
          <span className="wb-row-creature-text">
            {creature ? (
              <>
                <span className="wb-row-name">{creature.name}</span>
                <span className="wb-row-meta">
                  {effectiveKlass ? <GameIcon kind="class" id={effectiveKlass} size={11} label={effectiveKlass} /> : null}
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
            title={titleFor('innate')}
            onActivate={() => { onSelectSlot(slotIndex, 'innate'); openCreature(); }}
            onHover={hover('innate')}
            onLeave={leave}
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
            title={titleFor('fused')}
            onActivate={() => { onSelectSlot(slotIndex, 'fused'); openFusion(); }}
            onHover={hover('fused')}
            onLeave={leave}
          />
          <TraitSlot
            kind="artifact"
            name={artifactName}
            subline={artifactSub}
            empty={artifactEmpty}
            missing={!!slot.artifactTraitId && !artTrait}
            noStack={!!artTrait?.doesNotStack}
            active={selected && activeTrait === 'artifact'}
            title={titleFor('artifact')}
            onActivate={() => { onSelectSlot(slotIndex, 'artifact'); openArtifactTrait(); }}
            onHover={hover('artifact')}
            onLeave={leave}
          />
        </div>

        <span className="wb-row-markers" aria-label={`Slot ${number} state`}>
          {netherOn || netherEntries ? (
            <span className={`wb-marker is-nether${netherOn ? '' : ' is-off'}`} title={netherOn ? `Nether blueprint on${netherEntries ? ' · entries planned' : ''}` : 'Nether blueprint off · entries kept'}>
              <Sparkles size={12} aria-hidden="true" />
            </span>
          ) : null}
          {gemCount > 0 ? (
            <span className="wb-marker is-gems" title={`${gemCount} Spell Gem${gemCount === 1 ? '' : 's'} with a spell`}>
              <Gem size={12} aria-hidden="true" /><span>{gemCount}</span>
            </span>
          ) : null}
          {hasNotes ? <span className="wb-marker is-notes" title="Slot note"><FileText size={12} aria-hidden="true" /></span> : null}
          <span className={`wb-legaldot is-${tone}`} role="img" aria-label={legalTitle} title={legalTitle} />
        </span>

        <button
          type="button"
          className={`wb-row-more-btn${moreOpen ? ' is-open' : ''}`}
          aria-expanded={moreOpen}
          aria-controls={`wb-more-${slot.id}`}
          aria-label={`${moreOpen ? 'Hide' : 'Show'} Artifact, Spell Gems and Notes for Slot ${number}`}
          title={moreOpen ? 'Hide Artifact, Gems & Notes' : 'More: Artifact, Gems & Notes'}
          onClick={(e) => { e.stopPropagation(); onToggleMore(slot.id); }}
        >
          <ChevronDown size={15} aria-hidden="true" />
        </button>
        {flashKind ? <span key={flashKey ?? `${flashKind}`} className={`wb-row-flash is-${flashKind}`} aria-hidden="true" /> : null}
      </div>

      {expanded ? (
        <div className="wb-row-more" id={`wb-more-${slot.id}`} onClick={(e) => e.stopPropagation()}>
          {more}
        </div>
      ) : null}
    </div>
  );
});

export function Roster({
  build, data, index, issues, activeSlot, activeTrait, expandedSlots, flash, hoverTrait,
  onSelectSlot, onHoverTrait, onOpenPicker, onToggleMore, onReorderSlot, renderMore, onChooseSpec, hasSpec,
}: RosterProps) {
  const dragFromRef = useRef<number | null>(null);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);

  const counts = slotIssueCountsMap(build.party, issues);
  const cue = nextStepCue(build);
  const filled = build.party.filter((s) => !!s.creatureId).length;
  const fusedCount = build.party.filter((s) => !!s.creatureId && !!s.fusionId && s.fusionId !== s.creatureId).length;
  const traitSlots = build.party.length * 3;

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

  return (
    <section className="wb-roster" aria-label="Party roster">
      <header className="wb-roster-head">
        <div className="wb-roster-title-wrap">
          <span className="obs-section-rune" aria-hidden="true" />
          <h2 className="wb-roster-title">Party roster</h2>
        </div>
        <span className="wb-roster-legend" aria-hidden="true">
          <span className="wb-legend-item"><i className="wb-legend-swatch is-innate" /> Innate</span>
          <span className="wb-legend-item"><i className="wb-legend-swatch is-fused" /> Fused</span>
          <span className="wb-legend-item"><i className="wb-legend-swatch is-artifact" /> Artifact</span>
          <span className="wb-legend-item"><i className="wb-legend-swatch is-nether" /> Nether</span>
          <span className="wb-legend-item"><i className="wb-legend-swatch is-gems" /> Gems</span>
          <span className="wb-legend-item"><i className="wb-legend-swatch is-notes" /> Notes</span>
        </span>
        <span className="wb-roster-count" title={`${fusedCount} of ${build.party.length} slots fused`}>
          {filled}/{build.party.length} creatures · {fusedCount}/{build.party.length} fused · {traitSlots} trait slots
        </span>
      </header>

      {!hasSpec && onChooseSpec ? (
        <button type="button" className="wb-roster-spec-cue" onClick={onChooseSpec}>
          <Sparkles size={13} aria-hidden="true" />
          <span><strong>Choose a specialization</strong> — sets the perk tree, Anointments and advisor. You can skip for now.</span>
          <span className="wb-roster-spec-cue-cta">Choose →</span>
        </button>
      ) : null}

      <div className="wb-roster-list" role="list" aria-label="Slots">
        {build.party.map((slot, idx) => {
          const expanded = expandedSlots.has(slot.id);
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
                expanded={expanded}
                flashKind={flashHere?.kind ?? null}
                flashKey={flashHere?.key ?? null}
                cue={cue && cue.slotIndex === idx ? cue.kind : null}
                isDragging={dragFrom === idx}
                isDropTarget={dragOver === idx && dragFrom != null && dragFrom !== idx}
                isFirst={idx === 0}
                isLast={idx === build.party.length - 1}
                onSelectSlot={onSelectSlot}
                onHoverTrait={onHoverTrait}
                onOpenPicker={onOpenPicker}
                onToggleMore={onToggleMore}
                onReorderSlot={onReorderSlot}
                onDragStart={handleDragStart}
                onDragOver={handleDragOver}
                onDrop={handleDrop}
                onDragEnd={handleDragEnd}
                more={expanded ? renderMore(idx) : undefined}
              />
            </div>
          );
        })}
      </div>

      <footer className="wb-roster-foot">
        <span className="wb-roster-foot-note">
          <Dna size={12} aria-hidden="true" /> Trait slots: Innate · Fused · Artifact. Drag the grip to reorder slots; open More for Artifact, Nether, Spell Gems and Notes.
        </span>
        <span className="wb-roster-foot-meta">{filled}/{build.party.length} filled · tap a creature to pick</span>
      </footer>
    </section>
  );
}

export { RosterRow };
