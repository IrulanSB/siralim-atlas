// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppData } from './types';
import {
  detectImportInput, looksLikeBuildShareInput, looksLikeMacroShareInput, looksLikeSiralimExportInput,
  looksLikeSiralimPlannerInput, plannerImportBuildName,
} from './importDetect';
import { encodeMacroShare } from './macroShare';
import { importFromSiralimPlanner } from './siralimPlannerImport';
import { encodeBuild } from './codec';
import { createEmptyBuild } from './build';

function readShard<T>(name: string): T {
  const url = new URL(`../../public/data/${name}.json`, import.meta.url);
  return JSON.parse(fs.readFileSync(url, 'utf8')) as T;
}

const data = {
  meta: readShard<AppData['meta']>('meta'),
  creatures: readShard<AppData['creatures']>('creatures'),
  traits: readShard<AppData['traits']>('traits'),
  specs: readShard<AppData['specs']>('specs'),
  perks: readShard<AppData['perks']>('perks'),
  relics: readShard<AppData['relics']>('relics'),
  rules: readShard<AppData['rules']>('rules'),
} as unknown as AppData;

const PLANNER_SAMPLE = 'https://berated-bert.github.io/siralim-planner/?b=2788f563ce507b8ec7_______________&s=DE&a=DEA&r=el______';
const MACRO = {
  id: 'macro_a',
  name: 'Opening Turn',
  lines: [{ testGroupId: 'this-creature', conditionId: 'health-gt', conditionParam: '20', actionId: 'attack', actionParam: 'random-enemy' }],
};
const MACRO_TEXT = 'Opening Turn\nIf this creature has > 20% Health, attack a random enemy';

describe('Home import detection precedence', () => {
  it('detects full Siralim Planner links and bare ?b= queries before other formats', () => {
    expect(detectImportInput(PLANNER_SAMPLE).kind).toBe('planner');
    expect(detectImportInput(`?b=2788f563ce507b8ec7_______________&s=DE`).kind).toBe('planner');
    expect(detectImportInput('b=2788f563ce507b8ec7_______________').kind).toBe('planner');
    expect(looksLikeSiralimPlannerInput('https://berated-bert.github.io/siralim-planner/?b=broken&s=ZZ')).toBe(true);
    expect(detectImportInput('https://berated-bert.github.io/siralim-planner/?b=broken&s=ZZ').kind).toBe('planner');
    expect(looksLikeSiralimPlannerInput('https://example.com/siralim-planner/?b=abc')).toBe(false);
    expect(looksLikeSiralimPlannerInput('https://example.com/?b=abc')).toBe(false);
  });

  it('detects SAM1 macro codes/links before build formats', () => {
    const code = encodeMacroShare(MACRO);
    expect(looksLikeMacroShareInput(code)).toBe(true);
    expect(detectImportInput(code).kind).toBe('macro-share');
    expect(detectImportInput(`https://atlas.example/#/macro/import/${code}`).kind).toBe('macro-share');
    expect(detectImportInput(`https://atlas.example/?code=${code}`).kind).toBe('macro-share');
  });

  it('keeps SA1 build codes/links and JSON on the build flow', () => {
    const code = encodeBuild(createEmptyBuild('test'));
    expect(code.startsWith('SA1')).toBe(true);
    expect(looksLikeBuildShareInput(code)).toBe(true);
    expect(detectImportInput(code).kind).toBe('build-code');
    expect(detectImportInput(`https://atlas.example/#/import/${code}`).kind).toBe('build-code');
    expect(detectImportInput('{"version":1,"builds":[]}').kind).toBe('build-json');
    expect(detectImportInput('  { "name": "x" }').kind).toBe('build-json');
  });

  it('classifies pasted Copy-Macro text vs in-game guide text vs junk', () => {
    expect(detectImportInput(MACRO_TEXT).kind).toBe('macro-text');
    expect(detectImportInput(`# comment\n\n${MACRO_TEXT}`).kind).toBe('macro-text');
    expect(detectImportInput('If this creature has > 20% Health, attack a random enemy').kind).toBe('unknown');
    expect(detectImportInput('If this creature has > 20% Health, attack a random enemy\nIf this creature has < 50% Health, defend').kind).toBe('in-game-text');
    expect(detectImportInput('Macros let you automate combat.\nEach macro can hold many lines.').kind).toBe('in-game-text');
    // In-game guide prose that happens to contain an "If …" sentence is not Copy-Macro text.
    expect(detectImportInput([
      'Parts of a Macro',
      'For example, one line might read "If this creature has > 20% Health, attack a random enemy".',
      'If any one line returns a positive result, the creature will perform the action.',
    ].join('\n')).kind).toBe('in-game-text');
    expect(detectImportInput('some random single line').kind).toBe('unknown');
    expect(detectImportInput('   ').kind).toBe('empty');
    expect(detectImportInput('').kind).toBe('empty');
  });

  it('detects Siralim in-game export pastes after macro text and before generic in-game text', () => {
    const flatSample = '========== CHARACTER ========== Iru, Animator Achievement Points: 514 / 5285 (9%) ========== CREATURES ========== Level 611 Animatus Personality: Clever Artifact: Staff (Empty Trait Slot) Death Blossom (Empty Nether Slot) Spell Gems: Rapture Death Blossom Relic: Triumvir (Rank 10)';
    const labelledOnly = 'Level 3 Animatus\nPersonality: Clever\nInnate Trait: Brilliant Creation\nSpell Gems: Rapture';
    expect(looksLikeSiralimExportInput(flatSample)).toBe(true);
    expect(detectImportInput(flatSample).kind).toBe('siralim-export');
    expect(detectImportInput(labelledOnly).kind).toBe('siralim-export');
    expect(detectImportInput('========== CREATURES ========== anything').kind).toBe('siralim-export');
    expect(detectImportInput('========== CHARACTER ==========').kind).toBe('siralim-export');
    expect(detectImportInput('Spell Gems: Rapture\nInnate Trait: Brilliant Creation').kind).toBe('siralim-export');
    // Malformed / non-export text keeps the existing fallbacks.
    expect(detectImportInput('Spell Gems are crafted at Rhea.\nInnate Trait text is shown in the Codex.').kind).toBe('in-game-text');
    expect(detectImportInput('Spell Gems are crafted at Rhea.').kind).toBe('unknown');
    // Earlier branches (Planner, SAM1, JSON, SA1, Copy-Macro) keep precedence.
    expect(detectImportInput(PLANNER_SAMPLE).kind).toBe('planner');
    expect(detectImportInput(encodeMacroShare(MACRO)).kind).toBe('macro-share');
    expect(detectImportInput('{"version":1,"builds":[]}').kind).toBe('build-json');
    expect(detectImportInput(encodeBuild(createEmptyBuild('test'))).kind).toBe('build-code');
    expect(detectImportInput(`${MACRO_TEXT}\nSpell Gems: Rapture\nInnate Trait: Brilliant Creation`).kind).toBe('macro-text');
  });

  it('derives the Planner import build name from the preview spec', () => {
    const res = importFromSiralimPlanner(PLANNER_SAMPLE, data);
    expect(res.ok).toBe(true);
    expect(plannerImportBuildName(res.preview)).toBe('Planner import — Defiler');
    expect(plannerImportBuildName(null)).toBe('Planner import — Unknown spec');
    expect(plannerImportBuildName({ specializationName: null })).toBe('Planner import — Unknown spec');
  });
});
