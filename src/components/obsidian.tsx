import React, { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { classColor } from '../lib/format';

/* ==========================================================================
   Siralim Atlas — Obsidian Codex shared components
   Companion stylesheet: src/styles/obsidian.css (imported globally in main.tsx).
   All components render their final state at rest, so reduced motion and SSR
   output are complete without animation. Exports are documented in the
   foundation report; every class used here lives in obsidian.css.
   ========================================================================== */

function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

export type ObsTone = 'neutral' | 'gold' | 'violet' | 'ember' | 'success' | 'danger' | 'info';
export type ObsKlassSlug = 'chaos' | 'life' | 'death' | 'nature' | 'sorcery';

const KLASS_SLUGS: Readonly<Record<string, ObsKlassSlug>> = {
  chaos: 'chaos',
  life: 'life',
  death: 'death',
  nature: 'nature',
  sorcery: 'sorcery',
};

/** Normalize a class name ("Chaos", "SORCERY", "life") to its tint slug, or null. */
export function klassSlug(klass?: string | null): ObsKlassSlug | null {
  const key = String(klass ?? '').trim().toLowerCase();
  return KLASS_SLUGS[key] ?? null;
}

/** Returns `klass-<slug>` for a known class, otherwise an empty string. */
export function klassClass(klass?: string | null): string {
  const slug = klassSlug(klass);
  return slug ? `klass-${slug}` : '';
}

function toneClass(tone?: ObsTone): string {
  return tone ? `obs-tone-${tone}` : '';
}

function resolveAssetSrc(src: string): string {
  if (/^(?:[a-z][a-z0-9+.-]*:)?\/\//i.test(src) || src.startsWith('data:') || src.startsWith('blob:')) return src;
  const base = (import.meta.env && import.meta.env.BASE_URL) || '/';
  return `${base}${src.replace(/^\//, '')}`;
}

/* ==========================================================================
   Panel — layered surface with optional kicker/title header, tone, class tint
   and rune corner ticks.
   ========================================================================== */

export interface PanelProps extends Omit<React.HTMLAttributes<HTMLElement>, 'title'> {
  /** Wrapper element/tag. Defaults to `section`. */
  as?: React.ElementType;
  /** Header title (rendered with `titleAs`, default h3). */
  title?: React.ReactNode;
  /** Small mono gold kicker above the title. */
  kicker?: React.ReactNode;
  /** Accent tone; tints border/glow. `neutral` behaves like the default surface. */
  tone?: ObsTone;
  /** Creature class tint ("Chaos"|"Life"|"Death"|"Nature"|"Sorcery" or slug). */
  klass?: string | null;
  /** Draw gold rune corner ticks via CSS pseudo-element. */
  ornate?: boolean;
  /** Remove default padding (use with inner headers/tables). */
  flush?: boolean;
  /** Hover lift -3px + gold glow + press scale .96. */
  interactive?: boolean;
  /** Heading tag for the title. Defaults to `h3`. */
  titleAs?: React.ElementType;
  /** Optional actions rendered at the right of the panel header. */
  headActions?: React.ReactNode;
  children?: React.ReactNode;
}

export function Panel({
  as: Tag = 'section',
  title,
  kicker,
  tone,
  klass,
  ornate = false,
  flush = false,
  interactive = false,
  titleAs: TitleTag = 'h3',
  headActions,
  className = '',
  children,
  ...rest
}: PanelProps) {
  const slug = klassSlug(klass);
  const Comp = Tag as React.ElementType;
  const hasHead = Boolean(kicker || title || headActions);
  return (
    <Comp
      className={cx(
        'obs-panel',
        toneClass(tone),
        slug && `klass-${slug}`,
        ornate && 'obs-ornate',
        flush && 'obs-panel-flush',
        interactive && 'obs-lift is-interactive',
        className,
      )}
      {...rest}
    >
      {hasHead ? (
        <header className="obs-panel-head">
          <div className="obs-panel-head-main">
            {kicker ? <div className="obs-kicker">{kicker}</div> : null}
            {title ? <TitleTag className="obs-panel-title">{title}</TitleTag> : null}
          </div>
          {headActions ? <div className="obs-panel-head-actions">{headActions}</div> : null}
        </header>
      ) : null}
      {children}
    </Comp>
  );
}

/* ==========================================================================
   SectionHead — rune marker + optional number + heading + rule + meta/actions
   ========================================================================== */

export interface SectionHeadProps {
  title: React.ReactNode;
  /** Lucide icon or custom node replacing the default diamond rune marker. */
  icon?: React.ReactNode;
  /** Custom rune marker node (used when `icon` is absent). */
  rune?: React.ReactNode;
  /** Optional section number ("01", 1, ...). */
  num?: React.ReactNode;
  /** Right-aligned mono meta text. */
  meta?: React.ReactNode;
  /** Right-aligned actions (buttons, chips). */
  actions?: React.ReactNode;
  /** Heading tag for the title. Defaults to `h2`. */
  as?: React.ElementType;
  id?: string;
  className?: string;
}

export function SectionHead({
  title, icon, rune, num, meta, actions, as: Heading = 'h2', id, className = '',
}: SectionHeadProps) {
  const Tag = Heading as React.ElementType;
  return (
    <div className={cx('obs-section-head', className)}>
      <span className="obs-section-marker" aria-hidden="true">
        {icon ?? rune ?? <span className="obs-section-rune" />}
      </span>
      {num != null && num !== '' ? <span className="obs-section-num">{num}</span> : null}
      <Tag className="obs-section-title" id={id}>{title}</Tag>
      <span className="obs-section-rule" aria-hidden="true" />
      {meta != null && meta !== '' ? <span className="obs-section-meta">{meta}</span> : null}
      {actions != null ? <div className="obs-section-actions">{actions}</div> : null}
    </div>
  );
}

/* ==========================================================================
   TraitBlock — full trait text, NEVER clamped. `children` = source chips.
   ========================================================================== */

export interface TraitBlockProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'title'> {
  /** Kicker label, e.g. "Fused Trait" / "Innate Trait". */
  kicker?: React.ReactNode;
  name: React.ReactNode;
  /** Full trait rule text (never clamped or truncated). */
  text: React.ReactNode;
  /** Footer meta, e.g. "Material: Firebound Claymore". */
  meta?: React.ReactNode;
  /** Source chips/actions rendered top-right. */
  children?: React.ReactNode;
  klass?: string | null;
  tone?: ObsTone;
  ornate?: boolean;
}

export function TraitBlock({
  kicker, name, text, meta, children, klass, tone, ornate = false, className = '', ...rest
}: TraitBlockProps) {
  const slug = klassSlug(klass);
  return (
    <div
      className={cx('obs-trait', toneClass(tone), slug && `klass-${slug}`, ornate && 'obs-ornate', className)}
      {...rest}
    >
      <div className="obs-trait-head">
        <div className="obs-trait-heading">
          {kicker ? <div className="obs-trait-kicker">{kicker}</div> : null}
          <div className="obs-trait-name">{name}</div>
        </div>
        {children ? <div className="obs-trait-sources">{children}</div> : null}
      </div>
      <div className="obs-trait-text">{text}</div>
      {meta ? <div className="obs-trait-meta">{meta}</div> : null}
    </div>
  );
}

/* ==========================================================================
   Chip — tonal/class-tinted pill chip (span or button)
   ========================================================================== */

export interface ChipProps extends Omit<React.HTMLAttributes<HTMLElement>, 'children'> {
  tone?: ObsTone;
  klass?: string | null;
  icon?: React.ReactNode;
  active?: boolean;
  as?: 'span' | 'button';
  type?: 'button' | 'submit' | 'reset';
  children: React.ReactNode;
}

export function Chip({
  tone, klass, icon, active = false, as: Tag = 'span', className = '', children, type, ...rest
}: ChipProps) {
  const slug = klassSlug(klass);
  const Comp = Tag as React.ElementType;
  const buttonProps = Tag === 'button' ? { type: type ?? 'button' } : {};
  return (
    <Comp
      className={cx('obs-chip', toneClass(tone), slug && `klass-${slug}`, active && 'is-active', className)}
      {...buttonProps}
      {...rest}
    >
      {icon}
      {children}
    </Comp>
  );
}

/* ==========================================================================
   IconWell — framed icon/sprite tile with tone or class tint
   ========================================================================== */

export interface IconWellProps extends Omit<React.HTMLAttributes<HTMLSpanElement>, 'children'> {
  children?: React.ReactNode;
  /** Image source (e.g. creature sprite path). Resolved against BASE_URL. */
  src?: string | null;
  alt?: string;
  klass?: string | null;
  tone?: ObsTone;
  size?: 'sm' | 'md' | 'lg' | 'xl';
}

export function IconWell({
  children, src, alt = '', klass, tone, size = 'md', className = '', ...rest
}: IconWellProps) {
  const slug = klassSlug(klass);
  return (
    <span
      className={cx('obs-well', size !== 'md' && `obs-well-${size}`, toneClass(tone), slug && `klass-${slug}`, className)}
      data-klass={slug ?? undefined}
      {...rest}
    >
      {src ? <img src={resolveAssetSrc(src)} alt={alt} loading="lazy" draggable={false} /> : children}
    </span>
  );
}

/* ==========================================================================
   Accordion — accessible animated disclosure (controlled or uncontrolled).
   Height + opacity animate via CSS grid-template-rows; content is hidden
   (inert + aria-hidden + visibility) while closed.
   ========================================================================== */

export interface AccordionProps {
  title: React.ReactNode;
  meta?: React.ReactNode;
  icon?: React.ReactNode;
  defaultOpen?: boolean;
  /** Controlled open state; when provided, pair with onOpenChange. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
  headClassName?: string;
  contentClassName?: string;
  id?: string;
  disabled?: boolean;
  children: React.ReactNode;
}

export function Accordion({
  title, meta, icon, defaultOpen = false, open, onOpenChange,
  className = '', headClassName = '', contentClassName = '', id, disabled = false, children,
}: AccordionProps) {
  const autoId = useId();
  const baseId = id ?? `obs-acc-${autoId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const headId = `${baseId}-head`;
  const bodyId = `${baseId}-body`;
  const [internalOpen, setInternalOpen] = useState(defaultOpen);
  const isControlled = open !== undefined;
  const isOpen = isControlled ? open : internalOpen;

  const toggle = () => {
    if (disabled) return;
    const next = !isOpen;
    if (!isControlled) setInternalOpen(next);
    onOpenChange?.(next);
  };

  return (
    <div className={cx('obs-acc', isOpen && 'is-open', disabled && 'is-disabled', className)}>
      <button
        type="button"
        id={headId}
        className={cx('obs-acc-head', headClassName)}
        aria-expanded={isOpen}
        aria-controls={bodyId}
        disabled={disabled}
        onClick={toggle}
      >
        <span className="obs-acc-title">
          {icon}
          {title}
        </span>
        {meta != null && meta !== '' ? <span className="obs-acc-meta">{meta}</span> : null}
        <span className="obs-acc-chev" aria-hidden="true"><ChevronDown size={13} /></span>
      </button>
      <div
        className="obs-acc-body"
        id={bodyId}
        role="region"
        aria-labelledby={headId}
        aria-hidden={!isOpen}
        inert={!isOpen}
      >
        <div className="obs-acc-inner">
          <div className={cx('obs-acc-content', contentClassName)}>{children}</div>
        </div>
      </div>
    </div>
  );
}

/* ==========================================================================
   RuneCorners — four absolute corner ticks for elements that cannot use the
   .obs-ornate pseudo-element (parent must be positioned).
   ========================================================================== */

export function RuneCorners({ className = '' }: { className?: string }) {
  return (
    <span className={cx('obs-rune-corners', className)} aria-hidden="true">
      <i /><i /><i /><i />
    </span>
  );
}

/* ==========================================================================
   EmberField — deterministic ambient embers (pure CSS animation, hidden for
   reduced motion). Variants: gold (default), violet, ember, mixed, class slugs.
   ========================================================================== */

export type ObsEmberVariant = 'gold' | 'violet' | 'ember' | 'mixed' | ObsKlassSlug;

export interface EmberFieldProps {
  /** Number of ember particles (0–40, default 12). */
  count?: number;
  variant?: ObsEmberVariant;
  /** Deterministic PRNG seed so SSR and client markup match. */
  seed?: number;
  /** Set false to render nothing (e.g. paused/motion-off state). */
  active?: boolean;
  className?: string;
}

function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

export function EmberField({
  count = 12, variant = 'gold', seed = 7, active = true, className = '',
}: EmberFieldProps) {
  if (!active) return null;
  const n = Math.max(0, Math.min(40, Math.round(Number.isFinite(count) ? count : 12)));
  const variantClass = variant === 'gold' ? '' : variant === 'mixed' ? 'is-mixed' : `is-${variant}`;
  // Build particles through a fresh PRNG per render so the order is stable.
  const rand = mulberry32(seed);
  const embers = Array.from({ length: n }, (_, i) => {
    const x = rand() * 100;
    const dur = 5.5 + rand() * 5.5;
    const delay = -(rand() * dur);
    const drift = (rand() * 2 - 1) * 34;
    const size = 2 + rand() * 3.5;
    const rise = 160 + rand() * 220;
    const opacity = 0.45 + rand() * 0.45;
    const style = {
      '--x': `${x.toFixed(1)}%`,
      '--dur': `${dur.toFixed(2)}s`,
      '--delay': `${delay.toFixed(2)}s`,
      '--drift': `${drift.toFixed(1)}px`,
      '--size': `${size.toFixed(1)}px`,
      '--rise': `${rise.toFixed(0)}px`,
      '--ember-o': opacity.toFixed(2),
    } as React.CSSProperties;
    return <i key={i} className="obs-ember" style={style} />;
  });
  return (
    <span className={cx('obs-ember-layer', variantClass, className)} aria-hidden="true">
      {embers}
    </span>
  );
}

/* ==========================================================================
   EmptyDiorama — centered empty state with rune sprite slots + ambient embers
   ========================================================================== */

export interface EmptyDioramaProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'title'> {
  title: React.ReactNode;
  line?: React.ReactNode;
  /** Nodes placed into filled slots (e.g. CreatureSprite elements). */
  sprites?: React.ReactNode[];
  /** Total slot count; defaults to max(5, filled). Pass 0 to hide slots. */
  slots?: number;
  icon?: React.ReactNode;
  actions?: React.ReactNode;
  compact?: boolean;
  /** Ambient ember count, or false to disable. */
  embers?: boolean | number;
}

export function EmptyDiorama({
  title, line, sprites = [], slots, icon, actions, compact = false, embers = true,
  className = '', ...rest
}: EmptyDioramaProps) {
  const filled = sprites.filter((s) => s != null && s !== false).length;
  const total = Math.max(slots ?? Math.max(5, filled), filled);
  const emberCount = typeof embers === 'number' ? embers : embers ? (compact ? 7 : 12) : 0;
  return (
    <div className={cx('obs-diorama', compact && 'is-compact', className)} {...rest}>
      {emberCount > 0 ? <EmberField count={emberCount} variant="gold" /> : null}
      {icon ? <span className="obs-well obs-well-lg" aria-hidden="true">{icon}</span> : null}
      {total > 0 ? (
        <div className="obs-diorama-sprites" aria-hidden="true">
          {Array.from({ length: total }, (_, i) => {
            const sprite = sprites[i];
            const hasSprite = sprite != null && sprite !== false;
            return (
              <span
                key={i}
                className={cx('obs-diorama-slot', hasSprite && 'is-filled')}
                style={{ '--i': i } as React.CSSProperties}
              >
                {hasSprite ? sprite : <span className="obs-diorama-rune" />}
              </span>
            );
          })}
        </div>
      ) : null}
      <div className="obs-diorama-title">{title}</div>
      {line ? <p className="obs-diorama-line">{line}</p> : null}
      {actions ? <div className="obs-diorama-actions">{actions}</div> : null}
    </div>
  );
}

/* ==========================================================================
   Kbd — styled keyboard key
   ========================================================================== */

export function Kbd({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <kbd className={cx('kbd obs-kbd', className)}>{children}</kbd>;
}

/* ==========================================================================
   StatTile — labeled numeric tile with pop animation
   ========================================================================== */

export interface StatTileProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'children'> {
  label: React.ReactNode;
  value: React.ReactNode;
  delta?: React.ReactNode;
  deltaTone?: 'positive' | 'negative' | 'neutral';
  tone?: ObsTone;
  klass?: string | null;
  icon?: React.ReactNode;
  active?: boolean;
  /** Change to replay the value pop. */
  animateKey?: string | number;
  interactive?: boolean;
}

export function StatTile({
  label, value, delta, deltaTone = 'neutral', tone, klass, icon,
  active = false, animateKey, interactive = false, className = '', ...rest
}: StatTileProps) {
  const slug = klassSlug(klass);
  return (
    <div
      className={cx(
        'obs-tile',
        toneClass(tone),
        slug && `klass-${slug}`,
        active && 'is-active',
        interactive && 'is-interactive obs-lift',
        className,
      )}
      {...rest}
    >
      <span className="obs-tile-label">{icon}{label}</span>
      <span className="obs-tile-value">
        <span key={animateKey ?? 'value'} className="obs-count">{value}</span>
      </span>
      {delta != null && delta !== '' ? (
        <span className={cx(
          'obs-tile-delta',
          deltaTone === 'positive' && 'is-positive',
          deltaTone === 'negative' && 'is-negative',
        )}>
          {delta}
        </span>
      ) : null}
    </div>
  );
}

/* ==========================================================================
   SegmentedTabs — accessible tablist with animated sliding glider
   (caller renders the matching panels; ids are `${idPrefix}-tab-${id}`).
   ========================================================================== */

export interface SegmentedTab {
  id: string;
  label: React.ReactNode;
  icon?: React.ReactNode;
  count?: React.ReactNode;
  disabled?: boolean;
}

export interface SegmentedTabsProps {
  tabs: readonly SegmentedTab[];
  value: string;
  onChange: (id: string) => void;
  ariaLabel?: string;
  className?: string;
  size?: 'sm' | 'md';
  idPrefix?: string;
}

export function SegmentedTabs({
  tabs, value, onChange, ariaLabel = 'Sections', className = '', size = 'md', idPrefix = 'obs-tabs',
}: SegmentedTabsProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const btnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [glider, setGlider] = useState({ x: 0, y: 0, w: 0, h: 0, o: 0 });
  const tabKey = tabs.map((t) => t.id).join('|');

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const measure = () => {
      const active = btnRefs.current[value];
      if (!active) {
        setGlider((g) => (g.o === 0 ? g : { ...g, o: 0 }));
        return;
      }
      const wrapRect = wrap.getBoundingClientRect();
      const btnRect = active.getBoundingClientRect();
      if (btnRect.width === 0 && btnRect.height === 0) {
        setGlider((g) => (g.o === 0 ? g : { ...g, o: 0 }));
        return;
      }
      // Subtract border + add scroll offset so the glider tracks the button inside a scrolled strip.
      const next = {
        x: btnRect.left - wrapRect.left - wrap.clientLeft + wrap.scrollLeft,
        y: btnRect.top - wrapRect.top - wrap.clientTop,
        w: btnRect.width,
        h: btnRect.height,
        o: 1,
      };
      setGlider((g) => (g.x === next.x && g.y === next.y && g.w === next.w && g.h === next.h && g.o === next.o ? g : next));
    };
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(wrap);
    wrap.addEventListener('scroll', measure, { passive: true });
    window.addEventListener('resize', measure);
    return () => {
      ro?.disconnect();
      wrap.removeEventListener('scroll', measure);
      window.removeEventListener('resize', measure);
    };
  }, [value, tabKey, size]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    const enabled = tabs.filter((t) => !t.disabled);
    if (enabled.length === 0) return;
    e.preventDefault();
    const idx = enabled.findIndex((t) => t.id === value);
    let nextIdx = idx < 0 ? 0 : idx;
    if (e.key === 'ArrowRight') nextIdx = (nextIdx + 1) % enabled.length;
    else if (e.key === 'ArrowLeft') nextIdx = (nextIdx - 1 + enabled.length) % enabled.length;
    else if (e.key === 'Home') nextIdx = 0;
    else nextIdx = enabled.length - 1;
    const next = enabled[nextIdx];
    if (next) {
      onChange(next.id);
      btnRefs.current[next.id]?.focus();
    }
  };

  const gliderStyle = {
    '--glider-x': `${glider.x}px`,
    '--glider-y': `${glider.y}px`,
    '--glider-w': `${glider.w}px`,
    '--glider-h': `${glider.h}px`,
    '--glider-o': glider.o,
  } as React.CSSProperties;

  return (
    <div
      ref={wrapRef}
      className={cx('obs-tabs', size === 'sm' && 'obs-tabs-sm', className)}
      role="tablist"
      aria-label={ariaLabel}
      onKeyDown={onKeyDown}
    >
      {tabs.map((tab) => {
        const active = tab.id === value;
        return (
          <button
            key={tab.id}
            ref={(el) => { btnRefs.current[tab.id] = el; }}
            id={`${idPrefix}-tab-${tab.id}`}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            disabled={tab.disabled}
            className={cx('obs-tab', active && 'is-active')}
            onClick={() => { if (!tab.disabled) onChange(tab.id); }}
          >
            {tab.icon}
            <span>{tab.label}</span>
            {tab.count != null ? <span className="obs-tab-count">{tab.count}</span> : null}
          </button>
        );
      })}
      <span className="obs-glider is-pill" aria-hidden="true" style={gliderStyle} />
    </div>
  );
}

/* ==========================================================================
   RuneDivider — hairline rule with a centered diamond rune
   ========================================================================== */

export function RuneDivider({
  rune = '\u2726', className = '', label,
}: { rune?: React.ReactNode; className?: string; label?: string }) {
  return (
    <div
      className={cx('obs-rune-divider', className)}
      role="separator"
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <span className="obs-rune-divider-rune">{rune}</span>
    </div>
  );
}

/** Re-exported helper for page agents that just need a class tint color string. */
export { classColor };
