/* Small shared view pieces used by lists, detail sheets and reference tables. */
import { Fragment, type ReactNode } from 'react';
import { CheckCircle2, Info, Layers, MapPin } from 'lucide-react';
import { SourceList } from '../../components/SourceCard';
import { sourceLabel } from '../../lib/sourceLabels';
import type { Perk, SourceClaim, Trait } from '../../lib/types';
import { highlightSegments } from './codexSearch';
import {
  SLOT_LABELS, SLOT_LONG, humanizeTag, orderedSlots, sourceSummary, splitSources,
} from './codexUtils';

/* ------------------------------------------------------------------ */
/* Search highlighting                                                 */
/* ------------------------------------------------------------------ */

export function Highlight({ text, tokens }: { text: string; tokens: readonly string[] }) {
  if (!text) return null;
  if (!tokens.length) return <>{text}</>;
  const segments = highlightSegments(text, tokens);
  if (segments.length === 1 && !segments[0].match) return <>{text}</>;
  return (
    <>
      {segments.map((segment, index) => (
        segment.match
          ? <mark className="codex-hl" key={index}>{segment.text}</mark>
          : <Fragment key={index}>{segment.text}</Fragment>
      ))}
    </>
  );
}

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
  const label = sourceLabel(value);
  return value === 'verified' ? (
    <span className="pill pill-green codex-conf-pill">
      <CheckCircle2 size={12} aria-hidden="true" />
      {label} files
    </span>
  ) : (
    <span className="pill pill-gold codex-conf-pill">
      <Info size={12} aria-hidden="true" />
      {label} transcript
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

/* ------------------------------------------------------------------ */
/* Sources                                                              */
/* ------------------------------------------------------------------ */

/** Source count that keeps generic mechanics out of the "sources" tally. */
export function CodexSourceCount({ claims }: { claims: SourceClaim[] }) {
  const { primary, mechanics } = splitSources(claims);
  const text = sourceSummary(claims);
  const title = `Specific sources: ${primary.length} · Generic mechanics: ${mechanics.length}`;
  return <span className="source-count" title={title}>{text}</span>;
}

/** "Where to get it" (specific sources) followed by "Also available via" (generic mechanics). */
export function SourceGroups({ claims }: { claims: SourceClaim[] }) {
  const { primary, mechanics } = splitSources(claims);
  return (
    <>
      <section className="codex-detail-section codex-source-section">
        <div className="codex-source-head">
          <DetailLabel icon={<MapPin size={14} aria-hidden="true" />}>Where to get it</DetailLabel>
          <span className="source-count">
            {primary.length > 0 ? `${primary.length} source${primary.length === 1 ? '' : 's'}` : 'No direct source'}
          </span>
        </div>
        {primary.length > 0 ? (
          <SourceList claims={primary} />
        ) : (
          <p className="codex-note">
            <Info size={14} aria-hidden="true" />
            <span>
              No specific acquisition is documented for this entry
              {mechanics.length > 0 ? ' — it is only available through the methods below.' : ' in this snapshot.'}
            </span>
          </p>
        )}
      </section>
      {mechanics.length > 0 && (
        <section className="codex-detail-section codex-source-section">
          <div className="codex-source-head">
            <DetailLabel icon={<Layers size={14} aria-hidden="true" />}>Also available via</DetailLabel>
            <span className="source-count">
              {mechanics.length} generic method{mechanics.length === 1 ? '' : 's'}
            </span>
          </div>
          <p className="codex-source-note">Generic acquisition mechanics, not a specific place or drop.</p>
          <SourceList claims={mechanics} />
        </section>
      )}
    </>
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
