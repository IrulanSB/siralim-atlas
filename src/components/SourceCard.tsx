import React from 'react';
import {
  ExternalLink, MapPin, Coins, LockKeyhole, Dices, CheckCircle2, Info, Hammer, Gift, BookOpen, Sparkles,
} from 'lucide-react';
import type { SourceClaim } from '../lib/types';
import { useAppData } from '../lib/data';
import { ConfidenceBadge } from './ui';
import { EVIDENCE_KINDS } from '../lib/format';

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

export function ClaimCard({ claim, compact = false }: { claim: SourceClaim; compact?: boolean }) {
  const { data } = useAppData();
  const registry = data.meta.sourceRegistry ?? [];
  const evidence = registry.find((s) => s.id === claim.evidence);
  const evidenceUrl = claim.evidenceUrl ?? evidence?.url;
  const kindLabel = EVIDENCE_KINDS[claim.kind] ?? claim.kind;
  return (
    <article className={`claim claim-${claim.confidence}${compact ? ' is-compact' : ''}`}>
      <div className="claim-head">
        <span className="claim-kind"><KindIcon kind={claim.kind} />{kindLabel}</span>
        <ConfidenceBadge confidence={claim.confidence} small />
      </div>
      <div className="claim-label">{claim.label}</div>
      {claim.detail && !compact && <p className="claim-detail">{claim.detail}</p>}
      {compact && claim.detail && <p className="claim-detail is-clamped">{claim.detail}</p>}
      {(claim.location || claim.cost || claim.prerequisites) && (
        <dl className="claim-meta">
          {claim.location && <div><dt><MapPin size={12} />Where</dt><dd>{claim.location}</dd></div>}
          {claim.cost && <div><dt><Coins size={12} />Cost</dt><dd>{claim.cost}</dd></div>}
          {claim.prerequisites && <div><dt><LockKeyhole size={12} />Requires</dt><dd>{claim.prerequisites}</dd></div>}
        </dl>
      )}
      <div className="claim-foot">
        {evidence ? (
          evidenceUrl ? (
            <a href={evidenceUrl} target="_blank" rel="noreferrer noopener" className="evidence-link">
              {evidence.label} <ExternalLink size={11} />
            </a>
          ) : (
            <span className="evidence-name">{evidence.label}</span>
          )
        ) : claim.evidence && claim.evidence !== 'none' ? (
          <span className="evidence-name">{claim.evidence}</span>
        ) : (
          <span className="evidence-name is-unknown">No source recorded</span>
        )}
      </div>
    </article>
  );
}

export function SourceList({ claims, emptyText = 'No sources recorded for this item.' }: { claims: SourceClaim[]; emptyText?: string }) {
  if (!claims?.length) {
    return <div className="source-empty"><Dices size={16} /> {emptyText}</div>;
  }
  return (
    <div className="source-list">
      {claims.map((c, i) => <ClaimCard key={`${c.kind}-${c.label}-${i}`} claim={c} />)}
    </div>
  );
}

export function SourceCount({ claims }: { claims: SourceClaim[] }) {
  const known = claims.filter((c) => c.confidence !== 'unknown').length;
  return <span className="source-count">{known > 0 ? `${known} source${known === 1 ? '' : 's'}` : 'Source unknown'}</span>;
}
