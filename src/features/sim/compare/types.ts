import type { CompareColumn, MetricRow, SourceComparison } from '../../../lib/compareReport';
import type { CompareScenarioOutcome } from '../../../lib/sim/compareEvaluate';
import type { ResolvedCompareScenarioPick } from '../../../lib/sim/compareScenarios';

/** Everything the arena panel needs for one resolved benchmark scenario. */
export interface ScenarioPanelData {
  pick: ResolvedCompareScenarioPick;
  columns: CompareColumn[];
  rows: MetricRow[];
  outcome: CompareScenarioOutcome;
  isClear: boolean;
  pendingIndices: number[];
  sourceComparison: SourceComparison;
  targetHp: number | null;
}

export type CompareDetailsSection = 'why' | 'fairness' | 'lineup' | 'upgrades' | 'build';

export type CompareDrawerState =
  | { kind: 'scenarios' }
  | { kind: 'details'; section: CompareDetailsSection; buildIndex?: number }
  | null;

export interface ReplayLoadingState {
  /** `${pickKey}|${entryKey}` */
  key: string;
  entryKey: string;
  pickKey: string;
}

export interface ReplayViewState {
  result: import('../../../lib/sim/types').SimResult;
  buildName: string;
  scenarioLabel: string;
  entryKey: string;
  pickKey: string;
}
