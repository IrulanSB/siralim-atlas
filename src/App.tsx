import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { HashRouter, Link, Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { Hammer, Keyboard, Library, Puzzle, Search, Settings } from 'lucide-react';
import { DataProvider, useEnsureAppDataShards, type DeferredShard } from './lib/data';
import { GlobalToast } from './components/GlobalToast';
import {
  detectModKey, getTopmostModalDialog, hasOpenMenu, hasOpenPicker, isPaletteDialog, isTypingTarget, matchGlobalHotkey,
} from './lib/hotkeys';
import { ShortcutsOverlay } from './components/ShortcutsOverlay';
import { BuildsProvider } from './lib/store';
import { OptimizeJobsProvider } from './lib/optimizeJobs';
import { RouteFallback } from './components/RouteFallback';
import { InfoTip } from './components/InfoTip';
import { EXTERNAL_LINKS } from './lib/externalLinks';
import { OptimizeJobToastHost } from './features/sim/optimize/OptimizeJobsStrip';
import { TopbarIcon } from './components/TopbarIcon';
import { CloudSyncProvider } from './features/account/CloudSyncProvider';
import { AccountMenu } from './features/account/AccountMenu';
import { SaveChip } from './features/settings/SaveChip';
import { StorageHintsEffects } from './components/StorageHints';
import { RiddleSolverModal } from './features/riddles/RiddleSolverModal';
import { KeywordSearchProvider } from './features/search/KeywordSearchContext';
import { compareRedirectSearch } from './features/home/homeTabs';
import { dataRedirectTarget } from './features/data/dataSections';
import { setSearchParam } from './features/sim/replay/urlState';

// Route-level code splitting: the shell, Workbench route helpers, welcome home and Builds load
// on demand. Workbox precaches all built JS chunks, so offline navigation still works.
const WelcomeHomePage = lazy(() => import('./features/home/WelcomeHomePage').then((m) => ({ default: m.WelcomeHomePage })));
const ShowcaseBuildPage = lazy(() => import('./features/home/ShowcaseBuildPage').then((m) => ({ default: m.ShowcaseBuildPage })));
const HomePage = lazy(() => import('./features/home/HomePage').then((m) => ({ default: m.HomePage })));
const CommandPalette = lazy(() => import('./features/command/CommandPalette').then((m) => ({ default: m.CommandPalette })));
const WorkbenchPage = lazy(() => import('./features/workbench/WorkbenchPage').then((m) => ({ default: m.WorkbenchPage })));
const PlaybookPage = lazy(() => import('./features/playbook/PlaybookPage').then((m) => ({ default: m.PlaybookPage })));
const NumbersPage = lazy(() => import('./features/sim/NumbersPage').then((m) => ({ default: m.NumbersPage })));
const ComparePage = lazy(() => import('./features/sim/ComparePage').then((m) => ({ default: m.ComparePage })));
const CodexPage = lazy(() => import('./features/codex/CodexPage').then((m) => ({ default: m.CodexPage })));
const SubmitPage = lazy(() => import('./features/submit/SubmitPage').then((m) => ({ default: m.SubmitPage })));
const SettingsPage = lazy(() => import('./features/settings/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const AcquisitionPage = lazy(() => import('./features/acquisition/AcquisitionPage').then((m) => ({ default: m.AcquisitionPage })));
const SharedBuildPage = lazy(() => import('./features/home/SharedBuildPage').then((m) => ({ default: m.SharedBuildPage })));
const ReplayPage = lazy(() => import('./features/sim/replay').then((m) => ({ default: m.ReplayPage })));
const OwnerPage = lazy(() => import('./features/owner/OwnerPage').then((m) => ({ default: m.OwnerPage })));
const AccountPage = lazy(() => import('./features/account/AccountPage').then((m) => ({ default: m.AccountPage })));
const MacroImportPage = lazy(() => import('./features/workbench/MacroImportPage').then((m) => ({ default: m.MacroImportPage })));
const VideosHubPage = lazy(() => import('./features/videos/VideosHubPage').then((m) => ({ default: m.VideosHubPage })));
const VideoWatchPage = lazy(() => import('./features/videos/VideoWatchPage').then((m) => ({ default: m.VideoWatchPage })));
const VideoSeriesPage = lazy(() => import('./features/videos/VideoSeriesPage').then((m) => ({ default: m.VideoSeriesPage })));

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

/** Legacy `/build/:id/optimize` links open the Numbers Optimize sub-tab, keeping search/hash/state. */
function OptimizeRedirect() {
  const { id } = useParams<{ id: string }>();
  const { search, hash, state } = useLocation();
  return (
    <Navigate
      to={{ pathname: `/build/${id ?? ''}/numbers`, search: setSearchParam(search, 'tab', 'optimize'), hash }}
      replace
      state={state}
    />
  );
}

/** Legacy `/build/:id/upgrade` links open the Numbers Upgrade sub-tab, keeping search/hash/state. */
function UpgradeRedirect() {
  const { id } = useParams<{ id: string }>();
  const { search, hash, state } = useLocation();
  return (
    <Navigate
      to={{ pathname: `/build/${id ?? ''}/numbers`, search: setSearchParam(search, 'tab', 'upgrade'), hash }}
      replace
      state={state}
    />
  );
}

/** Keyed Compare wrapper so picks/state never bleed between /build/:id/compare and builds. */
function CompareRoute() {
  const { id } = useParams<{ id?: string }>();
  return <ComparePage key={id ? `build:${id}` : 'global'} />;
}

/** Legacy `/compare?b=…` links canonicalize onto the Builds page Compare tab. */
function CompareRedirect() {
  const { search, hash, state } = useLocation();
  return <Navigate to={{ pathname: '/builds', search: compareRedirectSearch(search), hash }} replace state={state} />;
}

/** Legacy `/data` (bookmarks/links) redirects into the Codex Data section, keeping its query state. */
function DataRedirect() {
  const { search, hash, state } = useLocation();
  const target = dataRedirectTarget(search);
  const queryIndex = target.indexOf('?');
  return (
    <Navigate
      to={{ pathname: target.slice(0, queryIndex), search: target.slice(queryIndex), hash }}
      replace
      state={state}
    />
  );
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
      const y = yMode === 'bottom' ? hostRect.height - 2 : 0;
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

function isBuildsSectionPath(pathname: string): boolean {
  return pathname === '/builds' || pathname.startsWith('/builds/') || pathname.startsWith('/build/')
    || pathname.startsWith('/import/') || pathname.startsWith('/shared/') || pathname.startsWith('/showcase/');
}

function Topbar({
  inBuild, settingsRoute, modKey, onOpenPalette, onOpenSettings, onOpenRiddle, onOpenShortcuts,
}: {
  inBuild: boolean;
  settingsRoute: boolean;
  modKey: '⌘' | 'Ctrl';
  onOpenPalette: () => void;
  onOpenSettings: () => void;
  onOpenRiddle: () => void;
  onOpenShortcuts: () => void;
}) {
  const { pathname } = useLocation();
  const buildsActive = isBuildsSectionPath(pathname);
  const codexActive = pathname.startsWith('/codex');
  const glider = useSlidingGlider('.topnav-link.is-active', [pathname], 'bottom', 6);
  const paletteShortcutLabel = modKey === '⌘' ? '⌘K' : 'Ctrl+K';
  const settingsShortcutLabel = modKey === '⌘' ? '⌘,' : 'Ctrl+,';
  return (
    <header className={`topbar${inBuild ? ' is-build' : ''}`}>
      <div className="topbar-inner">
        <InfoTip asChild content="Siralim Atlas — Home" placement="bottom">
          <Link to="/" className="brand" aria-label="Siralim Atlas — Home">
            <BrandMark />
          </Link>
        </InfoTip>
        <nav ref={glider.ref} className="topnav" aria-label="Primary">
          <InfoTip asChild content="Builds" placement="bottom">
            <Link
              to="/builds"
              className={`topnav-link${buildsActive ? ' is-active' : ''}`}
              aria-label="Builds"
              aria-current={buildsActive ? 'page' : undefined}
            >
              <TopbarIcon icon={Hammer} />
            </Link>
          </InfoTip>
          <InfoTip asChild content="Codex" placement="bottom">
            <Link
              to="/codex"
              className={`topnav-link${codexActive ? ' is-active' : ''}`}
              aria-label="Codex"
              aria-current={codexActive ? 'page' : undefined}
            >
              <TopbarIcon icon={Library} />
            </Link>
          </InfoTip>
          <span className="topnav-glider" aria-hidden="true" style={glider.style} />
        </nav>
        <div className="topbar-tools topbar-tools-left">
          <InfoTip asChild content={`Search and jump (${paletteShortcutLabel})`} placement="bottom">
            <button
              type="button"
              className="topbar-tool cmdk-trigger"
              aria-label={`Search and jump (${paletteShortcutLabel})`}
              aria-haspopup="dialog"
              onClick={onOpenPalette}
            >
              <TopbarIcon icon={Search} />
            </button>
          </InfoTip>
          <InfoTip asChild content="Riddle solver (Alt+R)" placement="bottom">
            <button
              type="button"
              className="topbar-tool riddle-trigger"
              aria-label="Riddle solver (Alt+R)"
              aria-keyshortcuts="Alt+R"
              aria-haspopup="dialog"
              onClick={onOpenRiddle}
            >
              <TopbarIcon icon={Puzzle} />
            </button>
          </InfoTip>
        </div>
        <div className="topbar-tools topbar-tools-right">
          <SaveChip />
          <InfoTip asChild content="Keyboard shortcuts (?)" placement="bottom">
            <button
              type="button"
              className="topbar-tool topbar-shortcuts"
              aria-label="Keyboard shortcuts (?)"
              aria-keyshortcuts="?"
              aria-haspopup="dialog"
              onClick={onOpenShortcuts}
            >
              <TopbarIcon icon={Keyboard} />
            </button>
          </InfoTip>
          <AccountMenu />
          <InfoTip asChild content={settingsShortcutLabel === '⌘,' ? 'Settings (⌘,)' : 'Settings (Ctrl+,)'} placement="bottom">
            <button
              type="button"
              className={`topbar-tool topbar-settings${settingsRoute ? ' is-active' : ''}`}
              aria-label="Settings"
              aria-current={settingsRoute ? 'page' : undefined}
              aria-keyshortcuts={settingsShortcutLabel === '⌘,' ? 'Meta+,' : 'Control+,'}
              onClick={onOpenSettings}
            >
              <TopbarIcon icon={Settings} />
            </button>
          </InfoTip>
        </div>
      </div>
    </header>
  );
}

function MobileNav() {
  const { pathname } = useLocation();
  const buildsActive = isBuildsSectionPath(pathname);
  const codexActive = pathname.startsWith('/codex');
  const glider = useSlidingGlider('.mobile-nav-link.is-active', [pathname], 'top', 12);
  return (
    <nav ref={glider.ref} className="mobile-nav" aria-label="Primary mobile">
      <InfoTip asChild content="Builds" placement="top">
        <Link
          to="/builds"
          className={`mobile-nav-link${buildsActive ? ' is-active' : ''}`}
          aria-label="Builds"
          aria-current={buildsActive ? 'page' : undefined}
        >
          <TopbarIcon icon={Hammer} size={18} />
        </Link>
      </InfoTip>
      <InfoTip asChild content="Codex" placement="top">
        <Link
          to="/codex"
          className={`mobile-nav-link${codexActive ? ' is-active' : ''}`}
          aria-label="Codex"
          aria-current={codexActive ? 'page' : undefined}
        >
          <TopbarIcon icon={Library} size={18} />
        </Link>
      </InfoTip>
      <span className="mobile-nav-glider" aria-hidden="true" style={glider.style} />
    </nav>
  );
}

function ShellFooter() {
  return (
    <footer className="site-footer">
      <div className="site-footer-inner">
        <div className="footer-top">
          <div className="footer-brand">
            <BrandMark />
            <span className="footer-title">Siralim Atlas</span>
          </div>
          <nav className="footer-links" aria-label="Project and app links">
            <a className="footer-link" href={EXTERNAL_LINKS.github.href} target="_blank" rel="noreferrer noopener">GitHub</a>
            <Link className="footer-link" to="/owner">Owner</Link>
          </nav>
        </div>
      </div>
    </footer>
  );
}

function RoutedApp() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const inBuild = pathname.startsWith('/build/');
  const settingsRoute = pathname === '/settings' || pathname.startsWith('/settings/');
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteMounted, setPaletteMounted] = useState(false);
  const [riddleOpen, setRiddleOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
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

  // Global shortcuts: Ctrl/Cmd+K toggles the palette; Ctrl/Cmd+, closes the palette and
  // goes to /settings; Alt+R opens the Riddle solver; ? opens the shortcuts overlay.
  // Alt+R / ? are ignored while typing, in a dialog/menu or with a picker open; Ctrl/⌘
  // combos stay global across typing, menus and open pickers, but not over other modals.
  // Workbench undo/redo live with the Workbench handler (ignored while typing so native
  // text undo keeps working, and inside pickers/dialogs).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const topDialog = getTopmostModalDialog();
      const paletteOnly = isPaletteDialog(topDialog);
      const menuOpen = hasOpenMenu();
      const action = matchGlobalHotkey(e, {
        typing: isTypingTarget(e.target),
        modalOpen: !!topDialog && !paletteOnly,
        pickerOpen: hasOpenPicker(),
        menuOpen,
        paletteOpen: paletteOnly && !menuOpen,
      });
      if (!action) return;
      e.preventDefault();
      if (action === 'riddle') {
        setPaletteOpen(false);
        setShortcutsOpen(false);
        setRiddleOpen(true);
        return;
      }
      if (action === 'shortcuts') {
        setPaletteOpen(false);
        setShortcutsOpen(true);
        return;
      }
      if (action === 'palette') {
        setShortcutsOpen(false);
        setPaletteOpen((open) => !open);
        return;
      }
      setShortcutsOpen(false);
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
  const openRiddle = useCallback(() => {
    setPaletteOpen(false);
    setRiddleOpen(true);
  }, []);
  const closeRiddle = useCallback(() => { setRiddleOpen(false); }, []);
  const openShortcuts = useCallback(() => {
    setPaletteOpen(false);
    setShortcutsOpen(true);
  }, []);
  const closeShortcuts = useCallback(() => { setShortcutsOpen(false); }, []);

  return (
    <div className={`app-shell${inBuild ? ' is-build' : ''}`}>
      <ScrollToTop />
      <Topbar
        inBuild={inBuild}
        settingsRoute={settingsRoute}
        modKey={modKey}
        onOpenPalette={openPalette}
        onOpenSettings={openSettings}
        onOpenRiddle={openRiddle}
        onOpenShortcuts={openShortcuts}
      />
      <OptimizeJobToastHost />
      <StorageHintsEffects />
      <div className={`app-main${inBuild ? ' is-build' : ''}`}>
        <Suspense fallback={<RouteFallback />}>
          <div key={pathname} className="route-stage page-enter">
            <Routes>
              <Route path="/" element={<WelcomeHomePage />} />
              <Route path="/builds" element={<HomePage />} />
              <Route path="/guides" element={<Navigate to="/builds" replace />} />
              <Route path="/guides/:slug" element={<Navigate to="/builds" replace />} />
              <Route path="/guides/:slug/:stageId" element={<Navigate to="/builds" replace />} />
              <Route path="/tutorial" element={<Navigate to="/builds" replace />} />
              <Route path="/build/:id" element={<WorkbenchPage />} />
              <Route path="/build/:id/submit" element={<ShardGate shards={SCENARIO_SHARDS}><SubmitPage /></ShardGate>} />
              <Route path="/build/:id/fusion" element={<FusionRedirect />} />
              <Route path="/build/:id/numbers" element={<ShardGate shards={SCENARIO_SHARDS}><NumbersPage /></ShardGate>} />
              <Route path="/build/:id/optimize" element={<OptimizeRedirect />} />
              <Route path="/build/:id/upgrade" element={<UpgradeRedirect />} />
              <Route path="/build/:id/playbook" element={<ShardGate shards={SCENARIO_SHARDS}><PlaybookPage /></ShardGate>} />
              <Route path="/build/:id/acquisition" element={<AcquisitionPage />} />
              <Route path="/build/:id/compare" element={<ShardGate shards={SCENARIO_SHARDS}><CompareRoute /></ShardGate>} />
              <Route path="/builds/compare" element={<Navigate to={{ pathname: '/builds', search: '?tab=compare' }} replace />} />
              <Route path="/build/:id/replay" element={<ShardGate shards={SCENARIO_SHARDS}><ReplayPage /></ShardGate>} />
              <Route path="/build/:id/plan" element={<PlaybookRedirect />} />
              <Route path="/build/:id/guide" element={<PlaybookRedirect />} />
              <Route path="/compare" element={<CompareRedirect />} />
              <Route path="/codex" element={<ShardGate shards={CODEX_SHARDS}><CodexPage /></ShardGate>} />
              <Route path="/videos" element={<VideosHubPage />} />
              <Route path="/videos/watch/:videoId" element={<VideoWatchPage />} />
              <Route path="/videos/series/:playlistId" element={<VideoSeriesPage />} />
              <Route path="/data" element={<DataRedirect />} />
              <Route path="/submit" element={<Navigate to="/builds" replace />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="/profile" element={<AccountPage />} />
              <Route path="/account" element={<Navigate to="/profile" replace />} />
              <Route path="/shared" element={<Navigate to="/builds?tab=shared" replace />} />
              <Route path="/shared/:slug" element={<SharedBuildPage />} />
              <Route path="/showcase/:slug" element={<ShowcaseBuildPage />} />
              <Route path="/owner" element={<OwnerPage />} />
              <Route path="/macro/import/:code" element={<MacroImportPage />} />
              <Route path="/build/:id/macro/import/:code" element={<MacroImportPage />} />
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
          <CommandPalette open={paletteOpen} onClose={closePalette} onOpenRiddle={openRiddle} />
        </Suspense>
      )}
      <RiddleSolverModal open={riddleOpen} onClose={closeRiddle} />
      <ShortcutsOverlay open={shortcutsOpen} onClose={closeShortcuts} />
      <GlobalToast />
    </div>
  );
}

export default function App() {
  return (
    <DataProvider>
      <BuildsProvider>
        <HashRouter>
          <KeywordSearchProvider>
            <OptimizeJobsProvider>
              <CloudSyncProvider>
                <RoutedApp />
              </CloudSyncProvider>
            </OptimizeJobsProvider>
          </KeywordSearchProvider>
        </HashRouter>
      </BuildsProvider>
    </DataProvider>
  );
}
