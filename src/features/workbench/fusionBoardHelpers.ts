import { formatNumber } from '../../lib/format';

/** CSS modifier for a stat delta ("is-pos" / "is-neg" / "is-zero"). */
export function deltaClass(n: number | null | undefined): 'is-pos' | 'is-neg' | 'is-zero' {
  if (n == null || !Number.isFinite(n) || n === 0) return 'is-zero';
  return n > 0 ? 'is-pos' : 'is-neg';
}

/** Signed compact number label for a stat delta ("+12", "−4", "—"). */
export function formatDelta(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return '—';
  if (n === 0) return '0';
  return `${n > 0 ? '+' : '−'}${formatNumber(Math.abs(n))}`;
}
