import type { ReplayBeat, ReplayLane, ReplayPlan } from './plan';

/* ==========================================================================
 * Trace-truth visual summaries for Replay / Numbers / Compare charts.
 * Everything here is derived from the replay plan built for the selected trace
 * (Expected / Best / Worst) — no invented values, no synthetic smoothing.
 * ========================================================================== */

export interface InsightTurnHp {
  turn: number;
  allyPct: number;
  enemyPct: number;
}

export interface InsightTurnDamage {
  turn: number;
  dealt: number;
  taken: number;
}

export interface InsightActorDamage {
  key: string;
  name: string;
  side: 'ally' | 'enemy';
  klass: string;
  slot: number | null;
  amount: number;
  pct: number;
}

export interface InsightSourceDamage {
  key: string;
  label: string;
  kind: string;
  amount: number;
  pct: number;
}

export interface InsightDamageKind {
  kind: 'attack' | 'spell' | 'dot' | 'indirect' | 'other';
  label: string;
  amount: number;
  pct: number;
}

export interface InsightTurnStatuses {
  turn: number;
  ally: number;
  enemy: number;
}

export interface ReplayInsights {
  hasTrace: boolean;
  truncated: boolean;
  turns: number[];
  hpByTurn: InsightTurnHp[];
  turnDamage: InsightTurnDamage[];
  damageByActor: InsightActorDamage[];
  damageBySource: InsightSourceDamage[];
  damageByKind: InsightDamageKind[];
  statusesByTurn: InsightTurnStatuses[];
  totals: {
    damageDealt: number;
    damageTaken: number;
    healing: number;
    barrier: number;
    statusApps: number;
    statusTicks: number;
    triggers: number;
    crits: number;
    dodges: number;
    allyDeaths: number;
    enemyDeaths: number;
  };
}

const KIND_LABELS: Record<InsightDamageKind['kind'], string> = {
  attack: 'Attack',
  spell: 'Spell',
  dot: 'Status tick',
  indirect: 'Indirect',
  other: 'Other',
};

function kindGroupOf(beat: ReplayBeat): InsightDamageKind['kind'] {
  switch (beat.kind) {
    case 'attack':
    case 'crit':
      return 'attack';
    case 'cast':
      return 'spell';
    case 'statusTick':
      return 'dot';
    case 'other':
      return 'indirect';
    default:
      return 'other';
  }
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function lanePctAtTurn(lane: ReplayLane, turn: number): number {
  const maxHp = Math.max(1, lane.combatant.maxHp);
  let pct = (lane.combatant.startHp / maxHp) * 100;
  for (const p of lane.hpPoints) {
    if (p.turn > turn) break;
    pct = p.pct;
  }
  if (!Number.isFinite(pct)) return 100;
  return Math.max(0, Math.min(100, pct));
}

function firstSeenTurn(lane: ReplayLane, beats: ReplayBeat[]): number {
  let first = Number.POSITIVE_INFINITY;
  for (const p of lane.hpPoints) if (p.turn < first) first = p.turn;
  for (const m of lane.markers) if (m.turn < first) first = m.turn;
  if (Number.isFinite(first)) return first;
  for (const b of beats) {
    if (b.actorKey === lane.key || b.targetKeys.includes(lane.key)) {
      if (b.turn < first) first = b.turn;
      break;
    }
  }
  return Number.isFinite(first) ? first : 1;
}

function labelForBeat(beat: ReplayBeat): string {
  const raw = (beat.spellName || beat.source || beat.action || '').trim();
  if (raw) return raw;
  switch (beat.kind) {
    case 'attack': return 'Basic attack';
    case 'cast': return 'Spell cast';
    case 'statusTick': return 'Status tick';
    case 'other': return 'Indirect damage';
    default: return beat.kind;
  }
}

export function buildReplayInsights(plan: ReplayPlan): ReplayInsights {
  const beats = plan.beats;
  const beatsByKey = new Map(plan.combatants.map((c) => [c.key, c]));
  const turns = plan.turns.length > 0
    ? plan.turns.map((t) => t.turn)
    : [...new Set(beats.map((b) => b.turn))].sort((a, b) => a - b);
  const hasTrace = beats.length > 0;

  const stats = plan.stats;
  const totals = {
    damageDealt: stats.damageDealt,
    damageTaken: stats.damageTaken,
    healing: stats.healing,
    barrier: stats.barrierGranted,
    statusApps: stats.statusApplications,
    statusTicks: stats.statusTicks,
    triggers: stats.triggers,
    crits: stats.crits,
    dodges: stats.dodges,
    allyDeaths: stats.allyDeaths,
    enemyDeaths: stats.enemyDeaths,
  };

  if (!hasTrace) {
    return {
      hasTrace: false,
      truncated: plan.truncated,
      turns,
      hpByTurn: [],
      turnDamage: [],
      damageByActor: [],
      damageBySource: [],
      damageByKind: [],
      statusesByTurn: [],
      totals,
    };
  }

  // --- HP curves: average lane HP % by turn (only lanes that have appeared) ---
  const allyLanes = plan.lanes.filter((l) => l.combatant.side === 'ally');
  const enemyLanes = plan.lanes.filter((l) => l.combatant.side === 'enemy');
  const firstSeen = new Map<string, number>();
  for (const lane of plan.lanes) firstSeen.set(lane.key, firstSeenTurn(lane, beats));
  const avgSide = (lanes: ReplayLane[], turn: number, includeUnseen: boolean): number => {
    if (lanes.length === 0) return 100;
    let sum = 0;
    let count = 0;
    for (const lane of lanes) {
      if (!includeUnseen && (firstSeen.get(lane.key) ?? 1) > turn) continue;
      sum += lanePctAtTurn(lane, turn);
      count += 1;
    }
    if (count === 0) return 100;
    return round1(sum / count);
  };
  const hpByTurn: InsightTurnHp[] = turns.map((turn) => ({
    turn,
    allyPct: avgSide(allyLanes, turn, true),
    enemyPct: avgSide(enemyLanes, turn, false),
  }));

  // --- Per-turn damage, actor / source / kind contribution ---
  const turnDealt = new Map<number, number>();
  const turnTaken = new Map<number, number>();
  const actorAmount = new Map<string, number>();
  const sourceAmount = new Map<string, { label: string; kind: string; amount: number }>();
  const kindAmount: Record<InsightDamageKind['kind'], number> = {
    attack: 0, spell: 0, dot: 0, indirect: 0, other: 0,
  };

  for (const beat of beats) {
    if (!beat.isDamage || beat.amount == null || beat.amount <= 0) continue;
    const amount = beat.amount;
    const targetSide = beat.targetSide ?? (beat.actorSide === 'ally' ? 'enemy' : beat.actorSide === 'enemy' ? 'ally' : null);
    if (targetSide === 'enemy') turnDealt.set(beat.turn, (turnDealt.get(beat.turn) ?? 0) + amount);
    else if (targetSide === 'ally') turnTaken.set(beat.turn, (turnTaken.get(beat.turn) ?? 0) + amount);

    if (beat.actorKey && (beat.actorSide === 'ally' || beat.actorSide === 'enemy')) {
      actorAmount.set(beat.actorKey, (actorAmount.get(beat.actorKey) ?? 0) + amount);
    }
    const label = labelForBeat(beat);
    const sourceKey = `${kindGroupOf(beat)}|${label}`;
    const prevSource = sourceAmount.get(sourceKey);
    if (prevSource) prevSource.amount += amount;
    else sourceAmount.set(sourceKey, { label, kind: KIND_LABELS[kindGroupOf(beat)], amount });
    kindAmount[kindGroupOf(beat)] += amount;
  }

  const turnDamage: InsightTurnDamage[] = turns.map((turn) => ({
    turn,
    dealt: Math.round(turnDealt.get(turn) ?? 0),
    taken: Math.round(turnTaken.get(turn) ?? 0),
  }));

  const actorTotal = [...actorAmount.values()].reduce((a, b) => a + b, 0);
  const damageByActor: InsightActorDamage[] = [...actorAmount.entries()]
    .map(([key, amount]) => {
      const c = beatsByKey.get(key);
      return {
        key,
        name: c?.name ?? key,
        side: (c?.side ?? 'ally') as 'ally' | 'enemy',
        klass: c?.klass ?? '',
        slot: c?.slot ?? null,
        amount: Math.round(amount),
        pct: actorTotal > 0 ? round1((amount / actorTotal) * 100) : 0,
      };
    })
    .sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name));

  const sourceTotal = [...sourceAmount.values()].reduce((a, b) => a + b.amount, 0);
  const damageBySource: InsightSourceDamage[] = [...sourceAmount.entries()]
    .map(([key, row]) => ({
      key,
      label: row.label,
      kind: row.kind,
      amount: Math.round(row.amount),
      pct: sourceTotal > 0 ? round1((row.amount / sourceTotal) * 100) : 0,
    }))
    .sort((a, b) => b.amount - a.amount || a.label.localeCompare(b.label))
    .slice(0, 8);

  const kindTotal = Object.values(kindAmount).reduce((a, b) => a + b, 0);
  const damageByKind: InsightDamageKind[] = (['attack', 'spell', 'dot', 'indirect', 'other'] as const)
    .map((kind) => ({
      kind,
      label: KIND_LABELS[kind],
      amount: Math.round(kindAmount[kind]),
      pct: kindTotal > 0 ? round1((kindAmount[kind] / kindTotal) * 100) : 0,
    }))
    .filter((row) => row.amount > 0);

  // --- Active statuses at the end of each turn (apply/expire/clear events) ---
  const active = new Set<string>();
  const statusesByTurn: InsightTurnStatuses[] = [];
  let cursor = 0;
  for (const turn of turns) {
    while (cursor < beats.length && beats[cursor]!.turn <= turn) {
      const beat = beats[cursor]!;
      for (const ev of beat.statusEvents) {
        if (ev.action === 'clear' || ev.statusId === '*') {
          const prefix = `${ev.laneKey}|`;
          for (const id of [...active]) if (id.startsWith(prefix)) active.delete(id);
          continue;
        }
        const id = `${ev.laneKey}|${ev.statusId}`;
        if (ev.action === 'apply') active.add(id);
        else if (ev.action === 'expire') active.delete(id);
      }
      cursor += 1;
    }
    let ally = 0;
    let enemy = 0;
    for (const id of active) {
      const laneKey = id.split('|')[0] ?? '';
      const c = beatsByKey.get(laneKey);
      if (!c) continue;
      if (c.side === 'ally') ally += 1;
      else if (c.side === 'enemy') enemy += 1;
    }
    statusesByTurn.push({ turn, ally, enemy });
  }

  return {
    hasTrace: true,
    truncated: plan.truncated,
    turns,
    hpByTurn,
    turnDamage,
    damageByActor,
    damageBySource,
    damageByKind,
    statusesByTurn,
    totals,
  };
}
