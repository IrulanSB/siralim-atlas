import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  ArrowUpRight, BarChart3, Combine, FileText, FlaskConical, PencilRuler, Scale,
} from 'lucide-react';
import type { Build } from '../../lib/types';
import './buildnav.css';

export interface BuildNavProps {
  build: Build;
  extra?: ReactNode;
  /**
   * Optional custom bar layout. Receives the workspace tab links so a page
   * (the Workbench) can merge its own controls into this single 36px bar
   * instead of stacking a second sticky header underneath.
   */
  renderBar?: (tabs: ReactNode) => ReactNode;
}

type GliderVars = CSSProperties & {
  '--glider-x'?: string;
  '--glider-w'?: string;
  '--glider-o'?: number;
};

const EMPTY_GLIDER: GliderVars = { '--glider-x': '0px', '--glider-w': '0px', '--glider-o': 0 };

/**
 * Shared build workspace bar: build name, Edit · Fusion · Numbers · Optimize · Upgrade · Playbook · Compare,
 * optional status. The active tab's gold underline is a measured sliding glider (reduced-motion safe).
 */
export function BuildWorkspaceNav({ build, extra, renderBar }: BuildNavProps) {
  const base = `/build/${build.id}`;
  const location = useLocation();
  const tabsRef = useRef<HTMLDivElement>(null);
  const [glider, setGlider] = useState<GliderVars>(EMPTY_GLIDER);

  const tabs: { to: string; label: string; icon: ReactNode; end?: boolean }[] = [
    { to: base, label: 'Edit', icon: <PencilRuler size={13} aria-hidden="true" />, end: true },
    { to: `${base}/fusion`, label: 'Fusion', icon: <Combine size={13} aria-hidden="true" /> },
    { to: `${base}/numbers`, label: 'Numbers', icon: <BarChart3 size={13} aria-hidden="true" /> },
    { to: `${base}/optimize`, label: 'Optimize', icon: <FlaskConical size={13} aria-hidden="true" /> },
    { to: `${base}/upgrade`, label: 'Upgrade', icon: <ArrowUpRight size={13} aria-hidden="true" /> },
    { to: `${base}/playbook`, label: 'Playbook', icon: <FileText size={13} aria-hidden="true" /> },
    { to: `${base}/compare`, label: 'Compare', icon: <Scale size={13} aria-hidden="true" /> },
  ];
  const tabKey = tabs.map((tab) => `${tab.to}|${tab.label}`).join('|');

  useEffect(() => {
    const wrap = tabsRef.current;
    if (!wrap) return;
    const apply = (next: GliderVars) => {
      setGlider((prev) => (
        prev['--glider-x'] === next['--glider-x']
        && prev['--glider-w'] === next['--glider-w']
        && prev['--glider-o'] === next['--glider-o']
          ? prev
          : next
      ));
    };
    const hide = () => apply({ '--glider-x': '0px', '--glider-w': '0px', '--glider-o': 0 });
    const measure = () => {
      const active = wrap.querySelector<HTMLElement>('.build-nav-tab.is-active');
      if (!active) { hide(); return; }
      const wrapRect = wrap.getBoundingClientRect();
      const activeRect = active.getBoundingClientRect();
      if (activeRect.width === 0 || wrapRect.width === 0) { hide(); return; }
      const x = activeRect.left - wrapRect.left + wrap.scrollLeft - wrap.clientLeft;
      apply({
        '--glider-x': `${Math.round(x * 100) / 100}px`,
        '--glider-w': `${Math.round(activeRect.width * 100) / 100}px`,
        '--glider-o': 1,
      });
    };
    let frame = 0;
    const schedule = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(measure);
    };
    schedule();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null;
    ro?.observe(wrap);
    const active = wrap.querySelector<HTMLElement>('.build-nav-tab.is-active');
    if (active) ro?.observe(active);
    wrap.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      window.cancelAnimationFrame(frame);
      ro?.disconnect();
      wrap.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, [location.pathname, build.id, tabKey]);

  const tabsNode = (
    <div className="build-nav-tabs" ref={tabsRef}>
      {tabs.map((t) => (
        <NavLink
          key={t.to}
          to={t.to}
          end={t.end}
          className={({ isActive }) => `build-nav-tab${isActive ? ' is-active' : ''}`}
        >
          {t.icon}
          <span>{t.label}</span>
        </NavLink>
      ))}
      <span className="build-nav-glider" aria-hidden="true" style={glider} />
    </div>
  );

  return (
    <nav className={`build-nav${renderBar ? ' build-nav-has-head' : ''}`} aria-label="Build workspace">
      <div className="build-nav-inner">
        {renderBar ? renderBar(tabsNode) : (
          <>
            <span className="build-nav-name" title={build.name || 'Untitled build'}>{build.name || 'Untitled build'}</span>
            {tabsNode}
            {extra && <div className="build-nav-extra">{extra}</div>}
          </>
        )}
      </div>
    </nav>
  );
}
