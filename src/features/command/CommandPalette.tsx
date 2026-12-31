import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Activity, BarChart3, BookOpen, Clock, Command, Compass, Database, Download, FileText, FlaskConical,
  Gem, Hammer, HardDrive, History, Keyboard, Layers, Lightbulb, Library, PawPrint, Plus, Puzzle, RefreshCw,
  Scale, Search, Send, Settings, Share2, Shield, SlidersHorizontal, Sparkles, Star, Swords, Upload, Wand2, Wrench, X,
  type LucideIcon,
} from 'lucide-react';
import type { Build } from '../../lib/types';
import { useAppData, useEnsureAppDataShards } from '../../lib/data';
import { useBuildActions, useBuildsList } from '../../lib/store';
import { highlightText } from '../../lib/searchText';
import { hasOpenMenu, isEscapeKeyEvent, isTopmostModalDialog } from '../../lib/hotkeys';
import { GameIcon } from '../../components/GameIcon';
import { Kbd } from '../../components/obsidian';
import { CreatureSprite } from '../../components/ui';
import { ShareBuildModal } from '../../components/ShareBuildModal';
import { runCommandPaletteBackupExport } from './commandBackup';
import {
  PALETTE_SCOPES, buildCommandIndex, buildToolLabel, buildToolRoute, cycleScope,
  cycleTypeTab, detectModKey, formatShortcut, scopeLabel, searchCommandIndex,
  type BuildToolId, type CommandGroup, type CommandIndex, type LucideIconName, type PaletteIcon,
  type PaletteItem, type PaletteScope, type ResultTypeFilter,
} from './commandSearch';
import { loadRecentIds, rememberRecentId } from './paletteHistory';
import { checkForUpdates } from './updateCheck';
import './commandPalette.css';

const LUCIDE_ICONS: Record<LucideIconName, LucideIcon> = {
  compass: Compass,
  command: Command,
  hammer: Hammer,
  scale: Scale,
  library: Library,
  plus: Plus,
  upload: Upload,
  settings: Settings,
  download: Download,
  'file-text': FileText,
  paw: PawPrint,
  sparkles: Sparkles,
  wand: Wand2,
  gem: Gem,
  shield: Shield,
  activity: Activity,
  clock: Clock,
  refresh: RefreshCw,
  book: BookOpen,
  share: Share2,
  send: Send,
  wrench: Wrench,
  puzzle: Puzzle,
  database: Database,
  history: History,
  flask: FlaskConical,
  lightbulb: Lightbulb,
  keyboard: Keyboard,
  sliders: SlidersHorizontal,
  'hard-drive': HardDrive,
  chart: BarChart3,
  star: Star,
  layers: Layers,
  swords: Swords,
  search: Search,
};

function PaletteGlyph({ icon, size = 15 }: { icon: PaletteIcon; size?: number }) {
  if (icon.type === 'lucide') {
    const Icon = LUCIDE_ICONS[icon.name] ?? Sparkles;
    return <Icon size={size} aria-hidden="true" />;
  }
  if (icon.type === 'sprite') {
    return <CreatureSprite name={icon.name} sprite={icon.sprite} klass={icon.klass} size="xs" />;
  }
  return (
    <GameIcon
      kind={icon.kind}
      id={icon.id}
      size={icon.kind === 'spec' || icon.kind === 'relic' ? 22 : 20}
      animate="none"
    />
  );
}

function parseBuildId(pathname: string): string | null {
  const match = /^\/build\/([^/]+)/.exec(pathname);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

function scopePlaceholder(scope: PaletteScope): string {
  switch (scope) {
    case 'builds': return 'Search saved builds…';
    case 'codex': return 'Search creatures, traits, spells, relics, cards, perks, specs, scenarios, terms…';
    case 'actions': return 'Search actions and build tools…';
    default: return 'Search pages, builds, Codex entries, terms, settings…';
  }
}

function scrollActiveIntoView(box: HTMLElement | null, id: string) {
  if (!box) return;
  const el = document.getElementById(id);
  if (!el) return;
  const boxRect = box.getBoundingClientRect();
  const elRect = el.getBoundingClientRect();
  const pad = 6;
  if (elRect.top < boxRect.top + pad) {
    box.scrollTop -= boxRect.top + pad - elRect.top;
  } else if (elRect.bottom > boxRect.bottom - pad) {
    box.scrollTop += elRect.bottom - (boxRect.bottom - pad);
  }
}

export interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onOpenRiddle?: () => void;
}

const PALETTE_SCENARIO_SHARDS = ['scenarios'] as const;
const PALETTE_NO_SHARDS: readonly [] = [];

/**
 * Global Ctrl/Cmd+K command center (Go | Builds | Codex | Actions). Mounted once inside the
 * router; owns its closing transition, combobox/listbox keyboard model, typed result tabs,
 * recent-use history, current-build tool targeting and the in-palette build picker.
 */
export function CommandPalette({ open, onClose, onOpenRiddle }: CommandPaletteProps) {
  const { data, index: dataIndex } = useAppData();
  const navigate = useNavigate();
  const location = useLocation();

  const [render, setRender] = useState(open);
  // Only subscribe to build edits while the palette is open or animating closed.
  const builds = useBuildsList(open || render);
  const { createBuild } = useBuildActions();
  const scenarioShards = useEnsureAppDataShards(open ? PALETTE_SCENARIO_SHARDS : PALETTE_NO_SHARDS);
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<PaletteScope>('go');
  const [type, setType] = useState<ResultTypeFilter>('all');
  const [activeIndex, setActiveIndex] = useState(0);
  const [pendingTool, setPendingTool] = useState<BuildToolId | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [updateChecking, setUpdateChecking] = useState(false);
  const [recentIds, setRecentIds] = useState<string[]>(() => loadRecentIds());
  const [shareBuild, setShareBuild] = useState<Build | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const restoreRef = useRef<HTMLElement | null>(null);
  const pickerReturnRef = useRef<{ scope: PaletteScope; type: ResultTypeFilter; query: string } | null>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);

  const rawId = useId();
  const idBase = rawId.replace(/[^a-zA-Z0-9_-]/g, '') || 'cmdk';
  const listboxId = `${idBase}-listbox`;
  const optionPrefix = `${idBase}-opt`;

  const modKey = useMemo(() => {
    if (typeof navigator === 'undefined') return 'Ctrl';
    const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
    const platform = [nav.platform, nav.userAgentData?.platform].filter(Boolean).join(' ');
    return detectModKey(platform, nav.userAgent || '');
  }, []);

  const currentBuildId = useMemo(() => parseBuildId(location.pathname), [location.pathname]);
  const currentBuildName = useMemo(() => (
    currentBuildId ? builds.find((build) => build.id === currentBuildId)?.name ?? null : null
  ), [builds, currentBuildId]);

  /* Keep the panel mounted briefly for the flat fade-out after `open` flips false. */
  useEffect(() => {
    if (open) {
      setRender(true);
      return;
    }
    if (!render) return;
    const timer = window.setTimeout(() => setRender(false), 140);
    return () => window.clearTimeout(timer);
  }, [open, render]);

  /* Reset state, refresh recents and move focus into the input on open; restore focus on close. */
  useEffect(() => {
    if (!open) return undefined;
    setQuery('');
    setScope('go');
    setType('all');
    setActiveIndex(0);
    setPendingTool(null);
    setStatusMessage(null);
    setUpdateChecking(false);
    pickerReturnRef.current = null;
    setRecentIds(loadRecentIds());
    restoreRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const timer = window.setTimeout(() => {
      inputRef.current?.focus({ preventScroll: true });
    }, 0);
    return () => {
      window.clearTimeout(timer);
      const restore = restoreRef.current;
      restoreRef.current = null;
      if (restore && document.contains(restore)) {
        window.setTimeout(() => {
          if (document.contains(restore)) restore.focus({ preventScroll: true });
        }, 0);
      }
    };
  }, [open]);

  /* Lock page scroll while open. */
  useEffect(() => {
    if (!open) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, [open]);

  /* Escape closes the palette only while it is the topmost layer (nested Share modal wins). */
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (!isEscapeKeyEvent(e) || hasOpenMenu()) return;
      if (!isTopmostModalDialog(panelRef.current)) return;
      e.preventDefault();
      onCloseRef.current();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  /* Lazy index: built only while the palette is mounted, released after the close transition. */
  const searchIndex: CommandIndex | null = useMemo(() => (
    render
      ? buildCommandIndex(data, dataIndex, builds, { currentBuildId, currentBuildName, recentIds })
      : null
  ), [render, data, dataIndex, builds, currentBuildId, currentBuildName, recentIds, scenarioShards.version]);

  const activeScope: PaletteScope = pendingTool ? 'builds' : scope;
  const result = useMemo(() => {
    if (!searchIndex) return null;
    return searchCommandIndex(searchIndex, query, {
      scope: activeScope,
      type: pendingTool ? 'builds' : type,
      strict: Boolean(pendingTool),
    });
  }, [searchIndex, query, activeScope, pendingTool, type]);

  const newBuildPickerItem = useMemo<PaletteItem | null>(() => {
    if (!pendingTool) return null;
    const label = buildToolLabel(pendingTool);
    return {
      id: `picker:new:${pendingTool}`,
      group: 'builds',
      label: `New build for ${label}`,
      sublabel: 'Start a blank build and continue',
      icon: { type: 'lucide', name: 'plus' },
      hint: 'New',
      action: { type: 'new-build' },
    };
  }, [pendingTool]);

  const flat = useMemo<PaletteItem[]>(() => {
    const base = result?.flat ?? [];
    return newBuildPickerItem ? [...base, newBuildPickerItem] : base;
  }, [result, newBuildPickerItem]);

  const effectiveActive = flat.length > 0 ? Math.min(Math.max(activeIndex, 0), flat.length - 1) : -1;
  const typeTabs = result?.typeTabs ?? [];
  const activeType = result?.type ?? 'all';
  const groups = result?.groups ?? [];
  const totalMatches = result?.totalMatches ?? 0;
  const hasQuery = result?.hasQuery ?? false;

  /* If a non-Go scope has no matches, count how many matches the Go search would surface. */
  const crossScopeCount = useMemo(() => {
    if (!searchIndex || !result || pendingTool) return 0;
    if (!result.hasQuery || result.totalMatches > 0 || activeScope === 'go') return 0;
    const all = searchCommandIndex(searchIndex, result.query, { scope: 'go', type: 'all' });
    return all.totalMatches;
  }, [searchIndex, result, pendingTool, activeScope]);

  useEffect(() => { setActiveIndex(0); }, [query, type, scope, pendingTool]);

  /* Keep the active option visible inside the results scroller (never scrolls the page). */
  useEffect(() => {
    if (!open || effectiveActive < 0) return;
    scrollActiveIntoView(bodyRef.current, `${optionPrefix}-${effectiveActive}`);
  }, [open, effectiveActive, query, type, scope, pendingTool, flat.length, optionPrefix]);

  const recordRecent = useCallback((id: string) => {
    setRecentIds(rememberRecentId(id));
  }, []);

  const focusInput = useCallback(() => {
    window.setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 0);
  }, []);

  const selectScope = useCallback((next: PaletteScope) => {
    if (pendingTool) {
      setPendingTool(null);
      pickerReturnRef.current = null;
      setQuery('');
    }
    setScope(next);
    setType('all');
    setStatusMessage(null);
    setActiveIndex(0);
    focusInput();
  }, [pendingTool, focusInput]);

  const selectType = useCallback((next: ResultTypeFilter) => {
    setType(next);
    setActiveIndex(0);
    setStatusMessage(null);
    focusInput();
  }, [focusInput]);

  const exitPicker = useCallback(() => {
    const ret = pickerReturnRef.current;
    pickerReturnRef.current = null;
    setPendingTool(null);
    setScope(ret?.scope ?? 'go');
    setType(ret?.type ?? 'all');
    setQuery(ret?.query ?? '');
    setStatusMessage(null);
    setActiveIndex(0);
    focusInput();
  }, [focusInput]);

  const performBuildTool = useCallback((tool: BuildToolId, buildId: string) => {
    if (tool === 'share') {
      const build = builds.find((b) => b.id === buildId) ?? null;
      const base = `/build/${encodeURIComponent(buildId)}`;
      const onBuildRoute = location.pathname === base || location.pathname.startsWith(`${base}/`);
      if (!build) {
        navigate(base);
        return;
      }
      if (!onBuildRoute) navigate(base);
      setShareBuild(build);
      return;
    }
    const route = buildToolRoute(tool, buildId);
    if (route) navigate(route);
  }, [builds, location.pathname, navigate]);

  const runAction = useCallback((item: PaletteItem) => {
    // "Show all N …" preview rows narrow the active type instead of closing the palette.
    if (item.action.type === 'show-type') {
      setType(item.action.resultType);
      setActiveIndex(0);
      focusInput();
      return;
    }

    // Picker state: rows are saved builds (build:<id>) and the trailing "New build" row.
    if (pendingTool) {
      if (item.id.startsWith('build:')) {
        const buildId = item.id.slice('build:'.length);
        recordRecent(`tool:${pendingTool}`);
        recordRecent(item.id);
        onClose();
        performBuildTool(pendingTool, buildId);
        return;
      }
      const build = createBuild();
      recordRecent(`tool:${pendingTool}`);
      recordRecent(`build:${build.id}`);
      onClose();
      if (pendingTool === 'share') {
        navigate(`/build/${build.id}`, { state: { chooseSpec: true } });
        setShareBuild(build);
      } else {
        const route = buildToolRoute(pendingTool, build.id);
        if (route) navigate(route);
        else navigate(`/build/${build.id}`, { state: { chooseSpec: true } });
      }
      return;
    }

    const action = item.action;
    switch (action.type) {
      case 'navigate':
        recordRecent(item.id);
        onClose();
        navigate(action.to, action.state ? { state: action.state } : undefined);
        return;
      case 'new-build': {
        recordRecent(item.id);
        const build = createBuild();
        recordRecent(`build:${build.id}`);
        onClose();
        navigate(`/build/${build.id}`, { state: { chooseSpec: true } });
        return;
      }
      case 'export-backup':
        recordRecent(item.id);
        onClose();
        try {
          runCommandPaletteBackupExport(window.localStorage, builds);
        } catch {
          // Storage can be unavailable; the palette simply closes without a download.
        }
        return;
      case 'open-riddle':
        recordRecent(item.id);
        onClose();
        onOpenRiddle?.();
        return;
      case 'check-updates': {
        if (updateChecking) return;
        recordRecent(item.id);
        setUpdateChecking(true);
        setStatusMessage('Checking for updates…');
        void checkForUpdates().then((res) => {
          setUpdateChecking(false);
          setStatusMessage(res.message);
        });
        return;
      }
      case 'build-tool': {
        if (action.buildId) {
          recordRecent(item.id);
          onClose();
          performBuildTool(action.tool, action.buildId);
          return;
        }
        // No open build: choose a saved build (or start a new one) inside the palette.
        pickerReturnRef.current = { scope, type, query };
        setPendingTool(action.tool);
        setScope('builds');
        setType('all');
        setQuery('');
        setStatusMessage(null);
        setActiveIndex(0);
        focusInput();
        return;
      }
      default:
        return;
    }
  }, [builds, createBuild, focusInput, navigate, onClose, onOpenRiddle, pendingTool, performBuildTool, query, recordRecent, scope, type, updateChecking]);

  const onPanelKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.defaultPrevented || e.nativeEvent.isComposing) return;
    if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault();
      if (pendingTool) {
        exitPicker();
        return;
      }
      const next = cycleScope(scope, e.key === 'ArrowRight' ? 1 : -1);
      selectScope(next);
      return;
    }
    // Leave browser/OS modifier combos (Ctrl+Tab, Ctrl+Arrow, Alt+Tab…) alone.
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const len = flat.length;
      if (len === 0) return;
      setActiveIndex((prev) => {
        const cur = Math.min(Math.max(prev, 0), len - 1);
        return e.key === 'ArrowDown' ? (cur + 1) % len : (cur - 1 + len) % len;
      });
      return;
    }
    if (e.key === 'Enter') {
      if (e.repeat) return;
      const item = flat[effectiveActive];
      if (item) {
        e.preventDefault();
        runAction(item);
      }
      return;
    }
    if (e.key === 'Tab') {
      // Tab cycles the typed result tabs; Shift+Tab cycles backwards. Focus stays in the input.
      e.preventDefault();
      if (pendingTool || typeTabs.length === 0) {
        inputRef.current?.focus({ preventScroll: true });
        return;
      }
      const next = cycleTypeTab(typeTabs, activeType, e.shiftKey ? -1 : 1);
      setType(next);
      setActiveIndex(0);
      inputRef.current?.focus({ preventScroll: true });
    }
  };

  const shown = open || render;
  const closing = !open && render;

  let flatCursor = 0;

  const renderRow = (item: PaletteItem, index: number, highlightQuery: string) => {
    const active = index === effectiveActive;
    const shortcut = item.shortcut ? formatShortcut(item.shortcut, modKey) : null;
    const rowClass = `cmdk-row${item.isMore ? ' is-more' : ''}${active ? ' is-active' : ''}`;
    return (
      <div
        key={item.id}
        id={`${optionPrefix}-${index}`}
        role="option"
        aria-selected={active}
        className={rowClass}
        onMouseMove={() => { if (!active) setActiveIndex(index); }}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => runAction(item)}
      >
        <span className="cmdk-ico" aria-hidden="true">
          <PaletteGlyph icon={item.icon} />
        </span>
        <span className="cmdk-row-main">
          <span className="cmdk-label">{highlightText(item.label, highlightQuery)}</span>
          {item.sublabel ? (
            <span className="cmdk-sub">{highlightText(item.sublabel, highlightQuery)}</span>
          ) : null}
        </span>
        {item.hint ? <span className="cmdk-row-hint">{item.hint}</span> : null}
        {shortcut ? (
          <span className="cmdk-shortcut">
            {shortcut.map((part, i) => <Kbd key={`${part}-${i}`}>{part}</Kbd>)}
          </span>
        ) : null}
      </div>
    );
  };

  const renderGroup = (group: CommandGroup, highlightQuery: string) => {
    const headId = `${idBase}-group-${group.id}`;
    return (
      <div className="cmdk-group" role="group" aria-labelledby={headId} key={group.id}>
        <div className="cmdk-group-head" id={headId}>
          <span className="cmdk-group-ico" aria-hidden="true"><PaletteGlyph icon={group.icon} size={12} /></span>
          <span className="cmdk-group-label">{group.label}</span>
          <span className="cmdk-group-count">{group.total}</span>
        </div>
        {group.items.map((item: PaletteItem) => {
          const index = flatCursor;
          flatCursor += 1;
          return renderRow(item, index, item.isMore ? '' : highlightQuery);
        })}
      </div>
    );
  };

  const highlightQuery = pendingTool ? query : (hasQuery ? query : '');
  const inputPlaceholder = pendingTool
    ? `Choose a build for ${buildToolLabel(pendingTool)}…`
    : scopePlaceholder(scope);
  const resultLabel = pendingTool ? 'Choose a build' : 'Search results';

  return (
    <>
      {shown ? (
        <div
          className={`cmdk-layer${closing ? ' is-closing' : ''}`}
          role="presentation"
          data-state={closing ? 'closing' : 'open'}
          onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
        >
          <div
            ref={panelRef}
            className="cmdk-panel"
            role="dialog"
            aria-modal="true"
            aria-label="Command palette"
            onKeyDown={onPanelKeyDown}
          >
            <div className="cmdk-top">
              <div className="cmdk-search">
                <Search size={16} className="cmdk-search-ico" aria-hidden="true" />
                <input
                  ref={inputRef}
                  className="cmdk-input"
                  type="text"
                  role="combobox"
                  aria-expanded="true"
                  aria-controls={listboxId}
                  aria-activedescendant={effectiveActive >= 0 ? `${optionPrefix}-${effectiveActive}` : undefined}
                  aria-autocomplete="list"
                  aria-label="Search builds, Codex entries and terms, pages, and actions"
                  placeholder={inputPlaceholder}
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setActiveIndex(0);
                    if (statusMessage) setStatusMessage(null);
                  }}
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck={false}
                />
                <button type="button" className="cmdk-close" onClick={onClose} aria-label="Close command palette">
                  <X size={15} aria-hidden="true" />
                </button>
              </div>

              <div className="cmdk-tabs" role="tablist" aria-label="Search scope">
                {PALETTE_SCOPES.map((tab) => {
                  const active = activeScope === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      tabIndex={active ? 0 : -1}
                      className={`cmdk-tab${active ? ' is-active' : ''}`}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => selectScope(tab.id)}
                    >
                      {tab.label}
                    </button>
                  );
                })}
                <span className="cmdk-tabs-hint" aria-hidden="true">Alt+←/→</span>
              </div>

              {!pendingTool && typeTabs.length > 0 ? (
                <div className="cmdk-types" role="tablist" aria-label="Result types">
                  {typeTabs.map((tab) => {
                    const active = tab.id === activeType;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        aria-label={`${tab.label}: ${tab.count}`}
                        tabIndex={-1}
                        className={`cmdk-type${active ? ' is-active' : ''}`}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => selectType(tab.id)}
                      >
                        <span className="cmdk-type-label">{tab.label}</span>
                        <span className="cmdk-type-count">{tab.count}</span>
                      </button>
                    );
                  })}
                </div>
              ) : null}

              {pendingTool ? (
                <div className="cmdk-picker-bar">
                  <button type="button" className="cmdk-picker-back" onClick={exitPicker}>
                    ← Back
                  </button>
                  <span className="cmdk-picker-title">
                    Choose a build for <strong>{buildToolLabel(pendingTool)}</strong>
                  </span>
                </div>
              ) : null}
            </div>

            <div className="cmdk-body" ref={bodyRef}>
              {!pendingTool && scope === 'builds' && !hasQuery && searchIndex?.buildCount === 0 ? (
                <div className="cmdk-note">No saved builds yet — pick a tool to start one.</div>
              ) : null}

              {groups.length === 0 ? (
                pendingTool ? (
                  <div className="cmdk-empty" role="status">
                    <div className="cmdk-empty-title">
                      {(searchIndex?.buildCount ?? 0) === 0 ? 'No saved builds' : 'No matching builds'}
                    </div>
                    <div className="cmdk-empty-line">
                      {(searchIndex?.buildCount ?? 0) === 0 ? 'Start one below.' : 'Clear the search or start new.'}
                    </div>
                  </div>
                ) : scope === 'codex' && !hasQuery ? (
                  <div className="cmdk-empty" role="status">
                    <div className="cmdk-empty-title">Search the Codex</div>
                    <div className="cmdk-empty-line">Creatures, traits, spells, relics, cards, perks, specs, scenarios, and Codex terms.</div>
                  </div>
                ) : (
                  <div className="cmdk-empty" role="status">
                    <div className="cmdk-empty-title">No matches in {scopeLabel(activeScope)}</div>
                    <div className="cmdk-empty-line">
                      {hasQuery ? 'Try another word or switch tabs.' : 'Nothing here yet.'}
                    </div>
                    {crossScopeCount > 0 ? (
                      <button
                        type="button"
                        className="cmdk-empty-btn"
                        onClick={() => selectScope('go')}
                      >
                        Show {crossScopeCount} {crossScopeCount === 1 ? 'result' : 'results'} across all tabs
                      </button>
                    ) : null}
                  </div>
                )
              ) : null}

              <div className="cmdk-list" role="listbox" id={listboxId} aria-label={resultLabel}>
                {groups.map((group) => renderGroup(group, highlightQuery))}

                {newBuildPickerItem ? (
                  <div className="cmdk-group cmdk-new-group">
                    {renderRow(newBuildPickerItem, flatCursor, query)}
                  </div>
                ) : null}
              </div>
            </div>

            {statusMessage ? (
              <div className="cmdk-status" role="status">{statusMessage}</div>
            ) : null}

            <div className="cmdk-foot">
              <span className="cmdk-hints">
                <span className="cmdk-hint"><Kbd>↑</Kbd><Kbd>↓</Kbd> navigate</span>
                <span className="cmdk-sep" aria-hidden="true">·</span>
                <span className="cmdk-hint"><Kbd>Tab</Kbd> type</span>
                <span className="cmdk-sep" aria-hidden="true">·</span>
                <span className="cmdk-hint"><Kbd>Alt</Kbd>+<Kbd>←</Kbd><Kbd>→</Kbd> scope</span>
                <span className="cmdk-sep" aria-hidden="true">·</span>
                <span className="cmdk-hint"><Kbd>↵</Kbd> open</span>
                <span className="cmdk-sep" aria-hidden="true">·</span>
                <span className="cmdk-hint"><Kbd>esc</Kbd> close</span>
              </span>
              <span className="cmdk-foot-meta" role="status" aria-live="polite">
                {hasQuery ? `${totalMatches} result${totalMatches === 1 ? '' : 's'}` : 'Siralim Atlas'}
              </span>
            </div>
          </div>
        </div>
      ) : null}
      {shareBuild ? (
        <ShareBuildModal build={shareBuild} open={Boolean(shareBuild)} onClose={() => setShareBuild(null)} />
      ) : null}
    </>
  );
}

export default CommandPalette;
