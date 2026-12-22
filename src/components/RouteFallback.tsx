import './routeFallback.css';

/** Lightweight branded sigil shown while a route's code-split chunk loads. */
export function RouteFallback() {
  return (
    <div className="route-fallback" role="status" aria-live="polite" aria-label="Loading view">
      <span className="route-fallback-mark" aria-hidden="true">
        <svg viewBox="0 0 64 64" width="48" height="48" fill="none" focusable="false">
          <circle className="rf-orbit" cx="32" cy="32" r="28" pathLength={1} />
          <circle className="rf-orbit rf-orbit-inner" cx="32" cy="32" r="23.5" pathLength={1} />
          <path className="rf-hex" d="M32 7 54.5 20v24L32 57 9.5 44V20L32 7Z" pathLength={1} />
          <path className="rf-diamond" d="M32 16.5 45.5 32 32 47.5 18.5 32 32 16.5Z" pathLength={1} />
          <path className="rf-core" d="M32 24 39.5 32 32 40 24.5 32 32 24Z" pathLength={1} />
          <path className="rf-rune" d="M32 10.5v5.5M32 48v5.5M10.5 32H16M48 32h5.5" pathLength={1} />
          <circle className="rf-spark" cx="32" cy="32" r="1.8" />
        </svg>
      </span>
      <span className="route-fallback-copy">
        <strong>Siralim Atlas</strong>
        <span>Loading view…</span>
      </span>
      <span className="route-fallback-bar" aria-hidden="true"><span /></span>
    </div>
  );
}
