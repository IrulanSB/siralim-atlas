import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { HashRouter, NavLink, Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { BookOpen, Database, GraduationCap, Hammer, Library, Scale, Search, Send, Settings } from 'lucide-react';
import { DataProvider, useAppData } from './lib/data';
import { BuildsProvider } from './lib/store';
import { RouteFallback } from './components/RouteFallback';
import { Kbd } from './components/obsidian';
import { HomePage } from './features/home/HomePage';
import { EXTERNAL_LINKS } from './features/tutorial/tutorialData';
import { CommandPalette } from './features/command/CommandPalette';
import { SettingsSheet } from './features/settings/SettingsSheet';

// Route-level code splitting: Home stays in the initial shell for first paint; every other
// page loads on demand. Workbox precaches all built JS chunks, so offline navigation still works.
const DataPage = lazy(() => import('./features/data/DataPage').then((m) => ({ default: m.DataPage })));
const WorkbenchPage = lazy(() => import('./features/workbench/WorkbenchPage').then((m) => ({ default: m.WorkbenchPage })));
const FusionPage = lazy(() => import('./features/workbench/FusionPage').then((m) => ({ default: m.FusionPage })));
const PlaybookPage = lazy(() => import('./features/playbook/PlaybookPage').then((m) => ({ default: m.PlaybookPage })));
const NumbersPage = lazy(() => import('./features/sim/NumbersPage').then((m) => ({ default: m.NumbersPage })));
const OptimizePage = lazy(() => import('./features/sim/OptimizePage').then((m) => ({ default: m.OptimizePage })));
const ComparePage = lazy(() => import('./features/sim/ComparePage').then((m) => ({ default: m.ComparePage })));
const CodexPage = lazy(() => import('./features/codex/CodexPage').then((m) => ({ default: m.CodexPage })));
const SubmitPage = lazy(() => import('./features/submit/SubmitPage').then((m) => ({ default: m.SubmitPage })));
const GuidePage = lazy(() => import('./features/guides/GuidePage').then((m) => ({ default: m.GuidePage })));
const UpgradePage = lazy(() => import('./features/upgrade/UpgradePage').then((m) => ({ default: m.UpgradePage })));
const TutorialPage = lazy(() => import('./features/tutorial/TutorialPage').then((m) => ({ default: m.TutorialPage })));

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo({ top: 0, behavior: 'auto' }); }, [pathname]);
  return null;
}

function PlaybookRedirect() {
  const { id } = useParams<{ id: string }>();
  return <Navigate to={`/build/${id}/playbook`} replace />;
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
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" focusable="false">
        <path d="M12 1.8 21 7v10l-9 5.2L3 17V7l9-5.2Z" fill="rgba(217,181,106,.12)" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
        <path d="M12 5.3 16.5 12 12 18.7 7.5 12 12 5.3Z" fill="currentColor" stroke="none" />
        <circle cx="20.4" cy="4.3" r="1" fill="currentColor" stroke="none" />
      </svg>
    </span>
  );
}

function Topbar({
  inBuild, buildsSection, onOpenPalette, onOpenSettings,
}: {
  inBuild: boolean;
  buildsSection: boolean;
  onOpenPalette: () => void;
  onOpenSettings: () => void;
}) {
  const { data } = useAppData();
  const { pathname } = useLocation();
  const glider = useSlidingGlider('.topnav-link.is-active', [pathname, buildsSection], 'bottom', 10);
  return (
    <header className={`topbar${inBuild ? ' is-build' : ''}`}>
      <div className="topbar-inner">
        <NavLink to="/" className="brand" aria-label="Siralim Atlas home">
          <BrandMark />
          <span className="brand-text">
            <span className="brand-name">Siralim Atlas</span>
            <span className="brand-sub">2.0 Build Planner &amp; Sourcebook</span>
          </span>
        </NavLink>
        <nav ref={glider.ref} className="topnav" aria-label="Primary">
          <NavLink to="/" end className={({ isActive }) => `topnav-link${isActive || buildsSection ? ' is-active' : ''}`}>
            <Hammer size={15} /> <span>Builds</span>
          </NavLink>
          <NavLink to="/compare" className={({ isActive }) => `topnav-link${isActive ? ' is-active' : ''}`}>
            <Scale size={15} /> <span>Compare</span>
          </NavLink>
          <NavLink to="/codex" className={({ isActive }) => `topnav-link${isActive ? ' is-active' : ''}`}>
            <Library size={15} /> <span>Codex</span>
          </NavLink>
          <NavLink to="/data" className={({ isActive }) => `topnav-link${isActive ? ' is-active' : ''}`}>
            <Database size={15} /> <span>Data</span>
          </NavLink>
          <NavLink to="/submit" className={({ isActive }) => `topnav-link${isActive ? ' is-active' : ''}`}>
            <Send size={15} /> <span>Submit</span>
          </NavLink>
          <NavLink to="/tutorial" className={({ isActive }) => `topnav-link topnav-link-tutorial${isActive ? ' is-active' : ''}`}>
            <GraduationCap size={15} /> <span>Tutorial</span>
          </NavLink>
          <span className="topnav-glider" aria-hidden="true" style={glider.style} />
        </nav>
        <div className="topbar-meta">
          <span className="snapshot-pill" title={`Data snapshot ${data.meta.snapshot} · Steam build ${data.meta.steamBuildId}`}>
            <span className="live-dot" /> 2.0 · build <strong>{data.meta.steamBuildId || '20548371'}</strong>
          </span>
        </div>
        <div className="topbar-tools">
          <button
            type="button"
            className="topbar-tool cmdk-trigger"
            aria-label="Search and jump (Ctrl+K)"
            title="Search and jump (Ctrl+K)"
            onClick={onOpenPalette}
          >
            <Search size={15} aria-hidden="true" />
            <span className="cmdk-trigger-hint" aria-hidden="true"><Kbd>Ctrl</Kbd><Kbd>K</Kbd></span>
          </button>
          <button
            type="button"
            className="topbar-tool topbar-settings"
            aria-label="Settings"
            title="Settings (Ctrl+,)"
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
  const buildsSection = pathname === '/' || pathname.startsWith('/guides') || pathname.startsWith('/build/') || pathname.startsWith('/import/');
  const glider = useSlidingGlider('.mobile-nav-link.is-active', [pathname, buildsSection], 'top', 12);
  return (
    <nav ref={glider.ref} className="mobile-nav" aria-label="Primary mobile">
      <NavLink to="/" end className={({ isActive }) => `mobile-nav-link${isActive || buildsSection ? ' is-active' : ''}`}>
        <Hammer size={18} /><span>Builds</span>
      </NavLink>
      <NavLink to="/compare" className={({ isActive }) => `mobile-nav-link${isActive ? ' is-active' : ''}`}>
        <Scale size={18} /><span>Compare</span>
      </NavLink>
      <NavLink to="/codex" className={({ isActive }) => `mobile-nav-link${isActive ? ' is-active' : ''}`}>
        <Library size={18} /><span>Codex</span>
      </NavLink>
      <NavLink to="/data" className={({ isActive }) => `mobile-nav-link${isActive ? ' is-active' : ''}`}>
        <Database size={18} /><span>Data</span>
      </NavLink>
      <NavLink to="/tutorial" className={({ isActive }) => `mobile-nav-link mobile-nav-link-tutorial${isActive ? ' is-active' : ''}`}>
        <GraduationCap size={18} /><span>Tutorial</span>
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
        <div className="footer-brand">
          <BrandMark />
          <span className="footer-title">Siralim Atlas</span>
        </div>
        <nav className="footer-links" aria-label="Project and community links">
          <NavLink to="/tutorial" className={({ isActive }) => `footer-link${isActive ? ' is-active' : ''}`}>Tutorial</NavLink>
          <a className="footer-link" href={EXTERNAL_LINKS.github.href} target="_blank" rel="noreferrer noopener">GitHub</a>
          <a className="footer-link" href={EXTERNAL_LINKS.releases.href} target="_blank" rel="noreferrer noopener">Releases</a>
          <a className="footer-link" href={EXTERNAL_LINKS.wiki.href} target="_blank" rel="noreferrer noopener">Siralim Wiki</a>
        </nav>
        <p className="footer-note">An unofficial fan-made planner. Not affiliated with or endorsed by Thylacine Studios. Siralim Ultimate and its content belong to Thylacine Studios.</p>
        <div className="footer-meta">
          <span>Snapshot <strong>{data.meta.snapshot}</strong> · build <strong>{data.meta.steamBuildId || 'unknown'}</strong></span>
          <span>No accounts. No tracking. Saved builds stay on this device.</span>
        </div>
      </div>
    </footer>
  );
}

function RoutedApp() {
  const { pathname } = useLocation();
  const inBuild = pathname.startsWith('/build/');
  const buildsSection = pathname === '/' || pathname.startsWith('/guides') || pathname.startsWith('/build/') || pathname.startsWith('/import/');
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const paletteOpenRef = useRef(false);
  const settingsOpenRef = useRef(false);
  paletteOpenRef.current = paletteOpen;
  settingsOpenRef.current = settingsOpen;

  // Global shortcuts: Ctrl/Cmd+K toggles the palette, Ctrl/Cmd+, toggles Settings.
  // Works while typing in inputs; ignored while a foundation Modal owns the keyboard.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.repeat) return;
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key !== 'k' && key !== ',') return;
      if (document.querySelector('.modal-layer')) return;
      e.preventDefault();
      if (key === 'k') {
        if (paletteOpenRef.current) { setPaletteOpen(false); return; }
        setSettingsOpen(false);
        setPaletteOpen(true);
      } else {
        if (settingsOpenRef.current) { setSettingsOpen(false); return; }
        setPaletteOpen(false);
        setSettingsOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const openPalette = () => { setSettingsOpen(false); setPaletteOpen(true); };
  const openSettings = () => { setPaletteOpen(false); setSettingsOpen(true); };

  return (
    <>
      <ScrollToTop />
      <Topbar
        inBuild={inBuild}
        buildsSection={buildsSection}
        onOpenPalette={openPalette}
        onOpenSettings={openSettings}
      />
      <div className={`app-main${inBuild ? ' is-build' : ''}`}>
        <Suspense fallback={<RouteFallback />}>
          <div key={pathname} className="route-stage page-enter">
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/guides" element={<Navigate to="/?tab=guides" replace />} />
              <Route path="/guides/:slug" element={<GuidePage />} />
              <Route path="/guides/:slug/:stageId" element={<GuidePage />} />
              <Route path="/build/:id" element={<WorkbenchPage />} />
              <Route path="/build/:id/fusion" element={<FusionPage />} />
              <Route path="/build/:id/numbers" element={<NumbersPage />} />
              <Route path="/build/:id/optimize" element={<OptimizePage />} />
              <Route path="/build/:id/upgrade" element={<UpgradePage />} />
              <Route path="/build/:id/playbook" element={<PlaybookPage />} />
              <Route path="/build/:id/compare" element={<CompareRoute />} />
              <Route path="/build/:id/plan" element={<PlaybookRedirect />} />
              <Route path="/build/:id/guide" element={<PlaybookRedirect />} />
              <Route path="/compare" element={<CompareRoute />} />
              <Route path="/codex" element={<CodexPage />} />
              <Route path="/data" element={<DataPage />} />
              <Route path="/submit" element={<SubmitPage />} />
              <Route path="/tutorial" element={<TutorialPage />} />
              <Route path="/import/:code" element={<HomePage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </div>
        </Suspense>
      </div>
      {!inBuild && <ShellFooter />}
      {!inBuild && <MobileNav />}
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onOpenSettings={openSettings}
      />
      <SettingsSheet open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </>
  );
}

export default function App() {
  return (
    <DataProvider>
      <BuildsProvider>
        <HashRouter>
          <RoutedApp />
        </HashRouter>
      </BuildsProvider>
    </DataProvider>
  );
}
