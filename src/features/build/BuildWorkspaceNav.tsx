import type { ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import { ArrowUpRight, BarChart3, FileText, FlaskConical, PencilRuler, Scale } from 'lucide-react';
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

/** Shared build workspace bar: build name, Edit, Numbers, Optimize, Upgrade, Playbook, Compare, optional status. */
export function BuildWorkspaceNav({ build, extra, renderBar }: BuildNavProps) {
  const base = `/build/${build.id}`;
  const tabs: { to: string; label: string; icon: ReactNode; end?: boolean }[] = [
    { to: base, label: 'Edit', icon: <PencilRuler size={13} aria-hidden="true" />, end: true },
    { to: `${base}/numbers`, label: 'Numbers', icon: <BarChart3 size={13} aria-hidden="true" /> },
    { to: `${base}/optimize`, label: 'Optimize', icon: <FlaskConical size={13} aria-hidden="true" /> },
    { to: `${base}/upgrade`, label: 'Upgrade', icon: <ArrowUpRight size={13} aria-hidden="true" /> },
    { to: `${base}/playbook`, label: 'Playbook', icon: <FileText size={13} aria-hidden="true" /> },
    { to: `${base}/compare`, label: 'Compare', icon: <Scale size={13} aria-hidden="true" /> },
  ];
  const tabsNode = (
    <div className="build-nav-tabs">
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
