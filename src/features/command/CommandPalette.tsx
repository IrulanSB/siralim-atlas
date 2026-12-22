import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity, BookOpen, Clock, Command, Compass, Database, Download, FileText, Gem, GraduationCap, Hammer, Library,
  PawPrint, Plus, Scale, Send, Settings, Shield, Sparkles, Upload, Wand2,
  type LucideIcon,
} from 'lucide-react';
import { useAppData } from '../../lib/data';
import { useBuilds } from '../../lib/store';
import { highlightText } from '../../lib/searchText';
import { GameIcon } from '../../components/GameIcon';
import { Kbd } from '../../components/obsidian';
import { CreatureSprite } from '../../components/ui';
import { downloadBackup, exportBackup } from '../../lib/backup';
import {
  buildCommandIndex, searchCommandIndex,
  type CommandGroup, type LucideIconName, type PaletteAction, type PaletteIcon, type PaletteItem,
} from './commandSearch';
import './commandPalette.css';

const LUCIDE_ICONS: Record<LucideIconName, LucideIcon> = {
  compass: Compass,
  command: Command,
  hammer: Hammer,
  'book-open': BookOpen,
  scale: Scale,
  library: Library,
  database: Database,
  send: Send,
  'graduation-cap': GraduationCap,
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

export interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onOpenSettings: () => void;
}

/**
 * Global Ctrl/Cmd+K command palette. Mounted once inside the router; owns its exit animation,
 * combobox/listbox keyboard model, and query state. Opening is controlled by App.
 */
export function CommandPalette({ open, onClose, onOpenSettings }: CommandPaletteProps) {
  const { data, index: dataIndex } = useAppData();
  const { builds, createBuild } = useBuilds();
  const navigate = useNavigate();

  const [render, setRender] = useState(open);
  const [hasOpened, setHasOpened] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  const inputRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const restoreRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);

  const rawId = useId();
  const idBase = rawId.replace(/[^a-zA-Z0-9_-]/g, '') || 'cmdk';
  const listboxId = `${idBase}-listbox`;
  const optionPrefix = `${idBase}-opt`;

  /* Keep the panel mounted briefly for the spring exit after `open` flips false. */
  useEffect(() => {
    if (open) {
      setRender(true);
      return;
    }
    if (!render) return;
    const timer = window.setTimeout(() => setRender(false), 170);
    return () => window.clearTimeout(timer);
  }, [open, render]);

  /* Reset query/selection and move focus into the input on open; restore focus on close. */
  useEffect(() => {
    if (!open) return undefined;
    setHasOpened(true);
    setQuery('');
    setActiveIndex(0);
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

  /* Escape closes from anywhere while open. */
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      onCloseRef.current();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  /* Lazy index: build on first open, then reuse until data/builds change. */
  const shouldBuild = open || hasOpened;
  const searchIndex = useMemo(
    () => (shouldBuild ? buildCommandIndex(data, dataIndex, builds) : null),
    [shouldBuild, data, dataIndex, builds],
  );
  const results = useMemo(
    () => (searchIndex ? searchCommandIndex(searchIndex, query) : null),
    [searchIndex, query],
  );
  const flat = results?.flat ?? [];
  const effectiveActive = flat.length > 0 ? Math.min(Math.max(activeIndex, 0), flat.length - 1) : -1;

  useEffect(() => { setActiveIndex(0); }, [query]);

  /* Keep the active option visible inside the results scroller (never scrolls the page). */
  useEffect(() => {
    if (!open || effectiveActive < 0) return;
    const box = bodyRef.current;
    const el = document.getElementById(`${optionPrefix}-${effectiveActive}`);
    if (!box || !el) return;
    const boxRect = box.getBoundingClientRect();
    const elRect = el.getBoundingClientRect();
    const pad = 6;
    if (elRect.top < boxRect.top + pad) {
      box.scrollTop -= boxRect.top + pad - elRect.top;
    } else if (elRect.bottom > boxRect.bottom - pad) {
      box.scrollTop += elRect.bottom - (boxRect.bottom - pad);
    }
  }, [open, effectiveActive, query, flat.length, optionPrefix]);

  const runAction = useCallback((action: PaletteAction) => {
    if (action.type === 'open-settings') {
      onClose();
      onOpenSettings();
      return;
    }
    onClose();
    if (action.type === 'new-build') {
      const build = createBuild();
      navigate(`/build/${build.id}`, { state: { chooseSpec: true } });
      return;
    }
    if (action.type === 'export-backup') {
      try {
        downloadBackup(exportBackup(window.localStorage, builds));
      } catch {
        // Storage can be unavailable; the palette simply closes without a download.
      }
      return;
    }
    navigate(action.to, action.state ? { state: action.state } : undefined);
  }, [builds, createBuild, navigate, onClose, onOpenSettings]);

  const onPanelKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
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
      if (e.nativeEvent.isComposing) return;
      const item = flat[effectiveActive];
      if (item) {
        e.preventDefault();
        runAction(item.action);
      }
      return;
    }
    if (e.key === 'Tab') {
      // Keep focus in the search field; arrows/Enter are the only list controls.
      e.preventDefault();
      inputRef.current?.focus({ preventScroll: true });
    }
  };

  const shown = open || render;
  const closing = !open && render;
  if (!shown) return null;

  const groups = results?.groups ?? [];
  let flatCursor = 0;
  const totalMatches = results?.totalMatches ?? 0;

  return (
    <div
      className={`cmdk-layer${closing ? ' is-closing' : ''}`}
      role="presentation"
      data-state={closing ? 'closing' : 'open'}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        className="cmdk-panel"
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        onKeyDown={onPanelKeyDown}
      >
        <div className="cmdk-head">
          <span className="cmdk-sigil" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" focusable="false">
              <path d="M12 1.8 21 7v10l-9 5.2L3 17V7l9-5.2Z" fill="rgba(217,181,106,.12)" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
              <path d="M12 5.3 16.5 12 12 18.7 7.5 12 12 5.3Z" fill="currentColor" stroke="none" />
            </svg>
          </span>
          <input
            ref={inputRef}
            className="cmdk-input"
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls={listboxId}
            aria-activedescendant={effectiveActive >= 0 ? `${optionPrefix}-${effectiveActive}` : undefined}
            aria-autocomplete="list"
            aria-label="Search pages, builds, creatures, traits, spells, and guides"
            placeholder="Search pages, builds, creatures, traits, spells, guides…"
            value={query}
            onChange={(e) => { setQuery(e.target.value); setActiveIndex(0); }}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
          />
          <button type="button" className="cmdk-close" onClick={onClose} aria-label="Close command palette">
            <Kbd>esc</Kbd>
          </button>
        </div>

        <div className="cmdk-body" ref={bodyRef} role="listbox" id={listboxId} aria-label="Search results">
          {groups.map((group: CommandGroup) => {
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
                  const active = index === effectiveActive;
                  return (
                    <div
                      key={item.id}
                      id={`${optionPrefix}-${index}`}
                      role="option"
                      aria-selected={active}
                      className={`cmdk-row${active ? ' is-active' : ''}`}
                      onMouseMove={() => { if (!active) setActiveIndex(index); }}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => runAction(item.action)}
                    >
                      <span className="cmdk-ico" aria-hidden="true">
                        <PaletteGlyph icon={item.icon} />
                      </span>
                      <span className="cmdk-row-main">
                        <span className="cmdk-label">{highlightText(item.label, query)}</span>
                        {item.sublabel ? (
                          <span className="cmdk-sub">{highlightText(item.sublabel, query)}</span>
                        ) : null}
                      </span>
                      {item.shortcut ? (
                        <span className="cmdk-shortcut">
                          {item.shortcut.map((part) => <Kbd key={part}>{part}</Kbd>)}
                        </span>
                      ) : null}
                    </div>
                  );
                })}
                {group.more > 0 ? (
                  <div className="cmdk-more">+{group.more} more</div>
                ) : null}
              </div>
            );
          })}
          {groups.length === 0 ? (
            <div className="cmdk-empty" role="status">
              <div className="cmdk-empty-title">No matches</div>
              <div className="cmdk-empty-line">Try a creature, trait, spell, relic, build, or guide name.</div>
            </div>
          ) : null}
        </div>

        <div className="cmdk-foot">
          <span className="cmdk-hints">
            <span className="cmdk-hint"><Kbd>↑</Kbd><Kbd>↓</Kbd> navigate</span>
            <span className="cmdk-sep" aria-hidden="true">·</span>
            <span className="cmdk-hint"><Kbd>↵</Kbd> open</span>
            <span className="cmdk-sep" aria-hidden="true">·</span>
            <span className="cmdk-hint"><Kbd>esc</Kbd> close</span>
          </span>
          <span className="cmdk-foot-meta">
            {query.trim() ? `${totalMatches} result${totalMatches === 1 ? '' : 's'}` : 'Siralim Atlas'}
          </span>
        </div>
      </div>
    </div>
  );
}

export default CommandPalette;
