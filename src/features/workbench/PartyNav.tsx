import { useEffect, useRef, useState } from 'react';
import type { DragEvent as ReactDragEvent } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Dna, GripVertical, ScrollText, XCircle } from 'lucide-react';
import type { AppData, Build, DataIndexes, ValidationIssue } from '../../lib/types';
import { activePerkPoints, effectiveCreatureClass } from '../../lib/build';
import { CreatureSprite } from '../../components/ui';
import { EmberField, klassSlug } from '../../components/obsidian';
import type { ActiveSlot } from './types';

interface PartyNavProps {
  variant: 'rail' | 'strip';
  build: Build;
  activeSlot: ActiveSlot;
  issues: ValidationIssue[];
  data: AppData;
  index: DataIndexes;
  onSelectSlot: (slotIndex: number) => void;
  onSelectTeam: () => void;
  /** Legacy callback kept for callers; the Plan fusions link routes to /build/:id/fusion directly. */
  onOpenFusionBoard?: (slotIndex?: number) => void;
  /** Drag-reorder slots (shifts slots between from and to) — optional for compatibility. */
  onReorderSlot?: (from: number, to: number) => void;
  /** Touch/keyboard fallback handlers (optional). */
  onSwapSlots?: (from: number, to: number) => void;
  onMoveSlot?: (from: number, to: number) => void;
}

export function countIssues(issues: ValidationIssue[], predicate: (issue: ValidationIssue) => boolean): { errors: number; warnings: number } {
  let errors = 0;
  let warnings = 0;
  for (const issue of issues) {
    if (!predicate(issue)) continue;
    if (issue.severity === 'error') errors += 1;
    else if (issue.severity === 'warning') warnings += 1;
  }
  return { errors, warnings };
}

export function IssueBadge({ errors, warnings, ok = false }: { errors: number; warnings: number; ok?: boolean }) {
  if (errors > 0) {
    return (
      <span className="wb-issue wb-issue-error" title={`${errors} error${errors === 1 ? '' : 's'} in this slot`}>
        <XCircle size={11} aria-hidden="true" />{errors}
      </span>
    );
  }
  if (warnings > 0) {
    return (
      <span className="wb-issue wb-issue-warn" title={`${warnings} warning${warnings === 1 ? '' : 's'} in this slot`}>
        <AlertTriangle size={11} aria-hidden="true" />{warnings}
      </span>
    );
  }
  if (ok) {
    return (
      <span className="wb-issue-ok" title="No issues flagged in this slot">
        <CheckCircle2 size={14} aria-hidden="true" />
      </span>
    );
  }
  return null;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * Party navigation: a vertical rail on desktop/tablet and a horizontal chip
 * strip below 680px. Slots support HTML5 drag-reorder; the slot toolbar's More
 * menu provides the touch/keyboard Move/Swap fallback.
 */
export function PartyNav({
  variant, build, activeSlot, issues, data, index, onSelectSlot, onSelectTeam,
  onOpenFusionBoard, onReorderSlot,
}: PartyNavProps) {
  const rail = variant === 'rail';
  const stripRef = useRef<HTMLElement>(null);
  const dragFromRef = useRef<number | null>(null);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const filled = build.party.filter((s) => !!s.creatureId).length;
  const fusionCount = build.party.filter((s) => !!s.creatureId && !!s.fusionId && s.creatureId !== s.fusionId).length;
  const spec = build.specializationId ? index.specById.get(build.specializationId) ?? null : null;
  const { ranks } = activePerkPoints(build, data);
  const perkCount = Object.keys(ranks).length;
  const relicCount = build.relics.filter((r) => !!r.relicId).length;
  const anointCount = build.anointments.length;
  const teamCounts = countIssues(issues, (i) => i.scope === 'team');
  const teamActive = activeSlot === 'team';
  const fusionHref = `/build/${build.id}/fusion`;

  const activeSlotData = typeof activeSlot === 'number' ? build.party[activeSlot] ?? null : null;
  const activeKlass = activeSlotData ? effectiveCreatureClass(activeSlotData, index) : null;
  const emberVariant = klassSlug(activeKlass) ?? 'gold';

  // Keep the active chip visible inside the horizontal strip.
  useEffect(() => {
    if (variant !== 'strip') return;
    const box = stripRef.current;
    if (!box) return;
    const el = box.querySelector<HTMLElement>('.is-active');
    if (!el) return;
    const boxRect = box.getBoundingClientRect();
    const elRect = el.getBoundingClientRect();
    if (boxRect.width === 0) return;
    const pad = 18;
    if (elRect.left < boxRect.left + pad) {
      box.scrollTo({ left: box.scrollLeft - (boxRect.left + pad - elRect.left), behavior: 'smooth' });
    } else if (elRect.right > boxRect.right - pad) {
      box.scrollTo({ left: box.scrollLeft + (elRect.right - boxRect.right + pad), behavior: 'smooth' });
    }
  }, [activeSlot, variant, build.party.length]);

  const handleDragStart = (e: ReactDragEvent<HTMLDivElement>, idx: number) => {
    if (!onReorderSlot) return;
    dragFromRef.current = idx;
    setDragFrom(idx);
    try {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', String(idx));
    } catch {
      // Synthetic events may not expose dataTransfer; the state still carries the source.
    }
  };
  const handleDragOver = (e: ReactDragEvent<HTMLDivElement>, idx: number) => {
    if (dragFromRef.current == null) return;
    e.preventDefault();
    try {
      e.dataTransfer.dropEffect = 'move';
    } catch {
      // ignore
    }
    if (dragOver !== idx) setDragOver(idx);
  };
  const handleDrop = (e: ReactDragEvent<HTMLDivElement>, idx: number) => {
    e.preventDefault();
    const from = dragFromRef.current;
    dragFromRef.current = null;
    setDragFrom(null);
    setDragOver(null);
    if (from == null || from === idx) return;
    onReorderSlot?.(from, idx);
  };
  const handleDragEnd = () => {
    dragFromRef.current = null;
    setDragFrom(null);
    setDragOver(null);
  };

  return (
    <nav
      ref={variant === 'strip' ? stripRef : undefined}
      className={`wb-party wb-partynav wb-partynav-${variant}`}
      aria-label={rail ? 'Party slots' : 'Party slots — scroll sideways for all six'}
    >
      {rail ? <EmberField count={9} variant={emberVariant} seed={11} className="wb-rail-embers" /> : null}

      <div className="wb-rail-head">
        <span className="wb-rail-title">Party</span>
        <span className="wb-rail-count" aria-label={`${filled} of ${build.party.length} slots filled`}>
          {filled}/{build.party.length}
        </span>
        {!rail ? (
          <span className="wb-rail-fusioncount" title={`${fusionCount} of 6 slots fused`}>Fusions {fusionCount}/6</span>
        ) : null}
        <Link
          to={fusionHref}
          className="wb-plan"
          title={`Open the Fusion Board (${fusionCount}/6 fused)`}
          onClick={() => onOpenFusionBoard?.()}
        >
          <Dna size={13} aria-hidden="true" />
          <span>Plan fusions</span>
          <span className="wb-plan-arrow" aria-hidden="true">→</span>
        </Link>
      </div>

      <div className="wb-rail-list" role="group" aria-label="Party slots">
        {build.party.map((slot, idx) => {
          const number = pad2(idx + 1);
          const creature = slot.creatureId ? index.creatureById.get(slot.creatureId) ?? null : null;
          const partner = slot.fusionId ? index.creatureById.get(slot.fusionId) ?? null : null;
          const fused = !!creature && !!slot.fusionId && slot.fusionId !== slot.creatureId;
          const partnerName = partner?.name ?? (slot.fusionId && slot.fusionId !== slot.creatureId ? 'Unknown partner' : null);
          const fusionTrait = filled && fused && partner ? index.traitById.get(partner.traitId) ?? null : null;
          const counts = countIssues(issues, (i) => i.scope === 'slot' && i.slotIndex === idx);
          const selected = activeSlot === idx;
          const tone = counts.errors > 0 ? 'error' : counts.warnings > 0 ? 'warn' : 'ok';
          const legalityTitle = counts.errors > 0
            ? `${counts.errors} error${counts.errors === 1 ? '' : 's'}${counts.warnings ? `, ${counts.warnings} warning${counts.warnings === 1 ? '' : 's'}` : ''}`
            : counts.warnings > 0
              ? `${counts.warnings} warning${counts.warnings === 1 ? '' : 's'}`
              : creature ? 'No issues flagged' : '';
          const isDragging = dragFrom === idx;
          const isDropTarget = dragOver === idx && dragFrom != null && dragFrom !== idx;
          return (
            <div
              key={slot.id}
              className={`wb-rail-card${selected ? ' is-active' : ''}${creature ? '' : ' is-empty'}${isDragging ? ' is-dragging' : ''}${isDropTarget ? ' is-drop-target' : ''}`}
              data-slot-index={idx}
              draggable={!!onReorderSlot}
              onDragStart={(e) => handleDragStart(e, idx)}
              onDragOver={(e) => handleDragOver(e, idx)}
              onDrop={(e) => handleDrop(e, idx)}
              onDragEnd={handleDragEnd}
            >
              <span className="wb-rail-marker" aria-hidden="true" />
              <button
                type="button"
                className="wb-rail-main"
                aria-pressed={selected}
                aria-current={selected ? 'true' : undefined}
                onClick={() => onSelectSlot(idx)}
                title={creature ? `Slot ${number}: ${creature.name}${partnerName ? ` + ${partnerName}` : ''}` : `Slot ${number}: empty`}
              >
                <span className="wb-rail-sprite" aria-hidden="true">
                  {creature ? (
                    <span key={slot.creatureId ?? 'empty'} className="wb-rail-summon motion-summon">
                      <CreatureSprite name={creature.name} sprite={creature.sprite} klass={creature.klass} size="sm" />
                    </span>
                  ) : (
                    <span className="wb-rail-circle"><span className="wb-rail-idx">{number}</span></span>
                  )}
                  {creature ? <span className="wb-rail-idx">{number}</span> : null}
                </span>
                <span className="wb-rail-text">
                  <span className="wb-rail-name">{creature ? creature.name : 'Empty slot'}</span>
                  <span className={`wb-rail-partner${partnerName ? '' : ' is-none'}`}>
                    {creature ? (partnerName ? <>+ {partnerName}</> : '＋ partner') : 'Choose a creature'}
                  </span>
                </span>
              </button>
              <div className="wb-rail-foot">
                {creature ? (
                  <span
                    className={`wb-trait-chip${fusionTrait ? '' : ' is-none'}`}
                    title={fusionTrait ? `Fused trait: ${fusionTrait.name}` : partnerName ? 'Fusion partner has no documented trait' : 'No fusion partner yet'}
                  >
                    {fusionTrait ? fusionTrait.name : 'No partner'}
                  </span>
                ) : (
                  <span className="wb-trait-chip is-none">Unassigned</span>
                )}
                {legalityTitle ? (
                  <span
                    className={`wb-legaldot is-${tone}`}
                    title={legalityTitle}
                    aria-label={`Slot ${number}: ${legalityTitle}`}
                    role="img"
                  />
                ) : (
                  <span className="wb-legaldot is-idle" aria-hidden="true" />
                )}
                {onReorderSlot ? (
                  <span className="wb-rail-grip" aria-hidden="true" title="Drag to reorder slots">
                    <GripVertical size={13} />
                  </span>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>

      <button
        type="button"
        className={`wb-rail-team${teamActive ? ' is-active' : ''}`}
        aria-pressed={teamActive}
        onClick={onSelectTeam}
        title={spec
          ? 'Specialization, perks, Anointments, Relics, cards and guilds'
          : 'Choose a specialization — perks, Anointments, Relics, cards and guilds'}
      >
        <span className="wb-rail-team-icon" aria-hidden="true"><ScrollText size={15} /></span>
        <span className="wb-rail-team-body">
          <span className="wb-rail-team-title">Team &amp; rules</span>
          <span className={`wb-rail-team-spec${spec ? '' : ' is-empty'}`}>{spec ? spec.name : 'Choose specialization'}</span>
          {rail ? (
            <span className="wb-rail-team-meta">
              {perkCount} perk{perkCount === 1 ? '' : 's'} · {relicCount} relic{relicCount === 1 ? '' : 's'} · {anointCount} anoint{anointCount === 1 ? '' : 's'}
            </span>
          ) : null}
        </span>
        <IssueBadge errors={teamCounts.errors} warnings={teamCounts.warnings} />
      </button>
    </nav>
  );
}
