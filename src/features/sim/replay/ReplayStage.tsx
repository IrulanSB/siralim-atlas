import type { CSSProperties, ReactNode } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Crown, Skull } from 'lucide-react';
import { useAppData } from '../../../lib/data';
import { CreatureSprite } from '../../../components/ui';
import { GameIcon } from '../../../components/GameIcon';
import { InfoTip } from '../../../components/InfoTip';
import { klassClass } from '../../../components/obsidian';
import { formatNumber } from '../../../lib/format';
import { GlossaryText } from '../../../components/GlossaryText';
import {
  laneStatusesAtBeat,
  type ReplayBeat,
  type ReplayBeatTone,
  type ReplayCombatant,
  type ReplayLane,
  type ReplayPlan,
} from './plan';
import {
  loadAnimAtlasManifest,
  selectFxAtlasForBeat,
  type FxAtlasSheet,
} from './fxAtlas';
import './replay.css';

export interface ReplayStageProps {
  plan: ReplayPlan;
  beatIndex: number;
  playing: boolean;
  /** True run length in turns (engine outcome); defaults to the trace's last turn. */
  totalTurns?: number;
  /** True when the trace hit its event cap and is a partial snapshot. */
  truncated?: boolean;
  className?: string;
}

function kindLabel(kind: ReplayBeat['kind']): string {
  switch (kind) {
    case 'attack': return 'Attack';
    case 'cast': return 'Cast';
    case 'statusApply': return 'Status';
    case 'statusTick': return 'Tick';
    case 'statusExpire': return 'Expire';
    case 'heal': return 'Heal';
    case 'barrier': return 'Barrier';
    case 'proc': return 'Proc';
    case 'extraTurn': return 'Extra turn';
    case 'timeline': return 'Timeline';
    case 'death': return 'Death';
    case 'summon': return 'Summon';
    case 'revive': return 'Revive';
    case 'dodge': return 'Dodge';
    case 'crit': return 'Crit';
    default: return 'Event';
  }
}

function prettifyStatus(id: string): string {
  return id.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function TrainingDummySvg() {
  return (
    <svg className="replay-dummy-svg" viewBox="0 0 64 64" role="img" aria-label="Training Dummy">
      <ellipse cx="32" cy="58" rx="17" ry="4" fill="#0b0e15" opacity="0.8" />
      <rect x="29" y="32" width="6" height="25" rx="2" fill="#6d5337" />
      <rect x="30" y="34" width="2" height="21" rx="1" fill="#9a7a52" opacity="0.7" />
      <rect x="15" y="19" width="34" height="5" rx="2.5" fill="#7d5f3e" />
      <rect x="16" y="20" width="32" height="1.5" rx="0.75" fill="#d9b56a" opacity="0.35" />
      <path d="M16 19 L10 14 M16 23 L10 27 M48 19 L54 14 M48 23 L54 27" stroke="#c9a25f" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M23 17 C20 22 19 30 22 35 C26 39 38 39 42 35 C45 30 44 22 41 17 Z" fill="#c9a25f" />
      <path d="M25 18 C23 22 22 29 24 33" stroke="#f6d792" strokeWidth="1.6" strokeLinecap="round" opacity="0.65" fill="none" />
      <path d="M38 19 C40 24 40 29 39 33" stroke="#8b6a3d" strokeWidth="1.4" strokeLinecap="round" opacity="0.75" fill="none" />
      <circle cx="32" cy="26" r="7.4" fill="#f3e6cf" />
      <circle cx="32" cy="26" r="7.4" fill="none" stroke="#a84f4f" strokeWidth="1.4" />
      <circle cx="32" cy="26" r="4.6" fill="#d65f5f" />
      <circle cx="32" cy="26" r="2" fill="#f6d792" />
      <path d="M28 11 C29 7 35 7 36 11 L37 16 H27 Z" fill="#b8935c" />
      <path d="M26 15 H38" stroke="#5d4429" strokeWidth="2" strokeLinecap="round" />
      <circle cx="32" cy="14" r="1.1" fill="#2a2018" />
      <rect x="21" y="35" width="22" height="2.4" rx="1.2" fill="#6d5337" />
      <path d="M23 37 L21 42 M28 37 L27 43 M36 37 L37 43 M41 37 L43 42" stroke="#d9b56a" strokeWidth="1.2" strokeLinecap="round" opacity="0.85" />
    </svg>
  );
}

function ClassSigil({ klass, label }: { klass: string; label: string }) {
  const slug = klassClass(klass).replace('klass-', '') || 'unknown';
  return (
    <span className={`replay-sigil ${klassClass(klass)}`}>
      <GameIcon kind="class" id={klass || 'chaos'} size={30} animate="none" title={klass || 'Class sigil'} label={label} />
      <span className="replay-sigil-label">{klass || label}</span>
    </span>
  );
}

function UnitArt({ c, sprite }: { c: ReplayCombatant; sprite: string | null }) {
  if (c.isDummy) return <TrainingDummySvg />;
  if (c.isProxy || (!c.creatureId && !sprite)) {
    return <ClassSigil klass={c.klass} label={c.name} />;
  }
  if (sprite) {
    return <CreatureSprite name={c.name} sprite={sprite} klass={c.klass} size="lg" className="replay-sprite" />;
  }
  if (c.klass) return <ClassSigil klass={c.klass} label={c.name} />;
  return <CreatureSprite name={c.name} sprite={null} klass={c.klass} size="lg" className="replay-sprite" />;
}

interface LaneFloatInfo {
  text: string;
  tone: ReplayBeatTone | 'barrier' | 'status';
  crit?: boolean;
  statusId?: string;
}

function fmt(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}

function statusShort(id: string): string {
  const clean = prettifyStatus(id);
  return clean.length > 16 ? `${clean.slice(0, 14)}…` : clean;
}

function targetFloat(beat: ReplayBeat): LaneFloatInfo | null {
  const amount = beat.amount;
  switch (beat.kind) {
    case 'attack':
    case 'cast':
      if (amount != null && amount > 0) return { text: `-${fmt(amount)}`, tone: 'damage', crit: beat.crit };
      return null;
    case 'statusTick':
      if (beat.isHeal && amount != null) return { text: `+${fmt(amount)}`, tone: 'heal' };
      if (amount != null && amount > 0) return { text: `-${fmt(amount)}`, tone: 'damage' };
      return { text: '0', tone: 'status', statusId: beat.statusId ?? undefined };
    case 'statusApply':
      return {
        text: statusShort(beat.statusId ?? 'Status'),
        tone: 'status',
        ...(beat.statusId ? { statusId: beat.statusId } : {}),
      };
    case 'statusExpire':
      return { text: `${statusShort(beat.statusId ?? 'Status')} ended`, tone: 'neutral' };
    case 'heal':
      return amount != null ? { text: `+${fmt(amount)}`, tone: 'heal' } : { text: 'Heal', tone: 'heal' };
    case 'barrier': {
      const absorbing = (beat.action ?? '').toLowerCase().includes('absorb');
      return {
        text: absorbing ? `Barrier -${fmt(amount ?? 0)}` : `+${fmt(amount ?? 0)} Barrier`,
        tone: 'barrier',
      };
    }
    case 'death':
      return { text: 'Defeated', tone: 'death' };
    case 'revive':
      return amount != null ? { text: `+${fmt(amount)} Revived`, tone: 'revive' } : { text: 'Revived', tone: 'revive' };
    case 'dodge':
      return { text: 'Dodge', tone: 'dodge' };
    case 'crit':
      return { text: amount != null ? `CRIT -${fmt(amount)}` : 'CRIT', tone: 'crit', crit: true };
    case 'other':
      if (beat.isDamage && amount != null) return { text: `-${fmt(amount)}`, tone: 'damage', crit: beat.crit };
      if (beat.isHeal && amount != null) return { text: `+${fmt(amount)}`, tone: 'heal' };
      return null;
    default:
      return null;
  }
}

function actorFloat(beat: ReplayBeat): LaneFloatInfo | null {
  const amount = beat.amount;
  switch (beat.kind) {
    case 'summon':
      return { text: amount != null && amount > 0 ? `+${fmt(amount)} Summon` : 'Summon', tone: 'summon' };
    case 'extraTurn':
      return { text: 'Extra turn', tone: 'turn' };
    case 'timeline':
      return { text: 'Timeline', tone: 'turn' };
    case 'cast':
      return { text: beat.spellName ?? 'Cast', tone: 'status' };
    case 'barrier':
      return amount != null ? { text: `+${fmt(amount)} Barrier`, tone: 'barrier' } : { text: 'Barrier', tone: 'barrier' };
    case 'heal':
      return amount != null ? { text: `+${fmt(amount)}`, tone: 'heal' } : { text: 'Heal', tone: 'heal' };
    case 'attack':
      return amount != null ? { text: `-${fmt(amount)}`, tone: 'damage', crit: beat.crit } : null;
    case 'other':
      if (beat.isDamage && amount != null) return { text: `-${fmt(amount)}`, tone: 'damage', crit: beat.crit };
      if (beat.isHeal && amount != null) return { text: `+${fmt(amount)}`, tone: 'heal' };
      return null;
    default:
      return null;
  }
}

function centerFloat(beat: ReplayBeat): LaneFloatInfo | null {
  const tf = targetFloat(beat);
  if (tf) return tf;
  switch (beat.kind) {
    case 'summon': return { text: beat.amount != null ? `+${fmt(beat.amount)} Summon` : 'Summon', tone: 'summon' };
    case 'extraTurn': return { text: 'Extra turn', tone: 'turn' };
    case 'timeline': return { text: 'Timeline', tone: 'turn' };
    case 'proc': return null;
    default: return null;
  }
}

function motionClassFor(beat: ReplayBeat, laneKey: string, side: 'ally' | 'enemy'): string {
  const isActor = beat.actorKey === laneKey;
  const isTarget = beat.targetKeys.includes(laneKey);
  if (isTarget) {
    switch (beat.kind) {
      case 'death': return 'anim-death';
      case 'revive': return 'anim-revive';
      case 'heal': return 'anim-heal';
      case 'barrier': return 'anim-ward';
      case 'statusApply': return 'anim-pulse';
      case 'statusTick': return 'anim-shake';
      case 'statusExpire': return 'anim-fade';
      case 'dodge': return 'anim-dodge';
      case 'crit': return 'anim-crit';
      case 'attack':
      case 'cast':
      case 'other':
        return beat.isDamage ? 'anim-hit' : 'anim-pulse';
      default: return 'anim-pulse';
    }
  }
  if (isActor) {
    switch (beat.kind) {
      case 'attack': return side === 'ally' ? 'anim-lunge-right' : 'anim-lunge-left';
      case 'cast':
      case 'summon': return 'anim-cast';
      case 'extraTurn':
      case 'timeline': return 'anim-ring';
      case 'other':
      case 'proc': return 'anim-pulse';
      default: return '';
    }
  }
  return '';
}

function OrderPips({ plan, beat }: { plan: ReplayPlan; beat: ReplayBeat | null }) {
  const turn = beat?.turn ?? 1;
  const order = plan.turnOrder[turn] ?? [];
  const byKey = useMemo(() => new Map(plan.combatants.map((c) => [c.key, c])), [plan.combatants]);
  if (order.length === 0) {
    return <span className="replay-order-empty">No actions resolved in this turn</span>;
  }
  const currentIdx = beat?.actorKey ? order.indexOf(beat.actorKey) : -1;
  return (
    <div className="replay-order" role="list" aria-label={`Turn ${turn} action order`}>
      {order.map((key, i) => {
        const c = byKey.get(key);
        if (!c) return null;
        const active = key === beat?.actorKey;
        const done = currentIdx >= 0 && i < currentIdx;
        const out = beat?.deadAfter.includes(key) ?? false;
        const state = out ? 'defeated' : active ? 'acting now' : done ? 'acted' : '';
        return (
          <span
            key={`${turn}-${key}`}
            role="listitem"
            className={`replay-order-pip is-${c.side} ${klassClass(c.klass)}${active ? ' is-active' : ''}${done ? ' is-done' : ''}${out ? ' is-out' : ''}`.trim()}
            aria-label={`${c.name}${state ? ` — ${state}` : ''}`}
          >
            <i aria-hidden="true" />
            <span>{c.name}</span>
          </span>
        );
      })}
    </div>
  );
}

function StageFx({ beat, plan }: { beat: ReplayBeat; plan: ReplayPlan }) {
  const targetSide = beat.targetSide === 'ally' || beat.targetSide === 'enemy'
    ? beat.targetSide
    : beat.actorSide === 'enemy' ? 'ally' : 'enemy';
  const targetPos = targetSide === 'ally' ? 'is-left' : 'is-right';
  const actorSide = beat.actorSide === 'enemy' ? 'enemy' : 'ally';
  const actor = beat.actorKey ? plan.combatants.find((c) => c.key === beat.actorKey) : null;
  const klass = actor?.klass ?? '';
  const direction = actorSide === 'ally' ? 'is-to-right' : 'is-to-left';

  let body: ReactNode = null;
  switch (beat.kind) {
    case 'attack':
      body = (
        <>
          <span className={`replay-fx-slash ${targetPos}`} />
          <span className={`replay-fx-impact ${targetPos}`} />
        </>
      );
      break;
    case 'cast':
      body = (
        <>
          <span className={`replay-fx-orb ${direction} ${klassClass(klass)}`.trim()} />
          <span className={`replay-fx-aura is-cast ${targetPos} ${klassClass(klass)}`.trim()} />
        </>
      );
      break;
    case 'heal':
      body = <span className={`replay-fx-aura is-heal ${targetPos}`} />;
      break;
    case 'revive':
      body = <span className={`replay-fx-aura is-revive ${targetPos}`} />;
      break;
    case 'barrier':
      body = <span className={`replay-fx-aura is-barrier ${targetPos}`} />;
      break;
    case 'statusApply':
    case 'statusTick':
      body = <span className={`replay-fx-aura is-status ${targetPos}`} />;
      break;
    case 'statusExpire':
      body = <span className={`replay-fx-aura is-fade ${targetPos}`} />;
      break;
    case 'death':
      body = <span className={`replay-fx-aura is-death ${targetPos}`} />;
      break;
    case 'dodge':
      body = <span className={`replay-fx-aura is-dodge ${targetPos}`} />;
      break;
    case 'crit':
      body = <span className={`replay-fx-crit ${targetPos}`} />;
      break;
    case 'summon':
      body = <span className={`replay-fx-aura is-summon ${actorSide === 'ally' ? 'is-left' : 'is-right'}`} />;
      break;
    case 'extraTurn':
    case 'timeline':
      body = <span className="replay-fx-timeline" />;
      break;
    case 'proc':
      body = <span className={`replay-fx-aura is-proc ${actorSide === 'ally' ? 'is-left' : 'is-right'}`} />;
      break;
    case 'other':
    default:
      body = <span className={`replay-fx-aura ${beat.isHeal ? 'is-heal' : beat.isDamage ? 'is-hit' : 'is-proc'} ${targetPos}`} />;
      break;
  }
  return (
    <span className="replay-fx" key={`fx-${beat.seq}-${beat.kind}`} aria-hidden="true">
      {body}
    </span>
  );
}

const MAX_CONCURRENT_ATLAS_FX = 2;
let activeAtlasFx = 0;

function prefersReducedMotion(): boolean {
  try {
    return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

function AtlasFxCanvas({
  sheet, beatKey, playing, fallback,
}: {
  sheet: FxAtlasSheet;
  beatKey: string;
  playing: boolean;
  fallback: ReactNode;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [slotDenied, setSlotDenied] = useState(false);
  const [failed, setFailed] = useState(false);
  const slotRef = useRef(false);

  useEffect(() => {
    if (activeAtlasFx >= MAX_CONCURRENT_ATLAS_FX) {
      setSlotDenied(true);
      return undefined;
    }
    activeAtlasFx += 1;
    slotRef.current = true;
    setSlotDenied(false);
    return () => {
      if (slotRef.current) {
        slotRef.current = false;
        activeAtlasFx = Math.max(0, activeAtlasFx - 1);
      }
    };
  }, []);

  useEffect(() => {
    if (slotDenied) return undefined;
    setFailed(false);
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    let raf = 0;
    let cancelled = false;
    const reduce = prefersReducedMotion();
    const mid = Math.floor((sheet.frames.length - 1) / 2);
    const drawFrame = (idx: number) => {
      const frame = sheet.frames[Math.max(0, Math.min(sheet.frames.length - 1, idx))]!;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      // Keep the native aspect ratio inside the 128×128 effect canvas.
      const scale = Math.min(canvas.width / frame.w, canvas.height / frame.h);
      const dw = frame.w * scale;
      const dh = frame.h * scale;
      const dx = (canvas.width - dw) / 2;
      const dy = (canvas.height - dh) / 2;
      if (typeof ctx.drawImage === 'function') {
        ctx.drawImage(img, frame.x, frame.y, frame.w, frame.h, dx, dy, dw, dh);
      }
    };
    const img = new Image();
    let ready = false;
    const animate = () => {
      if (cancelled || !ready) return;
      if (reduce || !playing || sheet.frames.length <= 1) {
        drawFrame(mid);
        return;
      }
      const started = performance.now();
      const duration = Math.max(180, (sheet.frames.length / Math.max(1, sheet.fps)) * 1000);
      const tick = (now: number) => {
        if (cancelled) return;
        if (typeof document !== 'undefined' && document.hidden) {
          drawFrame(mid);
          return;
        }
        const p = Math.max(0, Math.min(1, (now - started) / duration));
        const idx = Math.min(sheet.frames.length - 1, Math.floor(p * sheet.frames.length));
        drawFrame(idx);
        if (p < 1) raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    };
    img.onload = () => {
      if (cancelled) return;
      ready = true;
      animate();
    };
    img.onerror = () => {
      if (!cancelled) setFailed(true);
    };
    img.src = sheet.src;
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
    };
    // beatKey restarts the one-pass animation for each beat; playing toggles animation/static frame.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheet, beatKey, playing, slotDenied]);

  if (slotDenied || failed) return <>{fallback}</>;
  return (
    <span className="replay-atlas-fx" data-atlas={sheet.id} aria-hidden="true">
      <canvas ref={canvasRef} width={128} height={128} />
    </span>
  );
}

function AtlasFxLayer({ beat, plan, playing, fallback }: {
  beat: ReplayBeat;
  plan: ReplayPlan;
  playing: boolean;
  fallback: ReactNode;
}) {
  const [sheet, setSheet] = useState<FxAtlasSheet | null>(null);
  const source = beat.source ?? '';
  const action = beat.action ?? '';
  const candidate = beat.kind === 'cast'
    || beat.kind === 'proc'
    || beat.kind === 'summon'
    || beat.kind === 'death'
    || beat.kind === 'revive'
    || /relic/i.test(source)
    || !!beat.spellName;
  const ctx = useMemo(() => {
    const actor = beat.actorKey ? plan.combatants.find((c) => c.key === beat.actorKey) : null;
    return {
      kind: beat.kind,
      spellName: beat.spellName,
      source: beat.source,
      action: beat.action,
      actorName: beat.actorName,
      actorCreatureId: actor?.creatureId ?? null,
    };
  }, [beat, plan.combatants]);

  useEffect(() => {
    let cancelled = false;
    setSheet(null);
    if (!candidate) return undefined;
    loadAnimAtlasManifest().then((manifest) => {
      if (cancelled) return;
      const selection = selectFxAtlasForBeat(manifest, ctx);
      if (selection) setSheet(selection.sheet);
    }).catch(() => { /* graceful fallback */ });
    return () => { cancelled = true; };
  }, [candidate, beat.seq, ctx]);

  if (!sheet) return <>{fallback}</>;
  return <AtlasFxCanvas sheet={sheet} beatKey={`${beat.seq}-${beat.kind}`} playing={playing} fallback={fallback} />;
}

export function ReplayStage({ plan, beatIndex, playing, totalTurns, truncated = false, className = '' }: ReplayStageProps) {
  const { index } = useAppData();
  const beats = plan.beats;
  const safeIndex = beats.length > 0 ? Math.max(0, Math.min(beats.length - 1, beatIndex)) : 0;
  const statuses = useMemo(() => laneStatusesAtBeat(plan, safeIndex), [plan, safeIndex]);
  if (beats.length === 0) {
    return (
      <div className={`replay-stage is-empty ${className}`.trim()}>
        <p className="replay-stage-empty">No replay beats to show for this run.</p>
      </div>
    );
  }
  const beat = beats[safeIndex]!;
  const maxTurn = Math.max(1, plan.maxTurn);
  const turnsTotal = Math.max(beat.turn, totalTurns ?? maxTurn);
  const isPartial = truncated || plan.truncated;

  const allyLanes = plan.lanes.filter((l) => l.combatant.side === 'ally').slice(0, 6);
  const allEnemyLanes = plan.lanes.filter((l) => l.combatant.side === 'enemy');
  const enemyWaves = new Set(allEnemyLanes.map((l) => l.combatant.wave).filter((w): w is number => w != null));
  const waveTotal = enemyWaves.size > 0 ? Math.max(...enemyWaves) + 1 : 1;
  let activeWave: number | null = null;
  if (allEnemyLanes.length > 6 || enemyWaves.size > 1) {
    const byKey = new Map(plan.combatants.map((c) => [c.key, c]));
    for (let i = safeIndex; i >= 0 && activeWave == null; i -= 1) {
      const b = beats[i];
      if (!b) continue;
      for (const key of [b.targetKey, b.actorKey]) {
        const c = key ? byKey.get(key) : null;
        if (c && c.side === 'enemy' && c.wave != null) {
          activeWave = c.wave;
          break;
        }
      }
    }
  }
  let enemyLanes = allEnemyLanes.length > 6 && activeWave != null
    ? allEnemyLanes.filter((l) => l.combatant.wave == null || l.combatant.wave === activeWave)
    : allEnemyLanes;
  if (enemyLanes.length === 0) enemyLanes = allEnemyLanes;
  enemyLanes = enemyLanes.slice(0, 6);

  const visibleLanes = [...allyLanes, ...enemyLanes];
  const visibleKeys = new Set(visibleLanes.map((l) => l.key));
  const targetVisible = beat.targetKeys.some((k) => visibleKeys.has(k));
  const actorVisible = !!beat.actorKey && visibleKeys.has(beat.actorKey);
  const beatMs = beat.durationMs;

  const actorFloatInfo = !beat.targetKey ? actorFloat(beat) : null;
  const centerFloatInfo = (() => {
    if (beat.targetKey && targetVisible) return null;
    if (!beat.targetKey && actorVisible && actorFloatInfo) return null;
    return centerFloat(beat);
  })();

  const renderUnit = (lane: ReplayLane) => {
    const c = lane.combatant;
    const hp = beat.hpAfter[c.key] ?? c.startHp;
    const maxHp = Math.max(1, c.maxHp);
    const dead = beat.deadAfter.includes(c.key);
    const isActor = beat.actorKey === c.key;
    const isTarget = beat.targetKeys.includes(c.key);
    const pct = Math.max(0, Math.min(100, (hp / maxHp) * 100));
    const motion = motionClassFor(beat, c.key, c.side);
    const involved = isActor || isTarget;
    const laneStatuses = statuses[c.key] ?? [];
    const sprite = c.creatureId ? index.creatureById.get(c.creatureId)?.sprite ?? null : null;

    let floatInfo: LaneFloatInfo | null = null;
    if (isTarget || (beat.targetKey === c.key)) floatInfo = targetFloat(beat);
    else if (isActor && !beat.targetKey) floatInfo = actorFloatInfo;

    const animKey = involved ? `${beat.seq}-${motion || beat.kind}` : 'idle';
    return (
      <div
        key={c.key}
        className={[
          'replay-unit',
          `is-${c.side}`,
          klassClass(c.klass),
          isActor ? 'is-actor' : '',
          isTarget ? 'is-target' : '',
          dead ? 'is-dead' : '',
          c.isBoss ? 'is-boss' : '',
          c.isProxy ? 'is-proxy' : '',
          c.isDummy ? 'is-dummy' : '',
        ].filter(Boolean).join(' ')}
        data-side={c.side}
        data-unit={c.name}
        data-dead={dead ? 'true' : 'false'}
        aria-label={`${c.name}, ${c.side}, ${dead ? 'defeated' : `${Math.round(hp)} of ${maxHp} HP`}`}
      >
        <div className="replay-unit-art">
          <div key={animKey} className={`replay-unit-motion ${motion}`.trim()}>
            <UnitArt c={c} sprite={sprite} />
          </div>
          {dead && (
            <span className="replay-unit-kia" aria-hidden="true">
              <Skull size={18} />
            </span>
          )}
          {c.isBoss && !c.isDummy && (
            <span className="replay-crown" aria-label="Boss">
              <Crown size={12} aria-hidden="true" />
            </span>
          )}
          {floatInfo && (
            <span
              key={`float-${beat.seq}-${c.key}`}
              className={`replay-float is-${floatInfo.tone}${floatInfo.crit ? ' is-crit' : ''}`}
            >
              {floatInfo.statusId && (
                <GameIcon kind="status" id={floatInfo.statusId} size={16} animate="idle" title={prettifyStatus(floatInfo.statusId)} />
              )}
              <span>{floatInfo.text}</span>
            </span>
          )}
        </div>
        <div className="replay-unit-name">{c.name}</div>
        <div
          className="replay-hp"
          role="img"
          aria-label={`${c.name} health ${formatNumber(Math.round(hp))} of ${formatNumber(maxHp)}`}
        >
          <span className="replay-hp-fill" style={{ width: `${dead ? 0 : pct}%` }} />
        </div>
        <div className="replay-unit-meta">
          {dead ? (
            <>
              <span className="replay-unit-tag is-dead">Defeated</span>
              <span className="replay-unit-tag is-dead">HP 0</span>
            </>
          ) : (
            <>
              <span className="replay-unit-tag">{c.klass || 'Unknown'}</span>
              {c.isDummy && <span className="replay-unit-tag is-dummy">Dummy</span>}
              {c.isProxy && <span className="replay-unit-tag is-proxy">Proxy</span>}
              {c.level != null && <span className="replay-unit-tag">Lv {formatNumber(c.level)}</span>}
            </>
          )}
        </div>
        {laneStatuses.length > 0 && !dead && (
          <div className="replay-statuses" aria-label={`${c.name} statuses`}>
            {laneStatuses.map((id) => (
              <GameIcon key={id} kind="status" id={id} size={16} animate="idle" title={prettifyStatus(id)} label={prettifyStatus(id)} />
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      className={`replay-stage${playing ? ' is-playing' : ''}${isPartial ? ' is-partial' : ''} ${className}`.trim()}
      style={{ '--replay-beat-ms': `${beatMs}ms` } as CSSProperties}
      data-beat-seq={beat.seq}
      data-beat-index={safeIndex}
      data-turn={beat.turn}
      data-kind={beat.kind}
      data-enemy-phase={beat.enemyPhase ? 'true' : 'false'}
      data-truncated={isPartial ? 'true' : 'false'}
    >
      <div className="replay-stage-top">
        <span className={`replay-turn-chip${beat.enemyPhase ? ' is-enemy' : ''}`}>
          <span className="sr-only">Simulated </span>Turn <strong>{beat.turn}</strong><span> of {turnsTotal}</span>
        </span>
        {waveTotal > 1 && (
          <span className="replay-wave-chip">Wave {activeWave != null ? activeWave + 1 : 1}/{waveTotal}</span>
        )}
        {isPartial && (
          <InfoTip
            plain
            content="Trace hit the event cap; later events are not captured. The outcome banner shows the true result."
            label="Partial trace snapshot details"
            triggerClassName="replay-partial-chip"
          >
            Partial snapshot
          </InfoTip>
        )}
        <OrderPips plan={plan} beat={beat} />
        <InfoTip
          plain
          content={
            plan.rngMode === 'best'
              ? 'Best-case simulated run (random procs on).'
              : plan.rngMode === 'worst'
                ? 'Worst-case simulated run (random procs off).'
                : 'Expected simulated run (random effects weighted by chance).'
          }
          label="Replay mode details"
          className="replay-run-tip"
          triggerClassName="replay-run-chip"
        >
          {plan.rngMode === 'best' ? 'Best case' : plan.rngMode === 'worst' ? 'Worst case' : 'Expected'}
        </InfoTip>
      </div>

      {beat.enemyPhase && (
        <div className="replay-turn-boundary" role="note">
          <span className="replay-turn-boundary-tag">Enemy turn {beat.turn}</span>
          <span className="replay-turn-boundary-text"><GlossaryText text={beat.label} /></span>
          {beat.approx && (
            <span className="replay-approx-dot">
              <i aria-hidden="true" />
              Approx
            </span>
          )}
        </div>
      )}

      <div className="replay-arena">
        <div className="replay-fx-layer" aria-hidden="true">
          <AtlasFxLayer
            beat={beat}
            plan={plan}
            playing={playing}
            fallback={<StageFx beat={beat} plan={plan} />}
          />
        </div>
        <div className="replay-side is-ally" aria-label="Allies">
          {allyLanes.map(renderUnit)}
        </div>
        <div className="replay-center" aria-hidden="true">
          {centerFloatInfo && (
            <span
              key={`center-float-${beat.seq}`}
              className={`replay-float is-center is-${centerFloatInfo.tone}${centerFloatInfo.crit ? ' is-crit' : ''}`}
            >
              {centerFloatInfo.statusId && (
                <GameIcon kind="status" id={centerFloatInfo.statusId} size={16} animate="idle" title={prettifyStatus(centerFloatInfo.statusId)} />
              )}
              <span>{centerFloatInfo.text}</span>
            </span>
          )}
        </div>
        <div className="replay-side is-enemy" aria-label="Enemies">
          {enemyLanes.map(renderUnit)}
        </div>
      </div>

      {beat.causalKind && beat.note && (
        <div className="replay-causal" role="note" aria-label={`Control effect: ${beat.note}`}>
          <span className={`replay-causal-bubble is-${beat.causalKind}`}>
            <GameIcon
              kind="status"
              id={beat.causalKind}
              size={15}
              animate="idle"
              title={beat.causalKind === 'confused' ? 'Confused' : 'Blinded'}
            />
            <span>{<GlossaryText text={beat.note} />}</span>
          </span>
        </div>
      )}

      <div className="replay-stage-foot">
        <span className={`replay-kind-chip is-${beat.tone}`}>{kindLabel(beat.kind)}</span>
        {beat.actorSide === 'enemy' && <span className="replay-side-tag is-enemy">Enemy</span>}
        {beat.actorSide === 'ally' && <span className="replay-side-tag is-ally">Ally</span>}
        <span className="replay-beat-narration" aria-live="polite"><GlossaryText text={beat.label} /></span>
        {beat.approx && !beat.enemyPhase && (
          <span className="replay-approx-dot">
            <i aria-hidden="true" />
            Approx modeling
          </span>
        )}
        <span className="replay-event-pos">Event {safeIndex + 1} / {beats.length}</span>
      </div>
    </div>
  );
}

export default ReplayStage;
