// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

function readSource(rel: string): string {
  return fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
}

describe('replay presentation wiring', () => {
  it('ReplayControls has truthful turn labels and no "1-turn clear" copy', () => {
    const src = readSource('./ReplayControls.tsx');
    expect(src).not.toContain('1-turn clear');
    expect(src).not.toContain('resolved in Turn 1');
    expect(src).toContain('of {turnsTotal}');
    expect(src).toContain('All {n} event');
    expect(src).toContain('replay-tl-enemy-mark');
    expect(src).toContain('Enemy turn');
    expect(src).toContain('Partial trace');
  });

  it('ReplayStage marks defeated units, enemy turns/casts, causal notes and partial traces', () => {
    const src = readSource('./ReplayStage.tsx');
    expect(src).toContain('replay-unit-kia');
    expect(src).toContain('Defeated');
    expect(src).toContain('HP 0');
    expect(src).toContain('replay-turn-boundary');
    expect(src).toContain('Enemy turn {beat.turn}');
    expect(src).toContain('replay-causal-bubble');
    expect(src).toContain('replay-partial-chip');
    expect(src).toContain('Partial snapshot');
    expect(src).toContain('Wave {activeWave');
    expect(src).toContain('kindLabel(beat.kind)');
  });

  it('ReplayPanel renders the mode-aware outcome banner, truncation banner and Load full log', () => {
    const src = readSource('./ReplayPanel.tsx');
    expect(src).toContain('buildReplayOutcome');
    expect(src).toContain('replayTruncationMessage');
    expect(src).toContain('replay-outcome');
    expect(src).toContain('replay-outcome-obj');
    expect(src).toContain('replay-outcome-mode');
    expect(src).toContain('replay-trunc');
    expect(src).toContain('Load full log');
    expect(src).toContain('Loading full log');
    expect(src).toContain('onLoadFullTrace');
    expect(src).toContain('totalTurns={outcomeInfo?.totalTurns}');
  });

  it('direct ReplayPage restores run context and passes full-log loading', () => {
    const src = readSource('./ReplayPage.tsx');
    expect(src).toContain('resolveReplayRouteOptions');
    expect(src).toContain('encodeRunOptionsParam');
    expect(src).toContain('Run context preserved');
    expect(src).toContain('onLoadFullTrace={loadFullTrace}');
    expect(src).toContain("evaluateBuild(build, data, index, options, 'numbers')");
  });

  it('Numbers labels the objective chip as Expected-only and removes duplicate Compare links', () => {
    const src = readSource('../NumbersPage.tsx');
    expect(src).toContain('Expected run');
    expect(src).toContain('numbers-objective-scope');
    expect(src).toContain('Compare this scenario');
    expect(src).toContain('Open full-page replay');
    expect(src).toContain('onLoadFullTrace={loadFullReplayTrace}');
    expect(src).toContain('writeStoredNumbersRun');
    // Footer no longer duplicates the workspace/top Compare link.
    const footerStart = src.indexOf('numbers-foot-links');
    expect(footerStart).toBeGreaterThan(0);
    const footer = src.slice(footerStart, footerStart + 600);
    expect(footer).not.toContain('/compare');
    // Only one contextual Compare link remains in the Numbers page body.
    expect((src.match(/to=\{compareInScenarioPath\}/g) ?? []).length).toBe(1);
    expect(src).not.toContain('to={`/build/${build.id}/compare`}');
  });

  it('ComparePage consolidates replay launches and wires the shared modal loader', () => {
    const src = readSource('../ComparePage.tsx');
    expect(src).toContain('onLoadFullTrace={loadCompareFullTrace}');
    expect(src).toContain('cardIsLeaderReplay');
    expect(src).toContain('SIM_TRACE_FULL_MAX_EVENTS');
    // Leader card hides its duplicate Replay button; verdict banner owns the leader Replay.
    expect(src).toContain('{!cardIsLeaderReplay && (');
  });

  it('Numbers hero StatTiles never forward native title props to DOM', () => {
    const src = readSource('../NumbersPage.tsx');
    const tiles = src.match(/<StatTile[\s\S]*?\n\s*\/>/g) ?? [];
    expect(tiles.length).toBeGreaterThanOrEqual(5);
    for (const tile of tiles) {
      expect(tile).not.toMatch(/\btitle=/);
      expect(tile).toContain('<InfoTip');
    }
    expect(src).not.toContain('title={`Credited');
    expect(src).not.toContain('title="Worst-case floor');
  });

  it('reduced motion still disables replay fx/spin and mobile dead labels stay visible', () => {
    const css = readSource('./replay.css');
    expect(css).toContain('.replay-outcome');
    expect(css).toContain('.replay-trunc');
    expect(css).toContain('.replay-unit-kia');
    expect(css).toContain('.replay-unit.is-dead .replay-unit-meta { display: flex; }');
    expect(css).toContain('prefers-reduced-motion: reduce');
    expect(css).toContain('min-height: 44px');
  });
});
