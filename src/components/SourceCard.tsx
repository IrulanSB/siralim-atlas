import {
  ExternalLink, MapPin, Coins, LockKeyhole, CheckCircle2, Info, Hammer, Gift, BookOpen, Sparkles,
} from 'lucide-react';
import type { SourceClaim } from '../lib/types';
import { useOptionalAppData } from '../lib/data';
import { EVIDENCE_KINDS } from '../lib/format';
import {
  claimsSourceLabel, confidenceLabel, evidenceKind, formatSourceRegistry, neutralizeWording, safeSourceUrl, sourceLabel,
  sourceTone, type SourceEntry,
} from '../lib/sourceLabels';
import { resolveClaimEvidenceUrl } from '../lib/wikiLinks';

function KindIcon({ kind }: { kind: string }) {
  switch (kind) {
    case 'realm': case 'exotic': return <MapPin size={14} />;
    case 'godShop': case 'shop': case 'arena': case 'guild': return <Coins size={14} />;
    case 'mission': case 'project': return <Hammer size={14} />;
    case 'gift': case 'anointment': case 'falseGod': case 'starter': return <Gift size={14} />;
    case 'unknown': return <Info size={14} />;
    case 'relic': case 'attune': return <Sparkles size={14} />;
    case 'innate': case 'fusion': case 'traitSlot': case 'material': case 'slot': return <CheckCircle2 size={14} />;
    default: return <BookOpen size={14} />;
  }
}

function siteLabel(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'Source page';
  }
}

function claimSourceInput(claim: SourceClaim): unknown {
  return claim.evidence && claim.evidence !== 'none'
    ? claim.evidence
    : (claim.evidence === 'none' ? 'none' : claim.confidence);
}

/** True for claims backed by real Game/Wiki evidence; undocumented placeholder claims stay hidden publicly. */
export function isKnownSourceClaim(claim: SourceClaim | null | undefined): claim is SourceClaim {
  if (!claim) return false;
  return evidenceKind(claimSourceInput(claim)) !== 'unknown';
}

export function SourceBadge({
  source, small = false,
}: {
  source: unknown;
  small?: boolean;
  /** @deprecated Native `title` is never emitted; accepted for compatibility. */
  nativeTitle?: boolean;
}) {
  const label = sourceLabel(source);
  if (label === 'Unknown') return null;
  const tone = sourceTone(source);
  return (
    <span className={`source-badge source-badge-${tone}${small ? ' is-small' : ''}`}>
      <span className="source-badge-mark" aria-hidden="true" />
      {label}
    </span>
  );
}

/** True when the neutral confidence note adds information beyond the source badge. */
function usefulConfidenceNote(confidence: unknown, evidence: unknown, label: string): string | null {
  const note = confidenceLabel(confidence, evidence);
  if (!note) return null;
  const normalized = note.toLowerCase();
  if (normalized === label.toLowerCase()) return null;
  if (label === 'Game' && normalized === 'game files') return null;
  return note;
}

export function ClaimCard({
  claim, compact = false, links = true,
}: {
  claim: SourceClaim;
  compact?: boolean;
  /** Render the evidence URL as a clickable link (false keeps it as plain text). */
  links?: boolean;
  /** @deprecated Native `title` is never emitted; accepted for compatibility. */
  nativeTitle?: boolean;
}) {
  const appData = useOptionalAppData();
  const data = appData?.data;
  const registry = formatSourceRegistry(data?.meta.sourceRegistry ?? data?.rules.sourceRegistry ?? []);
  const evidence = registry.find((s) => s.id === claim.evidence);
  const evidenceUrl = resolveClaimEvidenceUrl(claim) ?? safeSourceUrl(evidence?.url);
  const kindLabel = neutralizeWording(EVIDENCE_KINDS[claim.kind] ?? claim.kind);
  const sourceInput = claimSourceInput(claim);
  const label = sourceLabel(sourceInput);
  const tone = sourceTone(sourceInput);
  if (tone === 'unknown') return null;
  const confidenceNote = usefulConfidenceNote(claim.confidence, sourceInput, label);
  const visibleLabel = neutralizeWording(claim.label);
  const visibleDetail = neutralizeWording(claim.detail);
  const visibleLocation = neutralizeWording(claim.location);
  const visibleCost = neutralizeWording(claim.cost);
  const visiblePrerequisites = neutralizeWording(claim.prerequisites);
  const footerText = visibleLabel || '';
  return (
    <article className={`claim claim-${tone}${compact ? ' is-compact' : ''}`}>
      <div className="claim-head">
        <span className="claim-kind"><KindIcon kind={claim.kind} />{kindLabel}</span>
        <SourceBadge source={sourceInput} small />
      </div>
      <div className="claim-label">{visibleLabel}</div>
      {visibleDetail && !compact && <p className="claim-detail">{visibleDetail}</p>}
      {compact && visibleDetail && <p className="claim-detail is-clamped">{visibleDetail}</p>}
      {(visibleLocation || visibleCost || visiblePrerequisites) && (
        <dl className="claim-meta">
          {visibleLocation && <div><dt><MapPin size={12} />Where</dt><dd>{visibleLocation}</dd></div>}
          {visibleCost && <div><dt><Coins size={12} />Cost</dt><dd>{visibleCost}</dd></div>}
          {visiblePrerequisites && <div><dt><LockKeyhole size={12} />Requires</dt><dd>{visiblePrerequisites}</dd></div>}
        </dl>
      )}
      <div className="claim-foot">
        {confidenceNote && <span className="claim-confidence-note">{confidenceNote}</span>}
        {evidenceUrl && links ? (
          <a href={evidenceUrl} target="_blank" rel="noreferrer noopener" className="evidence-link">
            {siteLabel(evidenceUrl)} <ExternalLink size={11} aria-hidden="true" />
          </a>
        ) : evidenceUrl ? (
          <span className="evidence-name">{siteLabel(evidenceUrl)}</span>
        ) : (
          <span className="evidence-name">{label}</span>
        )}
      </div>
    </article>
  );
}

export function SourceList({
  claims,
}: {
  claims: SourceClaim[];
  emptyText?: string;
  /** @deprecated Native `title` is never emitted; accepted for compatibility. */
  nativeTitle?: boolean;
}) {
  const known = (claims ?? []).filter(isKnownSourceClaim);
  if (known.length === 0) return null;
  return (
    <div className="source-list">
      {known.map((c, i) => <ClaimCard key={`${c.kind}-${c.label}-${i}`} claim={c} />)}
    </div>
  );
}

export function SourceCount({ claims }: { claims: SourceClaim[] }) {
  const known = (claims ?? []).filter(isKnownSourceClaim).length;
  if (known === 0) return null;
  return <span className="source-count">{`${known} source${known === 1 ? '' : 's'}`}</span>;
}

/**
 * Compact, scrollable source summary shared by tooltips, scoped hover cards and
 * picker peeks/previews. Accepts either one entity's claims or grouped slot/row
 * entries (role + title + subtitle + claims). Undocumented placeholders are
 * hidden publicly; when nothing documented remains the block renders nothing.
 */
export function SourcesBlock({
  claims,
  entries,
  compact = false,
  links = true,
  role,
  title,
  subtitle,
  className = '',
}: {
  claims?: SourceClaim[] | null;
  entries?: SourceEntry[];
  compact?: boolean;
  links?: boolean;
  emptyText?: string;
  role?: string;
  title?: string;
  subtitle?: string;
  /** @deprecated Native `title` is never emitted; accepted for compatibility. */
  nativeTitle?: boolean;
  className?: string;
}) {
  const grouped = Array.isArray(entries);
  const knownEntries = grouped
    ? entries
      .map((entry) => ({ ...entry, claims: (entry.claims ?? []).filter(isKnownSourceClaim) }))
      .filter((entry) => entry.claims.length > 0)
    : [];
  const allClaims = (grouped ? knownEntries.flatMap((entry) => entry.claims) : (claims ?? [])).filter(isKnownSourceClaim);
  if (allClaims.length === 0) return null;
  const label = claimsSourceLabel(allClaims);
  const count = allClaims.length;
  const hasSubject = !!(role || title || subtitle);
  return (
    <div
      className={`source-block${compact ? ' is-compact' : ''}${className ? ` ${className}` : ''}`}
      data-source-block=""
      data-source-label={label}
      data-source-count={String(count)}
    >
      <div className="source-block-head">
        <SourceBadge source={label} small />
        <span className="source-block-count">{count} source{count === 1 ? '' : 's'}</span>
        {grouped && knownEntries.length > 0 ? (
          <span className="source-block-count">{knownEntries.length} group{knownEntries.length === 1 ? '' : 's'}</span>
        ) : null}
      </div>
      {hasSubject ? (
        <div className="source-block-subject">
          {role ? <span className="source-block-role">{role}</span> : null}
          {title ? <strong className="source-block-title">{title}</strong> : null}
          {subtitle ? <span className="source-block-sub">{subtitle}</span> : null}
        </div>
      ) : null}
      <div className="source-block-scroll">
        {grouped ? knownEntries.map((entry) => (
          <section key={entry.key} className="source-block-group" data-source-group={entry.key}>
            <header className="source-block-group-head">
              <span className="source-block-role">{entry.role}</span>
              <strong className="source-block-title">{entry.title}</strong>
              {entry.subtitle ? <span className="source-block-sub">{entry.subtitle}</span> : null}
              <SourceBadge source={claimsSourceLabel(entry.claims)} small />
            </header>
            <div className="source-list">
              {entry.claims.map((c, i) => (
                <ClaimCard key={`${c.kind}-${c.label}-${i}`} claim={c} links={links} />
              ))}
            </div>
          </section>
        )) : (
          <div className="source-list">
            {allClaims.map((c, i) => (
              <ClaimCard key={`${c.kind}-${c.label}-${i}`} claim={c} links={links} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
