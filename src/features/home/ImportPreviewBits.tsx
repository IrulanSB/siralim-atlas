import { AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import type { PlannerImportResult } from '../../lib/siralimPlannerImport';
import './importPanels.css';

/**
 * Local preview of a Siralim Planner link import (no network calls): spec, per-member
 * creature/fusion/artifact trait/nether traits, relic + bearer, anointments, unresolved
 * items and notes. Import is triggered by the parent modal button.
 */
export function PlannerImportPreviewPanel({ result }: { result: PlannerImportResult }) {
  if (!result.ok || !result.preview) {
    return (
      <div className="form-error" role="alert">
        <AlertTriangle size={13} aria-hidden="true" /> {result.error ?? 'Could not read that Siralim Planner link.'}
      </div>
    );
  }
  const { preview, summary, unresolved, notes, members } = result;
  const activeMembers = members.filter((member) => (
    member.creatureName || member.fusionName || member.artifactTraitName
    || member.netherTraitNames.some(Boolean) || member.relicName
  ));
  return (
    <div className="imp-planner" data-planner-preview>
      <p className="imp-planner-summary" role="status">
        <CheckCircle2 size={13} aria-hidden="true" />
        <span>
          Planner link decoded locally · {summary.memberCount} creature{summary.memberCount === 1 ? '' : 's'}
          {' '}· {summary.fusionCount} fusion{summary.fusionCount === 1 ? '' : 's'}
          {' '}· {summary.artifactTraitCount} artifact trait{summary.artifactTraitCount === 1 ? '' : 's'}
          {' '}· {summary.netherTraitCount} Nether trait{summary.netherTraitCount === 1 ? '' : 's'}
          {' '}· {summary.relicCount} relic{summary.relicCount === 1 ? '' : 's'}
          {' '}· {summary.anointmentCount} anointment{summary.anointmentCount === 1 ? '' : 's'}
        </span>
      </p>

      <dl className="imp-planner-facts">
        <div>
          <dt>Specialization</dt>
          <dd>{preview.specializationName ?? 'Unresolved'}</dd>
        </div>
        <div>
          <dt>Anointments</dt>
          <dd>{preview.anointmentNames.length > 0 ? preview.anointmentNames.join(', ') : 'None'}</dd>
        </div>
      </dl>

      {activeMembers.length > 0 ? (
        <ul className="imp-planner-members" aria-label="Imported party members">
          {activeMembers.map((member) => (
            <li key={member.index} className="imp-planner-member">
              <span className="imp-planner-slot">Slot {String(member.index + 1).padStart(2, '0')}</span>
              <span className="imp-planner-member-body">
                <strong>{member.creatureName ?? 'No creature resolved'}</strong>
                {member.fusionName ? <span>Fusion: {member.fusionName}</span> : null}
                {member.artifactTraitName ? <span>Artifact trait: {member.artifactTraitName}</span> : null}
                {member.netherTraitNames.some(Boolean) ? (
                  <span>Nether traits: {member.netherTraitNames.map((name) => name ?? '—').join(' · ')}</span>
                ) : null}
                {member.relicName ? <span>Relic (rank 1, bearer): {member.relicName}</span> : null}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="imp-planner-muted">No creatures or traits could be resolved from this link. Check the unresolved list below.</p>
      )}

      {unresolved.length > 0 ? (
        <section className="imp-planner-section" aria-label="Unresolved Planner fields">
          <h4>Unresolved ({unresolved.length}) — skipped</h4>
          <ul className="imp-planner-unresolved">
            {unresolved.map((issue, index) => (
              <li key={`${issue.kind}:${issue.field}:${issue.member ?? ''}:${issue.raw ?? index}`}>{issue.message}</li>
            ))}
          </ul>
        </section>
      ) : null}

      {notes.length > 0 ? (
        <div className="imp-planner-notes" role="note">
          <Info size={13} aria-hidden="true" />
          <ul>
            {notes.map((note) => <li key={note}>{note}</li>)}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
