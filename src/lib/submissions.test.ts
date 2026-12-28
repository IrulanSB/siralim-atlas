// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  COMMENTARY_FIELD_LABELS, MAX_RECEIPTS, MAX_RECEIPT_SNAPSHOTS, RECEIPTS_STORAGE_KEY, SUBMISSION_COMMENTARY_FIELDS,
  SUBMISSION_FORMAT, SUBMISSION_FORMAT_VERSION, SUBMISSION_LIMITS, SUBMISSION_TAGS, SUBMIT_DRAFTS_STORAGE_KEY,
  addReceipt, applySlotNotesOverlay, approvedRevisionTargets, buildAtlasSubmissionMeta, buildAtlasSubmissionRequest,
  buildFingerprint, buildSubmissionHash, buildSubmissionPacket, canonicalizeBuildForSubmission,
  checkIssueUrl, checkPlannerUrl, checkPublicUrl, clearDraftMeta, clearDraftMetaForBuild, detectBuildRevisionTarget,
  diffSubmissionAgainstShared, effectiveReceiptStatus, emptySubmissionDraft, findApprovedSharedBuildForReceipts,
  findDuplicateSharedBuild, findInReviewDuplicateReceipt, formatPacketJson, isPristineEmptySlot, isSubmissionId,
  loadDraftMeta, loadDraftMetaForBuild, loadReceipts, makeSubmissionId, mergeReceiptWithSubmission,
  normalizeContentWarnings, packetByteLength, receiptFromAtlasSubmission, receiptFromPacket, receiptStatus,
  receiptStatusLabel, receiptViewRef, removeReceipt, resolveRevisionTargetByRef, resolveSubmissionSource,
  saveDraftMeta, saveDraftMetaForBuild, saveReceipt, saveReceipts, sharedBuildsList, sharedBuildViewHref, sharedPageUrl,
  slugHintFor, slugifySubmission, submissionStatusForSavedBuild, updateReceipt, validateSubmissionDraft,
  type ReceiptStorage, type SharedBuildLike, type SubmissionDraft, type SubmissionPacket, type SubmissionReceipt,
} from './submissions';
import { createEmptyBuild, validateBuild } from './build';
import { encodeBuild } from './codec';
import { buildIndexes } from './data';
import type { AppData, Build, DataIndexes } from './types';

function readShard<T>(name: string): T {
  const url = new URL(`../../public/data/${name}.json`, import.meta.url);
  return JSON.parse(fs.readFileSync(url, 'utf8')) as T;
}

const data: AppData = {
  meta: readShard<AppData['meta']>('meta'),
  creatures: readShard<AppData['creatures']>('creatures'),
  traits: readShard<AppData['traits']>('traits'),
  materials: readShard<AppData['materials']>('materials'),
  spells: readShard<AppData['spells']>('spells'),
  specs: readShard<AppData['specs']>('specs'),
  perks: readShard<AppData['perks']>('perks'),
  relics: readShard<AppData['relics']>('relics'),
  cards: readShard<AppData['cards']>('cards'),
  artifactMods: readShard<AppData['artifactMods']>('artifactMods'),
  gemProps: readShard<AppData['gemProps']>('gemProps'),
  reference: readShard<AppData['reference']>('reference'),
  rules: readShard<AppData['rules']>('rules'),
  sharedBuilds: readShard<AppData['sharedBuilds']>('sharedBuilds'),
  scenarios: readShard<AppData['scenarios']>('scenarios'),
};
const index: DataIndexes = buildIndexes(data);

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------
function sixCreatureBuild(name = 'Cleric Angel Wall'): Build {
  const b = createEmptyBuild(data.meta.snapshot, name);
  b.specializationId = 'spec:cleric';
  data.creatures.slice(0, 6).forEach((c, i) => { b.party[i].creatureId = c.id; });
  return b;
}

function warningBuild(): Build {
  const b = sixCreatureBuild('Cleric Warning Build');
  b.party[0].artifact.tier = 2; // content without type -> warning, no error
  return b;
}

function illegalBuild(): Build {
  const b = sixCreatureBuild('Illegal Artifact Tier');
  b.party[0].artifact.typeId = 'shield';
  b.party[0].artifact.tier = 0; // error: artifact tier out of range
  return b;
}

const STRATEGY = 'Open with the Cleric shield buffs, keep the party topped up, and let the fused attackers grind down each realm boss while protecting the healer.';

function validDraft(overrides: Partial<SubmissionDraft> = {}): SubmissionDraft {
  return {
    ...emptySubmissionDraft(),
    build: sixCreatureBuild(),
    title: 'Cleric Angel Wall',
    credit: 'Test Player',
    stage: 'story',
    rd: '60',
    tags: ['beginner-friendly', 'tanky'],
    summary: 'A sturdy Life party that keeps the team alive through story realms.',
    strategy: STRATEGY,
    plannerUrl: 'https://berated-bert.github.io/siralim-planner/#abc',
    sourceUrl: 'https://example.com/posts/123',
    experimental: false,
    ...overrides,
  };
}

interface MemoryStorage extends ReceiptStorage {
  data: Record<string, string>;
}

function memoryStorage(initial: Record<string, string> = {}): MemoryStorage {
  const store: MemoryStorage = {
    data: { ...initial },
    getItem(key: string) { return Object.prototype.hasOwnProperty.call(store.data, key) ? store.data[key] : null; },
    setItem(key: string, value: string) { store.data[key] = String(value); },
  };
  return store;
}

function copyBuild(build: Build): Build {
  return JSON.parse(JSON.stringify(build)) as Build;
}

const FIXED_NOW = new Date('2026-12-20T12:34:56.000Z');

// ===========================================================================
// Fixture sanity
// ===========================================================================
describe('fixtures', () => {
  it('ships a legal six-creature build and a warning-only build', () => {
    const legal = validateBuild(sixCreatureBuild(), data, index);
    expect(legal.filter((i) => i.severity !== 'info')).toEqual([]);
    const warned = validateBuild(warningBuild(), data, index);
    expect(warned.filter((i) => i.severity === 'error')).toEqual([]);
    expect(warned.some((i) => i.severity === 'warning' && i.id === 'slot-1-artifact-no-type')).toBe(true);
    const bad = validateBuild(illegalBuild(), data, index);
    expect(bad.some((i) => i.severity === 'error' && i.id === 'slot-1-artifact-tier')).toBe(true);
  });
});

// ===========================================================================
// Packet validation and building
// ===========================================================================
describe('validateSubmissionDraft / buildSubmissionPacket', () => {
  it('accepts a complete legal draft and builds a format-versioned packet', () => {
    const draft = validDraft();
    const pre = validateSubmissionDraft(draft, data, index);
    expect(pre.ok).toBe(true);
    expect(pre.blockers).toEqual([]);
    expect(pre.fieldErrors).toEqual({});
    expect(pre.errorCount).toBe(0);
    expect(pre.warningCount).toBe(0);
    expect(pre.creatures).toBe(6);

    const res = buildSubmissionPacket(draft, data, index, { now: FIXED_NOW, submissionId: 'sub_testfixed0001' });
    expect(res.ok).toBe(true);
    const packet = res.packet!;
    expect(packet.format).toBe(SUBMISSION_FORMAT);
    expect(packet.formatVersion).toBe(SUBMISSION_FORMAT_VERSION);
    expect(packet.submissionId).toBe('sub_testfixed0001');
    expect(packet.submittedAt).toBe('2026-12-20T12:34:56.000Z');
    expect(packet.content.title).toBe('Cleric Angel Wall');
    expect(packet.content.credit).toBe('Test Player');
    expect(packet.content.stage).toBe('story');
    expect(packet.content.rd).toBe(60);
    expect(packet.content.tags).toEqual(['beginner-friendly', 'tanky']);
    expect('license' in packet.content).toBe(false);
    expect('licenseAccepted' in packet.content).toBe(false);
    expect('declarationAccepted' in packet.content).toBe(false);
    expect(packet.content.experimental).toBe(false);
    expect(packet.content.plannerUrl).toBe('https://berated-bert.github.io/siralim-planner/#abc');
    expect(packet.content.sourceUrl).toBe('https://example.com/posts/123');
    expect(packet.content.build.party).toHaveLength(6);
    expect(packet.content.build.party.every((s) => !!s.creatureId)).toBe(true);
    expect(packet.clientChecks).toEqual({
      preflight: { errors: 0, warnings: 0, info: 0, creatures: 6 },
      dataVersion: data.meta.snapshot,
    });
    // JSON round trip
    expect(JSON.parse(formatPacketJson(packet))).toEqual(packet);
  });

  it('allows warnings and records the warning count without blocking', () => {
    const draft = validDraft({ build: warningBuild() });
    const pre = validateSubmissionDraft(draft, data, index);
    expect(pre.ok).toBe(true);
    expect(pre.submittable).toBe(true);
    expect(pre.errorCount).toBe(0);
    expect(pre.warningCount).toBe(1);
    expect(pre.blockers).toEqual([]);
    const res = buildSubmissionPacket(draft, data, index, { now: FIXED_NOW, submissionId: 'sub_warn000001' });
    expect(res.ok).toBe(true);
    expect(res.packet!.clientChecks.preflight.warnings).toBe(1);
    expect(res.packet!.clientChecks.preflight.errors).toBe(0);
  });

  it('keeps builds with hard rule blockers and warnings submittable for the reviewer', () => {
    const blocked = illegalBuild();
    blocked.party[1].artifact.tier = 2; // warning: tier set without artifact type
    const draft = validDraft({ build: blocked });
    const pre = validateSubmissionDraft(draft, data, index);
    expect(pre.submittable).toBe(true);
    expect(pre.ok).toBe(false);
    expect(pre.errorCount).toBeGreaterThan(0);
    expect(pre.warningCount).toBeGreaterThan(0);
    expect(pre.canonicalBuild).not.toBeNull();
    expect(pre.blockers.length).toBeGreaterThan(0);
    expect(pre.blockers.every((b) => b.advisory === true)).toBe(true);
    expect(pre.blockers.some((b) => b.field === 'build' && b.advisory === true)).toBe(true);

    // The canonical build + meta still package into the direct backend request unchanged.
    const request = buildAtlasSubmissionRequest(draft, pre.canonicalBuild!, { supersedes: null });
    expect(request.build.party).toHaveLength(6);
    expect(request.build.party[0].artifact.tier).toBe(0);
    expect(request.meta.title).toBe('Cleric Angel Wall');
    expect(request.meta.era).toBe('story');
    expect('supersedes' in request.meta).toBe(false);

    // Real form requirements still block submission (required field + hard content-policy notes).
    const missingTitle = validateSubmissionDraft(validDraft({ build: blocked, title: '' }), data, index);
    expect(missingTitle.submittable).toBe(false);
    expect(missingTitle.blockers.some((b) => b.field === 'title' && !b.advisory)).toBe(true);
    const badNotes = illegalBuild();
    badNotes.notes = 'Contact player@example.com';
    const notesRes = validateSubmissionDraft(validDraft({ build: badNotes }), data, index);
    expect(notesRes.submittable).toBe(false);
    expect(notesRes.blockers.some((b) => /Build notes/.test(b.message) && !b.advisory)).toBe(true);
  });

  it('is deterministic for fixed now/submissionId and generates distinct ids otherwise', () => {
    const draft = validDraft();
    const opts = { now: FIXED_NOW, submissionId: 'sub_fixed000001' };
    const a = buildSubmissionPacket(draft, data, index, opts);
    const b = buildSubmissionPacket(draft, data, index, opts);
    expect(a.packet).toEqual(b.packet);
    expect(formatPacketJson(a.packet!)).toBe(formatPacketJson(b.packet!));

    const id1 = makeSubmissionId(FIXED_NOW.getTime(), () => 0.123456);
    const id2 = makeSubmissionId(FIXED_NOW.getTime(), () => 0.987654);
    expect(id1).toBe(makeSubmissionId(FIXED_NOW.getTime(), () => 0.123456));
    expect(id1).not.toBe(id2);
    expect(isSubmissionId(id1)).toBe(true);
    expect(isSubmissionId(id2)).toBe(true);
    const generated = buildSubmissionPacket(draft, data, index, { now: FIXED_NOW });
    expect(isSubmissionId(generated.packet!.submissionId)).toBe(true);
  });

  it('blocks missing builds but keeps zero-creature/illegal builds submittable for the reviewer; partial parties pass', () => {
    const noBuild = validateSubmissionDraft(validDraft({ build: null }), data, index);
    expect(noBuild.ok).toBe(false);
    expect(noBuild.submittable).toBe(false);
    expect(noBuild.fieldErrors.build).toMatch(/Choose a saved build/);

    const five = sixCreatureBuild();
    five.party[5].creatureId = null;
    const fiveRes = validateSubmissionDraft(validDraft({ build: five }), data, index);
    expect(fiveRes.ok).toBe(true);
    expect(fiveRes.blockers).toEqual([]);
    expect(fiveRes.creatures).toBe(5);
    expect(fiveRes.errorCount).toBe(0);
    expect(fiveRes.canonicalBuild!.party).toHaveLength(6);
    expect(isPristineEmptySlot(fiveRes.canonicalBuild!.party[5])).toBe(true);
    expect(fiveRes.canonicalBuild!.party[5].gems).toEqual([]);
    const fivePacket = buildSubmissionPacket(validDraft({ build: five }), data, index, { now: FIXED_NOW, submissionId: 'sub_partial005' });
    expect(fivePacket.ok).toBe(true);
    expect(fivePacket.packet!.clientChecks.preflight.creatures).toBe(5);
    expect(fivePacket.packet!.formatVersion).toBe(SUBMISSION_FORMAT_VERSION);
    expect(fivePacket.packet!.formatVersion).toBe(2);
    expect(fivePacket.packet!.content.build.party).toHaveLength(6);

    const one = sixCreatureBuild();
    for (let i = 1; i < 6; i += 1) one.party[i].creatureId = null;
    const oneRes = validateSubmissionDraft(validDraft({ build: one }), data, index);
    expect(oneRes.ok).toBe(true);
    expect(oneRes.creatures).toBe(1);
    const onePacket = buildSubmissionPacket(validDraft({ build: one }), data, index, { now: FIXED_NOW, submissionId: 'sub_partial001' });
    expect(onePacket.ok).toBe(true);
    expect(onePacket.packet!.clientChecks.preflight.creatures).toBe(1);

    const zero = sixCreatureBuild();
    for (const slot of zero.party) slot.creatureId = null;
    const zeroRes = validateSubmissionDraft(validDraft({ build: zero }), data, index);
    expect(zeroRes.ok).toBe(false);
    expect(zeroRes.submittable).toBe(true);
    expect(zeroRes.creatures).toBe(0);
    expect(zeroRes.blockers.some((b) => b.id === 'party-empty' && b.advisory === true)).toBe(true);
    expect(zeroRes.blockers.some((b) => /at least 1 creature/i.test(b.message))).toBe(true);
    expect(zeroRes.blockers.some((b) => /party incomplete/i.test(b.message))).toBe(false);

    // Duplicate creatures are allowed.
    const dup = sixCreatureBuild();
    dup.party[1].creatureId = dup.party[0].creatureId;
    expect(validateSubmissionDraft(validDraft({ build: dup }), data, index).ok).toBe(true);

    // Legality errors on a filled slot still block a partial party.
    const bad = illegalBuild();
    bad.party[5].creatureId = null;
    const badRes = validateSubmissionDraft(validDraft({ build: bad }), data, index);
    expect(badRes.ok).toBe(false);
    expect(badRes.submittable).toBe(true);
    expect(badRes.creatures).toBe(5);
    expect(badRes.errorCount).toBeGreaterThan(0);
    expect(badRes.fieldErrors.build).toMatch(/legality error/);
    expect(badRes.blockers.some((b) => /Artifact tier/.test(b.message) && b.advisory === true)).toBe(true);
    const packetRes = buildSubmissionPacket(validDraft({ build: bad }), data, index, { now: FIXED_NOW });
    expect(packetRes.ok).toBe(false);
    expect(packetRes.packet).toBeNull();
  });

  it('requires pristine empty slots, blocks null slots with content, and rejects relic bearers on empty slots', () => {
    const legalEmpty = sixCreatureBuild();
    legalEmpty.party[5].creatureId = null; // default 3 empty gems and default artifact/nether are pristine
    expect(isPristineEmptySlot(legalEmpty.party[5])).toBe(true);
    expect(validateSubmissionDraft(validDraft({ build: legalEmpty }), data, index).ok).toBe(true);

    const mutations: [string, (slot: Build['party'][number]) => void][] = [
      ['artifact', (s) => { s.artifact.typeId = 'shield'; }],
      ['artifact tier', (s) => { s.artifact.tier = 2; }],
      ['artifact stat slot', (s) => { s.artifact.statSlots[0] = data.artifactMods.find((m) => m.category === 'stat')!.id; }],
      ['artifact trick slot', (s) => { s.artifact.trickSlots[0] = data.artifactMods.find((m) => m.category === 'trick')!.id; }],
      ['artifact trait', (s) => { s.artifactTraitId = data.traits[0].id; }],
      ['nether', (s) => { s.nether.rarity = 5; }],
      ['nether note', (s) => { s.nether.note = 'use nether'; }],
      ['gem spell', (s) => { s.gems[0].spellId = data.spells[0].id; }],
      ['gem tier', (s) => { s.gems[0].tier = 5; }],
      ['gem property', (s) => { s.gems[0].propertyIds[0] = data.gemProps[0].id; }],
      ['notes', (s) => { s.notes = 'leftover slot note'; }],
      ['fusion', (s) => { s.fusionId = data.creatures[1].id; }],
    ];
    for (const [label, mutate] of mutations) {
      const b = sixCreatureBuild();
      b.party[3].creatureId = null;
      mutate(b.party[3]);
      const res = validateSubmissionDraft(validDraft({ build: b }), data, index);
      expect(res.ok, label).toBe(false);
      expect(res.submittable, label).toBe(true);
      expect(res.blockers.some((x) => x.id === 'slot-4-empty-content' && x.advisory === true), `${label}: ${JSON.stringify(res.blockers)}`).toBe(true);
    }
    const emptyWithNotesViaOverlay = sixCreatureBuild();
    emptyWithNotesViaOverlay.party[4].creatureId = null;
    const overlayRes = validateSubmissionDraft(validDraft({
      build: emptyWithNotesViaOverlay,
      slotNotes: ['', '', '', '', 'note on empty slot', ''],
    }), data, index);
    expect(overlayRes.ok).toBe(false);
    expect(overlayRes.blockers.some((x) => x.id === 'slot-5-empty-content')).toBe(true);

    const withRelic = sixCreatureBuild();
    withRelic.party[2].creatureId = null;
    withRelic.relics = [{ id: 'relic_1', relicId: data.relics[0].id, bearer: 2, rank: 10 }];
    const relicRes = validateSubmissionDraft(validDraft({ build: withRelic }), data, index);
    expect(relicRes.ok).toBe(false);
    expect(relicRes.submittable).toBe(true);
    expect(relicRes.blockers.some((x) => x.id === 'relic-bearer-empty' && x.advisory === true)).toBe(true);
    // A relic bearer on a filled slot is allowed.
    const onFilled = sixCreatureBuild();
    onFilled.party[2].creatureId = data.creatures[0].id;
    onFilled.relics = [{ id: 'relic_1', relicId: data.relics[0].id, bearer: 0, rank: 10 }];
    expect(validateSubmissionDraft(validDraft({ build: onFilled }), data, index).ok).toBe(true);
  });

  it('validates all optional author commentary fields and omits blank values from packets', () => {
    const commentary: Partial<SubmissionDraft> = {
      turnOrder: 'Turn 1: buff the healer -> shield.',
      macros: 'Repeat the shield macro each turn.',
      statPriorities: 'Health then Defense.',
      matchups: 'Strong vs slow bosses.',
      weakness: 'Vulnerable to dispel.',
      whenToUse: 'Story realms around RD 60.',
      gate: 'Needs the tier 50 artifact.',
      mandatory: 'Cleric shield anchor.',
      anointNotes: 'Take sustain anointments first.',
      relicNotes: 'Optional relic on slot 1.',
      changelog: 'v1 initial submission.',
      contentWarnings: ['Bright spell effects.'],
    };
    const res = validateSubmissionDraft(validDraft(commentary), data, index);
    expect(res.ok).toBe(true);
    const packet = buildSubmissionPacket(validDraft(commentary), data, index, { now: FIXED_NOW, submissionId: 'sub_comment001' }).packet!;
    for (const [key, value] of Object.entries(commentary)) {
      if (key === 'contentWarnings') expect(packet.content.contentWarnings).toEqual(['Bright spell effects.']);
      else expect((packet.content as unknown as Record<string, unknown>)[key]).toBe(value);
    }

    // Blank optional fields are omitted entirely.
    const blank = buildSubmissionPacket(validDraft({
      turnOrder: '   ', macros: '', changelog: '\n', contentWarnings: ['', '  '],
    }), data, index, { now: FIXED_NOW, submissionId: 'sub_comment002' }).packet!;
    for (const key of ['turnOrder', 'macros', 'changelog', 'contentWarnings']) {
      expect(key in blank.content, key).toBe(false);
    }
    // contentWarnings list limits and text safety.
    expect(validateSubmissionDraft(validDraft({ contentWarnings: Array.from({ length: 11 }, (_, i) => `Warning ${i + 1}`) }), data, index).fieldErrors.contentWarnings).toMatch(/at most 10/);
    expect(validateSubmissionDraft(validDraft({ contentWarnings: ['x'.repeat(201)] }), data, index).fieldErrors.contentWarnings).toMatch(/at most 200/);
    expect(validateSubmissionDraft(validDraft({ contentWarnings: ['call me at player@example.com'] }), data, index).fieldErrors.contentWarnings).toMatch(/email/);
    expect(validateSubmissionDraft(validDraft({ turnOrder: 'Turns 1 -> 2 <b>bold</b>' }), data, index).fieldErrors.turnOrder).toMatch(/HTML/);
    expect(validateSubmissionDraft(validDraft({ weakness: 'Use the Compendium route' }), data, index).fieldErrors.weakness).toMatch(/forbidden provider/);

    // Per-field maximum bounds and boundary acceptance.
    const bounds: [keyof SubmissionDraft, number, RegExp][] = [
      ['turnOrder', 1200, /at most 1200/],
      ['macros', 1200, /at most 1200/],
      ['statPriorities', 800, /at most 800/],
      ['matchups', 800, /at most 800/],
      ['weakness', 600, /at most 600/],
      ['whenToUse', 500, /at most 500/],
      ['gate', 800, /at most 800/],
      ['mandatory', 800, /at most 800/],
      ['anointNotes', 800, /at most 800/],
      ['relicNotes', 800, /at most 800/],
      ['changelog', 400, /at most 400/],
    ];
    for (const [key, max, re] of bounds) {
      const over = validateSubmissionDraft(validDraft({ [key]: 'c'.repeat(max + 1) } as Partial<SubmissionDraft>), data, index);
      expect(over.ok, key).toBe(false);
      expect(over.fieldErrors[key as keyof typeof over.fieldErrors], key).toMatch(re);
      const boundary = validateSubmissionDraft(validDraft({ [key]: 'c'.repeat(max) } as Partial<SubmissionDraft>), data, index);
      expect(boundary.ok, key).toBe(true);
    }

    // Combined commentary cap (12000 code points across strategy + optional guide fields).
    const maxed: Partial<SubmissionDraft> = {
      strategy: 's'.repeat(4000),
      turnOrder: 't'.repeat(1200),
      macros: 'm'.repeat(1200),
      statPriorities: 'p'.repeat(800),
      matchups: 'x'.repeat(800),
      weakness: 'w'.repeat(600),
      whenToUse: 'u'.repeat(500),
      gate: 'g'.repeat(800),
      mandatory: 'd'.repeat(800),
      anointNotes: 'a'.repeat(800),
      relicNotes: 'r'.repeat(800),
      changelog: 'l'.repeat(400),
    };
    const overTotal = validateSubmissionDraft(validDraft(maxed), data, index);
    expect(overTotal.ok).toBe(false);
    expect(overTotal.blockers.some((b) => b.id === 'commentary-total')).toBe(true);
    expect(overTotal.fieldErrors.commentary).toMatch(/12000/);
    const atLimit = validateSubmissionDraft(validDraft({ ...maxed, turnOrder: 't'.repeat(500) }), data, index);
    expect(atLimit.ok).toBe(true);
  });

  it('applies slot commentary overlay to copies without mutating the saved build', () => {
    const build = sixCreatureBuild();
    build.party[0].notes = 'Original slot 1 note.';
    build.party[1].creatureId = null;
    const overlay = ['Edited slot 1 commentary.', '', '', '', '', ''];
    const draft = validDraft({ build, slotNotes: overlay });
    const res = validateSubmissionDraft(draft, data, index);
    expect(res.ok).toBe(true);
    expect(res.canonicalBuild!.party[0].notes).toBe('Edited slot 1 commentary.');
    expect(build.party[0].notes).toBe('Original slot 1 note.'); // saved build not mutated
    const packet = buildSubmissionPacket(draft, data, index, { now: FIXED_NOW, submissionId: 'sub_slotnote001' }).packet!;
    expect(packet.content.build.party[0].notes).toBe('Edited slot 1 commentary.');
    expect(packet.content.build.party[1].creatureId).toBeNull();
    // Clearing a build slot note via the overlay uses an empty string.
    const cleared = validateSubmissionDraft(validDraft({ build, slotNotes: ['', '', '', '', '', ''] }), data, index);
    expect(cleared.ok).toBe(true);
    expect(cleared.canonicalBuild!.party[0].notes).toBe('');
    // Over-long slot commentary blocked before canonicalization truncates it.
    const long = validateSubmissionDraft(validDraft({ build, slotNotes: ['n'.repeat(501), '', '', '', '', ''] }), data, index);
    expect(long.ok).toBe(false);
    expect(long.fieldErrors.slotNotes).toMatch(/at most 500/);
    // HTML/email in slot commentary is still public text.
    const html = validateSubmissionDraft(validDraft({ build, slotNotes: ['<b>bad</b>', '', '', '', '', ''] }), data, index);
    expect(html.ok).toBe(false);
    expect(html.blockers.some((b) => /Slot 1 commentary.*HTML/.test(b.message))).toBe(true);
    // Notes on empty slots are blocked by the pristine rule.
    const emptyNote = validateSubmissionDraft(validDraft({ build, slotNotes: ['', 'empty slot note', '', '', '', ''] }), data, index);
    expect(emptyNote.ok).toBe(false);
    expect(emptyNote.blockers.some((b) => b.id === 'slot-2-empty-content')).toBe(true);
  });

  it('treats an empty specialization as an allowed any-spec build', () => {
    const anySpec = sixCreatureBuild();
    anySpec.specializationId = null;
    const res = validateSubmissionDraft(validDraft({ build: anySpec }), data, index);
    expect(res.ok).toBe(true);
    expect(res.errorCount).toBe(0);
    expect(res.infoCount).toBe(1);
  });

  it('enforces title, credit, summary and strategy length bounds and single-line title/credit', () => {
    const cases: [Partial<SubmissionDraft>, string, RegExp][] = [
      [{ title: 'ab' }, 'title', /at least 3/],
      [{ title: 'x'.repeat(71) }, 'title', /at most 70/],
      [{ title: 'Line\nBreak' }, 'title', /single line/],
      [{ credit: 'x' }, 'credit', /at least 2/],
      [{ credit: 'x'.repeat(61) }, 'credit', /at most 60/],
      [{ credit: 'Line\nBreak' }, 'credit', /single line/],
      [{ summary: 'too short' }, 'summary', /at least 20/],
      [{ summary: 'x'.repeat(161) }, 'summary', /at most 160/],
      [{ strategy: 'too short' }, 'strategy', /at least 80/],
      [{ strategy: 'x'.repeat(4001) }, 'strategy', /at most 4000/],
      [{ title: '   ' }, 'title', /required/],
    ];
    for (const [override, field, re] of cases) {
      const res = validateSubmissionDraft(validDraft(override), data, index);
      expect(res.ok, JSON.stringify(override).slice(0, 80)).toBe(false);
      expect(res.fieldErrors[field as keyof typeof res.fieldErrors], `${field}: ${JSON.stringify(res.fieldErrors)}`).toMatch(re);
    }
    // Boundary values are accepted.
    expect(validateSubmissionDraft(validDraft({ title: 'abc' }), data, index).ok).toBe(true);
    expect(validateSubmissionDraft(validDraft({ title: 'x'.repeat(70) }), data, index).ok).toBe(true);
    expect(validateSubmissionDraft(validDraft({ credit: 'ab' }), data, index).ok).toBe(true);
    expect(validateSubmissionDraft(validDraft({ credit: 'x'.repeat(60) }), data, index).ok).toBe(true);
    expect(validateSubmissionDraft(validDraft({ summary: 'x'.repeat(20) }), data, index).ok).toBe(true);
    expect(validateSubmissionDraft(validDraft({ summary: 'x'.repeat(160) }), data, index).ok).toBe(true);
    expect(validateSubmissionDraft(validDraft({ strategy: 'x'.repeat(80) }), data, index).ok).toBe(true);
    expect(validateSubmissionDraft(validDraft({ strategy: 'x'.repeat(4000) }), data, index).ok).toBe(true);
  });

  it('validates stage and optional Realm Depth', () => {
    expect(validateSubmissionDraft(validDraft({ stage: '' }), data, index).fieldErrors.stage).toBeTruthy();
    expect(validateSubmissionDraft(validDraft({ stage: 'unknown' as never }), data, index).fieldErrors.stage).toBeTruthy();
    for (const stage of ['story', 'post-story', 'gotg', 'guilds'] as const) {
      expect(validateSubmissionDraft(validDraft({ stage }), data, index).ok, stage).toBe(true);
    }
    expect(validateSubmissionDraft(validDraft({ rd: '' }), data, index).ok).toBe(true);
    expect(validateSubmissionDraft(validDraft({ rd: '1' }), data, index).ok).toBe(true);
    expect(validateSubmissionDraft(validDraft({ rd: '600' }), data, index).ok).toBe(true);
    for (const rd of ['0', '601', '-5', '1.5', 'abc', '1e2', ' 60 ']) {
      const res = validateSubmissionDraft(validDraft({ rd }), data, index);
      if (rd === ' 60 ') expect(res.ok).toBe(true);
      else expect(res.fieldErrors.rd, rd).toBeTruthy();
    }
    const blankRd = buildSubmissionPacket(validDraft({ rd: '' }), data, index, { now: FIXED_NOW, submissionId: 'sub_nord000001' });
    expect(blankRd.packet!.content.rd).toBeNull();
  });

  it('caps tags at four from the fixed vocabulary and rejects unknown/duplicate tags', () => {
    expect(SUBMISSION_TAGS.length).toBeGreaterThanOrEqual(10);
    expect(validateSubmissionDraft(validDraft({ tags: [...SUBMISSION_TAGS].slice(0, 4) }), data, index).ok).toBe(true);
    const five = validateSubmissionDraft(validDraft({ tags: [...SUBMISSION_TAGS].slice(0, 5) }), data, index);
    expect(five.ok).toBe(false);
    expect(five.fieldErrors.tags).toMatch(/at most 4/);
    expect(validateSubmissionDraft(validDraft({ tags: ['not-a-tag'] }), data, index).fieldErrors.tags).toMatch(/Unknown tag/);
    expect(validateSubmissionDraft(validDraft({ tags: ['tanky', 'tanky'] }), data, index).fieldErrors.tags).toMatch(/more than once/);
    expect(validateSubmissionDraft(validDraft({ tags: [] }), data, index).ok).toBe(true);
  });

  it('validates optional provenance URLs with CLI-aligned https, public-host and planner allowlist rules', () => {
    // Optional/blank is allowed for both provenance fields.
    expect(validateSubmissionDraft(validDraft({ plannerUrl: '', sourceUrl: '' }), data, index).ok).toBe(true);

    // Source URL: any public https URL (normalized by URL parsing).
    for (const url of [
      'https://example.com/guide',
      'https://berated-bert.github.io/siralim-planner/#not-source',
      'https://fcbayern.example/guide',
      'https://fdic.example/guide',
    ]) {
      expect(validateSubmissionDraft(validDraft({ sourceUrl: url }), data, index).ok, url).toBe(true);
    }

    // Planner URL: https://berated-bert.github.io/siralim-planner… only.
    for (const url of [
      'https://berated-bert.github.io/siralim-planner',
      'https://berated-bert.github.io/siralim-planner/#x',
      'https://berated-bert.github.io/siralim-planner/?x=1',
    ]) {
      expect(validateSubmissionDraft(validDraft({ plannerUrl: url }), data, index).ok, url).toBe(true);
      expect(checkPlannerUrl(url).ok, url).toBe(true);
    }

    const badCommon = [
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'ftp://example.com/file',
      'file:///c:/secret.txt',
      'http://example.com/guide',
      'http://berated-bert.github.io/siralim-planner/',
      'http://[::1]/guide',
      'https://localhost/guide',
      'http://127.0.0.1:8080/x',
      'https://192.168.1.5/x',
      'https://10.0.0.2/x',
      'https://[::1]/x',
      'https://[fc00::1]/x',
      'https://[2001:db8::1]/x',
      'https://[::ffff:127.0.0.1]/x',
      'https://user:pass@example.com/x',
      'https://example.com/<script>alert(1)</script>',
      'https://example.com/<!--comment-->',
      'https://example.com/contact?email=a@b.com',
      'https://example.com/Compendium',
      'https://example.com/rover-api/x',
      'not a url',
      'https://' + 'a'.repeat(600) + '.com/',
      'https://example.com/' + 'x'.repeat(600),
      'https://internal/x',
      'https://printer.local/x',
    ];
    for (const url of badCommon) {
      const src = validateSubmissionDraft(validDraft({ sourceUrl: url }), data, index);
      expect(src.ok, `sourceUrl should reject ${url}`).toBe(false);
      expect(src.fieldErrors.sourceUrl, `sourceUrl error for ${url}`).toBeTruthy();
      const pl = validateSubmissionDraft(validDraft({ plannerUrl: url }), data, index);
      expect(pl.ok, `plannerUrl should reject ${url}`).toBe(false);
      expect(pl.fieldErrors.plannerUrl, `plannerUrl error for ${url}`).toBeTruthy();
      expect(checkPublicUrl(url).ok, url).toBe(false);
    }

    // Other public https URLs are valid provenance sources but not Planner links.
    for (const url of [
      'https://example.com/siralim-planner/',
      'https://berated-bert.github.io/other',
      'https://berated-bert.github.io/siralim-planner-extra',
      'https://www.berated-bert.github.io/siralim-planner/',
      'https://berated-bert.github.io.evil.example/siralim-planner/',
    ]) {
      expect(validateSubmissionDraft(validDraft({ sourceUrl: url }), data, index).ok, url).toBe(true);
      const pl = validateSubmissionDraft(validDraft({ plannerUrl: url }), data, index);
      expect(pl.ok, `plannerUrl should reject ${url}`).toBe(false);
      expect(pl.fieldErrors.plannerUrl, url).toBeTruthy();
      expect(checkPlannerUrl(url).ok, url).toBe(false);
    }
    expect(validateSubmissionDraft(validDraft({ sourceUrl: 'http://example.com/guide' }), data, index).fieldErrors.sourceUrl).toMatch(/https/);
    expect(validateSubmissionDraft(validDraft({ plannerUrl: 'https://example.com/siralim-planner/' }), data, index).fieldErrors.plannerUrl).toMatch(/berated-bert\.github\.io/);

    const ok = checkPublicUrl('https://example.com/a?b=1#c');
    expect(ok).toEqual({ ok: true, url: 'https://example.com/a?b=1#c' });
    expect(checkPublicUrl('http://example.com/a?b=1#c').error).toMatch(/https/);
  });

  it('does not require or emit license/declaration fields', () => {
    const withLegacy = validDraft() as unknown as Record<string, unknown>;
    withLegacy.license = 'mit';
    withLegacy.licenseAccepted = false;
    withLegacy.declarationAccepted = false;
    const pre = validateSubmissionDraft(withLegacy as unknown as SubmissionDraft, data, index);
    expect(pre.ok).toBe(true);
    expect(pre.blockers).toEqual([]);
    const res = buildSubmissionPacket(withLegacy as unknown as SubmissionDraft, data, index, { now: FIXED_NOW, submissionId: 'sub_nolic000001' });
    expect(res.ok).toBe(true);
    const keys = Object.keys(res.packet!.content);
    expect(keys).not.toContain('license');
    expect(keys).not.toContain('licenseAccepted');
    expect(keys).not.toContain('declarationAccepted');
  });

  it('rejects personal contact details and HTML/script in public fields and build notes', () => {
    expect(validateSubmissionDraft(validDraft({ summary: 'Contact me at player@example.com for the full Cleric setup.' }), data, index).fieldErrors.summary).toMatch(/email/);
    expect(validateSubmissionDraft(validDraft({ credit: 'Player <b>name</b>' }), data, index).fieldErrors.credit).toMatch(/HTML/);
    expect(validateSubmissionDraft(validDraft({ strategy: `${STRATEGY} <script>alert(1)</script>` }), data, index).fieldErrors.strategy).toMatch(/HTML/);
    expect(validateSubmissionDraft(validDraft({ strategy: `${STRATEGY} javascript:alert(1)` }), data, index).fieldErrors.strategy).toMatch(/HTML|script/);
    expect(validateSubmissionDraft(validDraft({ credit: 'mail me: someone@example.org' }), data, index).fieldErrors.credit).toMatch(/email/);

    const noted = sixCreatureBuild();
    noted.notes = 'DM me on discord: someone@example.com';
    const res = validateSubmissionDraft(validDraft({ build: noted }), data, index);
    expect(res.ok).toBe(false);
    expect(res.blockers.some((b) => /Build notes.*email/.test(b.message))).toBe(true);

    const slotNoted = sixCreatureBuild();
    slotNoted.party[2].notes = '<img src=x onerror=alert(1)>';
    expect(validateSubmissionDraft(validDraft({ build: slotNoted }), data, index).ok).toBe(false);
  });

  it('keeps packet content to the public allowlist and strips unknown/private build fields', () => {
    const build = sixCreatureBuild();
    const rawBuild = build as unknown as Record<string, unknown>;
    rawBuild.email = 'private@example.com';
    rawBuild.discord = 'private#0001';
    rawBuild.isSample = true;
    rawBuild.originCommunityId = 'community:old';
    rawBuild.originGuideId = 'atlas:fixture-guide';
    rawBuild.originStageId = 'endgame';
    rawBuild.originSharedId = 'shared:fixture-build';
    (build.party[0] as unknown as Record<string, unknown>).privateNote = 'secret';
    const draft = validDraft({ build }) as unknown as Record<string, unknown>;
    draft.email = 'private@example.com';
    draft.discordHandle = 'secret';
    const res = buildSubmissionPacket(draft as unknown as SubmissionDraft, data, index, { now: FIXED_NOW, submissionId: 'sub_allow000001' });
    expect(res.ok).toBe(true);
    const packet = res.packet!;
    expect(Object.keys(packet).sort()).toEqual(['clientChecks', 'content', 'format', 'formatVersion', 'submissionId', 'submittedAt']);
    expect(Object.keys(packet.content).sort()).toEqual([
      'build', 'credit', 'experimental', 'plannerUrl', 'rd', 'sourceUrl',
      'stage', 'strategy', 'summary', 'tags', 'title',
    ]);
    expect(Object.keys(packet.content.build).sort()).toEqual([
      'anointments', 'ascensionAllSpecs', 'cardTargets', 'createdAt', 'dataVersion', 'guildTargets', 'id', 'name', 'notes', 'party',
      'perkRanks', 'relics', 'specializationId', 'updatedAt',
    ]);
    expect(Object.keys(packet.content.build.party[0]).sort()).toEqual([
      'artifact', 'artifactTraitId', 'creatureId', 'fusionId', 'gems', 'id', 'nether', 'notes',
    ]);
    const json = formatPacketJson(packet);
    expect(json).not.toContain('private@example.com');
    expect(json).not.toContain('privateNote');
    expect(json).not.toContain('originCommunityId');
    expect(json).not.toContain('originGuideId');
    expect(json).not.toContain('originStageId');
    expect(json).not.toContain('originSharedId');
    expect(json).not.toContain('isSample');
    expect(json).not.toContain('discordHandle');
    const canonical = canonicalizeBuildForSubmission(build);
    expect('originGuideId' in canonical).toBe(false);
    expect('originStageId' in canonical).toBe(false);
    expect('originSharedId' in canonical).toBe(false);
    expect(Object.keys(packet.clientChecks).sort()).toEqual(['dataVersion', 'preflight']);
    expect(Object.keys(packet.clientChecks.preflight).sort()).toEqual(['creatures', 'errors', 'info', 'warnings']);
  });

  it('omits optional URLs when blank and canonicalizes build structure', () => {
    const res = buildSubmissionPacket(validDraft({ plannerUrl: '', sourceUrl: '' }), data, index, { now: FIXED_NOW, submissionId: 'sub_nourl00001' });
    expect(res.ok).toBe(true);
    expect('plannerUrl' in res.packet!.content).toBe(false);
    expect('sourceUrl' in res.packet!.content).toBe(false);

    const b = sixCreatureBuild();
    b.party = b.party.slice(0, 2); // short party gets padded to 6
    const canonical = canonicalizeBuildForSubmission(b);
    expect(canonical.party).toHaveLength(6);
    expect(canonical.party[5].gems).toEqual([]);
    expect(canonical.party[5].artifact.statSlots).toEqual([null, null, null]);
    expect(canonical.party[5].nether.traitIds).toEqual([null, null, null]);
    // canonicalizer never mutates the input
    expect(b.party).toHaveLength(2);
  });

  it('preserves/clamps manual gemSlotBonus and rejects it on pristine empty slots', () => {
    const b = sixCreatureBuild();
    b.party[0].gemSlotBonus = 2;
    b.party[1].gemSlotBonus = 99;
    b.party[2].gemSlotBonus = '3' as unknown as number;
    b.party[3].gemSlotBonus = -1;
    const canonical = canonicalizeBuildForSubmission(b);
    expect(canonical.party[0].gemSlotBonus).toBe(2);
    expect(canonical.party[1].gemSlotBonus).toBe(8);
    expect('gemSlotBonus' in canonical.party[2]).toBe(false);
    expect('gemSlotBonus' in canonical.party[3]).toBe(false);
    expect(isPristineEmptySlot({ creatureId: null, gemSlotBonus: 2, gems: [] })).toBe(false);
    expect(isPristineEmptySlot({ creatureId: null, gemSlotBonus: 0, gems: [] })).toBe(true);
    expect(isPristineEmptySlot({ creatureId: null, gems: [] })).toBe(true);
    const packet = buildSubmissionPacket(validDraft({ build: b }), data, index, {
      now: FIXED_NOW, submissionId: 'sub_manual0001',
    });
    expect(packet.ok).toBe(true);
    expect(packet.packet!.content.build.party[0].gemSlotBonus).toBe(2);
    expect(packet.packet!.content.build.party[1].gemSlotBonus).toBe(8);
  });

  it('canonicalizes explicit slot personality, blocks it on pristine empty slots and fingerprints it', () => {
    const b = sixCreatureBuild();
    b.party[0].personality = ' personality:lazy ';
    b.party[1].personality = 'personality:brave';
    const canonical = canonicalizeBuildForSubmission(b);
    expect(canonical.party[0].personality).toBe('personality:lazy');
    expect(canonical.party[1].personality).toBe('personality:brave');
    expect('personality' in canonical.party[2]).toBe(false);
    expect(isPristineEmptySlot({ creatureId: null, personality: 'personality:lazy', gems: [] })).toBe(false);
    expect(isPristineEmptySlot({ creatureId: null, personality: null, gems: [] })).toBe(true);

    const baseFp = buildFingerprint(sixCreatureBuild());
    const withPersonality = sixCreatureBuild();
    withPersonality.party[0].personality = 'personality:lazy';
    expect(buildFingerprint(withPersonality)).not.toBe(baseFp);
    expect(buildSubmissionHash(withPersonality)).not.toBe(buildSubmissionHash(sixCreatureBuild()));

    const packet = buildSubmissionPacket(validDraft({ build: b }), data, index, {
      now: FIXED_NOW, submissionId: 'sub_persona0001',
    });
    expect(packet.ok).toBe(true);
    expect(packet.packet!.content.build.party[0].personality).toBe('personality:lazy');
    expect(packet.packet!.content.build.party[1].personality).toBe('personality:brave');
    expect(validateSubmissionDraft(validDraft({ build: b }), data, index).ok).toBe(true);
  });

  it('measures packet bytes as compact UTF-8 JSON (matching the approval CLI)', () => {
    expect(JSON.stringify({ a: 1, b: 'é' })).toBe('{"a":1,"b":"é"}');
    expect(JSON.stringify({ a: 1, b: [2, 3], c: { d: 'x' } })).toBe('{"a":1,"b":[2,3],"c":{"d":"x"}}');
    expect(packetByteLength('{"a":1}')).toBe(7);
    expect(packetByteLength('é')).toBe(2);
    const res = buildSubmissionPacket(validDraft(), data, index, { now: FIXED_NOW, submissionId: 'sub_compact0001' });
    const compact = JSON.stringify(res.packet);
    expect(compact).not.toContain('\n');
    expect(packetByteLength(compact)).toBe(new TextEncoder().encode(compact).length);
    // Non-ASCII characters count as UTF-8 bytes rather than code points.
    expect(packetByteLength('é')).toBeGreaterThan(Array.from('é').length);
  });

  it('rejects oversized packets with a size blocker', () => {
    const big = sixCreatureBuild('Oversized build');
    const longId = 'x'.repeat(SUBMISSION_LIMITS.idMax);
    big.notes = 'n'.repeat(SUBMISSION_LIMITS.notesMax);
    for (let i = 0; i < SUBMISSION_LIMITS.maxPerkRanks; i += 1) {
      big.perkRanks[`${String(i).padStart(4, '0')}${longId}`] = 1;
    }
    for (let i = 0; i < SUBMISSION_LIMITS.maxCardTargets; i += 1) {
      big.cardTargets[`${String(i).padStart(4, '0')}${longId}`] = 1;
    }
    for (let i = 0; i < SUBMISSION_LIMITS.maxGuildTargets; i += 1) {
      big.guildTargets[`${String(i).padStart(4, '0')}${longId}`] = 1;
    }
    for (let i = 0; i < SUBMISSION_LIMITS.maxAnointments; i += 1) {
      big.anointments.push(`${String(i).padStart(4, '0')}${longId}`);
    }
    big.party.forEach((slot) => {
      slot.notes = 'n'.repeat(SUBMISSION_LIMITS.slotNotesMax);
      slot.nether.note = 'm'.repeat(SUBMISSION_LIMITS.slotNotesMax);
      slot.gems = Array.from({ length: SUBMISSION_LIMITS.maxGems }, () => ({
        spellId: longId,
        tier: 1,
        propertyIds: [longId, longId, longId],
      }));
    });
    for (let i = 0; i < SUBMISSION_LIMITS.maxRelics; i += 1) {
      big.relics.push({ id: longId, relicId: longId, bearer: i % 6, rank: 1 });
    }
    const res = validateSubmissionDraft(validDraft({ build: big }), data, index);
    expect(res.ok).toBe(false);
    expect(res.submittable).toBe(false);
    expect(res.fieldErrors.size).toMatch(/too large/);
    expect(res.blockers.some((b) => b.field === 'size' && !b.advisory)).toBe(true);
    const built = buildSubmissionPacket(validDraft({ build: big }), data, index, { now: FIXED_NOW, submissionId: 'sub_big0000001' });
    expect(built.ok).toBe(false);
    expect(built.packet).toBeNull();

    // Sanity: a normal packet is far below the cap.
    const normal = buildSubmissionPacket(validDraft(), data, index, { now: FIXED_NOW, submissionId: 'sub_small00001' });
    expect(packetByteLength(formatPacketJson(normal.packet!))).toBeLessThan(SUBMISSION_LIMITS.packetMaxBytes);
  });
});

// ===========================================================================
// Source resolution (saved share code / link / JSON; Planner links are provenance only)
// ===========================================================================
describe('resolveSubmissionSource', () => {
  const build = sixCreatureBuild('Resolved Build');

  it('decodes a raw Atlas share code, share link, and JSON export', () => {
    const code = encodeBuild(build);
    const fromCode = resolveSubmissionSource(code, data, index);
    expect(fromCode.error).toBeUndefined();
    expect(fromCode.kind).toBe('share-code');
    expect(fromCode.build?.party.map((s) => s.creatureId)).toEqual(build.party.map((s) => s.creatureId));

    const fromLink = resolveSubmissionSource(`https://atlas.example/#/import/${code}`, data, index);
    expect(fromLink.error).toBeUndefined();
    expect(fromLink.kind).toBe('share-link');
    expect(fromLink.build?.party).toHaveLength(6);

    const fromQuery = resolveSubmissionSource(`https://atlas.example/app/?code=${encodeURIComponent(code)}#/build/x`, data, index);
    expect(fromQuery.error).toBeUndefined();
    expect(fromQuery.kind).toBe('share-link');
    expect(fromQuery.build?.specializationId).toBe('spec:cleric');

    const fromJson = resolveSubmissionSource(JSON.stringify(build), data, index);
    expect(fromJson.error).toBeUndefined();
    expect(fromJson.kind).toBe('json');
    expect(fromJson.build?.name).toBe('Resolved Build');
    expect(fromJson.build?.party.map((s) => s.creatureId)).toEqual(build.party.map((s) => s.creatureId));
  });

  it('rejects empty, malformed, generic and Siralim Planner links with helpful errors', () => {
    expect(resolveSubmissionSource('', data, index)).toMatchObject({ build: null, kind: 'unknown' });
    expect(resolveSubmissionSource('  \n', data, index).error).toBeTruthy();
    expect(resolveSubmissionSource('not a build', data, index).error).toBeTruthy();
    expect(resolveSubmissionSource('{bad json', data, index).error).toBeTruthy();
    const planner = resolveSubmissionSource('https://berated-bert.github.io/siralim-planner/#abc', data, index);
    expect(planner.build).toBeNull();
    expect(planner.error).toMatch(/Planner link field/);
    const generic = resolveSubmissionSource('https://example.com/not-atlas', data, index);
    expect(generic.build).toBeNull();
    expect(generic.error).toMatch(/not an Atlas share link/);
  });
});

// ===========================================================================
// Backend submission payload + packet formatting
// ===========================================================================
describe('backend submission payload helpers', () => {
  it('builds lean meta from Describe fields, omitting blank optional values', () => {
    const meta = buildAtlasSubmissionMeta({
      title: '  Cleric Angel Wall  ',
      credit: ' Test Player ',
      stage: 'post-story',
      rd: '',
      tags: ['tanky', 'beginner-friendly'],
      summary: '  Short summary text for the card.  ',
      strategy: '  Long strategy text.  ',
      turnOrder: '  Turn 1 buff.  ',
      macros: '',
      statPriorities: '   ',
    });
    expect(meta).toEqual({
      title: 'Cleric Angel Wall',
      credit: 'Test Player',
      era: 'post-story',
      summary: 'Short summary text for the card.',
      strategy: 'Long strategy text.',
      turnOrder: 'Turn 1 buff.',
      tags: ['tanky', 'beginner-friendly'],
    });
    expect('macros' in meta).toBe(false);
    expect('statPriorities' in meta).toBe(false);
    expect('realmDepth' in meta).toBe(false);

    const full = buildAtlasSubmissionMeta({
      title: 'T',
      credit: 'C',
      stage: 'guilds',
      rd: '430',
      tags: [],
      summary: 'S',
      strategy: 'G',
      turnOrder: '',
      macros: 'M',
      statPriorities: 'SP',
    }, { supersedes: 'cleric-angel-wall' });
    expect(full).toMatchObject({ era: 'guilds', realmDepth: 430, macros: 'M', statPriorities: 'SP', supersedes: 'cleric-angel-wall' });
    expect('tags' in full).toBe(false);
    expect('turnOrder' in full).toBe(false);
  });

  it('packages canonical build + meta for POST /v1/atlas/submissions', () => {
    const res = buildSubmissionPacket(validDraft(), data, index, { now: FIXED_NOW, submissionId: 'sub_payload0001' });
    expect(res.ok).toBe(true);
    const request = buildAtlasSubmissionRequest(validDraft(), res.packet!.content.build, { supersedes: 'old-target' });
    expect(request.build.party).toHaveLength(6);
    expect(request.meta.title).toBe('Cleric Angel Wall');
    expect(request.meta.era).toBe('story');
    expect(request.meta.supersedes).toBe('old-target');
    expect(JSON.parse(formatPacketJson(res.packet!))).toEqual(res.packet);
  });
});

// ===========================================================================
// Slug helpers
// ===========================================================================
describe('slug helpers', () => {
  it('slugifies ASCII, collapses separators and caps length', () => {
    expect(slugifySubmission('Cleric Angel Wall!')).toBe('cleric-angel-wall');
    expect(slugifySubmission('  Ünïcode — Crème Brûlée  ')).toBe('unicode-creme-brulee');
    expect(slugifySubmission('---')).toBe('');
    expect(slugifySubmission('a'.repeat(100)).length).toBe(64);
    expect(slugifySubmission('word '.repeat(30).trim()).length).toBeLessThanOrEqual(64);
    expect(slugifySubmission('word '.repeat(30).trim()).endsWith('-')).toBe(false);
  });

  it('builds a spec-prefixed slug hint, falling back to shared-build', () => {
    expect(slugHintFor('Cleric Angel Wall', 'Cleric')).toBe('cleric-cleric-angel-wall');
    expect(slugHintFor('Any Build Title', null)).toBe('any-build-title');
    expect(slugHintFor('Any Build Title', 'Any specialization')).toBe('any-build-title');
    expect(slugHintFor('!!!', null)).toBe('shared-build');
  });
});

// ===========================================================================
// Local receipts
// ===========================================================================
describe('local submission receipts', () => {
  const receipt: SubmissionReceipt = {
    id: 'sub_receipt0001',
    title: 'Cleric Angel Wall',
    slugHint: 'cleric-cleric-angel-wall',
    buildId: 'build_123',
    createdAt: '2026-12-20T12:34:56.000Z',
    status: 'in-review',
  };

  it('loads empty when no storage exists, and handles SSR/null storage', () => {
    expect(loadReceipts(null)).toEqual([]);
    expect(loadReceipts(memoryStorage())).toEqual([]);
    // Default storage in Node has no window.localStorage; must not throw.
    expect(() => loadReceipts()).not.toThrow();
    expect(loadReceipts()).toEqual([]);
  });

  it('adds, saves, loads and updates receipts with newest first', () => {
    const storage = memoryStorage();
    expect(addReceipt(receipt, storage)).toEqual([receipt]);
    expect(loadReceipts(storage)).toEqual([receipt]);
    expect(storage.data[RECEIPTS_STORAGE_KEY]).toBeTruthy();

    const second: SubmissionReceipt = { ...receipt, id: 'sub_receipt0002', title: 'Second Build', createdAt: '2026-12-21T00:00:00.000Z' };
    expect(addReceipt(second, storage).map((r) => r.id)).toEqual(['sub_receipt0002', 'sub_receipt0001']);

    // Same id replaces in place rather than duplicating or reordering.
    expect(saveReceipt({ ...receipt, title: 'Cleric Angel Wall v2' }, storage).map((r) => r.id)).toEqual(['sub_receipt0002', 'sub_receipt0001']);
    expect(loadReceipts(storage)[1].title).toBe('Cleric Angel Wall v2');

    const issueUrl = 'https://github.com/IrulanSB/siralim-atlas/issues/42';
    const updated = updateReceipt('sub_receipt0001', { issueUrl, status: 'in-review' }, storage);
    expect(updated.find((r) => r.id === 'sub_receipt0001')?.issueUrl).toBe(issueUrl);
    expect(loadReceipts(storage).find((r) => r.id === 'sub_receipt0001')?.issueUrl).toBe(issueUrl);

    // Updating an unknown id leaves the list intact.
    expect(updateReceipt('sub_missing0001', { status: 'approved' }, storage)).toEqual(loadReceipts(storage));

    expect(removeReceipt('sub_receipt0002', storage).map((r) => r.id)).toEqual(['sub_receipt0001']);
    expect(saveReceipts([], storage)).toEqual([]);
    expect(loadReceipts(storage)).toEqual([]);
  });

  it('survives malformed or hostile localStorage contents and filters unknown fields', () => {
    for (const raw of ['{not json', 'null', '"hello"', '42', '{"id":"sub_x"}', '[]']) {
      const storage = memoryStorage({ [RECEIPTS_STORAGE_KEY]: raw });
      expect(loadReceipts(storage), raw).toEqual([]);
    }
    const mixed = JSON.stringify([
      null,
      'junk',
      { id: '', title: 'x', createdAt: 'now' },
      { id: 'sub_good000001', title: 'Good One', slugHint: 'good-one', createdAt: '2026-01-01T00:00:00.000Z', email: 'private@example.com', issueUrl: 'javascript:alert(1)' },
      { id: 'sub_good000001', title: 'Duplicate id', slugHint: 'dup', createdAt: '2026-01-01T00:00:00.000Z' },
      { id: 'sub_badurl0001', title: 'Bad URL', createdAt: '2026-01-01T00:00:00.000Z', issueUrl: 'http://localhost/x' },
      { id: 'sub_offrepo0001', title: 'Off Repo URL', createdAt: '2026-01-01T00:00:00.000Z', issueUrl: 'https://github.com/Other/repo/issues/42' },
    ]);
    const storage = memoryStorage({ [RECEIPTS_STORAGE_KEY]: mixed });
    const loaded = loadReceipts(storage);
    expect(loaded).toHaveLength(3);
    expect(loaded[0].id).toBe('sub_good000001');
    expect(loaded[0].slugHint).toBe('good-one');
    expect('email' in loaded[0]).toBe(false);
    expect('issueUrl' in loaded[0]).toBe(false);
    expect(loaded[1].id).toBe('sub_badurl0001');
    expect('issueUrl' in loaded[1]).toBe(false);
    expect(loaded[2].id).toBe('sub_offrepo0001');
    expect('issueUrl' in loaded[2]).toBe(false);

    // saveReceipts normalizes/rejects invalid entries too.
    expect(saveReceipts([{ id: '', title: '', slugHint: '', createdAt: '' }, receipt], storage)).toEqual([receipt]);
  });

  it('does not crash when storage throws on read/write', () => {
    const throwing: ReceiptStorage = {
      getItem() { throw new Error('blocked'); },
      setItem() { throw new Error('quota'); },
    };
    expect(loadReceipts(throwing)).toEqual([]);
    expect(addReceipt(receipt, throwing)).toEqual([receipt]);
    expect(updateReceipt(receipt.id, { issueUrl: 'https://github.com/IrulanSB/siralim-atlas/issues/1' }, throwing)).toEqual([]);
    expect(removeReceipt(receipt.id, throwing)).toEqual([]);
  });

  it('caps receipt count and returns normalized lists', () => {
    const storage = memoryStorage();
    const many = Array.from({ length: MAX_RECEIPTS + 5 }, (_, i) => ({
      ...receipt,
      id: `sub_cap${String(i).padStart(8, '0')}`,
      title: `Build ${i}`,
    }));
    const saved = saveReceipts(many, storage);
    expect(saved).toHaveLength(MAX_RECEIPTS);
    expect(loadReceipts(storage)).toHaveLength(MAX_RECEIPTS);
  });

  it('derives a receipt from a packet and validates GitHub review-thread URLs', () => {
    const res = buildSubmissionPacket(validDraft(), data, index, { now: FIXED_NOW, submissionId: 'sub_packet00001' });
    const r = receiptFromPacket(res.packet!, { buildId: 'build_abc', slugHint: 'cleric-angel-wall' });
    expect(r).toEqual({
      id: 'sub_packet00001',
      title: 'Cleric Angel Wall',
      slugHint: 'cleric-angel-wall',
      createdAt: '2026-12-20T12:34:56.000Z',
      status: 'in-review',
      buildId: 'build_abc',
    });
    const hashed = receiptFromPacket(res.packet!, { buildId: 'build_abc', buildHash: '0123456789ABCDEF' });
    expect(hashed.buildHash).toBe('0123456789abcdef');
    expect(receiptFromPacket(res.packet!, { buildHash: 'not-a-hash' }).buildHash).toBeUndefined();
    // Persisted receipts keep their build hash.
    const storage = memoryStorage();
    saveReceipt(hashed, storage);
    expect(loadReceipts(storage)[0].buildHash).toBe('0123456789abcdef');
    const noHint = receiptFromPacket(res.packet!, { issueUrl: 'https://github.com/IrulanSB/siralim-atlas/issues/7' });
    expect(noHint.slugHint).toBe('cleric-angel-wall');
    expect(noHint.issueUrl).toBe('https://github.com/IrulanSB/siralim-atlas/issues/7');
    const rejectedIssue = receiptFromPacket(res.packet!, { issueUrl: 'http://github.com/IrulanSB/siralim-atlas/issues/7' });
    expect('issueUrl' in rejectedIssue).toBe(false);

    expect(checkIssueUrl('https://github.com/IrulanSB/siralim-atlas/issues/42').url).toBe('https://github.com/IrulanSB/siralim-atlas/issues/42');
    expect(checkIssueUrl('https://www.github.com/IrulanSB/siralim-atlas/issues/7/?x=1#issuecomment-2').ok).toBe(true);
    expect(checkIssueUrl('https://github.com/irulansb/siralim-atlas/issues/9').ok).toBe(true);
    for (const bad of [
      'http://github.com/IrulanSB/siralim-atlas/issues/42',
      'https://example.com/thread',
      'https://github.com/Other/repo/issues/42',
      'https://github.com/IrulanSB/siralim-atlas/pull/3',
      'https://github.com/IrulanSB/siralim-atlas/issues/new',
      'https://github.com/IrulanSB/siralim-atlas/issues/42/extra',
      'https://github.com/IrulanSB/siralim-atlas/issues/',
      'https://github.com/IrulanSB/siralim-atlas/issues',
      'javascript:alert(1)',
      'http://localhost/issue',
    ]) {
      const resCheck = checkIssueUrl(bad);
      expect(resCheck.ok, bad).toBe(false);
      expect(resCheck.error, bad).toBeTruthy();
    }
  });

  it('drops persisted issue URLs that are not https GitHub issues on the Atlas repo', () => {
    const rows = [
      { id: 'sub_http0000001', issueUrl: 'http://github.com/IrulanSB/siralim-atlas/issues/42' },
      { id: 'sub_evil0000001', issueUrl: 'https://evil.example/IrulanSB/siralim-atlas/issues/42' },
      { id: 'sub_other000001', issueUrl: 'https://github.com/Other/repo/issues/42' },
      { id: 'sub_pull000001', issueUrl: 'https://github.com/IrulanSB/siralim-atlas/pull/42' },
      { id: 'sub_valid000001', issueUrl: 'https://github.com/IrulanSB/siralim-atlas/issues/42/' },
    ].map((r) => ({ title: `Receipt ${r.id}`, createdAt: '2026-01-01T00:00:00.000Z', ...r }));
    const storage = memoryStorage({ [RECEIPTS_STORAGE_KEY]: JSON.stringify(rows) });
    const loaded = loadReceipts(storage);
    expect(loaded).toHaveLength(5);
    for (const r of loaded.slice(0, 4)) expect('issueUrl' in r, r.id).toBe(false);
    expect(loaded[4].issueUrl).toBe('https://github.com/IrulanSB/siralim-atlas/issues/42/');

    // Persisted updates also reject/drop invalid thread URLs.
    const updated = updateReceipt('sub_valid000001', { issueUrl: 'https://github.com/Other/repo/issues/42' }, storage);
    const updatedRow = updated.find((r) => r.id === 'sub_valid000001');
    expect(updatedRow && 'issueUrl' in updatedRow).toBe(false);
  });
});

// ===========================================================================
// Shared library matching
// ===========================================================================
describe('approved shared build matching', () => {
  const receipts: SubmissionReceipt[] = [
    { id: 'sub_approved0001', title: 'Approved Build', slugHint: 'approved-build', createdAt: '2026-12-20T10:00:00.000Z' },
    { id: 'sub_pending00001', title: 'Pending Build', slugHint: 'pending-build', createdAt: '2026-12-20T11:00:00.000Z' },
  ];
  const shared: SharedBuildLike[] = [
    { id: 'shared:approved-build', slug: 'approved-build', name: 'Approved Build', submissionId: 'sub_approved0001' },
    { id: 'shared:other-build', slug: 'other-build', name: 'Other Build', submissionId: 'sub_other0000001' },
    { id: 'shared:legacy-build', slug: 'legacy-build', name: 'Legacy Build' },
  ];

  it('matches receipts strictly by submissionId', () => {
    const map = findApprovedSharedBuildForReceipts(receipts, shared);
    expect(map.size).toBe(1);
    expect(map.get('sub_approved0001')?.slug).toBe('approved-build');
    expect(map.has('sub_pending00001')).toBe(false);
    expect(receiptStatus(receipts[0], shared)).toBe('approved');
    expect(receiptStatus(receipts[1], shared)).toBe('in-review');
    expect(receiptStatus({ id: 'sub_other0000001' }, shared)).toBe('approved');
    expect(findApprovedSharedBuildForReceipts(receipts, null).size).toBe(0);
    // Matching is by submission id, never by title/slug.
    expect(receiptStatus({ id: 'shared:approved-build' }, shared)).toBe('in-review');
  });

  it('reads shared builds defensively from AppData-like objects', () => {
    expect(sharedBuildsList(data).length).toBeGreaterThanOrEqual(0);
    expect(sharedBuildsList({ sharedBuilds: { builds: shared } })).toEqual(shared);
    expect(sharedBuildsList({ sharedBuilds: { builds: [null, { id: 5 }, ...shared] } })).toEqual(shared);
    expect(sharedBuildsList({})).toEqual([]);
    expect(sharedBuildsList(null)).toEqual([]);
    expect(sharedBuildsList({ sharedBuilds: { builds: 'bad' } })).toEqual([]);
    expect(sharedBuildViewHref(shared[0])).toBe('#/shared/approved-build');
    expect(sharedBuildViewHref({ id: 'shared:no-slug-field' })).toBe('#/shared/no-slug-field');
    expect(sharedPageUrl('cleric-wall', 'https://atlas.example/app')).toBe('https://atlas.example/app/#/shared/cleric-wall');
    expect(receiptViewRef({ id: 'sub_1', slug: 'cleric-wall', slugHint: 'x' })).toBe('cleric-wall');
    expect(receiptViewRef({ id: 'sub_1', slugHint: 'x' })).toBe('sub_1');
  });

  it('computes a stable canonical build fingerprint for exact duplicate blocking', () => {
    const base = sixCreatureBuild('Fingerprint Build');
    const canonical = canonicalizeBuildForSubmission(base);
    const fp = buildFingerprint(canonical);
    expect(fp.length).toBeGreaterThan(20);
    const hash = buildSubmissionHash(canonical);
    expect(hash).toMatch(/^[a-f0-9]{16}$/);
    expect(buildSubmissionHash(canonical)).toBe(hash);

    // Local identity/timestamps/root notes and generated nested ids do not change the fingerprint.
    const local = copyBuild(canonical);
    local.id = 'other-id';
    local.name = 'Other Name';
    local.createdAt = '2020-01-01T00:00:00.000Z';
    local.updatedAt = '2020-01-02T00:00:00.000Z';
    local.dataVersion = 'other-snapshot';
    local.notes = 'local root notes are not published';
    local.party[0].id = 'other-slot-id';
    expect(buildFingerprint(local)).toBe(fp);
    expect(buildSubmissionHash(local)).toBe(hash);

    // Slot notes, nether notes, spec and content changes produce a different fingerprint.
    const slotNote = copyBuild(canonical);
    slotNote.party[0].notes = 'different slot note';
    expect(buildFingerprint(slotNote)).not.toBe(fp);
    const otherSpec = copyBuild(canonical);
    otherSpec.specializationId = 'spec:animator';
    expect(buildFingerprint(otherSpec)).not.toBe(fp);
  });

  it('blocks exact duplicates of approved shared builds and in-review receipts', () => {
    const build = canonicalizeBuildForSubmission(sixCreatureBuild('Duplicate Build'));
    const sharedRecord: SharedBuildLike = {
      id: 'shared:dup-build',
      slug: 'dup-build',
      name: 'Duplicate Build',
      submissionId: 'sub_approved_dup',
      build: canonicalizeBuildForSubmission({ ...copyBuild(build), name: 'Cleric — Duplicate Build', notes: 'Approved build by someone.' }),
    };
    const sharedList: SharedBuildLike[] = [sharedRecord];
    expect(findDuplicateSharedBuild(build, sharedList)?.slug).toBe('dup-build');
    const changed = copyBuild(build);
    changed.party[0].notes = 'changed slot note';
    expect(findDuplicateSharedBuild(changed, sharedList)).toBeNull();
    expect(findDuplicateSharedBuild(build, null)).toBeNull();

    const dataWithShared = { ...data, sharedBuilds: { meta: data.sharedBuilds.meta, builds: sharedList } } as unknown as AppData;
    const draft = validDraft({ build: structuredClone(build) });
    const blocked = validateSubmissionDraft(draft, dataWithShared, index);
    expect(blocked.ok).toBe(false);
    expect(blocked.submittable).toBe(true);
    expect(blocked.blockers.some((b) => b.id === 'duplicate-approved' && b.field === 'build' && b.advisory === true)).toBe(true);
    expect(blocked.fieldErrors.build).toMatch(/exact duplicate of an approved shared build/i);
    const built = buildSubmissionPacket(draft, dataWithShared, index, { now: FIXED_NOW, submissionId: 'sub_blocked00001' });
    expect(built.ok).toBe(false);
    expect(built.packet).toBeNull();

    // Changing the build clears the approved duplicate block.
    const changedDraft = validDraft({ build: structuredClone(changed) });
    expect(validateSubmissionDraft(changedDraft, dataWithShared, index).blockers.some((b) => b.id === 'duplicate-approved')).toBe(false);

    // In-review receipt with the same fingerprint blocks until approved/changed.
    const receipt: SubmissionReceipt = {
      id: 'sub_inreview0001', title: 'Duplicate Build', slugHint: 'duplicate-build',
      createdAt: FIXED_NOW.toISOString(), status: 'in-review', buildHash: buildSubmissionHash(build),
    };
    expect(findInReviewDuplicateReceipt(build, [receipt], [])?.id).toBe('sub_inreview0001');
    expect(findInReviewDuplicateReceipt(build, [receipt], [{ ...sharedRecord, submissionId: receipt.id }])).toBeNull();
    const inReviewBlocked = validateSubmissionDraft(draft, data, index, { receipts: [receipt], sharedBuilds: [] });
    expect(inReviewBlocked.ok).toBe(false);
    expect(inReviewBlocked.submittable).toBe(true);
    expect(inReviewBlocked.blockers.some((b) => b.id === 'duplicate-in-review' && b.advisory === true)).toBe(true);
    // Without receipts the same draft is clear (approved list empty).
    expect(validateSubmissionDraft(draft, data, index, { receipts: [], sharedBuilds: [] }).ok).toBe(true);
  });

  it('derives saved-build submission status for row badges', () => {
    const receipts: SubmissionReceipt[] = [
      {
        id: 'sub_approved1', title: 'Approved Build', slugHint: 'approved-build', buildId: 'build_approved',
        createdAt: '2026-12-20T10:00:00.000Z', status: 'in-review',
      },
      {
        id: 'sub_pending1', title: 'Pending Build', slugHint: 'pending-build', buildId: 'build_pending',
        createdAt: '2026-12-21T10:00:00.000Z', status: 'in-review',
      },
      {
        id: 'sub_newer1', title: 'Approved Build v2', slugHint: 'approved-build-v2', buildId: 'build_approved',
        createdAt: '2026-12-22T10:00:00.000Z', status: 'in-review',
      },
    ];
    const shared: SharedBuildLike[] = [
      { id: 'shared:approved-build', slug: 'approved-build', name: 'Approved Build', submissionId: 'sub_approved1', publishedRevision: 3 },
    ];
    expect(submissionStatusForSavedBuild({ id: 'build_approved' }, receipts, shared)).toMatchObject({
      status: 'approved', label: 'Approved', slug: 'approved-build', revision: 3,
      sharedBuild: shared[0], receipt: receipts[0],
    });
    expect(submissionStatusForSavedBuild({ id: 'build_pending' }, receipts, shared)).toMatchObject({
      status: 'in-review', label: 'In review', slug: null, revision: null, sharedBuild: null,
      receipt: receipts[1],
    });
    expect(submissionStatusForSavedBuild({ id: 'build_never' }, receipts, shared)).toBeNull();
    expect(submissionStatusForSavedBuild(null, receipts, shared)).toBeNull();
    expect(submissionStatusForSavedBuild('build_approved', receipts, shared)?.status).toBe('approved');
    expect(submissionStatusForSavedBuild({ id: 'build_pending' }, null, shared)).toBeNull();
  });
});

// ===========================================================================
// Draft metadata persistence
// ===========================================================================
describe('local draft metadata', () => {
  it('saves and restores non-build metadata, ignoring junk', () => {
    const storage = memoryStorage();
    const meta = { ...validDraft(), build: undefined } as unknown as Omit<SubmissionDraft, 'build'>;
    delete (meta as unknown as Record<string, unknown>).build;
    saveDraftMeta(meta, storage);
    const restored = loadDraftMeta(storage);
    expect(restored.credit).toBe('Test Player');
    expect(restored.title).toBe('Cleric Angel Wall');
    expect(restored.stage).toBe('story');
    expect(restored.rd).toBe('60');
    expect(restored.tags).toEqual(['beginner-friendly', 'tanky']);
    expect(restored.summary).toBe(meta.summary);
    expect(restored.strategy).toBe(STRATEGY);
    expect(restored.turnOrder).toBe('');
    expect(restored.macros).toBe('');
    expect(restored.contentWarnings).toEqual([]);
    expect(restored.slotNotes).toEqual(['', '', '', '', '', '']);
    expect(restored.plannerUrl).toBe(meta.plannerUrl);
    expect(restored.sourceUrl).toBe(meta.sourceUrl);
    expect('declarationAccepted' in restored).toBe(false);
    expect('licenseAccepted' in restored).toBe(false);
    expect('license' in restored).toBe(false);
    expect('build' in restored).toBe(false);
    const storedRaw = JSON.parse(storage.data['siralim-atlas.submit-draft.v1']) as Record<string, unknown>;
    expect('declarationAccepted' in storedRaw).toBe(false);
    expect('licenseAccepted' in storedRaw).toBe(false);
    expect('license' in storedRaw).toBe(false);

    // Legacy declaration/license keys left in storage are ignored on load.
    const legacy = memoryStorage({
      'siralim-atlas.submit-draft.v1': JSON.stringify({
        credit: 'Legacy Player', declarationAccepted: true, licenseAccepted: true, license: 'cc-by-4.0',
      }),
    });
    expect(loadDraftMeta(legacy)).toEqual({ credit: 'Legacy Player' });

    const bad = memoryStorage({ 'siralim-atlas.submit-draft.v1': '{"credit": 42, "stage": "nonsense", "tags": ["tanky", "evil", 3], "rd": 5}' });
    expect(loadDraftMeta(bad)).toEqual({ tags: ['tanky'] });
    expect(loadDraftMeta(memoryStorage({ 'siralim-atlas.submit-draft.v1': '{"credit": "ignored?"}' })).credit).toBe('ignored?');
    expect(loadDraftMeta(memoryStorage({ 'siralim-atlas.submit-draft.v1': 'garbage' }))).toEqual({});
    expect(loadDraftMeta(null)).toEqual({});
    expect(() => saveDraftMeta(meta, null)).not.toThrow();
  });

  it('persists commentary fields, content warnings, and slot commentary overlay', () => {
    const storage = memoryStorage();
    const meta = {
      ...emptySubmissionDraft(),
      title: 'Draft',
      strategy: STRATEGY,
      turnOrder: 'Buff -> Shield',
      macros: 'Shield macro',
      statPriorities: 'HP',
      matchups: 'Bosses',
      weakness: 'Dispel',
      whenToUse: 'Story',
      gate: 'Tier 50',
      mandatory: 'Healer',
      anointNotes: 'Sustain',
      relicNotes: 'Optional',
      changelog: 'v1',
      contentWarnings: ['Bright effects', 'Flashing'],
      slotNotes: ['Slot 1 note', '', 'Slot 3 note', '', '', ''],
      plannerUrl: 'https://berated-bert.github.io/siralim-planner/#x',
      sourceUrl: 'https://example.com/x',
      experimental: true,
    } as Omit<SubmissionDraft, 'build'>;
    saveDraftMeta(meta, storage);
    const restored = loadDraftMeta(storage);
    expect(restored.turnOrder).toBe('Buff -> Shield');
    expect(restored.macros).toBe('Shield macro');
    expect(restored.statPriorities).toBe('HP');
    expect(restored.matchups).toBe('Bosses');
    expect(restored.weakness).toBe('Dispel');
    expect(restored.whenToUse).toBe('Story');
    expect(restored.gate).toBe('Tier 50');
    expect(restored.mandatory).toBe('Healer');
    expect(restored.anointNotes).toBe('Sustain');
    expect(restored.relicNotes).toBe('Optional');
    expect(restored.changelog).toBe('v1');
    expect(restored.contentWarnings).toEqual(['Bright effects', 'Flashing']);
    expect(restored.slotNotes).toEqual(['Slot 1 note', '', 'Slot 3 note', '', '', '']);
  });

  it('normalizes content warnings and exposes pristine/commentary helpers', () => {
    expect(normalizeContentWarnings('one\n\n two \n')).toEqual(['one', 'two']);
    expect(normalizeContentWarnings(['one', '  ', 3, 'two'])).toEqual(['one', 'two']);
    expect(COMMENTARY_FIELD_LABELS.strategy).toBe('Strategy & game plan');
    expect(SUBMISSION_COMMENTARY_FIELDS.map((f) => f.key)).toContain('turnOrder');
    const build = sixCreatureBuild();
    build.party[0].notes = 'Orig';
    const copy = applySlotNotesOverlay(build, ['New', '', '', '', '', '']);
    expect(copy.party[0].notes).toBe('New');
    expect(build.party[0].notes).toBe('Orig');
    expect(isPristineEmptySlot({ creatureId: null, gems: [], notes: '' })).toBe(true);
    expect(isPristineEmptySlot({ creatureId: null, gems: [{ spellId: null, tier: 1, propertyIds: [null, null, null] }] })).toBe(true);
    expect(isPristineEmptySlot({ creatureId: null, gems: [{ spellId: 'spell:x', tier: 1, propertyIds: [null, null, null] }] })).toBe(false);
  });
});

// ===========================================================================
// Per-build drafts
// ===========================================================================
describe('per-build submission drafts', () => {
  it('isolates drafts by buildId and clears one build without touching another', () => {
    const storage = memoryStorage();
    const base = emptySubmissionDraft();
    const { build: _b, ...metaBase } = base;
    saveDraftMetaForBuild('build_a', { ...metaBase, title: 'Build A title', credit: 'Alice', strategy: 'A strategy' }, storage);
    saveDraftMetaForBuild('build_b', { ...metaBase, title: 'Build B title', credit: 'Bob', summary: 'B summary' }, storage);

    expect(loadDraftMetaForBuild('build_a', storage).title).toBe('Build A title');
    expect(loadDraftMetaForBuild('build_a', storage).credit).toBe('Alice');
    expect(loadDraftMetaForBuild('build_b', storage).title).toBe('Build B title');
    expect(loadDraftMetaForBuild('build_b', storage).credit).toBe('Bob');
    expect(loadDraftMetaForBuild('build_c', storage)).toEqual({});
    expect(loadDraftMetaForBuild('', storage)).toEqual({});
    expect(loadDraftMetaForBuild('build_a', null)).toEqual({});

    const raw = JSON.parse(storage.getItem(SUBMIT_DRAFTS_STORAGE_KEY) ?? '{}');
    expect(Object.keys(raw).sort()).toEqual(['build_a', 'build_b']);

    clearDraftMetaForBuild('build_a', storage);
    expect(loadDraftMetaForBuild('build_a', storage)).toEqual({});
    expect(loadDraftMetaForBuild('build_b', storage).title).toBe('Build B title');
  });

  it('keeps legacy single-draft helpers separate from per-build drafts and tolerates junk', () => {
    const storage = memoryStorage({ [SUBMIT_DRAFTS_STORAGE_KEY]: 'not json' });
    expect(loadDraftMetaForBuild('build_x', storage)).toEqual({});
    saveDraftMetaForBuild('build_x', { ...(emptySubmissionDraft() as SubmissionDraft), title: 'X', credit: 'Y', stage: 'story', rd: '50', tags: ['tanky'], summary: 'sum', strategy: 'strat', turnOrder: '', macros: '', statPriorities: '', matchups: '', weakness: '', whenToUse: '', gate: '', mandatory: '', anointNotes: '', relicNotes: '', changelog: '', contentWarnings: [], slotNotes: [], plannerUrl: '', sourceUrl: '', experimental: false }, storage);
    expect(loadDraftMetaForBuild('build_x', storage).title).toBe('X');
    expect(loadDraftMeta(storage)).toEqual({});
    const legacy = memoryStorage();
    saveDraftMeta({ ...(emptySubmissionDraft() as SubmissionDraft), title: 'Legacy', credit: '', stage: '', rd: '', tags: [], summary: '', strategy: '', turnOrder: '', macros: '', statPriorities: '', matchups: '', weakness: '', whenToUse: '', gate: '', mandatory: '', anointNotes: '', relicNotes: '', changelog: '', contentWarnings: [], slotNotes: [], plannerUrl: '', sourceUrl: '', experimental: false }, legacy);
    expect(loadDraftMeta(legacy).title).toBe('Legacy');
    expect(loadDraftMetaForBuild('build_legacy', legacy)).toEqual({});
    clearDraftMeta(legacy);
    expect(loadDraftMeta(legacy)).toEqual({});
  });
});

// ===========================================================================
// Backend-native receipts
// ===========================================================================
describe('backend-native receipts', () => {
  const build = sixCreatureBuild('Receipt Build');

  it('builds receipts from backend submissions with status, note, slug and snapshot', () => {
    const receipt = receiptFromAtlasSubmission({
      id: 'sub_backend0001',
      status: 'in_review',
      slug: 'cleric-angel-wall',
      meta: { title: 'Cleric Angel Wall', credit: 'Test Player', era: 'story', summary: 'Summary', strategy: 'Strategy', tags: ['tanky'], realmDepth: 60 },
      reviewerNote: 'Looks good.',
      createdAt: '2026-12-22T10:00:00.000Z',
      revision: 2,
      supersedes: 'cleric-angel-wall-v1',
      build,
    }, { buildId: 'build_1', buildHash: '0123456789abcdef', now: new Date('2026-12-22T10:05:00.000Z') });
    expect(receipt.id).toBe('sub_backend0001');
    expect(receipt.status).toBe('in-review');
    expect(receipt.slug).toBe('cleric-angel-wall');
    expect(receipt.reviewerNote).toBe('Looks good.');
    expect(receipt.revision).toBe(2);
    expect(receipt.supersedes).toBe('cleric-angel-wall-v1');
    expect(receipt.buildId).toBe('build_1');
    expect(receipt.buildHash).toBe('0123456789abcdef');
    expect(receipt.snapshot?.build.name).toBe('Receipt Build');
    expect(receipt.snapshot?.meta.era).toBe('story');

    const minimal = receiptFromAtlasSubmission({ id: 'sub_backend0002', status: 'approved', meta: { title: 'Minimal Build' } }, { now: new Date('2026-12-22T11:00:00.000Z') });
    expect(minimal.status).toBe('approved');
    expect(minimal.createdAt).toBe('2026-12-22T11:00:00.000Z');
    expect(minimal.snapshot).toBeUndefined();
    expect(receiptStatusLabel('needs-changes')).toBe('Needs changes');
    expect(receiptStatusLabel('declined')).toBe('Declined');
    expect(receiptStatusLabel(undefined)).toBe('In review');
  });

  it('merges backend status/reviewer note updates into receipts', () => {
    const receipt: SubmissionReceipt = {
      id: 'sub_merge00001', title: 'Merge Build', slugHint: 'merge-build', createdAt: '2026-12-20T00:00:00.000Z', status: 'in-review', buildId: 'build_1',
    };
    const merged = mergeReceiptWithSubmission(receipt, {
      id: 'sub_merge00001', status: 'needs_changes', slug: 'merge-build', reviewerNote: 'Please add the relic tier.', updatedAt: '2026-12-21T00:00:00.000Z',
      meta: { title: 'Merge Build', credit: 'Author', era: 'guilds', summary: 'Summarized', strategy: 'Long strategy' }, build,
    });
    expect(merged.status).toBe('needs-changes');
    expect(merged.reviewerNote).toBe('Please add the relic tier.');
    expect(merged.slug).toBe('merge-build');
    expect(merged.updatedAt).toBe('2026-12-21T00:00:00.000Z');
    expect(merged.snapshot?.build.name).toBe('Receipt Build');
    expect(effectiveReceiptStatus({ id: 'sub_merge00001', status: 'needs-changes' }, [])).toBe('needs-changes');
  });

  it('keeps receipts independent from saved builds and caps snapshot bloat', () => {
    const storage = memoryStorage();
    const rows: SubmissionReceipt[] = Array.from({ length: 16 }, (_, i) => ({
      id: `sub_snap${String(i).padStart(4, '0')}`,
      title: `Build ${i}`,
      slugHint: `build-${i}`,
      createdAt: `2026-12-${String(1 + i).padStart(2, '0')}T00:00:00.000Z`,
      status: 'in-review' as const,
      buildId: `deleted_build_${i}`,
      snapshot: { build: sixCreatureBuild(`Snapshot ${i}`), meta: { title: `Build ${i}`, credit: 'A', era: 'story', summary: 's', strategy: 'g' } },
    }));
    const saved = saveReceipts(rows, storage);
    expect(saved).toHaveLength(16);
    const loaded = loadReceipts(storage);
    // Receipts remain visible even though none of their buildIds exist in local builds.
    expect(loaded).toHaveLength(16);
    expect(loaded.every((r) => r.buildId?.startsWith('deleted_build_'))).toBe(true);
    expect(loaded.filter((r) => !!r.snapshot)).toHaveLength(MAX_RECEIPT_SNAPSHOTS);
    expect(loaded[MAX_RECEIPT_SNAPSHOTS - 1].snapshot).toBeDefined();
    expect(loaded[MAX_RECEIPT_SNAPSHOTS].snapshot).toBeUndefined();
    const removed = removeReceipt(saved[0].id, storage);
    expect(removed).toHaveLength(15);
    expect(removed.some((r) => r.id === saved[0].id)).toBe(false);
  });

  it('does not block duplicates for declined receipts', () => {
    const b = sixCreatureBuild('Declined Duplicate');
    const receipt: SubmissionReceipt = {
      id: 'sub_declined01', title: 'Declined', slugHint: 'declined', createdAt: '2026-12-20T00:00:00.000Z', status: 'declined', buildHash: buildSubmissionHash(b),
    };
    expect(findInReviewDuplicateReceipt(b, [receipt], [])).toBeNull();
    expect(findInReviewDuplicateReceipt(b, [{ ...receipt, status: 'in-review' }], [])?.id).toBe('sub_declined01');
  });
});

// ===========================================================================
// Revisions: detection + diff
// ===========================================================================
describe('revision detection and simple field diff', () => {
  const publishedBuild = sixCreatureBuild('Published Build');
  const shared: SharedBuildLike[] = [
    {
      id: 'shared:cleric-angel-wall',
      slug: 'cleric-angel-wall',
      name: 'Cleric Angel Wall',
      submissionId: 'sub_old0000001',
      credit: 'Old Author',
      author: 'Old Author',
      stage: 'post-story',
      description: 'Old summary text for the wall.',
      setup: 'Old strategy text for the wall.',
      turnOrder: 'Old turn order',
      macros: 'Old macros',
      statPriorities: 'Old priorities',
      rd: 90,
      tags: ['tanky'],
      publishedRevision: 2,
      revisionHistory: [{ revision: 1 }, { revision: 2 }],
      approvedAt: '2026-12-10T00:00:00.000Z',
      build: publishedBuild,
    },
    {
      id: 'shared:other-build',
      slug: 'other-build',
      name: 'Other Build',
      submissionId: 'sub_other00001',
      publishedRevision: 1,
      approvedAt: '2026-12-11T00:00:00.000Z',
      build: sixCreatureBuild('Other Build'),
    },
  ];
  const receipts: SubmissionReceipt[] = [
    { id: 'sub_old0000001', title: 'Cleric Angel Wall', slugHint: 'cleric-angel-wall', createdAt: '2026-12-09T00:00:00.000Z', buildId: 'build_rev', status: 'approved' },
  ];

  it('detects the approved receipt on a build and offers the next revision', () => {
    const target = detectBuildRevisionTarget('build_rev', receipts, shared);
    expect(target?.ref).toBe('cleric-angel-wall');
    expect(target?.publishedRevision).toBe(2);
    expect(target?.nextRevision).toBe(3);
    expect(target?.slug).toBe('cleric-angel-wall');
    expect(detectBuildRevisionTarget('build_other', receipts, shared)).toBeNull();
    expect(resolveRevisionTargetByRef('cleric-angel-wall', shared, receipts)?.nextRevision).toBe(3);
    expect(resolveRevisionTargetByRef('shared:other-build', shared, receipts)?.nextRevision).toBe(2);
    expect(resolveRevisionTargetByRef('sub_other00001', shared, receipts)?.ref).toBe('other-build');
    expect(resolveRevisionTargetByRef('missing', shared, receipts)).toBeNull();
    const all = approvedRevisionTargets(shared, receipts);
    expect(all.map((t) => t.ref)).toEqual(['other-build', 'cleric-angel-wall']);
    expect(all.find((t) => t.ref === 'cleric-angel-wall')?.receipt?.id).toBe('sub_old0000001');
  });

  it('diffs submitted fields against the published revision', () => {
    const same = diffSubmissionAgainstShared({
      title: 'Cleric Angel Wall',
      credit: 'Old Author',
      stage: 'post-story',
      rd: '90',
      tags: ['tanky'],
      summary: 'Old summary text for the wall.',
      strategy: 'Old strategy text for the wall.',
      turnOrder: 'Old turn order',
      macros: 'Old macros',
      statPriorities: 'Old priorities',
    }, publishedBuild, shared[0], index);
    expect(same.every((row) => !row.changed)).toBe(true);
    expect(same).toHaveLength(11);

    const revised = diffSubmissionAgainstShared({
      title: 'Cleric Angel Wall v3',
      credit: 'New Author',
      stage: 'guilds',
      rd: '120',
      tags: ['tanky', 'endgame'],
      summary: 'New summary text for the wall.',
      strategy: 'Old strategy text for the wall.',
      turnOrder: 'New turn order',
      macros: 'Old macros',
      statPriorities: 'Old priorities',
    }, publishedBuild, shared[0], index);
    const changed = revised.filter((row) => row.changed).map((row) => row.field);
    expect(changed).toEqual(['title', 'credit', 'era', 'summary', 'turnOrder', 'realmDepth', 'tags']);
    expect(revised.find((r) => r.field === 'era')?.to).toContain('Guilds');
    expect(revised.find((r) => r.field === 'realmDepth')?.to).toBe('RD 120');
    expect(revised.find((r) => r.field === 'tags')?.to).toBe('Endgame, Tanky');
  });
});
