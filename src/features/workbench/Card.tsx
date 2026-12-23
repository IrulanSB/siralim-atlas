import type { ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, XCircle } from 'lucide-react';
import type { SourceClaim } from '../../lib/types';
import { SectionHead } from '../../components/obsidian';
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

/** Visible source pill: Game / Wiki / Game + Wiki / Unknown only. */
export function SourceChip({ claims }: { claims?: SourceClaim[] | null }) {
  const label = claimsSourceLabel(claims);
  return (
    <span className="wb-source" data-src={label}>
      <span className="sr-only">Source: </span>
      {label}
    </span>
  );
}
