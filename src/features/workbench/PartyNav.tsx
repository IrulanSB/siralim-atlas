import { useEffect, useRef } from 'react';
import { AlertTriangle, CheckCircle2, Dna, Gem, ScrollText, XCircle } from 'lucide-react';
import type { AppData, Build, DataIndexes, ValidationIssue } from '../../lib/types';
import { activePerkPoints, effectiveCreatureClass, gemSlotCount } from '../../lib/build';
import { ClassBadge, CreatureSprite } from '../../components/ui';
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
  onOpenFusionBoard: () => void;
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

/**
 * The party navigation: a vertical rail on desktop and a horizontal, scrollable
 * strip when the layout collapses. Selecting "Team & rules" opens the team panel.
 */
export function PartyNav({ variant, build, activeSlot, issues, data, index, onSelectSlot, onSelectTeam, onOpenFusionBoard }: PartyNavProps) {
  const rail = variant === 'rail';
  const stripRef = useRef<HTMLElement>(null);
  const filled = build.party.filter((s) => !!s.creatureId).length;
  const fusionCount = build.party.filter((s) => !!s.creatureId && !!s.fusionId && s.creatureId !== s.fusionId).length;
  const spec = build.specializationId ? index.specById.get(build.specializationId) ?? null : null;
  const { ranks } = activePerkPoints(build, data);
  const perkCount = Object.keys(ranks).length;
  const relicCount = build.relics.filter((r) => !!r.relicId).length;
  const anointCount = build.anointments.length;
  const teamCounts = countIssues(issues, (i) => i.scope === 'team');
  const teamActive = activeSlot === 'team';

  // Keep the active card visible inside the horizontal strip.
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

  return (
    <nav
      ref={variant === 'strip' ? stripRef : undefined}
      className={`wb-party wb-party-${variant}`}
      aria-label={rail ? 'Party slots' : 'Party slots — scroll sideways for all six'}
    >
      {rail && (
        <div className="wb-party-head">
          <span className="eyebrow">The party</span>
          <span className="wb-party-count">{filled} / 6 chosen · Fusions {fusionCount}/6</span>
        </div>
      )}

      <button
        type="button"
        className={`wb-team${teamActive ? ' is-active' : ''}`}
        aria-pressed={teamActive}
        onClick={onSelectTeam}
        title={spec
          ? 'Specialization, perks, Anointments, Relics, cards and guilds'
          : 'Choose a specialization — perks, Anointments, Relics, cards and guilds'}
      >
        <span className="wb-team-icon" aria-hidden="true"><ScrollText size={rail ? 17 : 15} /></span>
        <span className="wb-team-body">
          <span className="wb-team-title">Team &amp; rules</span>
          <span className={`wb-team-spec${spec ? '' : ' is-empty'}`}>{spec ? spec.name : 'Choose specialization'}</span>
          {rail && (
            <span className="wb-team-meta">
              {perkCount} perk{perkCount === 1 ? '' : 's'} · {relicCount} relic{relicCount === 1 ? '' : 's'} · {anointCount} anoint{anointCount === 1 ? '' : 's'}
            </span>
          )}
        </span>
        <IssueBadge errors={teamCounts.errors} warnings={teamCounts.warnings} />
      </button>

      <button
        type="button"
        className={`wb-party-fusionbtn motion-press${rail ? '' : ' is-compact'}`}
        onClick={onOpenFusionBoard}
        title="Open the Fusion Board — plan all six fusion pairs"
      >
        <Dna size={rail ? 15 : 13} aria-hidden="true" />
        <span>Fusions {fusionCount}/6 · Plan</span>
      </button>

      <div className="wb-party-slots">
        {build.party.map((slot, idx) => {
          const number = String(idx + 1).padStart(2, '0');
          const creature = slot.creatureId ? index.creatureById.get(slot.creatureId) ?? null : null;
          const partner = slot.fusionId ? index.creatureById.get(slot.fusionId) ?? null : null;
          const partnerName = partner?.name ?? (slot.fusionId ? 'Unknown partner' : null);
          // The secondary (fusion) partner determines the creature's effective class.
          const displayKlass = effectiveCreatureClass(slot, index) ?? '';
          const artType = slot.artifact.typeId ? index.artifactTypeById.get(slot.artifact.typeId) ?? null : null;
          const totalGems = gemSlotCount(slot, data, index);
          const filledGems = slot.gems.filter((g) => !!g.spellId).length;
          const counts = countIssues(issues, (i) => i.scope === 'slot' && i.slotIndex === idx);
          const selected = activeSlot === idx;
          return (
            <button
              key={slot.id}
              type="button"
              className={`wb-slot${selected ? ' is-active' : ''}${creature ? '' : ' is-empty'}`}
              data-slot-index={idx}
              aria-pressed={selected}
              onClick={() => onSelectSlot(idx)}
              title={creature ? `Slot ${number}: ${creature.name}` : `Slot ${number}: empty`}
            >
              <span className="wb-slot-media" aria-hidden="true">
                {creature ? (
                  <CreatureSprite name={creature.name} sprite={creature.sprite} klass={creature.klass} size="sm" />
                ) : (
                  <span className="wb-slot-circle">{number}</span>
                )}
                {creature && <span className="wb-slot-no">{number}</span>}
              </span>
              <span className="wb-slot-body">
                <span className="wb-slot-name">{creature ? creature.name : 'Empty slot'}</span>
                {creature ? (
                  <>
                    <span className="wb-slot-tags">
                      <ClassBadge klass={displayKlass || undefined} />
                      {artType && <span className="wb-slot-art">{artType.name} · T{slot.artifact.tier}</span>}
                      <span className="wb-slot-meta" title={`${filledGems} of ${totalGems} Spell Gem slots socketed`}>
                        <Gem size={11} aria-hidden="true" /> {filledGems}/{totalGems}
                      </span>
                    </span>
                    <span className={`wb-fusionchip${partnerName ? '' : ' is-none'}`} title={partnerName ? `Fused: ${partnerName}` : 'No fusion partner yet'}>
                      {partnerName ? `Fused: ${partnerName}` : 'No partner'}
                    </span>
                  </>
                ) : (
                  <span className="wb-slot-hint">Choose a creature</span>
                )}
              </span>
              <IssueBadge errors={counts.errors} warnings={counts.warnings} ok={!!creature} />
            </button>
          );
        })}
      </div>

      {rail && (
        <p className="wb-party-foot">Pick a slot to edit it. Changes save automatically on this device.</p>
      )}
    </nav>
  );
}
