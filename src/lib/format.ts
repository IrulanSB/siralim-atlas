import type { Confidence } from './types';

export const CLASS_NAMES = ['Chaos', 'Death', 'Life', 'Nature', 'Sorcery'] as const;

export const CLASS_SLUG: Record<string, string> = {
  Chaos: 'chaos', Death: 'death', Life: 'life', Nature: 'nature', Sorcery: 'sorcery',
};

export function classColor(klass?: string | null): string {
  switch ((klass || '').toLowerCase()) {
    case 'chaos': return 'var(--class-chaos)';
    case 'death': return 'var(--class-death)';
    case 'life': return 'var(--class-life)';
    case 'nature': return 'var(--class-nature)';
    case 'sorcery': return 'var(--class-sorcery)';
    default: return 'var(--muted-foreground)';
  }
}

export const CONFIDENCE_LABEL: Record<Confidence, string> = {
  verified: 'Verified',
  official: 'Official',
  community: 'Community',
  unknown: 'Unknown',
};

export const CONFIDENCE_HELP: Record<Confidence, string> = {
  verified: 'Read directly from the installed 2.0 build or confirmed by in-game text.',
  official: 'Stated in official 2.0 patch notes or developer material.',
  community: 'Compiled by the community (Compendium, wiki, Rover API, Structured Compendium). Traceable, but not developer-confirmed.',
  unknown: 'Not documented in our sources. Left as a gap instead of guessed.',
};

export function confidenceRank(c: Confidence): number {
  return { verified: 0, official: 1, community: 2, unknown: 3 }[c] ?? 4;
}

export function formatNumber(n: number | null | undefined): string {
  if (n == null || Number.isNaN(n)) return '—';
  return n.toLocaleString('en-US');
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

export function pluralize(n: number, singular: string, plural?: string): string {
  return `${n} ${n === 1 ? singular : (plural ?? `${singular}s`)}`;
}

export function initials(name: string): string {
  const cleaned = (name || '').replace(/[^A-Za-z0-9 ]/g, ' ').trim();
  if (!cleaned) return '?';
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function titleCase(s: string): string {
  return s.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export const EVIDENCE_KINDS: Record<string, string> = {
  realm: 'Realm', godShop: 'God Shop', guild: 'Guild', exotic: 'Exotic', stardust: 'Stardust',
  arena: 'Arena', special: 'Special', inscription: 'Inscription', starter: 'Starter', falseGod: 'False God',
  card: 'Cards', cardSet: 'Card set', relic: 'Reliquary', attune: 'Attunement', material: 'Material',
  traitSlot: 'Trait slot', slot: 'Slot', mission: 'Mission', innate: 'Innate', fusion: 'Fusion',
  nether: 'Nether Stone', spec: 'Specialization tree', anointment: 'Anointment', project: 'Project',
  enchanter: 'Enchanter', gemMaterial: 'Gem jewel', lookup: 'Tier check', shop: 'Shop', unknown: 'Unknown',
};
