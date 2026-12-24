/* Siralim Atlas — GlossaryText / GlossaryTerm
   Renders game text verbatim while turning detected glossary keywords into
   inline InfoTip triggers (single tooltip system; no native title attributes).

   Usage for feature agents
   ------------------------
   import { GlossaryText, GlossaryTerm, codexHref, openCodexEntry } from '../components/GlossaryText';
   (pure data + link helpers also live in src/data/glossary)

   <GlossaryText text={spell.text} />                          // auto-detect keywords
   <GlossaryText text={trait.text} limit={8} className="x" />  // cap wrapped tips in dense rows
   <GlossaryTerm term="brimstone">1,000 Brimstone</GlossaryTerm> // explicit term / cost chip
   <GlossaryTerm term="artifact-tier" variant="chip">Tier 12</GlossaryTerm>
   <a href={codexHref('confused')}>Confused</a>               // deep link: #/codex?entry=term%3Aconfused
   openCodexEntry('brimstone')                                 // imperative navigation

   Notes
   - GlossaryText is inline and renders only text, spans, buttons and anchors
     (never raw HTML), so arbitrary game text is safe.
   - GlossaryTerm's trigger is a real <button> (plain InfoTip trigger). Do not
     nest it inside another <button> or <a>.
   - Hover/focus shows a concise definition; click/tap pins the dialog so the
     Codex links inside stay reachable. The definition uses the same
     Game / Wiki / Game + Wiki / Unknown source labels as the rest of the app.
   ========================================================================== */
import { Fragment, type ReactNode } from 'react';
import { InfoTip, type InfoTipPlacement } from './InfoTip';
import {
  codexCategoryHref, codexHref, glossaryCategoryLabel, glossarySourceTone, openCodexCategory,
  openCodexEntry, resolveGlossaryEntry, segmentGlossaryText, type GlossaryEntry,
} from '../data/glossary';
import './glossary.css';

export { codexCategoryHref, codexHref, openCodexCategory, openCodexEntry };

export interface GlossaryTipBodyProps {
  entry: GlossaryEntry;
}

/** Tooltip/popover body for one glossary entry (definition + source + Codex links). */
export function GlossaryTipBody({ entry }: GlossaryTipBodyProps) {
  const tone = glossarySourceTone(entry.source);
  const categoryLabel = glossaryCategoryLabel(entry.category).toLowerCase();
  return (
    <div className="gloss-tip-body">
      <div className="gloss-tip-meta">
        <span className="gloss-tip-kind">{entry.kind}</span>
        <span className={`gloss-tip-source is-${tone}`}>
          <span className="gloss-tip-source-dot" aria-hidden="true" />
          {entry.source}
        </span>
      </div>
      <p className="gloss-tip-summary">{entry.summary}</p>
      {entry.duration ? (
        <p className="gloss-tip-facts">
          <span className="gloss-tip-fact"><b>Duration</b> {entry.duration}</span>
        </p>
      ) : null}
      <div className="gloss-tip-actions">
        <a className="gloss-tip-link is-primary" href={codexHref(entry.id)}>
          Open in Codex <span aria-hidden="true">&rarr;</span>
        </a>
        <a className="gloss-tip-link" href={codexCategoryHref(entry.category)}>
          All {categoryLabel} <span aria-hidden="true">&rarr;</span>
        </a>
      </div>
    </div>
  );
}

export interface GlossaryTermProps {
  /** Glossary id ('term:confused'), slug ('confused'), title or alias ('Blinded'). */
  term: string;
  /** Visible trigger text. Defaults to the entry title; detected text is passed verbatim. */
  children?: ReactNode;
  className?: string;
  placement?: InfoTipPlacement;
  /** 'keyword' = inline colored text (default); 'chip' = compact bordered pill for costs/labels. */
  variant?: 'keyword' | 'chip';
  /** Render the tip open initially (tests/stories). */
  defaultOpen?: boolean;
  /** Optional aria-label override; by default the visible text names the trigger. */
  label?: string;
}

/**
 * Explicit single-term trigger: wraps text/labels/costs in a keyword-colored
 * InfoTip that explains the term and links into the Codex. Unknown terms fall
 * back to plain text so callers never crash on stale ids.
 */
export function GlossaryTerm({
  term, children, className, placement = 'top', variant = 'keyword', defaultOpen = false, label,
}: GlossaryTermProps) {
  const entry = resolveGlossaryEntry(term);
  if (!entry) {
    return <span className={className}>{children ?? term}</span>;
  }
  const kindClass = entry.category === 'status' ? ` is-${entry.kind.toLowerCase()}` : '';
  const chipClass = variant === 'chip' ? ' is-chip' : '';
  const triggerClass = `gloss-term is-${entry.category}${kindClass}${chipClass}`;
  const rootClass = `gloss-term-root${className ? ` ${className}` : ''}`;
  const visible = children ?? entry.title;
  return (
    <InfoTip
      plain
      variant="dialog"
      hoverOpen
      focusOpen
      placement={placement}
      title={entry.title}
      label={label}
      className={rootClass}
      triggerClassName={triggerClass}
      contentClassName={`gloss-tip is-${entry.category}`}
      content={<GlossaryTipBody entry={entry} />}
      defaultOpen={defaultOpen}
      maxWidth={340}
    >
      {visible}
    </InfoTip>
  );
}

export interface GlossaryTextProps {
  text: string;
  className?: string;
  /** Maximum number of keywords to wrap (0/undefined = every match). */
  limit?: number;
  /** Render the text with no keyword detection. */
  plain?: boolean;
}

/**
 * Renders arbitrary text verbatim and auto-detects glossary terms
 * (case-insensitive, whole words, longest match, no matches inside words).
 * Each detected keyword becomes a compact colored GlossaryTerm with an InfoTip
 * definition and Codex links.
 */
export function GlossaryText({ text, className, limit = 0, plain = false }: GlossaryTextProps) {
  const rootClass = `gloss-text${className ? ` ${className}` : ''}`;
  if (plain || !text) return <span className={rootClass}>{text}</span>;
  const segments = segmentGlossaryText(text, limit);
  return (
    <span className={rootClass}>
      {segments.map((segment, index) => (
        segment.entry ? (
          <GlossaryTerm key={`${segment.entry.id}-${index}`} term={segment.entry.id}>
            {segment.text}
          </GlossaryTerm>
        ) : (
          <Fragment key={`gloss-plain-${index}`}>{segment.text}</Fragment>
        )
      ))}
    </span>
  );
}

export default GlossaryText;
