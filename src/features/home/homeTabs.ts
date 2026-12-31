/**
 * Pure Builds/Home tab URL helpers. The Builds page hosts Builds · Shared · Compare;
 * `/compare` is kept as a legacy deep link and canonicalizes onto the Compare tab.
 */
export type HomeTab = 'saved' | 'shared' | 'compare';

export function homeTabFromParam(value: string | null | undefined): HomeTab | null {
  switch (value) {
    case 'shared': return 'shared';
    case 'compare': return 'compare';
    case 'saved':
    case 'guides': return 'saved';
    default: return null;
  }
}

/** `/builds?new=1` — the pure-link "New build" contract used by the homepage. */
export function isNewBuildRequest(value: string | null | undefined): boolean {
  return value === '1';
}

/** Saved builds is the default tab and carries no `tab` query param. */
export function homeTabParam(tab: HomeTab): string | null {
  return tab === 'saved' ? null : tab;
}

/** Merge `tab=compare` into an existing query string (preserving compare picks/settings params). */
export function compareRedirectSearch(search: string): string {
  const params = new URLSearchParams(search);
  params.delete('tab');
  const out = new URLSearchParams();
  out.set('tab', 'compare');
  for (const [key, value] of params) out.append(key, value);
  return `?${out.toString()}`;
}

export function compareRedirectPath(search: string): string {
  return `/builds${compareRedirectSearch(search)}`;
}
