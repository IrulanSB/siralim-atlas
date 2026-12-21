import type { ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import { BarChart3, FileText, FlaskConical, PencilRuler, Scale } from 'lucide-react';
import type { Build } from '../../lib/types';
import './buildnav.css';

export interface BuildNavProps {
  build: Build;
  extra?: ReactNode;
}

/** Shared build workspace tab bar: Edit, Numbers, Optimize, Playbook, Compare. */
export function BuildWorkspaceNav({ build, extra }: BuildNavProps) {
  const base = `/build/${build.id}`;
  const tabs: { to: string; label: string; icon: ReactNode; end?: boolean }[] = [
    { to: base, label: 'Edit', icon: <PencilRuler size={14} aria-hidden="true" />, end: true },
    { to: `${base}/numbers`, label: 'Numbers', icon: <BarChart3 size={14} aria-hidden="true" /> },
    { to: `${base}/optimize`, label: 'Optimize', icon: <FlaskConical size={14} aria-hidden="true" /> },
    { to: `${base}/playbook`, label: 'Playbook', icon: <FileText size={14} aria-hidden="true" /> },
    { to: `${base}/compare`, label: 'Compare', icon: <Scale size={14} aria-hidden="true" /> },
  ];
  return (
    <nav className="build-nav" aria-label="Build workspace">
      <div className="build-nav-inner">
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
        {extra && <div className="build-nav-extra">{extra}</div>}
      </div>
    </nav>
  );
}
