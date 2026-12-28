import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { HashRouter, Link, NavLink, Navigate, Route, Routes, matchPath, useLocation, useNavigate, useParams } from 'react-router-dom';
import { Hammer, Library, Scale, Search, Settings } from 'lucide-react';
import { DataProvider, useAppData, useEnsureAppDataShards, type DeferredShard } from './lib/data';
import { BuildsProvider, useHasBuild } from './lib/store';
import { OptimizeJobsProvider } from './lib/optimizeJobs';
import { RouteFallback } from './components/RouteFallback';
import { InfoTip } from './components/InfoTip';
import { Kbd } from './components/obsidian';
import { EXTERNAL_LINKS } from './lib/externalLinks';
import { TopbarJobs } from './features/sim/optimize/OptimizeJobsStrip';
import { CloudSyncProvider } from './features/account/CloudSyncProvider';
import { AccountMenu } from './features/account/AccountMenu';

// Route-level code splitting: the shell, Workbench route helpers and Home each load on
// demand. Workbox precaches all built JS chunks, so offline navigation still works.
const HomePage = lazy(() => import('./features/home/HomePage').then((m) => ({ default: m.HomePage })));
const CommandPalette = lazy(() => import('./features/command/CommandPalette').then((m) => ({ default: m.CommandPalette })));
const WorkbenchPage = lazy(() => import('./features/workbench/WorkbenchPage').then((m) => ({ default: m.WorkbenchPage })));
const PlaybookPage = lazy(() => import('./features/playbook/PlaybookPage').then((m) => ({ default: m.PlaybookPage })));
const NumbersPage = lazy(() => import('./features/sim/NumbersPage').then((m) => ({ default: m.NumbersPage })));
const OptimizePage = lazy(() => import('./features/sim/OptimizePage').then((m) => ({ default: m.OptimizePage })));
const ComparePage = lazy(() => import('./features/sim/ComparePage').then((m) => ({ default: m.ComparePage })));
const CodexPage = lazy(() => import('./features/codex/CodexPage').then((m) => ({ default: m.CodexPage })));
const SubmitPage = lazy(() => import('./features/submit/SubmitPage').then((m) => ({ default: m.SubmitPage })));
const UpgradePage = lazy(() => import('./features/upgrade/UpgradePage').then((m) => ({ default: m.UpgradePage })));
const TutorialPage = lazy(() => import('./features/tutorial/TutorialPage').then((m) => ({ default: m.TutorialPage })));
const SettingsPage = lazy(() => import('./features/settings/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const AcquisitionPage = lazy(() => import('./features/acquisition/AcquisitionPage').then((m) => ({ default: m.AcquisitionPage })));
const SharedBuildPage = lazy(() => import('./features/home/SharedBuildPage').then((m) => ({ default: m.SharedBuildPage })));
const ReplayPage = lazy(() => import('./features/sim/replay').then((m) => ({ default: m.ReplayPage })));
const OwnerPage = lazy(() => import('./features/owner/OwnerPage').then((m) => ({ default: m.OwnerPage })));
const AccountPage = lazy(() => import('./features/account/AccountPage').then((m) => ({ default: m.AccountPage })));

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo({ top: 0, behavior: 'auto' }); }, [pathname]);
  return null;
}

function PlaybookRedirect() {
  const { id } = useParams<{ id: string }>();
  return <Navigate to={`/build/${id}/playbook`} replace />;
}

/** Legacy `/build/:id/fusion?slot=N` links land on the unified sheet with that slot selected. */
function FusionRedirect() {
  const { id } = useParams<{ id: string }>();
  const { search } = useLocation();
  const raw = new URLSearchParams(search).get('slot');
  const n = raw != null ? Number(raw) : NaN;
  const slot = Number.isFinite(n) && n >= 1 ? Math.trunc(n) : null;
  return <Navigate to={`/build/${id ?? ''}${slot != null ? `?slot=${slot}` : ''}`} replace />;
}

/** Keyed Compare wrapper so picks/state never bleed between /compare and /build/:id/compare (or between builds). */
function CompareRoute() {
  const { id } = useParams<{ id?: string }>();
  return <ComparePage key={id ? `build:${id}` : 'global'} />;
}

/**
 * Measures the active nav link inside a positioned nav container and returns CSS custom
 * properties for the sliding `.topnav-glider` / `.mobile-nav-glider` indicator.
 * Re-measures on route change, resize and container resize; hidden when links are display:none.
 */
type GliderVars = CSSProperties & {
  '--glider-x'?: string;
  '--glider-y'?: string;
  '--glider-w'?: string;
  '--glider-o'?: number;
};

function useSlidingGlider(
  selector: string,
  deps: React.DependencyList,
  yMode: 'top' | 'bottom',
  inset: number,
) {
  const ref = useRef<HTMLElement | null>(null);
  const [style, setStyle] = useState<GliderVars>(() => ({ '--glider-w': '0px', '--glider-o': 0 }));
  useEffect(() => {
    const host = ref.current;
    if (!host) return;
    let frame = 0;
    const apply = (next: GliderVars) => setStyle((prev) => (
      prev['--glider-x'] === next['--glider-x']
      && prev['--glider-y'] === next['--glider-y']
      && prev['--glider-w'] === next['--glider-w']
      && prev['--glider-o'] === next['--glider-o']
        ? prev
        : next
    ));
    const hide = () => apply({ '--glider-w': '0px', '--glider-o': 0 });
    const measure = () => {
      const active = host.querySelector<HTMLElement>(selector);
      if (!active) { hide(); return; }
      const hostRect = host.getBoundingClientRect();
      const activeRect = active.getBoundingClientRect();
      if (activeRect.width === 0 || hostRect.width === 0) { hide(); return; }
      const x = activeRect.left - hostRect.left + inset;
      const w = Math.max(0, activeRect.width - inset * 2);
      const y = yMode === 'bottom' ? activeRect.bottom - hostRect.top - 2 : 0;
      apply({
        '--glider-x': `${x}px`,
        '--glider-y': `${y}px`,
        '--glider-w': `${w}px`,
        '--glider-o': 1,
      });
    };
    const schedule = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(measure);
    };
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null;
    ro?.observe(host);
    const active = host.querySelector<HTMLElement>(selector);
    if (active) ro?.observe(active);
    window.addEventListener('resize', schedule);
    return () => {
      window.cancelAnimationFrame(frame);
      ro?.disconnect();
      window.removeEventListener('resize', schedule);
    };
    // deps are forwarded from the caller (pathname / section flags)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selector, yMode, inset, ...deps]);
  return { ref, style };
}

function BrandMark() {
  return (
    <span className="brand-mark" aria-hidden="true">
      <svg viewBox="0 0 64 64" width="24" height="24" focusable="false">
        <rect width="64" height="64" rx="6" fill="#101310" />
        <rect x="1.5" y="1.5" width="61" height="61" rx="4.5" fill="none" stroke="#3a3d2c" strokeWidth="2" />
        <path d="M32 6 54.5 19v26L32 58 9.5 45V19Z" fill="#1b211c" stroke="#e2c47a" strokeWidth="3.2" strokeLinejoin="miter" />
        <path d="M32 12.5 48.5 22v20L32 51.5 15.5 42V22Z" fill="none" stroke="#766a3d" strokeWidth="1.6" />
        <path d="M32 13.5 41 31H23Z" fill="#e2c47a" />
        <path d="M32 50.5 23 33H41Z" fill="#c0a25c" />
        <path d="M32 25.5 38.5 32 32 38.5 25.5 32Z" fill="#f0e0b8" />
        <path d="M32 29.5 34.5 32 32 34.5 29.5 32Z" fill="#101310" />
        <path d="M29.4 3.6h5.2v5.2h-5.2zM29.4 55.2h5.2v5.2h-5.2zM3.6 29.4h5.2v5.2H3.6zM55.2 29.4h5.2v5.2h-5.2z" fill="#f0e0b8" />
      </svg>
    </span>
  );
}

/**
 * Primary nav Compare target: inside a live build route (`/build/:id` and subroutes) it points
 * to that build's Compare page; outside builds (or when the build is missing) it points to
 * global `/compare`. `active` mirrors NavLink's prefix matching for the resolved target.
 */
function compareNavTarget(pathname: string, hasBuild: boolean): { to: string; active: boolean } {
  const buildMatch = matchPath('/build/:id/*', pathname);
  const buildId = buildMatch?.params.id;
  const to = buildId && hasBuild ? `/build/${buildId}/compare` : '/compare';
  const active = matchPath({ path: to, end: false }, pathname) != null;
  return { to, active };
}

/** Shell-safe compare target: subscribes only to build-id membership, not build content. */
function useCompareNavTarget(pathname: string): { to: string; active: boolean } {
  const buildMatch = matchPath('/build/:id/*', pathname);
  const hasBuild = useHasBuild(buildMatch?.params.id);
  return compareNavTarget(pathname, hasBuild);
}

const SCENARIO_SHARDS: readonly DeferredShard[] = ['scenarios'];
const CODEX_SHARDS: readonly DeferredShard[] = ['materials', 'scenarios'];

/** Waits for lazy data shards before mounting a route that reads them. */
function ShardGate({ shards, children }: { shards: readonly DeferredShard[]; children: ReactNode }) {
  const { ready, error, retry } = useEnsureAppDataShards(shards);
  if (error) {
    return (
      <div className="route-fallback" role="alert">
        <div className="boot-card">
          <div className="eyebrow">Data load failed</div>
          <h1>Some archive data could not be opened.</h1>
          <p>{error}</p>
          <button type="button" className="btn btn-sm btn-primary" onClick={retry}>Retry</button>
        </div>
      </div>
    );
  }
  if (!ready) return <RouteFallback />;
  return <>{children}</>;
}

function detectModKey(platform = '', userAgent = ''): '⌘' | 'Ctrl' {
  const haystack = `${platform} ${userAgent}`;
  return /Mac|iPhone|iPad|iPod/i.test(haystack) ? '⌘' : 'Ctrl';
}

function Topbar({
  inBuild, buildsSection, settingsRoute, modKey, onOpenPalette, onOpenSettings,
}: {
  inBuild: boolean;
  buildsSection: boolean;
  settingsRoute: boolean;
  modKey: '⌘' | 'Ctrl';
  onOpenPalette: () => void;
  onOpenSettings: () => void;
}) {
  const { data } = useAppData();
  const { pathname } = useLocation();
  const compare = useCompareNavTarget(pathname);
  const glider = useSlidingGlider('.topnav-link.is-active', [pathname, buildsSection, compare.to, compare.active], 'bottom', 10);
  const paletteShortcutLabel = modKey === '⌘' ? '⌘K' : 'Ctrl+K';
  const settingsShortcutLabel = modKey === '⌘' ? '⌘,' : 'Ctrl+,';
  return (
    <header className={`topbar${inBuild ? ' is-build' : ''}`}>
      <div className="topbar-inner">
        <NavLink to="/" className="brand" aria-label="Siralim Atlas home">
          <BrandMark />
          <span className="brand-text">
            <span className="brand-name">Siralim Atlas</span>
          </span>
        </NavLink>
        <nav ref={glider.ref} className="topnav" aria-label="Primary">
          <NavLink to="/" end className={({ isActive }) => `topnav-link${isActive || (buildsSection && !compare.active) ? ' is-active' : ''}`}>
            <Hammer size={15} aria-hidden="true" /> <span>Builds</span>
          </NavLink>
          <NavLink to={compare.to} className={({ isActive }) => `topnav-link${isActive || compare.active ? ' is-active' : ''}`}>
            <Scale size={15} aria-hidden="true" /> <span>Compare</span>
          </NavLink>
          <NavLink to="/codex" className={({ isActive }) => `topnav-link${isActive ? ' is-active' : ''}`}>
            <Library size={15} aria-hidden="true" /> <span>Codex</span>
          </NavLink>
          <span className="topnav-glider" aria-hidden="true" style={glider.style} />
        </nav>
        <div className="topbar-meta">
          <InfoTip
            content={`Data snapshot ${data.meta.snapshot} · Steam build ${data.meta.steamBuildId || 'unknown'}`}
            label={`Data snapshot ${data.meta.snapshot}, Steam build ${data.meta.steamBuildId || 'unknown'}`}
            placement="bottom"
          >
            <span className="snapshot-pill">
              <span className="live-dot" aria-hidden="true" /> 2.0 · build <strong>{data.meta.steamBuildId || '20548371'}</strong>
            </span>
          </InfoTip>
        </div>
        <div className="topbar-tools">
          {inBuild && (
            <NavLink
              to={compare.to}
              className={({ isActive }) => `topbar-tool topbar-compare${isActive || compare.active ? ' is-active' : ''}`}
              aria-label="Compare"
            >
              <Scale size={17} aria-hidden="true" />
            </NavLink>
          )}
          <TopbarJobs />
          <button
            type="button"
            className="topbar-tool cmdk-trigger"
            aria-label={`Search and jump (${paletteShortcutLabel})`}
            aria-haspopup="dialog"
            onClick={onOpenPalette}
          >
            <Search size={15} aria-hidden="true" />
            <span className="cmdk-trigger-label">Search</span>
            <span className="cmdk-trigger-hint" aria-hidden="true"><Kbd>{modKey}</Kbd><Kbd>K</Kbd></span>
          </button>
          <AccountMenu />
          <button
            type="button"
            className={`topbar-tool topbar-settings${settingsRoute ? ' is-active' : ''}`}
            aria-label="Settings"
            aria-current={settingsRoute ? 'page' : undefined}
            aria-keyshortcuts={settingsShortcutLabel === '⌘,' ? 'Meta+,' : 'Control+,'}
            onClick={onOpenSettings}
          >
            <Settings size={15} aria-hidden="true" />
          </button>
        </div>
      </div>
    </header>
  );
}

function MobileNav() {
  const { pathname } = useLocation();
  const compare = useCompareNavTarget(pathname);
  const buildsSection = pathname === '/' || pathname.startsWith('/build/') || pathname.startsWith('/import/') || pathname.startsWith('/shared/');
  const glider = useSlidingGlider('.mobile-nav-link.is-active', [pathname, buildsSection, compare.to, compare.active], 'top', 12);
  return (
    <nav ref={glider.ref} className="mobile-nav" aria-label="Primary mobile">
      <NavLink to="/" end className={({ isActive }) => `mobile-nav-link${isActive || (buildsSection && !compare.active) ? ' is-active' : ''}`}>
        <Hammer size={18} aria-hidden="true" /><span>Builds</span>
      </NavLink>
      <NavLink to={compare.to} className={({ isActive }) => `mobile-nav-link${isActive || compare.active ? ' is-active' : ''}`}>
        <Scale size={18} aria-hidden="true" /><span>Compare</span>
      </NavLink>
      <NavLink to="/codex" className={({ isActive }) => `mobile-nav-link${isActive ? ' is-active' : ''}`}>
        <Library size={18} aria-hidden="true" /><span>Codex</span>
      </NavLink>
      <span className="mobile-nav-glider" aria-hidden="true" style={glider.style} />
    </nav>
  );
}

function ShellFooter() {
  const { data } = useAppData();
  return (
    <footer className="site-footer">
      <div className="site-footer-inner">
        <div className="footer-top">
          <div className="footer-brand">
            <BrandMark />
            <span className="footer-title">Siralim Atlas</span>
            <span className="footer-tag">Siralim Ultimate Build Planner</span>
          </div>
          <nav className="footer-links" aria-label="Project and app links">
            <a className="footer-link" href={EXTERNAL_LINKS.github.href} target="_blank" rel="noreferrer noopener">GitHub</a>
            <a className="footer-link" href={EXTERNAL_LINKS.changelog.href} target="_blank" rel="noreferrer noopener">Changelog</a>
            <Link className="footer-link" to="/owner">Owner</Link>
            <a className="footer-link" href={EXTERNAL_LINKS.wiki.href} target="_blank" rel="noreferrer noopener">Siralim Wiki</a>
          </nav>
        </div>
        <p className="footer-note">An unofficial fan-made planner. Not affiliated with or endorsed by Thylacine Studios. Siralim Ultimate and its content belong to Thylacine Studios.</p>
        <div className="footer-meta">
          <span>Snapshot <strong>{data.meta.snapshot}</strong> · build <strong>{data.meta.steamBuildId || 'unknown'}</strong></span>
        </div>
      </div>
    </footer>
  );
}

function RoutedApp() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const inBuild = pathname.startsWith('/build/');
  const buildsSection = pathname === '/' || pathname.startsWith('/build/') || pathname.startsWith('/import/') || pathname.startsWith('/shared/');
  const settingsRoute = pathname === '/settings' || pathname.startsWith('/settings/');
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteMounted, setPaletteMounted] = useState(false);
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;
  useEffect(() => {
    if (paletteOpen) setPaletteMounted(true);
  }, [paletteOpen]);

  const modKey = useMemo(() => {
    if (typeof navigator === 'undefined') return 'Ctrl' as const;
    const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
    const platform = [nav.platform, nav.userAgentData?.platform].filter(Boolean).join(' ');
    return detectModKey(platform, nav.userAgent || '');
  }, []);

  // Global shortcuts: Ctrl/Cmd+K toggles the palette; Ctrl/Cmd+, closes the palette and goes to
  // /settings (deduped when already there). Ignored while a foundation Modal owns the keyboard.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.repeat) return;
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key !== 'k' && key !== ',') return;
      if (document.querySelector('.modal-layer')) return;
      e.preventDefault();
      if (key === 'k') {
        setPaletteOpen((open) => !open);
        return;
      }
      setPaletteOpen(false);
      if (pathnameRef.current !== '/settings') navigate('/settings');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [navigate]);

  const openPalette = useCallback(() => { setPaletteOpen(true); }, []);
  const closePalette = useCallback(() => { setPaletteOpen(false); }, []);
  const openSettings = useCallback(() => {
    setPaletteOpen(false);
    if (pathnameRef.current !== '/settings') navigate('/settings');
  }, [navigate]);

  return (
    <div className={`app-shell${inBuild ? ' is-build' : ''}`}>
      <ScrollToTop />
      <Topbar
        inBuild={inBuild}
        buildsSection={buildsSection}
        settingsRoute={settingsRoute}
        modKey={modKey}
        onOpenPalette={openPalette}
        onOpenSettings={openSettings}
      />
      <div className={`app-main${inBuild ? ' is-build' : ''}`}>
        <Suspense fallback={<RouteFallback />}>
          <div key={pathname} className="route-stage page-enter">
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/guides" element={<Navigate to="/" replace />} />
              <Route path="/guides/:slug" element={<Navigate to="/" replace />} />
              <Route path="/guides/:slug/:stageId" element={<Navigate to="/" replace />} />
              <Route path="/build/:id" element={<WorkbenchPage />} />
              <Route path="/build/:id/submit" element={<ShardGate shards={SCENARIO_SHARDS}><SubmitPage /></ShardGate>} />
              <Route path="/build/:id/fusion" element={<FusionRedirect />} />
              <Route path="/build/:id/numbers" element={<ShardGate shards={SCENARIO_SHARDS}><NumbersPage /></ShardGate>} />
              <Route path="/build/:id/optimize" element={<ShardGate shards={SCENARIO_SHARDS}><OptimizePage /></ShardGate>} />
              <Route path="/build/:id/upgrade" element={<UpgradePage />} />
              <Route path="/build/:id/playbook" element={<ShardGate shards={SCENARIO_SHARDS}><PlaybookPage /></ShardGate>} />
              <Route path="/build/:id/acquisition" element={<AcquisitionPage />} />
              <Route path="/build/:id/compare" element={<ShardGate shards={SCENARIO_SHARDS}><CompareRoute /></ShardGate>} />
              <Route path="/build/:id/replay" element={<ShardGate shards={SCENARIO_SHARDS}><ReplayPage /></ShardGate>} />
              <Route path="/build/:id/plan" element={<PlaybookRedirect />} />
              <Route path="/build/:id/guide" element={<PlaybookRedirect />} />
              <Route path="/compare" element={<ShardGate shards={SCENARIO_SHARDS}><CompareRoute /></ShardGate>} />
              <Route path="/codex" element={<ShardGate shards={CODEX_SHARDS}><CodexPage /></ShardGate>} />
              <Route path="/data" element={<Navigate to="/codex?tab=data" replace />} />
              <Route path="/submit" element={<Navigate to="/" replace />} />
              <Route path="/tutorial" element={<TutorialPage />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="/profile" element={<AccountPage />} />
              <Route path="/account" element={<Navigate to="/profile" replace />} />
              <Route path="/shared/:slug" element={<SharedBuildPage />} />
              <Route path="/owner" element={<OwnerPage />} />
              <Route path="/import/:code" element={<HomePage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </div>
        </Suspense>
      </div>
      {!inBuild && <ShellFooter />}
      {!inBuild && <MobileNav />}
      {paletteMounted && (
        <Suspense fallback={null}>
          <CommandPalette open={paletteOpen} onClose={closePalette} />
        </Suspense>
      )}
    </div>
  );
}

export default function App() {
  return (
    <DataProvider>
      <BuildsProvider>
        <HashRouter>
          <OptimizeJobsProvider>
            <CloudSyncProvider>
              <RoutedApp />
            </CloudSyncProvider>
          </OptimizeJobsProvider>
        </HashRouter>
      </BuildsProvider>
    </DataProvider>
  );
}
