import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Flag, Shield, Swords, Target } from 'lucide-react';
import type { CompareMetricProfile } from '../../../lib/sim/compareScenarios';

export interface ArenaScenarioTab {
  key: string;
  label: string;
  typeLabel: string;
  profile: CompareMetricProfile;
  isCurrent: boolean;
  isAuto: boolean;
  isProxy: boolean;
  pending: boolean;
  leaderText: string;
  warningCount: number;
}

type GliderVars = CSSProperties & {
  '--glider-x'?: string;
  '--glider-w'?: string;
  '--glider-o'?: number;
};

const EMPTY_GLIDER: GliderVars = { '--glider-x': '0px', '--glider-w': '0px', '--glider-o': 0 };

function ProfileIcon({ profile }: { profile: CompareMetricProfile }) {
  if (profile === 'dummy') return <Target size={12} aria-hidden="true" />;
  if (profile === 'enemy-attack') return <Swords size={12} aria-hidden="true" />;
  return <Flag size={12} aria-hidden="true" />;
}

/**
 * Arena scenario tab strip: slim horizontal tabs with a measured gold glider.
 * Keyboard: ArrowLeft / ArrowRight / Home / End. Scrolls horizontally on mobile.
 */
export function ScenarioTabs({
  tabs, activeKey, onChange, idPrefix = 'compare-scn',
}: {
  tabs: ArenaScenarioTab[];
  activeKey: string;
  onChange: (key: string) => void;
  idPrefix?: string;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const btnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [glider, setGlider] = useState<GliderVars>(EMPTY_GLIDER);
  const tabKey = tabs.map((t) => t.key).join('|');

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return undefined;
    const apply = (next: GliderVars) => {
      setGlider((prev) => (
        prev['--glider-x'] === next['--glider-x']
        && prev['--glider-w'] === next['--glider-w']
        && prev['--glider-o'] === next['--glider-o']
          ? prev
          : next
      ));
    };
    const measure = () => {
      const active = wrap.querySelector<HTMLElement>('.compare-scenario-tab.is-active');
      if (!active) {
        apply(EMPTY_GLIDER);
        return;
      }
      const wrapRect = wrap.getBoundingClientRect();
      const activeRect = active.getBoundingClientRect();
      if (activeRect.width === 0 || wrapRect.width === 0) {
        apply(EMPTY_GLIDER);
        return;
      }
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
    const active = wrap.querySelector<HTMLElement>('.compare-scenario-tab.is-active');
    if (active) ro?.observe(active);
    wrap.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      window.cancelAnimationFrame(frame);
      ro?.disconnect();
      wrap.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, [activeKey, tabKey]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    if (tabs.length === 0) return;
    e.preventDefault();
    const idx = Math.max(0, tabs.findIndex((t) => t.key === activeKey));
    let next = idx;
    if (e.key === 'ArrowRight') next = (idx + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') next = (idx - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') next = 0;
    else next = tabs.length - 1;
    const target = tabs[next];
    if (target) {
      onChange(target.key);
      btnRefs.current[target.key]?.focus();
    }
  };

  return (
    <div
      ref={wrapRef}
      className="compare-scenario-tabs"
      role="tablist"
      aria-label="Arena scenarios"
      onKeyDown={onKeyDown}
    >
      {tabs.map((tab, i) => {
        const active = tab.key === activeKey;
        return (
          <button
            key={tab.key}
            ref={(el) => { btnRefs.current[tab.key] = el; }}
            type="button"
            role="tab"
            id={`${idPrefix}-tab-${i}`}
            aria-selected={active}
            aria-controls={`${idPrefix}-panel-${i}`}
            tabIndex={active ? 0 : -1}
            className={`compare-scenario-tab${active ? ' is-active' : ''}`}
            data-scenario-key={tab.key}
            data-scenario-profile={tab.profile}
            title={`${tab.label} · ${tab.typeLabel}${tab.leaderText ? ` · ${tab.leaderText}` : ''}`}
            onClick={() => onChange(tab.key)}
          >
            <span className="compare-scenario-tab-icon" aria-hidden="true">
              <ProfileIcon profile={tab.profile} />
            </span>
            <span className="compare-scenario-tab-body">
              <span className="compare-scenario-tab-name">{tab.label}</span>
              <span className="compare-scenario-tab-sub">
                {tab.typeLabel}
                {tab.isCurrent ? ' · current' : ''}
                {tab.pending ? ' · evaluating…' : tab.leaderText ? ` · ${tab.leaderText}` : ''}
              </span>
            </span>
            <span className="compare-scenario-tab-flags">
              {tab.isAuto && <span className="compare-scenario-tab-auto" title="Auto-picked from build context">AUTO</span>}
              {tab.isProxy && <span className="compare-scenario-tab-proxy" title="Proxy / approximate enemy stats">PROXY</span>}
              {tab.warningCount > 0 && <span className="compare-scenario-tab-warn" title={`${tab.warningCount} warning${tab.warningCount === 1 ? '' : 's'}`}>!</span>}
            </span>
          </button>
        );
      })}
      {tabs.length === 0 && (
        <span className="compare-scenario-tabs-empty"><Shield size={13} aria-hidden="true" /> No scenarios yet</span>
      )}
      <span className="compare-scenario-glider" aria-hidden="true" style={glider} />
    </div>
  );
}
