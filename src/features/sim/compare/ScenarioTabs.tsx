import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Flag, Shield, Swords, Target } from 'lucide-react';
import {
  menuItem, menuSeparator, useContextMenu, useContextMenuDelegation, type ContextMenuEntry,
} from '../../../components/ContextMenu';
import { copyTextToClipboard } from '../../../lib/submissions';
import type { CompareMetricProfile } from '../../../lib/sim/compareScenarios';
import { shortScenarioLabel, scenarioDepthTag } from '../replay/urlState';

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

type GliderVars = {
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
 * Compact arena scenario tabs: one line per scenario, measured glider,
 * ArrowLeft/Right/Home/End keyboard support, horizontal scroll on mobile.
 */
export function ScenarioTabs({
  tabs, activeKey, onChange, idPrefix = 'compare-scn', onRemove,
}: {
  tabs: ArenaScenarioTab[];
  activeKey: string;
  onChange: (key: string) => void;
  idPrefix?: string;
  onRemove?: (key: string) => void;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const btnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [glider, setGlider] = useState<GliderVars>(EMPTY_GLIDER);
  const tabKey = tabs.map((t) => t.key).join('|');
  const menu = useContextMenu();
  const ctx = useContextMenuDelegation(menu, (target) => {
    const el = target.closest<HTMLElement>('[data-scenario-key]');
    if (!el) return null;
    const tab = tabs.find((t) => t.key === el.dataset.scenarioKey);
    if (!tab) return null;
    const items: ContextMenuEntry[] = [
      menuItem('scenario-select', 'Select scenario', () => onChange(tab.key)),
      menuItem('scenario-copy', 'Copy scenario name', () => { void copyTextToClipboard(tab.label); }),
    ];
    if (onRemove) {
      items.push(menuSeparator('scenario-sep'));
      items.push(menuItem('scenario-remove', 'Remove scenario', () => onRemove(tab.key), { danger: true }));
    }
    return { label: `Scenario actions: ${tab.label}`, anchor: el, items };
  });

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
      if (!active) { apply(EMPTY_GLIDER); return; }
      const wrapRect = wrap.getBoundingClientRect();
      const activeRect = active.getBoundingClientRect();
      if (activeRect.width === 0 || wrapRect.width === 0) { apply(EMPTY_GLIDER); return; }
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
    if (e.defaultPrevented || e.nativeEvent.isComposing || e.altKey || e.ctrlKey || e.metaKey) return;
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

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    onKeyDown(e);
    if (!e.defaultPrevented) ctx.onKeyDown(e);
  };

  return (
    <div
      ref={wrapRef}
      className="compare-scenario-tabs"
      role="tablist"
      aria-label="Arena scenarios"
      {...ctx}
      onKeyDown={handleKeyDown}
    >
      {tabs.map((tab, i) => {
        const active = tab.key === activeKey;
        const short = shortScenarioLabel(tab.label, 28);
        const rd = scenarioDepthTag(tab.label);
        const tabAria = `${tab.label} · ${tab.typeLabel}${tab.leaderText ? ` · ${tab.leaderText}` : ''}${tab.isProxy ? ' · Proxy scenario' : ''}${tab.warningCount > 0 ? ` · ${tab.warningCount} warning${tab.warningCount === 1 ? '' : 's'}` : ''}`;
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
            aria-label={tabAria}
            className={`compare-scenario-tab${active ? ' is-active' : ''}`}
            data-scenario-key={tab.key}
            data-scenario-profile={tab.profile}
            onClick={() => onChange(tab.key)}
          >
            <span className="compare-scenario-tab-icon" aria-hidden="true">
              <ProfileIcon profile={tab.profile} />
            </span>
            <span className="compare-scenario-tab-body">
              <span className="compare-scenario-tab-name">
                {short}{rd && !short.includes(rd) ? ` · ${rd}` : ''}
              </span>
              <span className="compare-scenario-tab-sub">
                {tab.pending ? 'Evaluating…' : tab.leaderText || tab.typeLabel}
              </span>
            </span>
            {(tab.isProxy || tab.warningCount > 0) && (
              <span
                className={`compare-scenario-tab-flag${tab.warningCount > 0 ? ' is-warn' : ' is-proxy'}`}
                aria-hidden="true"
              >!</span>
            )}
          </button>
        );
      })}
      {tabs.length === 0 && (
        <span className="compare-scenario-tabs-empty"><Shield size={13} aria-hidden="true" /> No scenarios</span>
      )}
      <span className="compare-scenario-glider" aria-hidden="true" style={glider as CSSProperties} />
      {menu.menu}
    </div>
  );
}
