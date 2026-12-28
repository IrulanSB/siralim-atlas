import { AlertTriangle, CheckCircle2, Info, ShieldAlert } from 'lucide-react';
import type { Build } from '../../lib/types';
import type { PlannerImportResult } from '../../lib/siralimPlannerImport';
import type { SiralimExportSlotDraft, SiralimExportDraft } from '../../lib/siralimExport';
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

function exportSlotTitle(slot: SiralimExportSlotDraft): string {
  return slot.creatureName || slot.rawCreatureName || 'Creature not recognized';
}

function ExportSlotRow({ slot, build }: { slot: SiralimExportSlotDraft; build?: Build | null }) {
  const artifact = slot.artifact;
  const statMods = artifact.statEntries
    .filter((entry) => entry.modId || entry.raw)
    .map((entry) => (entry.modId ? entry.modName ?? entry.modId : `${entry.raw} (unrecognized)`));
  const trickMods = artifact.trickEntries
    .filter((entry) => entry.modId || entry.raw)
    .map((entry) => (entry.modId ? entry.modName ?? entry.modId : `${entry.raw} (unrecognized)`));
  const gemNames = slot.gems
    .map((gem) => (gem.spellId ? gem.spellName ?? gem.spellId : `${gem.raw ?? 'unrecognized'} (unrecognized)`));
  const builtSlot = build?.party?.[slot.index];
  const manualBonus = builtSlot?.gemSlotBonus ?? 0;
  return (
    <li className="imp-export-slot" data-export-slot={slot.index + 1}>
      <div className="imp-export-slot-head">
        <span className="imp-export-slot-no">Slot {String(slot.index + 1).padStart(2, '0')}</span>
        <strong>{exportSlotTitle(slot)}</strong>
        {slot.level != null ? <span className="imp-export-meta">Lv {slot.level} · level ignored</span> : null}
        {slot.creatureId ? null : <span className="imp-export-flag">not recognized</span>}
      </div>
      <dl className="imp-export-slot-facts">
        <div>
          <dt>Personality</dt>
          <dd>
            {slot.personalityName
              ?? (slot.personalityId ? slot.personalityId : 'Not imported / not recognized')}
          </dd>
        </div>
        <div>
          <dt>Innate Trait</dt>
          <dd>
            {slot.innateTraitName
              ?? (slot.innateTraitRaw ? `${slot.innateTraitRaw} (unrecognized)` : 'Not printed')}
          </dd>
        </div>
        <div>
          <dt>Artifact</dt>
          <dd>
            {artifact.present ? (
              <>
                <span className="imp-export-art-type">
                  {artifact.typeName ?? (artifact.rawType ? `${artifact.rawType} (unrecognized type)` : 'Type not recognized')}
                  {' · '}<span className="imp-export-unset">tier not printed (unset)</span>
                </span>
                <span className="imp-export-line">
                  <span className="imp-export-k">Stat Slots</span> {statMods.length > 0 ? statMods.join(' · ') : 'none'}
                </span>
                <span className="imp-export-line">
                  <span className="imp-export-k">Trick Slots</span> {trickMods.length > 0 ? trickMods.join(' · ') : 'none'}
                </span>
                <span className="imp-export-line">
                  <span className="imp-export-k">Trait Slot</span> {artifact.traitName ?? 'empty / not printed'}
                </span>
                <span className="imp-export-line">
                  <span className="imp-export-k">Spell Slot</span> {artifact.spellSlotName ?? 'empty / not printed'}
                </span>
                <span className="imp-export-line">
                  <span className="imp-export-k">Nether Slot</span>{' '}
                  {artifact.netherState === 'empty'
                    ? 'Empty'
                    : artifact.netherState === 'unparsed'
                      ? `Not parsed yet: ${artifact.netherRaw.join(' | ')}`
                      : 'Not printed'}
                </span>
              </>
            ) : 'Not printed'}
          </dd>
        </div>
        <div>
          <dt>Spell Gems</dt>
          <dd>
            {gemNames.length > 0 ? (
              <>
                <span>{gemNames.join(' · ')}</span>
                <span className="imp-export-line imp-export-unset">
                  {gemNames.length} gem{gemNames.length === 1 ? '' : 's'} · tier &amp; properties not printed (unset)
                  {manualBonus > 0 ? ` · +${manualBonus} manual slot${manualBonus === 1 ? '' : 's'} so every printed gem is kept` : ''}
                </span>
              </>
            ) : 'None printed'}
          </dd>
        </div>
        <div>
          <dt>Relic</dt>
          <dd>
            {slot.relics.length > 0
              ? slot.relics.map((relic) => `${relic.relicName ?? relic.rawName} · Rank ${relic.rank ?? '?'}`).join(' · ')
              : 'None printed'}
          </dd>
        </div>
      </dl>
    </li>
  );
}

/**
 * Local preview of a Siralim in-game export paste (no network): recognized creatures,
 * personality/trait/artifact/gems/relic, explicit missing-fields list, unresolved names,
 * warnings and kept-but-not-parsed text. Import is triggered by the parent modal button.
 */
export function SiralimExportPreviewPanel({ draft, build }: { draft: SiralimExportDraft; build?: Build | null }) {
  const hiddenTruncatedWarning = draft.warnings.filter(
    (warning) => !(draft.truncated && warning.startsWith('Pasted text may be truncated')),
  );
  const knownSlots = draft.slots.length;
  return (
    <div className="imp-export" data-siralim-export-preview>
      <p className="imp-planner-summary" role="status">
        <CheckCircle2 size={13} aria-hidden="true" />
        <span>
          In-game export read locally · {knownSlots} creature{knownSlots === 1 ? '' : 's'}
          {draft.specName ? ` · ${draft.specName}` : ''}
          {' '}· {draft.relics.length} relic{draft.relics.length === 1 ? '' : 's'}
          {draft.unresolved.length > 0 ? ` · ${draft.unresolved.length} unresolved` : ''}
          {draft.unknownLines.length > 0 ? ` · ${draft.unknownLines.length} not parsed` : ''}
        </span>
      </p>

      {draft.truncated ? (
        <p className="imp-export-truncated" role="status">
          <ShieldAlert size={13} aria-hidden="true" />
          <span>Paste may be truncated — it ends with a separator or an incomplete field; later creatures or sections may be missing.</span>
        </p>
      ) : null}

      <dl className="imp-planner-facts">
        <div>
          <dt>Character</dt>
          <dd>{draft.characterName ?? 'Not recognized'}</dd>
        </div>
        <div>
          <dt>Specialization</dt>
          <dd>{draft.specName ?? 'Not recognized / not printed'}</dd>
        </div>
        <div>
          <dt>Game version</dt>
          <dd>{draft.gameVersion ?? 'Not printed'}</dd>
        </div>
        <div>
          <dt>New local build</dt>
          <dd>{draft.buildName}</dd>
        </div>
      </dl>

      {knownSlots > 0 ? (
        <ul className="imp-export-slots" aria-label="Recognized export creatures">
          {draft.slots.map((slot) => <ExportSlotRow key={slot.index} slot={slot} build={build} />)}
        </ul>
      ) : (
        <p className="imp-planner-muted">No creatures could be recognized in this paste. Check the unresolved and not-parsed lists below.</p>
      )}

      {draft.missingFields.length > 0 ? (
        <section className="imp-export-section" aria-label="Fields not printed in the export">
          <h4>Not printed — set these later ({draft.missingFields.length})</h4>
          <ul className="imp-export-missing">
            {draft.missingFields.map((field) => <li key={field}>{field}</li>)}
          </ul>
        </section>
      ) : null}

      {draft.unresolved.length > 0 ? (
        <section className="imp-export-section" aria-label="Unresolved export fields">
          <h4>Unresolved ({draft.unresolved.length}) — left empty</h4>
          <ul className="imp-export-unresolved">
            {draft.unresolved.map((issue, index) => (
              <li key={`${issue.kind}:${issue.field}:${issue.slot ?? ''}:${issue.raw ?? index}`}>{issue.message}</li>
            ))}
          </ul>
        </section>
      ) : null}

      {hiddenTruncatedWarning.length > 0 ? (
        <section className="imp-export-section" aria-label="Export warnings">
          <h4>Warnings ({hiddenTruncatedWarning.length})</h4>
          <ul className="imp-export-warnings">
            {hiddenTruncatedWarning.map((warning, index) => (
              <li key={`${index}:${warning}`}>
                <AlertTriangle size={11} aria-hidden="true" /> {warning}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {draft.unknownLines.length > 0 ? (
        <section className="imp-export-section" aria-label="Not parsed yet">
          <h4>Not parsed yet ({draft.unknownLines.length}) — kept for reference</h4>
          <ul className="imp-export-unknown">
            {draft.unknownLines.map((line, index) => <li key={`${index}:${line}`}>{line}</li>)}
          </ul>
        </section>
      ) : null}

      {draft.notes.length > 0 ? (
        <div className="imp-planner-notes" role="note">
          <Info size={13} aria-hidden="true" />
          <ul>
            {draft.notes.map((note) => <li key={note}>{note}</li>)}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
