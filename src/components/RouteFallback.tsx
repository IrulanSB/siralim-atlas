import './routeFallback.css';

/** Lightweight branded fallback shown while a route's code-split chunk loads. */
export function RouteFallback() {
  return (
    <div className="route-fallback" role="status" aria-live="polite" aria-label="Loading view">
      <span className="route-fallback-mark" aria-hidden="true">
        <svg viewBox="0 0 40 40" width="30" height="30" fill="none">
          <path d="M20 2.5 35 11v18L20 37.5 5 29V11L20 2.5Z" stroke="currentColor" strokeWidth="1.4" />
          <path d="M20 8.5 29 14v12l-9 5.5L11 26V14l9-5.5Z" stroke="currentColor" strokeWidth="1" opacity=".55" />
          <path d="M15.2 26.5c5.4 1.4 9.4-.9 9.4-5.2 0-4.6-6.4-3.5-7.3-6.5-.5-1.8.8-3.1 3-3.1 1.8 0 3.3.6 4.8 1.8M13.8 29h12" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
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
