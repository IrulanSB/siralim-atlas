import { lazy, Suspense, useEffect } from 'react';
import { HashRouter, NavLink, Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { BookOpen, Database, GraduationCap, Hammer, Library, Scale, Send } from 'lucide-react';
import { DataProvider, useAppData } from './lib/data';
import { BuildsProvider } from './lib/store';
import { RouteFallback } from './components/RouteFallback';
import { HomePage } from './features/home/HomePage';
import { EXTERNAL_LINKS } from './features/tutorial/tutorialData';

// Route-level code splitting: Home stays in the initial shell for first paint; every other
// page loads on demand. Workbox precaches all built JS chunks, so offline navigation still works.
const DataPage = lazy(() => import('./features/data/DataPage').then((m) => ({ default: m.DataPage })));
const WorkbenchPage = lazy(() => import('./features/workbench/WorkbenchPage').then((m) => ({ default: m.WorkbenchPage })));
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

function BrandMark() {
  return (
    <span className="brand-mark" aria-hidden="true">
      <svg viewBox="0 0 40 40" width="26" height="26" fill="none">
        <path d="M20 2.5 35 11v18L20 37.5 5 29V11L20 2.5Z" stroke="currentColor" strokeWidth="1.4" />
        <path d="M20 8.5 29 14v12l-9 5.5L11 26V14l9-5.5Z" stroke="currentColor" strokeWidth="1" opacity=".55" />
        <path d="M15.2 26.5c5.4 1.4 9.4-.9 9.4-5.2 0-4.6-6.4-3.5-7.3-6.5-.5-1.8.8-3.1 3-3.1 1.8 0 3.3.6 4.8 1.8M13.8 29h12" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    </span>
  );
}

function Topbar({ inBuild, buildsSection }: { inBuild: boolean; buildsSection: boolean }) {
  const { data } = useAppData();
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
        <nav className="topnav" aria-label="Primary">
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
        </nav>
        <div className="topbar-meta">
          <span className="snapshot-pill" title={`Data snapshot ${data.meta.snapshot} · Steam build ${data.meta.steamBuildId}`}>
            <span className="live-dot" /> 2.0 · build <strong>{data.meta.steamBuildId || '20548371'}</strong>
          </span>
        </div>
      </div>
    </header>
  );
}

function MobileNav() {
  const { pathname } = useLocation();
  const buildsSection = pathname === '/' || pathname.startsWith('/guides') || pathname.startsWith('/build/');
  return (
    <nav className="mobile-nav" aria-label="Primary mobile">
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
  return (
    <>
      <ScrollToTop />
      <Topbar inBuild={inBuild} buildsSection={buildsSection} />
      <div className={`app-main${inBuild ? ' is-build' : ''}`}>
        <Suspense fallback={<RouteFallback />}>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/guides" element={<Navigate to="/?tab=guides" replace />} />
            <Route path="/guides/:slug" element={<GuidePage />} />
            <Route path="/guides/:slug/:stageId" element={<GuidePage />} />
            <Route path="/build/:id" element={<WorkbenchPage />} />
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
        </Suspense>
      </div>
      {!inBuild && <ShellFooter />}
      {!inBuild && <MobileNav />}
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
