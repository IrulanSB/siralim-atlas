import { useEffect, useId, useRef, useState } from 'react';
import type { AriaAttributes, AriaRole, CSSProperties, ReactNode } from 'react';
import '../styles/motion.css';

/* ==========================================================================
   Siralim Atlas — Full thematic motion pack (standalone components)
   Companion stylesheet: src/styles/motion.css (imported above).
   Every component renders its final/static state at rest, so print and
   prefers-reduced-motion always show complete graphics.
   ========================================================================== */

function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

function finiteOr(n: number, fallback: number): number {
  return Number.isFinite(n) ? n : fallback;
}

function positiveSize(size: number | undefined, fallback: number): number {
  return size != null && Number.isFinite(size) && size > 0 ? size : fallback;
}

const CLASS_TINT: Readonly<Record<string, string>> = {
  chaos: 'var(--class-chaos)',
  death: 'var(--class-death)',
  life: 'var(--class-life)',
  nature: 'var(--class-nature)',
  sorcery: 'var(--class-sorcery)',
};

/** Safe class-name -> CSS token color (unknown/missing falls back to muted). */
export function classTint(klass?: string | null): string {
  const key = String(klass ?? '').trim().toLowerCase();
  return CLASS_TINT[key] ?? 'var(--muted)';
}

/* ==========================================================================
   1. Spec seal — hex crest with abbreviation; draws in + stamps on choose/change
   ========================================================================== */

export interface SpecSealProps {
  /** Specialization abbreviation shown inside the crest (1–4 characters). */
  abbr: string;
  /** Full specialization name for the accessible label / tooltip. */
  name?: string;
  /** Square pixel size (default 56). */
  size?: number;
  /** Change to replay the one-shot draw/stamp (remounts inner crest). */
  animateKey?: string | number;
  /** Highlights the crest as the active specialization. */
  active?: boolean;
  className?: string;
  /** Overrides the accessible label. */
  title?: string;
}

export function SpecSeal({
  abbr, name, size = 56, animateKey, active = false, className = '', title,
}: SpecSealProps) {
  const px = positiveSize(size, 56);
  const text = String(abbr ?? '').trim().slice(0, 4).toUpperCase();
  const fontSize = text.length <= 1 ? 30 : text.length === 2 ? 24 : text.length === 3 ? 19.5 : 15.5;
  const label = title ?? (name ? (text ? `${name} \u2014 ${text}` : name) : text ? `Specialization seal ${text}` : 'Specialization seal');
  return (
    <span
      className={cx('motion-glyph', 'motion-seal', active && 'is-active', className)}
      style={{ width: px, height: px }}
      role="img"
      aria-label={label}
    >
      <span className="motion-seal-crest" key={animateKey ?? 'seal'}>
        <svg viewBox="0 0 100 100" width={px} height={px} aria-hidden="true" focusable="false">
          <path className="motion-seal-plate" d="M50 3 91 26.5v47L50 97 9 73.5v-47Z" />
          <path className="motion-seal-outline" pathLength={1} d="M50 3 91 26.5v47L50 97 9 73.5v-47Z" />
          <path className="motion-seal-inner" pathLength={1} d="M50 11.5 84 31v38L50 88.5 16 69V31Z" />
          <path className="motion-seal-rune motion-seal-rune-top" pathLength={1} d="M37 28.5 50 19l13 9.5" />
          <path className="motion-seal-rune motion-seal-rune-bottom" pathLength={1} d="M37 71.5 50 81l13-9.5" />
          <g className="motion-seal-ticks" aria-hidden="true">
            <path d="M50 7.5v3M50 89.5v3M7.5 50h3M89.5 50h3" />
          </g>
          <circle className="motion-seal-dot" cx="26" cy="50" r="1.8" />
          <circle className="motion-seal-dot" cx="74" cy="50" r="1.8" />
          {text ? (
            <text
              className="motion-seal-abbr"
              x="50"
              y="50"
              textAnchor="middle"
              dominantBaseline="central"
              fontSize={fontSize}
            >
              {text}
            </text>
          ) : (
            <path className="motion-seal-rune motion-seal-rune-mid" pathLength={1} d="M42 50 50 42l8 8-8 8Z" />
          )}
        </svg>
      </span>
    </span>
  );
}

/* ==========================================================================
   2. Fusion sigil — two overlapping class rings sliding/merging on fusion
   ========================================================================== */

export interface FusionSigilProps {
  /** Primary creature class name (Chaos/Death/Life/Nature/Sorcery). */
  primaryClass?: string | null;
  /** Fusion partner class name. */
  partnerClass?: string | null;
  /** True renders merged/overlapped rings; false renders the separated pair. */
  fused: boolean;
  /** Change to replay the merge/split one-shot (also replays when `fused` flips). */
  animateKey?: string | number;
  /** Square pixel size (default 40). */
  size?: number;
  className?: string;
  /** Overrides the accessible label. */
  label?: string;
}

const FUSION_RADIUS = 27;
const FUSION_UNFUSED_X = { primary: 34, partner: 66 } as const;
const FUSION_FUSED_X = { primary: 43, partner: 57 } as const;

export function FusionSigil({
  primaryClass, partnerClass, fused, animateKey, size = 40, className = '', label,
}: FusionSigilProps) {
  const px = positiveSize(size, 40);
  const primaryX = fused ? FUSION_FUSED_X.primary : FUSION_UNFUSED_X.primary;
  const partnerX = fused ? FUSION_FUSED_X.partner : FUSION_UNFUSED_X.partner;
  const aria = label ?? `${primaryClass || 'Primary'} + ${partnerClass || 'Partner'} ${fused ? 'fused' : 'unfused'}`;
  const style = {
    width: px,
    height: px,
    '--fusion-primary': classTint(primaryClass),
    '--fusion-partner': classTint(partnerClass),
  } as CSSProperties;
  return (
    <span
      className={cx('motion-glyph', 'motion-fusion-sigil', fused ? 'is-fused' : 'is-unfused', className)}
      style={style}
      role="img"
      aria-label={aria}
    >
      <span className="motion-fusion-anim" key={`${fused ? 'fused' : 'unfused'}-${animateKey ?? '0'}`}>
        <svg viewBox="0 0 100 100" width={px} height={px} aria-hidden="true" focusable="false">
          <circle className="motion-fusion-orbit" cx="50" cy="50" r="44" />
          <circle className="motion-fusion-orbit" cx="50" cy="50" r="40" strokeDasharray="1 6" />
          <g className="motion-fusion-body motion-fusion-primary">
            <circle className="motion-fusion-halo" cx={primaryX} cy="50" r={FUSION_RADIUS} />
            <circle className="motion-fusion-ring" cx={primaryX} cy="50" r={FUSION_RADIUS} />
            <circle className="motion-fusion-inner" cx={primaryX} cy="50" r="19.5" />
            <circle className="motion-fusion-node" cx={primaryX} cy="50" r="2.4" />
          </g>
          <g className="motion-fusion-body motion-fusion-partner">
            <circle className="motion-fusion-halo" cx={partnerX} cy="50" r={FUSION_RADIUS} />
            <circle className="motion-fusion-ring" cx={partnerX} cy="50" r={FUSION_RADIUS} />
            <circle className="motion-fusion-inner" cx={partnerX} cy="50" r="19.5" />
            <circle className="motion-fusion-node" cx={partnerX} cy="50" r="2.4" />
          </g>
          {fused ? (
            <>
              <circle className="motion-fusion-burst" cx="50" cy="50" r="30" pathLength={1} />
              <g className="motion-fusion-core" aria-hidden="true">
                <path className="motion-fusion-core-diamond" d="M50 40.5 59.5 50 50 59.5 40.5 50Z" />
                <path className="motion-fusion-core-gem" d="M50 46 54 50 50 54 46 50Z" />
              </g>
            </>
          ) : null}
        </svg>
      </span>
    </span>
  );
}

/* ==========================================================================
   3. Forge mark — static anvil/rune/tier glyph for the Artifact header
   ========================================================================== */

export interface ForgeMarkProps {
  /** Optional artifact tier shown as a compact T{n} tag on the mark. */
  tier?: number;
  /** Square pixel size (default 36). */
  size?: number;
  className?: string;
  /** Overrides the accessible label. */
  label?: string;
}

export function ForgeMark({ tier, size = 36, className = '', label }: ForgeMarkProps) {
  const px = positiveSize(size, 36);
  const t = tier != null && Number.isFinite(tier) ? Math.max(0, Math.round(tier)) : null;
  const aria = label ?? (t != null ? `Artifact forge mark, tier ${t}` : 'Artifact forge mark');
  return (
    <span
      className={cx('motion-glyph', 'motion-forge-mark', className)}
      style={{ width: px, height: px }}
      role="img"
      aria-label={aria}
    >
      <svg viewBox="0 0 48 48" width={px} height={px} aria-hidden="true" focusable="false">
        <path className="motion-forge-frame" d="M24 2.5 43 13.5v21L24 45.5 5 34.5v-21Z" />
        <path className="motion-forge-frame-inner" d="M24 7 38.6 15.4v17.2L24 41 9.4 32.6V15.4Z" />
        <circle className="motion-forge-spark" cx="24" cy="11.2" r="1.15" />
        <path
          className="motion-forge-anvil"
          d="M9.5 16h28l-2.5 3.5h-8v2.2c0 2.2 1.6 3.6 4.2 4.3v2.1H16.8V26c2.6-.7 4.2-2.1 4.2-4.3v-2.2h-5.2C13.2 19.5 11.1 18.2 9.5 16Z"
        />
        <path className="motion-forge-spark" d="M24 30.6 26.2 32.8 24 35 21.8 32.8Z" opacity="0.75" />
      </svg>
      {t != null ? <span className="motion-forge-tier" aria-hidden="true">{`T${t}`}</span> : null}
    </span>
  );
}

/* ==========================================================================
   4. Gem facets — 3-facet Spell Gem lit per property; one-shot glint/pulse
   ========================================================================== */

export interface GemFacetsProps {
  /** Gem class name (Chaos/Death/Life/Nature/Sorcery). */
  klass?: string | null;
  /** Number of lit facets, 0..max (max defaults to 3). */
  lit: number;
  /** Total available facets (1–3, default 3). */
  max?: number;
  /** Change to replay lit-facet pops, edge pulse and glint. */
  animateKey?: string | number;
  /** Square pixel size (default 38). */
  size?: number;
  className?: string;
  /** Overrides the accessible label. */
  label?: string;
}

const GEM_OUTLINE = 'M14 6 24 4.5 34 6 43 18 24 43 5 18Z';
const GEM_FACETS = [
  'M5 18 14 6 24 4.5 24 43Z',
  'M24 4.5 34 6 43 18 24 43Z',
  'M24 4.5 31.5 18 24 43 16.5 18Z',
] as const;

export function GemFacets({
  klass, lit, max = 3, animateKey, size = 38, className = '', label,
}: GemFacetsProps) {
  const px = positiveSize(size, 38);
  const maxSlots = Math.max(1, Math.min(3, Math.round(finiteOr(max, 3))));
  const litCount = Math.max(0, Math.min(maxSlots, Math.round(finiteOr(lit, 0))));
  const aria = label ?? `${klass ? `${klass} ` : ''}gem, ${litCount} of ${maxSlots} facets lit`;
  const style = { width: px, height: px, '--gem-color': classTint(klass) } as CSSProperties;
  return (
    <span
      className={cx('motion-glyph', 'motion-gem', className)}
      style={style}
      role="img"
      aria-label={aria}
    >
      <span className="motion-gem-anim" key={animateKey ?? 'gem'}>
        <svg viewBox="0 0 48 48" width={px} height={px} aria-hidden="true" focusable="false">
          {GEM_FACETS.map((d, i) => {
            const available = i < maxSlots;
            const isLit = i < litCount;
            return (
              <path
                key={i}
                className={cx('motion-gem-facet', isLit && 'is-lit', !available && 'is-unavailable')}
                d={d}
                style={isLit ? { animationDelay: `${i * 55}ms` } : undefined}
              />
            );
          })}
          <path className="motion-gem-outline" d={GEM_OUTLINE} />
          {litCount > 0 ? (
            <>
              <path className="motion-gem-edge" d={GEM_OUTLINE} pathLength={1} />
              <path className="motion-gem-glint" d="M31 8.5v5M28.5 11h5M35.5 18.5v3M34 20h3" />
              <circle className="motion-gem-glint-dot" cx="12.5" cy="15" r="1.1" />
              <circle className="motion-gem-spark" cx="35" cy="12" r="1" style={{ '--sx': '7px', '--sy': '-6px' } as CSSProperties} />
              <circle className="motion-gem-spark" cx="11" cy="22" r="0.9" style={{ '--sx': '-6px', '--sy': '-8px' } as CSSProperties} />
            </>
          ) : null}
        </svg>
      </span>
    </span>
  );
}

/* ==========================================================================
   5. Creature summon — ring sigil + .motion-summon aura hook
   ========================================================================== */

export interface SummonRingProps {
  /** Creature class name used for the ring color. */
  klass?: string | null;
  /** Square pixel size (default 44). */
  size?: number;
  /** Change to replay the one-shot ring pulse. */
  animateKey?: string | number;
  className?: string;
  /** Overrides the accessible label. */
  label?: string;
}

/**
 * Decorative summon ring sigil. For sprite wrappers, use the pure CSS class
 * `.motion-summon` with `style={{ '--summon-color': ... }}` instead.
 */
export function SummonRing({
  klass, size = 44, animateKey, className = '', label,
}: SummonRingProps) {
  const px = positiveSize(size, 44);
  const aria = label ?? `${klass || 'Creature'} summon ring`;
  const style = { width: px, height: px, '--summon-color': classTint(klass) } as CSSProperties;
  return (
    <span
      className={cx('motion-glyph', 'motion-summon-ring-wrap', className)}
      style={style}
      role="img"
      aria-label={aria}
    >
      <span className="motion-summon motion-summon-ring-anim" key={animateKey ?? 'summon'}>
        <svg viewBox="0 0 64 64" width={px} height={px} aria-hidden="true" focusable="false">
          <circle className="motion-summon-orbit" cx="32" cy="32" r="25" />
          <circle className="motion-summon-orbit motion-summon-orbit-dash" cx="32" cy="32" r="20" />
          <path className="motion-summon-rune" d="M32 15 43 21.5v13L32 41 21 34.5v-13Z" />
          <path className="motion-summon-rune" d="M32 21 37.5 24.2v6.6L32 34l-5.5-3.2v-6.6Z" />
          <circle className="motion-summon-core" cx="32" cy="32" r="2.2" />
        </svg>
      </span>
    </span>
  );
}

/* ==========================================================================
   6. Optimizer scrying ring — arc pct + 12 notch runes keyed to phase index
   ========================================================================== */

export const SCRYING_NOTCHES = 12;
export const SCRYING_ARC_RADIUS = 38;
export const SCRYING_ARC_LENGTH = 2 * Math.PI * SCRYING_ARC_RADIUS;

/** Phase string -> stage index 0..12 (12 = Done/terminal). Unknown -> -1. */
const PHASE_INDEX: Readonly<Record<string, number>> = {
  'starting worker': 0,
  'scoring candidate pools': 1,
  'checking specializations': 2,
  'searching creature roster & fusions': 3,
  'searching party order': 4,
  'searching trait placement': 5,
  'searching spell gems': 6,
  'searching artifacts': 7,
  'searching relics': 8,
  'searching perks & anointments': 9,
  'searching cards & guilds': 10,
  'refining roster & fusions': 11,
  'refining gear after structure': 11,
  'revisiting specializations': 11,
  'ranking results': 11,
  'enriching finalists': 11,
  done: 12,
  'no candidate satisfies requirements': 12,
};

function normalizePhase(phase: string): string {
  return String(phase ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Maps the optimizer's progress phase strings to a stage index 0..12:
 * 0 Starting worker, 1 Scoring candidate pools, 2 Checking specializations,
 * 3 roster & fusions, 4 party order, 5 trait placement, 6 Spell Gems,
 * 7 Artifacts, 8 Relics, 9 Perks & Anointments, 10 Cards & Guilds,
 * 11 Refining/Revisiting/Ranking/Enriching, 12 Done (or infeasible finish).
 * Unknown phases return -1 (callers fall back to pct-based notches).
 */
export function phaseIndexFor(phase: string): number {
  return PHASE_INDEX[normalizePhase(phase)] ?? -1;
}

export function clampScryingPct(pct: number): number {
  return Math.max(0, Math.min(100, finiteOr(pct, 0)));
}

/** Number of the 12 notch runes lit for a phase/pct (unknown phases follow pct). */
export function scryingLitNotches(phase: string, pct: number): number {
  const stage = phaseIndexFor(phase);
  if (stage >= 0) return Math.max(0, Math.min(SCRYING_NOTCHES, stage));
  return Math.round((clampScryingPct(pct) / 100) * SCRYING_NOTCHES);
}

export interface ScryingRingProps {
  /** Progress 0..100 (clamped). Arc uses stroke-dashoffset directly, so it is visible without animation. */
  pct: number;
  /** Optimizer phase label, e.g. "Searching Artifacts". Drives the lit notch runes. */
  phase: string;
  /** True only while a real optimizer run is in flight (enables slow arc rotation). */
  running?: boolean;
  /** Accessible label override. */
  label?: string;
  /** Square pixel size (default 112). */
  size?: number;
  className?: string;
  /** Defaults to "progressbar" while running, otherwise "img". */
  role?: AriaRole;
  'aria-label'?: string;
  'aria-valuetext'?: string;
  'aria-valuemin'?: number;
  'aria-valuemax'?: number;
  'aria-hidden'?: boolean;
}

export function ScryingRing({
  pct, phase, running = false, label, size = 112, className = '',
  role, 'aria-label': ariaLabel, 'aria-valuetext': ariaValueText,
  'aria-valuemin': ariaValueMin, 'aria-valuemax': ariaValueMax, 'aria-hidden': ariaHidden,
}: ScryingRingProps) {
  const px = positiveSize(size, 112);
  const clamped = clampScryingPct(pct);
  const rounded = Math.round(clamped);
  const safePhase = String(phase ?? '').trim();
  const stage = phaseIndexFor(safePhase);
  const litNotches = scryingLitNotches(safePhase, clamped);
  const arcOffset = SCRYING_ARC_LENGTH * (1 - clamped / 100);
  const effectiveRole: AriaRole = role ?? (running ? 'progressbar' : 'img');
  const percentText = `${rounded}%`;
  const phaseText = safePhase ? `${safePhase} \u2014 ${percentText}` : percentText;
  const effectiveLabel = ariaLabel ?? label ?? (effectiveRole === 'progressbar' ? 'Optimization progress' : phaseText);
  const currentNotch = running && litNotches > 0 && litNotches < SCRYING_NOTCHES ? litNotches - 1 : -1;

  const a11y: AriaAttributes & { role?: AriaRole } = ariaHidden
    ? { 'aria-hidden': true }
    : {
        role: effectiveRole,
        'aria-label': effectiveLabel,
        ...(effectiveRole === 'progressbar'
          ? {
              'aria-valuemin': ariaValueMin ?? 0,
              'aria-valuemax': ariaValueMax ?? 100,
              'aria-valuenow': rounded,
              'aria-valuetext': ariaValueText ?? phaseText,
            }
          : {}),
      };

  return (
    <span
      className={cx(
        'motion-glyph', 'motion-scrying',
        running && 'is-running',
        !running && clamped >= 100 && 'is-done',
        className,
      )}
      style={{ width: px, height: px }}
      {...a11y}
    >
      <svg viewBox="0 0 120 120" width={px} height={px} aria-hidden="true" focusable="false">
        <circle className="motion-scry-plate" cx="60" cy="60" r="57" />
        <circle className="motion-scry-rim" cx="60" cy="60" r="51.5" />
        <g className="motion-scry-notches">
          {Array.from({ length: SCRYING_NOTCHES }, (_, i) => (
            <g key={i} transform={`rotate(${i * 30} 60 60)`}>
              <path
                className={cx(
                  'motion-scry-notch',
                  i < litNotches && 'is-lit',
                  i === currentNotch && 'is-current',
                )}
                d="M60 4.2V9.6"
              />
            </g>
          ))}
        </g>
        <circle className="motion-scry-track" cx="60" cy="60" r={SCRYING_ARC_RADIUS} />
        <circle
          className="motion-scry-arc"
          cx="60"
          cy="60"
          r={SCRYING_ARC_RADIUS}
          strokeDasharray={`${SCRYING_ARC_LENGTH} ${SCRYING_ARC_LENGTH}`}
          strokeDashoffset={arcOffset}
        />
        <g className="motion-scry-eye">
          <path className="motion-scry-eye-outline" d="M45 60Q60 47.5 75 60Q60 72.5 45 60Z" />
          <circle className="motion-scry-pupil" cx="60" cy="60" r="4.2" />
          <path className="motion-scry-eye-rune" d="M60 39.5 64.5 44 60 48.5 55.5 44Z" />
          <path className="motion-scry-eye-rune" d="M60 71.5 64.5 76 60 80.5 55.5 76Z" />
        </g>
        <circle className="motion-scry-rift" cx="60" cy="60" r="26" />
        <circle className="motion-scry-rift" cx="60" cy="60" r="15" strokeDasharray="1.5 4" />
      </svg>
    </span>
  );
}

/* ==========================================================================
   7. Autosave ink sigil — saved / saving / error / idle
   ========================================================================== */

export type InkSaveState = 'saved' | 'saving' | 'error' | 'idle';

export interface InkSaveSigilProps {
  state: InkSaveState;
  /** Square pixel size (default 20). */
  size?: number;
  className?: string;
  /** Overrides the accessible label. */
  label?: string;
  'aria-hidden'?: boolean;
}

const INK_SAVE_LABEL: Readonly<Record<InkSaveState, string>> = {
  saved: 'Changes saved',
  saving: 'Saving changes\u2026',
  error: 'Save failed',
  idle: 'Autosave idle',
};

export function InkSaveSigil({
  state, size = 20, className = '', label, 'aria-hidden': ariaHidden,
}: InkSaveSigilProps) {
  const safeState: InkSaveState = state === 'saved' || state === 'saving' || state === 'error' || state === 'idle'
    ? state
    : 'idle';
  const px = positiveSize(size, 20);
  const aria = label ?? INK_SAVE_LABEL[safeState];
  const a11y: AriaAttributes & { role?: AriaRole } = ariaHidden
    ? { 'aria-hidden': true }
    : { role: 'img', 'aria-label': aria };
  return (
    <span
      className={cx('motion-glyph', 'ink-save-sigil', `is-${safeState}`, className)}
      style={{ width: px, height: px }}
      {...a11y}
    >
      <svg key={safeState} viewBox="0 0 24 24" width={px} height={px} aria-hidden="true" focusable="false">
        <path className="ink-save-hex" pathLength={1} d="M12 2.4 20.4 7.2v9.6L12 21.6 3.6 16.8V7.2Z" />
        {safeState === 'saved' ? (
          <path className="ink-save-check" pathLength={1} d="M7.6 12.1 10.7 15.1 16.6 8.9" />
        ) : null}
        {safeState === 'saving' ? (
          <>
            <path
              className="ink-save-ink"
              pathLength={1}
              d="M12 7.1c-2 2.3-3.4 4-3.4 5.7a3.4 3.4 0 0 0 6.8 0c0-1.7-1.4-3.4-3.4-5.7Z"
            />
            <path className="ink-save-wave" pathLength={1} d="M9.6 14.6c1.1-.9 1.9-1 2.6-.6.8.4 1.5.4 2.4-.3" />
          </>
        ) : null}
        {safeState === 'error' ? (
          <path className="ink-save-x" d="M8.4 8.4 15.6 15.6M15.6 8.4 8.4 15.6" />
        ) : null}
        {safeState === 'idle' ? <circle className="ink-save-idle" cx="12" cy="12" r="2" /> : null}
      </svg>
    </span>
  );
}

/* ==========================================================================
   8. Perk pick-order step — OrderBadge + .motion-row-move hook
   ========================================================================== */

export interface OrderBadgeProps {
  /** Pick-order step number (1-based). */
  n: number;
  /** Change to replay the append/pop animation. */
  animateKey?: string | number;
  className?: string;
  /** Overrides the accessible label. */
  label?: string;
}

export function OrderBadge({ n, animateKey, className = '', label }: OrderBadgeProps) {
  const num = Math.max(0, Math.round(finiteOr(n, 0)));
  const aria = label ?? (num > 0 ? `Pick order ${num}` : 'Pick order unset');
  return (
    <span
      className={cx('motion-order-badge', className)}
      role="img"
      aria-label={aria}
    >
      <span key={animateKey ?? 'order'} className="motion-order-pop motion-order-badge-num" aria-hidden="true">
        {`#${num}`}
      </span>
    </span>
  );
}

/* ==========================================================================
   9. Bulk max sweep + severity count settle
   ========================================================================== */

export interface BulkSweepProps {
  /** Change (e.g. after a successful Bulk Max) replays the gold sweep. */
  triggerKey?: string | number | null;
  children: ReactNode;
  className?: string;
  /** Wrapper tag; "div" renders block, "span" inline-block. Default "span". */
  as?: 'span' | 'div';
}

/**
 * Wraps content and plays a one-shot gold sweep whenever `triggerKey` changes.
 * Children are never remounted by the sweep. For a pure CSS hook use
 * `.motion-bulk-sweep` on a keyed element instead.
 */
export function BulkSweep({ triggerKey, children, className = '', as: Tag = 'span' }: BulkSweepProps) {
  const [pulse, setPulse] = useState(0);
  const prevRef = useRef(triggerKey);
  useEffect(() => {
    if (prevRef.current === triggerKey) return;
    prevRef.current = triggerKey;
    if (triggerKey !== undefined && triggerKey !== null) setPulse((p) => p + 1);
  }, [triggerKey]);
  return (
    <Tag className={cx('motion-bulk-sweep-host', Tag === 'div' && 'is-block', className)}>
      {pulse > 0 ? <span key={pulse} className="motion-bulk-sweep-layer" aria-hidden="true" /> : null}
      {children}
    </Tag>
  );
}

/* ==========================================================================
   10. Check-off stamp — .motion-check-stamp hook + optional StampCheck
   ========================================================================== */

export interface StampCheckProps {
  checked?: boolean;
  /** Square pixel size (default 16). */
  size?: number;
  className?: string;
  /** Overrides the accessible label. */
  label?: string;
}

/** Optional standalone stamp check; existing .pb-check can use .motion-check-stamp directly. */
export function StampCheck({ checked = true, size = 16, className = '', label }: StampCheckProps) {
  const px = positiveSize(size, 16);
  const aria = label ?? (checked ? 'Checked' : 'Unchecked');
  return (
    <span
      className={cx('motion-stamp-check', checked && 'is-checked', className)}
      style={{ width: px, height: px }}
      role="img"
      aria-label={aria}
    >
      <svg viewBox="0 0 20 20" width={px} height={px} aria-hidden="true" focusable="false">
        <rect className="motion-stamp-box" x="1.5" y="1.5" width="17" height="17" rx="2.5" />
        {checked ? <path className="motion-stamp-tick" pathLength={1} d="M5.2 10.4 8.5 13.6 14.9 6.5" /> : null}
      </svg>
    </span>
  );
}

/* ==========================================================================
   11. Anointment cap pips
   ========================================================================== */

export interface AnointmentPipsProps {
  /** Equipped anointments; may exceed cap (over-cap pips pulse once). */
  count: number;
  /** Effective cap (base + bonuses); up to 20 pips. Wraps when tight. */
  cap: number;
  /** How many of the `cap` slots are bonus slots (last N pips, violet/gold tint). */
  bonus?: number;
  /** Pip width in px (default 8; height is 1.55x). */
  size?: number;
  className?: string;
  /** Overrides the accessible label. */
  label?: string;
  /** @deprecated Native `title` is never emitted; accepted for compatibility. */
  title?: string;
}

export function AnointmentPips({
  count, cap, bonus = 0, size = 8, className = '', label,
}: AnointmentPipsProps) {
  const n = Math.max(0, Math.floor(finiteOr(count, 0)));
  const c = Math.max(0, Math.floor(finiteOr(cap, 0)));
  const b = Math.max(0, Math.min(c, Math.floor(finiteOr(bonus, 0))));
  const total = Math.max(c, n);
  const over = Math.max(0, n - c);
  const pipSize = Math.max(4, Math.min(24, positiveSize(size, 8)));
  const summary = `${n} of ${c} Anointments${b > 0 ? ` (${b} bonus slot${b === 1 ? '' : 's'})` : ''}${over > 0 ? `, ${over} over cap` : ''}`;
  const aria = label ?? `Anointments: ${summary}`;
  const style = { '--pip-size': `${pipSize}px` } as CSSProperties;
  return (
    <span
      className={cx('motion-pips', over > 0 && 'is-over-cap', className)}
      style={style}
      role="img"
      aria-label={aria}
    >
      {Array.from({ length: total }, (_, i) => {
        const filled = i < n;
        const isOver = i >= c;
        const isBonus = !isOver && i >= c - b;
        // Remount only the inner fill when its filled/aligned state changes,
        // so newly filled and over-cap pips animate once without touching others.
        const fillKey = isOver ? `over-${n}` : filled ? 'filled' : 'empty';
        return (
          <span
            key={i}
            className={cx('motion-pip', filled && 'is-filled', isBonus && 'is-bonus', isOver && 'is-over')}
            aria-hidden="true"
          >
            <span key={fillKey} className="motion-pip-fill" />
          </span>
        );
      })}
    </span>
  );
}

/* ==========================================================================
   12. Playbook print seal — static seal for the cover / print sheet
   ========================================================================== */

export interface PrintSealProps {
  className?: string;
  /** Square pixel size (default 84). */
  size?: number;
  /** Accessible label override. */
  label?: string;
  /** Curved top text (default "SIRALIM ATLAS"). */
  topText?: string;
  /** Curved bottom text (default "PLAYBOOK · 2.0"). */
  bottomText?: string;
}

export function PrintSeal({
  className = '', size = 84, label, topText = 'SIRALIM ATLAS', bottomText = 'PLAYBOOK \u00b7 2.0',
}: PrintSealProps) {
  const px = positiveSize(size, 84);
  const rawId = useId();
  const uid = rawId.replace(/[^a-zA-Z0-9_-]/g, '');
  const topId = `motion-print-seal-top-${uid}`;
  const bottomId = `motion-print-seal-bottom-${uid}`;
  const aria = label ?? `${topText} ${bottomText} seal`;
  return (
    <span
      className={cx('motion-glyph', 'motion-print-seal', className)}
      style={{ width: px, height: px }}
      role="img"
      aria-label={aria}
    >
      <svg viewBox="0 0 100 100" width={px} height={px} aria-hidden="true" focusable="false">
        <defs>
          <path id={topId} d="M11.5 50A38.5 38.5 0 0 1 88.5 50" />
          <path id={bottomId} d="M11.5 50A38.5 38.5 0 0 0 88.5 50" />
        </defs>
        <circle className="motion-seal-ring-outer" cx="50" cy="50" r="47.5" />
        <circle className="motion-seal-ring-inner" cx="50" cy="50" r="29" />
        <text className="motion-print-seal-text">
          <textPath href={`#${topId}`} startOffset="50%" textAnchor="middle">{topText}</textPath>
        </text>
        <text className="motion-print-seal-text motion-print-seal-text-sub">
          <textPath href={`#${bottomId}`} startOffset="50%" textAnchor="middle">{bottomText}</textPath>
        </text>
        <path className="motion-print-seal-crest" d="M50 31 62.5 38.5v15L50 61 37.5 53.5v-15Z" />
        <circle className="motion-print-seal-dot" cx="50" cy="36" r="1.25" />
        <path
          className="motion-print-seal-anvil"
          d="M40 43.5h20l-2.7 2.8h-4v1.3c0 1.8 1.3 2.9 3.3 3.5v1.3H43.4v-1.3c2-.6 3.3-1.7 3.3-3.5v-1.3h-4L40 43.5Z"
        />
        <circle className="motion-print-seal-dot" cx="50" cy="56.2" r="1.15" />
      </svg>
    </span>
  );
}

/* ==========================================================================
   13. Functional interaction motion (v4.2)
   One-shot hooks that visualize a real state change (never ambient/timed FX):
   - SlotEquip: brass socket settle when an item/creature is placed in a slot
   - StatTick: directional flat tint when a numeric stat/score changes
   CSS-only hooks in motion.css (apply to keyed elements, no JS):
   - .motion-swap-in / .motion-swap-back  item swap or move direction
   - .motion-sheet-in / .motion-sheet-in-right / .motion-sheet-out  sheet open/close
   - .motion-active-flash  newly selected row/tab/chip highlight
   Every one renders its plain final state at mount and with reduced motion.
   ========================================================================== */

export interface SlotEquipProps {
  /** Change to replay the one-shot socket highlight (e.g. equipped item id). */
  playKey?: string | number | null;
  children: ReactNode;
  className?: string;
  /** Wrapper tag; "span" renders inline-block. Default "div". */
  as?: 'div' | 'span';
}

export function SlotEquip({ playKey, children, className = '', as: Tag = 'div' }: SlotEquipProps) {
  const [pulse, setPulse] = useState(0);
  const prevRef = useRef(playKey);
  useEffect(() => {
    if (prevRef.current === playKey) return;
    prevRef.current = playKey;
    if (playKey !== undefined && playKey !== null) setPulse((p) => p + 1);
  }, [playKey]);
  return (
    <Tag className={cx('motion-slot-equip-host', Tag === 'span' && 'is-inline', className)}>
      {pulse > 0 ? <span key={pulse} className="motion-slot-equip-layer" aria-hidden="true" /> : null}
      {children}
    </Tag>
  );
}

export interface StatTickProps {
  /** Numeric value; a change replays a directional tick flash. */
  value: number;
  /** Optional formatter for display (defaults to String(value)). */
  format?: (value: number) => string;
  className?: string;
  /** Accessible label override; when omitted the number is read as plain text. */
  label?: string;
}

export function StatTick({ value, format, className = '', label }: StatTickProps) {
  const safe = Number.isFinite(value) ? value : 0;
  const prevRef = useRef(safe);
  const [tick, setTick] = useState<{ dir: 'up' | 'down'; seq: number; value: number } | null>(null);
  useEffect(() => {
    if (safe === prevRef.current) return;
    const dir: 'up' | 'down' = safe > prevRef.current ? 'up' : 'down';
    prevRef.current = safe;
    setTick((prev) => ({ dir, seq: (prev?.seq ?? 0) + 1, value: safe }));
  }, [safe]);
  // Drop a stale tick if the value changes again before the effect commits.
  const dir = tick && tick.value === safe ? tick.dir : undefined;
  const seq = tick && tick.value === safe ? tick.seq : 0;
  const text = format ? format(safe) : String(safe);
  const a11y = label ? { role: 'img' as const, 'aria-label': label } : {};
  return (
    <span className={cx('motion-stat-tick', className)} data-dir={dir} {...a11y}>
      <span key={`${dir ?? 'base'}-${seq}`} className="motion-stat-tick-num">{text}</span>
    </span>
  );
}
