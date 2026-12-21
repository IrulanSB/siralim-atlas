import { AlertTriangle, ArrowRight, Check, ChevronDown } from 'lucide-react';
import type { DataIndexes } from '../../lib/types';
import type { FusionIdUsage, FusionPreview } from '../../lib/fusionPlan';
import { formatNumber } from '../../lib/format';
import { ClassBadge, CreatureSprite } from '../../components/ui';
import { FusionSigil } from '../../components/Motion';
import { deltaClass, formatDelta } from './fusionBoardHelpers';
import './fusionBoard.css';

// ---------------------------------------------------------------------------
// Shared preview subcomponents (used by FusionCandidatePreview and FusionBoard)
// ---------------------------------------------------------------------------

export function FusionClassDelta({ preview }: { preview: FusionPreview }) {
  const primaryClass = preview.primaryClass;
  const effectiveClass = preview.effectiveClass;
  if (!primaryClass && !effectiveClass) {
    return (
      <div className="fb-pv-class-row">
        <span className="fb-pv-class-tag">Class is not documented in this snapshot.</span>
      </div>
    );
  }
  if (preview.classChanged) {
    return (
      <div className="fb-pv-class-row">
        <span className="fb-class-was">
          {primaryClass ? <ClassBadge klass={primaryClass} muted /> : <span className="fb-class-unknown">Unknown</span>}
        </span>
        <ArrowRight size={13} aria-hidden="true" className="fb-class-arrow" />
        {effectiveClass ? <ClassBadge klass={effectiveClass} /> : <span className="fb-class-unknown">Unknown</span>}
        <span className="fb-pv-class-tag">
          {primaryClass ? 'Class changes with the fusion partner.' : 'Class comes from the fusion partner.'}
        </span>
      </div>
    );
  }
  return (
    <div className="fb-pv-class-row">
      <ClassBadge klass={effectiveClass ?? primaryClass} />
      <span className="fb-pv-class-tag">
        {preview.partnerId ? 'Same class as the primary.' : 'No partner — class is unchanged.'}
      </span>
    </div>
  );
}

export interface FusionTraitBlockProps {
  preview: FusionPreview;
  /** When true the full trait text sits behind an expandable "Full trait text" toggle. */
  collapseText?: boolean;
}

export function FusionTraitBlock({ preview, collapseText = false }: FusionTraitBlockProps) {
  if (!preview.partnerId) {
    return (
      <p className="fb-pv-note">
        Add a fusion partner to make its innate trait this creature&apos;s Fused trait.
      </p>
    );
  }
  const trait = preview.fusedTrait;
  const name = trait.name ?? 'Trait not documented';
  const partnerLabel = preview.partnerName ?? preview.partnerId;
  return (
    <div className="fb-trait">
      <div className="fb-trait-head">
        <strong className="fb-trait-name">{name}</strong>
        {trait.doesNotStack ? (
          <span className="pill pill-red fb-nostack" title="This trait does not stack when it appears in multiple trait slots.">
            Does not stack
          </span>
        ) : null}
      </div>
      {trait.text ? (
        collapseText ? (
          <details className="fb-trait-details">
            <summary>
              <span>Full trait text</span>
              <ChevronDown size={13} aria-hidden="true" />
            </summary>
            <p className="fb-trait-text">{trait.text}</p>
          </details>
        ) : (
          <p className="fb-trait-text">{trait.text}</p>
        )
      ) : (
        <p className="fb-pv-note">
          Trait text is not documented in this snapshot{partnerLabel ? ` for ${partnerLabel}` : ''}.
        </p>
      )}
      {!trait.traitId ? (
        <p className="fb-pv-note">No trait record was found for this partner in the data snapshot.</p>
      ) : null}
    </div>
  );
}

export function FusionStatsTable({ preview }: { preview: FusionPreview }) {
  const stats = preview.baseStats;
  if (!stats) {
    return <p className="fb-pv-note">No documented base stats for this creature.</p>;
  }
  const deltas = preview.statDeltas;
  const showDelta = !!deltas && !!preview.partnerId;
  const rows: { key: 'health' | 'attack' | 'intelligence' | 'defense' | 'speed'; label: string }[] = [
    { key: 'health', label: 'Health' },
    { key: 'attack', label: 'Attack' },
    { key: 'intelligence', label: 'Intelligence' },
    { key: 'defense', label: 'Defense' },
    { key: 'speed', label: 'Speed' },
  ];
  const note = !preview.partnerId
    ? 'Primary base stats before fusion.'
    : showDelta
      ? 'Averaged with the fusion partner, rounded down (floor).'
      : 'Only one parent has documented stats — that stat line is kept.';
  return (
    <div className="fb-stats-wrap">
      <table className="fb-stats">
        <thead>
          <tr>
            <th scope="col">Base stat</th>
            <th scope="col">Effective</th>
            <th scope="col">Δ vs primary</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const delta = deltas ? deltas[row.key] : 0;
            return (
              <tr key={row.key}>
                <th scope="row">{row.label}</th>
                <td className="fb-stat-val">{formatNumber(stats[row.key])}</td>
                <td className={`fb-stat-delta ${showDelta ? deltaClass(delta) : 'is-zero'}`}>
                  {showDelta ? formatDelta(delta) : '—'}
                </td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">Total</th>
            <td className="fb-stat-val">{formatNumber(stats.total)}</td>
            <td className={`fb-stat-delta fb-stat-total ${showDelta ? deltaClass(deltas?.total ?? 0) : 'is-zero'}`}>
              {showDelta ? formatDelta(deltas?.total ?? 0) : '—'}
            </td>
          </tr>
        </tfoot>
      </table>
      <p className="fb-stats-note">{note}</p>
    </div>
  );
}

export interface FusionPreviewWarningsProps {
  preview: FusionPreview;
  /** Show a positive "no conflicts" line when there is nothing to warn about. */
  showEmptyHint?: boolean;
}

export function FusionPreviewWarnings({ preview, showEmptyHint = false }: FusionPreviewWarningsProps) {
  const gemWarnings = Array.isArray(preview.gemClassWarnings) ? preview.gemClassWarnings : [];
  const conflicts = Array.isArray(preview.traitConflicts) ? preview.traitConflicts : [];
  const selfFusion = !!preview.primaryId && !!preview.partnerId && preview.primaryId === preview.partnerId;
  const orphanPartner = !!preview.partnerId && !preview.primaryId;
  const total = gemWarnings.length + conflicts.length + (selfFusion ? 1 : 0) + (orphanPartner ? 1 : 0);

  if (total === 0) {
    return showEmptyHint ? (
      <p className="fb-pv-note fb-pv-ok">
        <Check size={13} aria-hidden="true" />
        <span>No Spell Gem class or trait stacking conflicts on this slot.</span>
      </p>
    ) : null;
  }

  return (
    <div className="fb-warnings">
      {selfFusion ? (
        <div className="fb-warn-item is-blocking">
          <AlertTriangle size={14} aria-hidden="true" />
          <div>
            <strong>Self-fusion blocked</strong>
            <p>A creature cannot be fused with itself. Pick a different fusion partner.</p>
          </div>
        </div>
      ) : null}
      {orphanPartner ? (
        <div className="fb-warn-item is-blocking">
          <AlertTriangle size={14} aria-hidden="true" />
          <div>
            <strong>Missing primary creature</strong>
            <p>Choose a primary creature before assigning a fusion partner.</p>
          </div>
        </div>
      ) : null}
      {gemWarnings.map((warning) => (
        <div className="fb-warn-item is-gem" key={`gem-${warning.gemIndex}-${warning.spellId}`}>
          <AlertTriangle size={14} aria-hidden="true" />
          <div>
            <strong>Spell Gem off-class: {warning.spellName}</strong>
            <p>
              Gem {warning.gemIndex + 1} is {warning.gemClass} while the fused creature is {warning.creatureClass}.{' '}
              {warning.message}
            </p>
          </div>
        </div>
      ))}
      {conflicts.map((conflict) => (
        <div className="fb-warn-item is-trait" key={`trait-${conflict.traitId}`}>
          <AlertTriangle size={14} aria-hidden="true" />
          <div>
            <strong>
              No-stack conflict: {conflict.traitName} ×{conflict.count}
            </strong>
            <p>{conflict.message}</p>
          </div>
        </div>
      ))}
    </div>
  );
}

function usageChips(usage: FusionIdUsage | undefined) {
  const u = usage ?? { draftSeats: 0, draftRoster: 0, buildSeats: 0 };
  return (
    <>
      <span className="fb-usage-chip" title="Copies across the 12 Fusion Board seats (primary and partner)">
        {u.draftSeats} seat{u.draftSeats === 1 ? '' : 's'}
      </span>
      <span className="fb-usage-chip" title="Copies waiting in the roster tray">
        {u.draftRoster} in roster
      </span>
      <span className="fb-usage-chip" title="Copies currently in the saved build party">
        {u.buildSeats} in current build
      </span>
    </>
  );
}

export function FusionUsageList({ preview }: { preview: FusionPreview }) {
  const rows: { role: string; name: string; usage: FusionIdUsage | undefined }[] = [];
  if (preview.primaryId) {
    rows.push({ role: 'Primary', name: preview.primaryName ?? preview.primaryId, usage: preview.usage?.primary });
  }
  if (preview.partnerId) {
    rows.push({ role: 'Partner', name: preview.partnerName ?? preview.partnerId, usage: preview.usage?.partner });
  }
  if (rows.length === 0) {
    return <p className="fb-pv-note">No creature selected yet.</p>;
  }
  return (
    <ul className="fb-usage">
      {rows.map((row) => (
        <li className="fb-usage-row" key={row.role}>
          <span className="fb-usage-role">{row.role}</span>
          <span className="fb-usage-name">{row.name}</span>
          <span className="fb-usage-counts">{usageChips(row.usage)}</span>
        </li>
      ))}
    </ul>
  );
}

// ---------------------------------------------------------------------------
// Reusable candidate preview panel
// ---------------------------------------------------------------------------

export interface FusionCandidatePreviewProps {
  preview: FusionPreview;
  primaryName?: string;
  partnerName?: string;
  compact?: boolean;
  /** Optional indexes used to resolve creature sprites for the preview ids. */
  index?: DataIndexes;
  primarySprite?: string | null;
  partnerSprite?: string | null;
  className?: string;
}

/**
 * Compact reusable fusion preview for the wide Picker side panel and other candidate lists.
 * Renders whatever `fusionPreview` returned; it never computes or mutates plans itself.
 */
export function FusionCandidatePreview({
  preview,
  primaryName,
  partnerName,
  compact = false,
  index,
  primarySprite,
  partnerSprite,
  className = '',
}: FusionCandidatePreviewProps) {
  const hasPrimary = !!preview.primaryId;
  const hasPartner = !!preview.partnerId;
  const pName = primaryName ?? preview.primaryName ?? preview.primaryId ?? 'Primary creature';
  const qName = partnerName ?? preview.partnerName ?? preview.partnerId ?? 'Fusion partner';
  const pCreature = preview.primaryId ? index?.creatureById.get(preview.primaryId) : undefined;
  const qCreature = preview.partnerId ? index?.creatureById.get(preview.partnerId) : undefined;
  const pSprite = primarySprite ?? pCreature?.sprite ?? null;
  const qSprite = partnerSprite ?? qCreature?.sprite ?? null;
  const warningCount = (preview.gemClassWarnings?.length ?? 0) + (preview.traitConflicts?.length ?? 0)
    + (hasPartner && !hasPrimary ? 1 : 0)
    + (hasPrimary && hasPartner && preview.primaryId === preview.partnerId ? 1 : 0);

  return (
    <section
      className={`fb-cand${compact ? ' is-compact' : ''}${className ? ` ${className}` : ''}`}
      aria-label="Fusion candidate preview"
    >
      <header className="fb-cand-head">
        <div className="fb-cand-toprow">
          <span className="eyebrow">Fusion preview</span>
          {warningCount > 0 ? (
            <span className="pill pill-gold fb-cand-warnpill">
              <AlertTriangle size={11} aria-hidden="true" /> {warningCount} warning{warningCount === 1 ? '' : 's'}
            </span>
          ) : null}
        </div>
        <div className="fb-cand-parents">
          <div className="fb-cand-parent">
            {hasPrimary ? (
              <CreatureSprite
                name={pName}
                sprite={pSprite}
                klass={preview.primaryClass ?? pCreature?.klass}
                size={compact ? 'sm' : 'md'}
              />
            ) : (
              <span className="fb-cand-ph" aria-hidden="true">P</span>
            )}
            <span className="fb-cand-parent-text">
              <span className="eyebrow">Primary</span>
              <strong>{hasPrimary ? pName : 'No primary'}</strong>
              {preview.primaryClass ? <span className="fb-cand-sub">{preview.primaryClass}</span> : null}
            </span>
          </div>
          <FusionSigil
            primaryClass={preview.primaryClass}
            partnerClass={preview.effectiveClass}
            fused={hasPrimary && hasPartner && preview.primaryId !== preview.partnerId}
            size={compact ? 26 : 32}
            animateKey={`${preview.primaryId ?? ''}|${preview.partnerId ?? ''}`}
          />
          <div className="fb-cand-parent fb-cand-parent-partner">
            {hasPartner ? (
              <CreatureSprite
                name={qName}
                sprite={qSprite}
                klass={preview.effectiveClass ?? preview.primaryClass}
                size={compact ? 'sm' : 'md'}
              />
            ) : (
              <span className="fb-cand-ph" aria-hidden="true">F</span>
            )}
            <span className="fb-cand-parent-text">
              <span className="eyebrow">Partner</span>
              <strong>{hasPartner ? qName : 'No partner'}</strong>
              {hasPartner && preview.effectiveClass ? (
                <span className="fb-cand-sub">{preview.effectiveClass} class</span>
              ) : null}
            </span>
          </div>
        </div>
      </header>

      {!hasPrimary ? (
        <>
          <p className="fb-cand-empty">Choose a primary creature to preview the fusion.</p>
          <FusionPreviewWarnings preview={preview} />
        </>
      ) : (
        <>
          <div className="fb-cand-block">
            <div className="fb-pv-label">Effective class</div>
            <FusionClassDelta preview={preview} />
          </div>
          <div className="fb-cand-block">
            <div className="fb-pv-label">Fused trait</div>
            <FusionTraitBlock preview={preview} collapseText />
          </div>
          <div className="fb-cand-block">
            <div className="fb-pv-label">Averaged base stats</div>
            <FusionStatsTable preview={preview} />
          </div>
          <FusionPreviewWarnings preview={preview} />
          <div className="fb-cand-block">
            <div className="fb-pv-label">Copy usage</div>
            <FusionUsageList preview={preview} />
          </div>
        </>
      )}
    </section>
  );
}
