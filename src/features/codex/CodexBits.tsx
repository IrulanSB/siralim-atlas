/* Small shared view pieces used by lists, detail sheets and reference tables. */
import type { ReactNode } from 'react';
import { CheckCircle2, Info, MapPin } from 'lucide-react';
import { SourceCount, SourceList } from '../../components/SourceCard';
import type { Perk, SourceClaim, Trait } from '../../lib/types';
import { SLOT_LABELS, SLOT_LONG, humanizeTag, orderedSlots } from './codexUtils';

/* ------------------------------------------------------------------ */
/* Trait slots                                                          */
/* ------------------------------------------------------------------ */

export function SlotTags({ slots, long = false }: { slots: readonly string[] | null | undefined; long?: boolean }) {
  const ordered = orderedSlots(slots);
  if (!ordered.length) return null;
  return (
    <span className="codex-slot-tags">
      {ordered.map((slot) => (
        <span className={`codex-slot codex-slot-${slot}`} key={slot}>
          {long ? (SLOT_LONG[slot] ?? slot) : (SLOT_LABELS[slot] ?? slot)}
        </span>
      ))}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Perk eligibility badges                                              */
/* ------------------------------------------------------------------ */

export function PerkBadges({ perk, verbose = false }: { perk: Perk; verbose?: boolean }) {
  const badges: ReactNode[] = [];
  if (perk.ascension) {
    badges.push(<span className="mini-tag mini-gold" key="asc">{verbose ? 'Ascension eligible' : 'Ascension'}</span>);
  }
  if (perk.anointmentEligible) {
    badges.push(<span className="mini-tag mini-violet" key="anoint">{verbose ? 'Anointment eligible' : 'Anointment'}</span>);
  }
  if (perk.anointmentExcludedBy2_0) {
    badges.push(<span className="mini-tag mini-red" key="excluded">{verbose ? 'Excluded from Anointments in 2.0' : 'Excluded in 2.0'}</span>);
  }
  if (!perk.ascension && !perk.anointmentEligible && !perk.anointmentExcludedBy2_0) {
    badges.push(<span className="mini-tag" key="none">{verbose ? 'Not eligible for Ascension or Anointments' : 'Not eligible'}</span>);
  }
  if (!badges.length) return null;
  return <>{badges}</>;
}

/* ------------------------------------------------------------------ */
/* Text provenance                                                      */
/* ------------------------------------------------------------------ */

export function TextConfidence({ value }: { value: Trait['textConfidence'] }) {
  return value === 'verified' ? (
    <span className="pill pill-green codex-conf-pill">
      <CheckCircle2 size={12} aria-hidden="true" />
      Text verified from game files
    </span>
  ) : (
    <span className="pill pill-gold codex-conf-pill">
      <Info size={12} aria-hidden="true" />
      Wiki transcript
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Detail-sheet primitives                                              */
/* ------------------------------------------------------------------ */

export function DetailLabel({ children, icon }: { children: ReactNode; icon?: ReactNode }) {
  return (
    <h3 className="codex-detail-label">
      {icon}
      <span>{children}</span>
    </h3>
  );
}

export function MetaCell({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="codex-metacell">
      <span className="codex-metalabel">{label}</span>
      <span className="codex-metavalue">{value}</span>
    </div>
  );
}

export function SourceSection({ claims, label = 'Where to get it' }: { claims: SourceClaim[]; label?: string }) {
  return (
    <section className="codex-detail-section codex-source-section">
      <div className="codex-source-head">
        <DetailLabel icon={<MapPin size={14} aria-hidden="true" />}>{label}</DetailLabel>
        <SourceCount claims={claims} />
      </div>
      <SourceList claims={claims} />
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Mechanics tags                                                       */
/* ------------------------------------------------------------------ */

const TAG_GROUPS: ReadonlyArray<{ key: string; label: string }> = [
  { key: 'triggers', label: 'Triggers' },
  { key: 'verbs', label: 'Verbs' },
  { key: 'targets', label: 'Targets' },
  { key: 'conditions', label: 'Conditions' },
  { key: 'qualifiers', label: 'Qualifiers' },
  { key: 'statusInteractions', label: 'Status interactions' },
  { key: 'markers', label: 'Markers' },
];

export function TagGroups({ tags }: { tags: Record<string, string[]> | null | undefined }) {
  if (!tags) return null;
  const groups = TAG_GROUPS
    .map((group) => ({ ...group, values: tags[group.key] ?? [] }))
    .filter((group) => group.values.length > 0);
  if (!groups.length) return null;
  return (
    <section className="codex-detail-section">
      <DetailLabel>Mechanics tags</DetailLabel>
      <div className="codex-tag-groups">
        {groups.map((group) => (
          <div className="codex-tag-group" key={group.key}>
            <span className="codex-tag-key">{group.label}</span>
            <div className="codex-tag-values">
              {group.values.map((value) => (
                <span className={`codex-tag${group.key === 'statusInteractions' ? ' is-status' : ''}`} key={value}>
                  {humanizeTag(value)}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
