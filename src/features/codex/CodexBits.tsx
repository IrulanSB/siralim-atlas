/* Small shared view pieces used by lists, detail sheets and reference tables. */
import { Fragment, type ReactElement, type ReactNode } from 'react';
import { ArrowUpRight, Info, Layers, MapPin } from 'lucide-react';
import { GameIcon, type GameIconProps } from '../../components/GameIcon';
import type { GlossaryEntry } from '../../data/glossary';
import type { DetailRef } from './codexUtils';
import { klassClass } from '../../components/obsidian';
import { SourceList } from '../../components/SourceCard';
import { evidenceKind, sourceLabel, type EvidenceKind, type SourceLabel } from '../../lib/sourceLabels';
import type { Perk, SourceClaim, Trait } from '../../lib/types';
import { highlightText } from '../../lib/searchText';
import { renderStatusText, type RenderStatusTextOptions } from '../../lib/statusText';
import {
  SLOT_LABELS, SLOT_LONG, humanizeTag, isDocumentedClaim, normalizeCodexClaims, orderedSlots, sourceSummary,
  splitSources,
} from './codexUtils';

/* ------------------------------------------------------------------ */
/* Game icon without a native browser title (Codex keeps aria-label)    */
/* ------------------------------------------------------------------ */

export function CodexGameIcon(props: Omit<GameIconProps, 'nativeTitle'>) {
  return <GameIcon {...props} nativeTitle={false} />;
}

/** Status text renderer for Codex surfaces: inline icons keep aria-label but no native title. */
export function renderCodexStatusText(text: string, opts: Omit<RenderStatusTextOptions, 'nativeTitle'> = {}): ReactNode {
  return renderStatusText(text, { ...opts, nativeTitle: false });
}

/* ------------------------------------------------------------------ */
/* Search highlighting                                                   */
/* ------------------------------------------------------------------ */

function withCodexHighlight(node: ReactNode, keyPrefix = 'hl'): ReactNode {
  if (Array.isArray(node)) {
    return node.map((child, index) => (
      <Fragment key={`${keyPrefix}-${index}`}>{withCodexHighlight(child, `${keyPrefix}-${index}`)}</Fragment>
    ));
  }
  if (node && typeof node === 'object' && 'props' in node) {
    const element = node as ReactElement<{ className?: string; children?: ReactNode }>;
    if (element.props && typeof element.props.className === 'string' && element.props.className.includes('obs-hl')) {
      return (
        <mark className={`${element.props.className} codex-hl`}>
          {withCodexHighlight(element.props.children, `${keyPrefix}-m`)}
        </mark>
      );
    }
  }
  return node;
}

export function Highlight({ text, tokens }: { text: string; tokens: readonly string[] }) {
  if (!text) return null;
  if (!tokens.length) return <>{text}</>;
  return <>{withCodexHighlight(highlightText(text, tokens.join(' ')))}</>;
}

/* ------------------------------------------------------------------ */
/* Class badge with the extracted in-game class icon                    */
/* ------------------------------------------------------------------ */

export function CodexClassBadge({ klass, className = '' }: { klass?: string | null; className?: string }) {
  if (!klass) return null;
  const slug = klassClass(klass);
  return (
    <span
      className={`codex-classbadge${slug ? ` ${slug}` : ''}${className ? ` ${className}` : ''}`}
      data-klass={klass}
    >
      <CodexGameIcon kind="class" id={klass} size={14} label={klass} />
      <span className="codex-classbadge-name">{klass}</span>
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Source chip (Game / Wiki / Game + Wiki only)                         */
/* ------------------------------------------------------------------ */

export function CodexSourceChip({
  value, label, tone, className = '',
}: {
  value?: unknown;
  label?: SourceLabel;
  tone?: EvidenceKind;
  className?: string;
}) {
  const resolvedTone = tone ?? evidenceKind(value);
  const resolvedLabel = label ?? sourceLabel(value);
  if (resolvedTone === 'unknown' || resolvedLabel === 'Unknown') return null;
  return (
    <span className={`codex-source-chip is-${resolvedTone}${className ? ` ${className}` : ''}`}>
      <span className="codex-source-dot" aria-hidden="true" />
      {resolvedLabel}
    </span>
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
  const tone = evidenceKind(value);
  return (
    <CodexSourceChip
      label={label}
      tone={tone}
      className="codex-conf-pill"
    />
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

/** Native, accessible disclosure used to collapse secondary drawer content. Closed by default. */
export function Disclosure({
  title, meta, className = '', children,
}: {
  title: ReactNode;
  meta?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <details className={`codex-disclosure${className ? ` ${className}` : ''}`}>
      <summary className="codex-disclosure-summary">
        <span className="codex-disclosure-chev" aria-hidden="true" />
        <span className="codex-disclosure-title">{title}</span>
        {meta ? <span className="codex-disclosure-meta">{meta}</span> : null}
      </summary>
      <div className="codex-disclosure-body">{children}</div>
    </details>
  );
}

/** Cross-links from an entity entry to the glossary terms its text references. */
export function RelatedTerms({
  entries, onOpen, limit = 8,
}: {
  entries: readonly GlossaryEntry[];
  onOpen: (ref: DetailRef) => void;
  limit?: number;
}) {
  const shown = entries.slice(0, limit);
  if (shown.length === 0) return null;
  return (
    <section className="codex-detail-section codex-related-terms">
      <DetailLabel>Related terms</DetailLabel>
      <div className="codex-linkchips">
        {shown.map((entry) => (
          <button
            key={entry.id}
            type="button"
            className="codex-linkchip"
            onClick={() => onOpen({ tab: 'terms', id: entry.id })}
            aria-label={`Open glossary entry ${entry.title}`}
          >
            {entry.title} <ArrowUpRight size={11} aria-hidden="true" />
          </button>
        ))}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Sources                                                              */
/* ------------------------------------------------------------------ */

/** Source count that keeps generic mechanics out of the "sources" tally. */
export function CodexSourceCount({ claims }: { claims: SourceClaim[] }) {
  const text = sourceSummary(claims);
  return <span className="source-count">{text}</span>;
}

/** "Where to get it" section (specific acquisition claims only). */
export function PrimarySourceSection({
  claims, mechanicsCount = 0, mechanicsCollapsed = false,
}: {
  claims: SourceClaim[];
  mechanicsCount?: number;
  mechanicsCollapsed?: boolean;
}) {
  const known = claims.filter(isDocumentedClaim);
  return (
    <section className="codex-detail-section codex-source-section">
      <div className="codex-source-head">
        <DetailLabel icon={<MapPin size={14} aria-hidden="true" />}>Where to get it</DetailLabel>
        <span className="source-count">
          {known.length > 0 ? `${known.length} source${known.length === 1 ? '' : 's'}` : 'Not documented'}
        </span>
      </div>
      {known.length > 0 ? (
        <SourceList claims={known} nativeTitle={false} />
      ) : (
        <p className="codex-note">
          <Info size={14} aria-hidden="true" />
          <span>
            No specific acquisition is documented for this entry
            {mechanicsCount > 0
              ? mechanicsCollapsed
                ? ` — ${mechanicsCount} generic method${mechanicsCount === 1 ? ' is' : 's are'} listed under More details.`
                : ' — it is only available through the methods below.'
              : '.'}
          </span>
        </p>
      )}
    </section>
  );
}

/** "Also available via" section (generic acquisition mechanics). */
export function MechanicsSourceSection({ claims }: { claims: SourceClaim[] }) {
  const known = claims.filter(isDocumentedClaim);
  if (known.length === 0) return null;
  return (
    <section className="codex-detail-section codex-source-section">
      <div className="codex-source-head">
        <DetailLabel icon={<Layers size={14} aria-hidden="true" />}>Also available via</DetailLabel>
        <span className="source-count">
          {known.length} generic method{known.length === 1 ? '' : 's'}
        </span>
      </div>
      <p className="codex-source-note">Generic acquisition mechanics, not a specific place or drop.</p>
      <SourceList claims={known} nativeTitle={false} />
    </section>
  );
}

export function CodexBuildNote({ label }: { label: string }) {
  return <p className="codex-build-note">{label}</p>;
}

/** "Where to get it" followed by "Also available via" and one build/source note (not per card). */
export function SourceGroups({
  claims, buildLabel,
}: {
  claims: SourceClaim[];
  buildLabel?: string | null;
}) {
  const normalized = normalizeCodexClaims(claims);
  const { primary, mechanics } = splitSources(normalized.claims);
  return (
    <>
      <PrimarySourceSection claims={primary} mechanicsCount={mechanics.length} />
      <MechanicsSourceSection claims={mechanics} />
      {normalized.hasGameEvidence && buildLabel ? <CodexBuildNote label={buildLabel} /> : null}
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
