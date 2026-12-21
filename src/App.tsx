import { useEffect } from 'react';
import { HashRouter, NavLink, Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { BookOpen, Database, Hammer, Library, Scale, Send } from 'lucide-react';
import { DataProvider, useAppData } from './lib/data';
import { BuildsProvider } from './lib/store';
import { HomePage } from './features/home/HomePage';
import { DataPage } from './features/data/DataPage';
import { WorkbenchPage } from './features/workbench/WorkbenchPage';
import { PlaybookPage } from './features/playbook/PlaybookPage';
import { NumbersPage } from './features/sim/NumbersPage';
import { OptimizePage } from './features/sim/OptimizePage';
import { ComparePage } from './features/sim/ComparePage';
import { CodexPage } from './features/codex/CodexPage';
import { SubmitPage } from './features/submit/SubmitPage';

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

function Topbar() {
  const { data } = useAppData();
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <NavLink to="/" className="brand" aria-label="Siralim Atlas home">
          <BrandMark />
          <span className="brand-text">
            <span className="brand-name">Siralim Atlas</span>
            <span className="brand-sub">2.0 Build Planner &amp; Sourcebook</span>
          </span>
        </NavLink>
        <nav className="topnav" aria-label="Primary">
          <NavLink to="/" end className={({ isActive }) => `topnav-link${isActive ? ' is-active' : ''}`}>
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
        </nav>
        <div className="topbar-meta">
          <span className="snapshot-pill" title={`Data snapshot ${data.meta.snapshot} · Steam build ${data.meta.steamBuildId}`}>
            <span className="live-dot" /> 2.0 · build {data.meta.steamBuildId || '20548371'}
          </span>
        </div>
      </div>
    </header>
  );
}

function MobileNav() {
  return (
    <nav className="mobile-nav" aria-label="Primary mobile">
      <NavLink to="/" end className={({ isActive }) => `mobile-nav-link${isActive ? ' is-active' : ''}`}>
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
    </nav>
  );
}

function ShellFooter() {
  const { data } = useAppData();
  return (
    <footer className="site-footer">
      <div className="site-footer-inner">
        <div className="row" style={{ gap: 10 }}>
          <BrandMark />
          <div>
            <div className="footer-title">Siralim Atlas</div>
            <div className="footer-note">An unofficial fan-made planner. Not affiliated with or endorsed by Thylacine Studios. Siralim Ultimate and its content belong to Thylacine Studios.</div>
          </div>
        </div>
        <div className="footer-meta">
          <span>Data snapshot <strong>{data.meta.snapshot}</strong> · game build <strong>{data.meta.steamBuildId || 'unknown'}</strong></span>
          <span>No accounts. No tracking. Saved builds stay on this device.</span>
        </div>
      </div>
    </footer>
  );
}

function RoutedApp() {
  const { pathname } = useLocation();
  const inBuild = pathname.startsWith('/build/');
  return (
    <>
      <ScrollToTop />
      <Topbar />
      <div className={`app-main${inBuild ? ' is-build' : ''}`}>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/build/:id" element={<WorkbenchPage />} />
          <Route path="/build/:id/numbers" element={<NumbersPage />} />
          <Route path="/build/:id/optimize" element={<OptimizePage />} />
          <Route path="/build/:id/playbook" element={<PlaybookPage />} />
          <Route path="/build/:id/compare" element={<CompareRoute />} />
          <Route path="/build/:id/plan" element={<PlaybookRedirect />} />
          <Route path="/build/:id/guide" element={<PlaybookRedirect />} />
          <Route path="/compare" element={<CompareRoute />} />
          <Route path="/codex" element={<CodexPage />} />
          <Route path="/data" element={<DataPage />} />
          <Route path="/submit" element={<SubmitPage />} />
          <Route path="/import/:code" element={<HomePage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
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
