import type { ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, XCircle } from 'lucide-react';
import type { SourceClaim } from '../../lib/types';
import type { SourceEntry } from '../../lib/sourceLabels';
import { SectionHead } from '../../components/obsidian';
import { InfoTip, type InfoTipPlacement } from '../../components/InfoTip';
import { SourcesBlock } from '../../components/SourceCard';
import { claimsSourceLabel } from './sources';

interface CardProps {
  /** Optional section number, e.g. "01". Omit in dense inline panels. */
  step?: string;
  /** Kept for callers migrating from the old card; SectionHead renders the title only. */
  eyebrow?: string;
  title: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  /** Checks jump target (data-wb-anchor). */
  anchor?: string;
  /** Section identifier (data-wb-section). */
  section?: string;
}

/** A numbered Obsidian Codex panel in the slot editor. */
export function Card({ step, title, meta, actions, children, className = '', anchor, section }: CardProps) {
  return (
    <section
      className={`wb-card wb-sec${className ? ` ${className}` : ''}`}
      data-wb-anchor={anchor}
      data-wb-section={section ?? anchor}
    >
      <SectionHead num={step} title={title} meta={meta} actions={actions} />
      <div className="wb-sec-body">{children}</div>
    </section>
  );
}

/** Per-section issue count / clean tick shown in section headers. */
export function SectionIssues({ errors, warnings, label = 'this section' }: { errors: number; warnings: number; label?: string }) {
  if (errors === 0 && warnings === 0) {
    return (
      <span className="wb-card-issues is-ok">
        <CheckCircle2 size={14} aria-hidden="true" />
        <span className="sr-only">No issues in {label}</span>
      </span>
    );
  }
  return (
    <span className="wb-card-issues">
      <span className="sr-only">{errors} error{errors === 1 ? '' : 's'}, {warnings} warning{warnings === 1 ? '' : 's'} in {label}</span>
      {errors > 0 && <span className="wb-card-issue is-error" aria-hidden="true"><XCircle size={13} aria-hidden="true" />{errors}</span>}
      {warnings > 0 && <span className="wb-card-issue is-warn" aria-hidden="true"><AlertTriangle size={13} aria-hidden="true" />{warnings}</span>}
    </span>
  );
}

/**
 * Visible source pill (Game / Wiki / Game + Wiki) that opens its sources in the
 * shared InfoTip dialog on hover, focus and tap. Undocumented items render no pill.
 */
export function SourceChip({
  claims, entries, role, title, subtitle, emptyText, placement = 'top',
}: {
  claims?: SourceClaim[] | null;
  entries?: SourceEntry[];
  role?: string;
  title?: string;
  subtitle?: string;
  emptyText?: string;
  placement?: InfoTipPlacement;
}) {
  const allClaims = Array.isArray(entries) ? entries.flatMap((entry) => entry.claims ?? []) : (claims ?? []);
  const label = claimsSourceLabel(allClaims);
  if (label === 'Unknown') return null;
  const subject = title || role || 'item';
  return (
    <InfoTip
      plain
      variant="dialog"
      hoverOpen
      placement={placement}
      maxWidth={380}
      contentClassName="wb-source-tip-pop"
      triggerClassName="wb-source-trigger"
      label={`Sources for ${subject}: ${label}`}
      content={(
        <SourcesBlock
          claims={Array.isArray(entries) ? undefined : claims ?? []}
          entries={entries}
          role={role}
          title={title}
          subtitle={subtitle}
          emptyText={emptyText}
          compact
        />
      )}
    >
      <span className="wb-source" data-src={label}>
        <span className="sr-only">Source: </span>
        {label}
      </span>
    </InfoTip>
  );
}
