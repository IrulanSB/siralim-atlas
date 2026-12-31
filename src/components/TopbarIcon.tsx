import type { LucideIcon } from 'lucide-react';

/** Single stroke weight shared by every topbar and mobile-nav tool icon. */
export const TOPBAR_ICON_STROKE = 1.75;

/**
 * Standard topbar icon: one lucide family, one stroke weight, one size.
 * CSS scales the rendered box on phones while keeping the same geometry.
 */
export function TopbarIcon({
  icon: Icon,
  size = 16,
  className,
}: {
  icon: LucideIcon;
  size?: number;
  className?: string;
}) {
  return <Icon size={size} strokeWidth={TOPBAR_ICON_STROKE} aria-hidden="true" className={className} />;
}
