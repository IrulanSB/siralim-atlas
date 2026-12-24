import type { ReactNode } from 'react';
import {
  GlossaryTerm as SharedGlossaryTerm,
  GlossaryText as SharedGlossaryText,
  codexHref,
  openCodexEntry,
} from '../../components/GlossaryText';
import './glossary.css';

/* ==========================================================================
   Workbench glossary adapter
   Delegates to the shared components/GlossaryText primitives (data-driven
   definitions, keyword colors, "Open in Codex →" deep links). `interactive`
   is kept for call-site readability: false renders plain text (used inside
   tooltip-variant popovers where interactive nodes are not allowed).
   ========================================================================== */

export interface GlossaryTextProps {
  text: string | null | undefined;
  /** Default true: keywords are colored InfoTip triggers with Codex links. */
  interactive?: boolean;
  /** Kept for call-site compatibility (shared primitive picks its own spacing). */
  iconSize?: number;
  className?: string;
  limit?: number;
}

export function GlossaryText({ text, interactive = true, className, limit }: GlossaryTextProps): ReactNode {
  if (!text) return null;
  return <SharedGlossaryText text={text} className={className} limit={limit} plain={!interactive} />;
}

export function GlossaryTerm({
  term, children, variant = 'keyword', className,
}: {
  term: string;
  children?: ReactNode;
  variant?: 'keyword' | 'chip';
  className?: string;
}) {
  return (
    <SharedGlossaryTerm term={term} variant={variant} className={className}>
      {children}
    </SharedGlossaryTerm>
  );
}

export { codexHref, openCodexEntry };
export default GlossaryText;
