import { describe, expect, it, vi } from 'vitest';
import { makeTestBuild, testData, testIndex } from '../features/playbook/playbookTestFixtures';
import { AUTH_STORAGE_KEY, loadAuthSession, saveAuthSession } from './accountApi';
import type { AuthSession } from './accountApi';
import { createEmptyBuild, validateBuild } from './build';
import { encodeBuild } from './codec';
import { syncReceiptsWithBackend, applySubmissionToReceipt } from './communitySync';
import type { AtlasSubmitRequest, CacheStorage } from './iruApi';
import { addMacro } from './macros';
import {
  SUBMISSION_EDIT_LINKS_KEY, buildRevisionPayload, checkRevisionPayloadSize, createSubmissionRevision,
  describeRevisionError, describeRevisionOpenState, getOwnSubmission, getSubmissionEditLink, listOwnSubmissions,
  loadSubmissionEditLinks, metaStateFromSubmissionSource, pickRevisionBase, revisionStatusLabel, revisionStatusTone,
  saveSubmissionEditLink, submitAtlasSubmissionAuthed,
} from './revisionApi';
import type { OwnedRevision, OwnedSubmissionDetail, OwnedSubmissionDetailResponse } from './revisionApi';
import { diffSubmissionRevision } from './submissionDiff';
import type { DiffEntry, DiffSourceInput } from './submissionDiff';
import {
  COMMENTARY_FIELD_LABELS, MAX_RECEIPTS, MAX_RECEIPT_SNAPSHOTS, RECEIPTS_STORAGE_KEY, SUBMISSION_COMMENTARY_FIELDS,
  SUBMISSION_FORMAT, SUBMISSION_FORMAT_VERSION, SUBMISSION_LIMITS, SUBMISSION_TAGS, SUBMIT_DRAFTS_STORAGE_KEY,
  addReceipt, applySlotNotesOverlay, approvedRevisionTargets, awaitReceiptSnapshotWrites, buildAtlasSubmissionMeta,
  buildAtlasSubmissionRequest, buildFingerprint, buildSubmissionHash, buildSubmissionPacket,
  canonicalizeBuildForSubmission, checkIssueUrl, checkPlannerUrl, checkPublicUrl, clearDraftMeta,
  clearDraftMetaForBuild, clearReceiptSnapshots, detectBuildRevisionTarget, diffSubmissionAgainstShared,
  effectiveReceiptStatus, emptySubmissionDraft, findApprovedSharedBuildForReceipts, findDuplicateSharedBuild,
  findInReviewDuplicateReceipt, formatPacketJson, hydrateReceiptSnapshots, isPristineEmptySlot, isSubmissionId,
  loadDraftMeta, loadDraftMetaForBuild, loadReceipts, makeSubmissionId, mergeReceiptWithSubmission,
  normalizeContentWarnings, packetByteLength, receiptFromAtlasSubmission, receiptFromPacket, receiptStatus,
  receiptStatusLabel, receiptViewRef, removeReceipt, resetReceiptSnapshotMemoryForTests, resolveRevisionTargetByRef,
  resolveSubmissionSource, saveDraftMeta, saveDraftMetaForBuild, saveReceipt, saveReceipts, sharedBuildsList,
  sharedBuildViewHref, sharedPageUrl, slugHintFor, slugifySubmission, submissionStatusForSavedBuild, updateReceipt,
  validateSubmissionDraft,
} from './submissions';
import type { ReceiptStorage, SharedBuildLike, SubmissionDraft, SubmissionReceipt } from './submissions';
import { createMemoryKvBackend, idbEntries, idbGet, resetIdbStoreForTests, type IdbKvBackend } from './idbStore';
import { IDB_RECEIPT_SNAPSHOT_PREFIX, receiptSnapshotIdbKey } from './storageKeys';
import type { Build } from './types';
import { memoryStorage, testEnv } from './advisor/testFixtures';

const { data, index } = testEnv();

function sixCreatureBuild(name = 'Cleric Angel Wall'): Build {
  const b = createEmptyBuild(data.meta.snapshot, name);
  b.specializationId = 'spec:cleric';
  data.creatures.slice(0, 6).forEach((c, i) => { b.party[i].creatureId = c.id; });
  return b;
}
function warningBuild(): Build {
  const b = sixCreatureBuild('Cleric Warning Build');
  b.party[0].artifact.tier = 2;
  return b;
}
function illegalBuild(): Build {
  const b = sixCreatureBuild('Illegal Artifact Tier');
  b.party[0].artifact.typeId = 'shield';
  b.party[0].artifact.tier = 0;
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
function receiptStorage(initial: Record<string, string> = {}): ReceiptStorage & { data: Record<string, string> } {
  const store = {
    data: { ...initial },
    getItem(key: string) { return Object.prototype.hasOwnProperty.call(store.data, key) ? store.data[key] : null; },
    setItem(key: string, value: string) { store.data[key] = String(value); },
  };
  return store;
}
const copyBuild = (b: Build): Build => JSON.parse(JSON.stringify(b)) as Build;
const FIXED_NOW = new Date('2026-12-20T12:34:56.000Z');

describe('submission draft validation and packets', () => {
  it('accepts legal drafts, formats packets and keeps rule warnings/errors advisory', () => {
    const legal = validateBuild(sixCreatureBuild(), data, index);
    expect(legal.filter((i) => i.severity !== 'info')).toEqual([]);
    expect(validateBuild(warningBuild(), data, index).some((i) => i.id === 'slot-1-artifact-no-type')).toBe(true);
    expect(validateBuild(illegalBuild(), data, index).some((i) => i.id === 'slot-1-artifact-tier' && i.severity === 'error')).toBe(true);

    const pre = validateSubmissionDraft(validDraft(), data, index);
    expect(pre).toMatchObject({
      ok: true, blockers: [], fieldErrors: {}, errorCount: 0, warningCount: 0, creatures: 6,
    });
    const res = buildSubmissionPacket(validDraft(), data, index, { now: FIXED_NOW, submissionId: 'sub_testfixed0001' });
    expect(res.ok).toBe(true);
    const packet = res.packet!;
    expect(packet).toMatchObject({
      format: SUBMISSION_FORMAT, formatVersion: SUBMISSION_FORMAT_VERSION,
      submissionId: 'sub_testfixed0001', submittedAt: '2026-12-20T12:34:56.000Z',
      clientChecks: { preflight: { errors: 0, warnings: 0, info: 0, creatures: 6 }, dataVersion: data.meta.snapshot },
    });
    expect(packet.content).toMatchObject({
      title: 'Cleric Angel Wall', credit: 'Test Player', stage: 'story', rd: 60, tags: ['beginner-friendly', 'tanky'],
      experimental: false, plannerUrl: 'https://berated-bert.github.io/siralim-planner/#abc', sourceUrl: 'https://example.com/posts/123',
    });
    for (const banned of ['license', 'licenseAccepted', 'declarationAccepted']) expect(banned in packet.content).toBe(false);
    expect(packet.content.build.party).toHaveLength(6);
    expect(packet.content.build.party.every((s) => !!s.creatureId)).toBe(true);
    expect(JSON.parse(formatPacketJson(packet))).toEqual(packet);

    const warnDraft = validDraft({ build: warningBuild() });
    const warnPre = validateSubmissionDraft(warnDraft, data, index);
    expect(warnPre).toMatchObject({ ok: true, submittable: true, errorCount: 0, warningCount: 1, blockers: [] });
    expect(buildSubmissionPacket(warnDraft, data, index, { now: FIXED_NOW, submissionId: 'sub_warn000001' }).packet!.clientChecks.preflight)
      .toMatchObject({ warnings: 1, errors: 0 });

    const blocked = illegalBuild();
    blocked.party[1].artifact.tier = 2;
    const blockedDraft = validDraft({ build: blocked });
    const blockedPre = validateSubmissionDraft(blockedDraft, data, index);
    expect(blockedPre).toMatchObject({ submittable: true, ok: false });
    expect(blockedPre.errorCount).toBeGreaterThan(0);
    expect(blockedPre.warningCount).toBeGreaterThan(0);
    expect(blockedPre.blockers.every((b) => b.advisory === true)).toBe(true);
    expect(blockedPre.blockers.some((b) => b.field === 'build' && b.advisory === true)).toBe(true);
    const request = buildAtlasSubmissionRequest(blockedDraft, blockedPre.canonicalBuild!, { supersedes: null });
    expect(request.build.party[0].artifact.tier).toBe(0);
    expect(request.meta.era).toBe('story');
    expect('supersedes' in request.meta).toBe(false);
    expect(validateSubmissionDraft(validDraft({ build: blocked, title: '' }), data, index)).toMatchObject({ submittable: false });
    const badNotes = illegalBuild();
    badNotes.notes = 'Contact player@example.com';
    const notesRes = validateSubmissionDraft(validDraft({ build: badNotes }), data, index);
    expect(notesRes.submittable).toBe(false);
    expect(notesRes.blockers.some((b) => /Build notes/.test(b.message) && !b.advisory)).toBe(true);

    const fixedDraft = validDraft();
    const fixed = buildSubmissionPacket(fixedDraft, data, index, { now: FIXED_NOW, submissionId: 'sub_fixed000001' });
    expect(fixed).toEqual(buildSubmissionPacket(fixedDraft, data, index, { now: FIXED_NOW, submissionId: 'sub_fixed000001' }));
    const id1 = makeSubmissionId(FIXED_NOW.getTime(), () => 0.123456);
    const id2 = makeSubmissionId(FIXED_NOW.getTime(), () => 0.987654);
    expect(id1).toBe(makeSubmissionId(FIXED_NOW.getTime(), () => 0.123456));
    expect(id1).not.toBe(id2);
    expect(isSubmissionId(id1)).toBe(true);
    expect(isSubmissionId(buildSubmissionPacket(validDraft(), data, index, { now: FIXED_NOW }).packet!.submissionId)).toBe(true);
  });

  it('handles empty/partial parties, pristine empty slots and slot overlay commentary', () => {
    expect(validateSubmissionDraft(validDraft({ build: null }), data, index)).toMatchObject({
      ok: false, submittable: false, fieldErrors: { build: expect.stringMatching(/Choose a saved build/) },
    });
    const five = sixCreatureBuild();
    five.party[5].creatureId = null;
    const fiveRes = validateSubmissionDraft(validDraft({ build: five }), data, index);
    expect(fiveRes).toMatchObject({ ok: true, blockers: [], creatures: 5, errorCount: 0 });
    expect(isPristineEmptySlot(fiveRes.canonicalBuild!.party[5])).toBe(true);
    expect(fiveRes.canonicalBuild!.party[5].gems).toEqual([]);
    expect(buildSubmissionPacket(validDraft({ build: five }), data, index, { now: FIXED_NOW, submissionId: 'sub_partial005' }).packet!)
      .toMatchObject({ formatVersion: 2, clientChecks: { preflight: { creatures: 5 } } });
    const zero = sixCreatureBuild();
    for (const slot of zero.party) slot.creatureId = null;
    const zeroRes = validateSubmissionDraft(validDraft({ build: zero }), data, index);
    expect(zeroRes).toMatchObject({ ok: false, submittable: true, creatures: 0 });
    expect(zeroRes.blockers.some((b) => b.id === 'party-empty' && b.advisory === true)).toBe(true);
    const dup = sixCreatureBuild();
    dup.party[1].creatureId = dup.party[0].creatureId;
    expect(validateSubmissionDraft(validDraft({ build: dup }), data, index).ok).toBe(true);
    const badPartial = illegalBuild();
    badPartial.party[5].creatureId = null;
    const badRes = validateSubmissionDraft(validDraft({ build: badPartial }), data, index);
    expect(badRes).toMatchObject({ ok: false, submittable: true, creatures: 5 });
    expect(badRes.blockers.some((b) => /Artifact tier/.test(b.message) && b.advisory === true)).toBe(true);
    expect(buildSubmissionPacket(validDraft({ build: badPartial }), data, index, { now: FIXED_NOW })).toMatchObject({ ok: false, packet: null });

    const pristine = sixCreatureBuild();
    pristine.party[5].creatureId = null;
    expect(isPristineEmptySlot(pristine.party[5])).toBe(true);
    expect(validateSubmissionDraft(validDraft({ build: pristine }), data, index).ok).toBe(true);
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
      expect(res, label).toMatchObject({ ok: false, submittable: true });
      expect(res.blockers.some((x) => x.id === 'slot-4-empty-content' && x.advisory === true), label).toBe(true);
    }
    const relicBuild = sixCreatureBuild();
    relicBuild.party[2].creatureId = null;
    relicBuild.relics = [{ id: 'relic_1', relicId: data.relics[0].id, bearer: 2, rank: 10 }];
    const relicRes = validateSubmissionDraft(validDraft({ build: relicBuild }), data, index);
    expect(relicRes).toMatchObject({ ok: false, submittable: true });
    expect(relicRes.blockers.some((x) => x.id === 'relic-bearer-empty' && x.advisory === true)).toBe(true);

    const overlayBuild = sixCreatureBuild();
    overlayBuild.party[0].notes = 'Original slot 1 note.';
    overlayBuild.party[1].creatureId = null;
    const overlayRes = validateSubmissionDraft(validDraft({ build: overlayBuild, slotNotes: ['Edited slot 1 commentary.', '', '', '', '', ''] }), data, index);
    expect(overlayRes.ok).toBe(true);
    expect(overlayRes.canonicalBuild!.party[0].notes).toBe('Edited slot 1 commentary.');
    expect(overlayBuild.party[0].notes).toBe('Original slot 1 note.');
    expect(buildSubmissionPacket(validDraft({ build: overlayBuild, slotNotes: ['Edited slot 1 commentary.', '', '', '', '', ''] }), data, index, { now: FIXED_NOW, submissionId: 'sub_slotnote001' }).packet!.content.build.party[0].notes)
      .toBe('Edited slot 1 commentary.');
    expect(validateSubmissionDraft(validDraft({ build: overlayBuild, slotNotes: ['', '', '', '', '', ''] }), data, index).canonicalBuild!.party[0].notes).toBe('');
    expect(validateSubmissionDraft(validDraft({ build: overlayBuild, slotNotes: ['n'.repeat(501), '', '', '', '', ''] }), data, index).fieldErrors.slotNotes).toMatch(/at most 500/);
    const html = validateSubmissionDraft(validDraft({ build: overlayBuild, slotNotes: ['<b>bad</b>', '', '', '', '', ''] }), data, index);
    expect(html.ok).toBe(false);
    expect(html.blockers.some((b) => /Slot 1 commentary.*HTML/.test(b.message))).toBe(true);
    const emptyNote = validateSubmissionDraft(validDraft({ build: overlayBuild, slotNotes: ['', 'empty slot note', '', '', '', ''] }), data, index);
    expect(emptyNote.ok).toBe(false);
    expect(emptyNote.blockers.some((b) => b.id === 'slot-2-empty-content')).toBe(true);
  });

  it('validates commentary bounds, public fields, tags, stage/RD, URLs and size', () => {
    const commentary: Partial<SubmissionDraft> = {
      turnOrder: 'Turn 1: buff the healer -> shield.', macros: 'Repeat the shield macro each turn.', statPriorities: 'Health then Defense.',
      matchups: 'Strong vs slow bosses.', weakness: 'Vulnerable to dispel.', whenToUse: 'Story realms around RD 60.',
      gate: 'Needs the tier 50 artifact.', mandatory: 'Cleric shield anchor.', anointNotes: 'Take sustain anointments first.',
      relicNotes: 'Optional relic on slot 1.', changelog: 'v1 initial submission.', contentWarnings: ['Bright spell effects.'],
    };
    expect(validateSubmissionDraft(validDraft(commentary), data, index).ok).toBe(true);
    const packet = buildSubmissionPacket(validDraft(commentary), data, index, { now: FIXED_NOW, submissionId: 'sub_comment001' }).packet!;
    for (const [key, value] of Object.entries(commentary)) {
      if (key === 'contentWarnings') expect(packet.content.contentWarnings).toEqual(['Bright spell effects.']);
      else expect((packet.content as unknown as Record<string, unknown>)[key]).toBe(value);
    }
    const blank = buildSubmissionPacket(validDraft({ turnOrder: '   ', macros: '', changelog: '\n', contentWarnings: ['', '  '] }), data, index, { now: FIXED_NOW, submissionId: 'sub_comment002' }).packet!;
    for (const key of ['turnOrder', 'macros', 'changelog', 'contentWarnings']) expect(key in blank.content).toBe(false);
    expect(validateSubmissionDraft(validDraft({ contentWarnings: Array.from({ length: 11 }, (_, i) => `Warning ${i + 1}`) }), data, index).fieldErrors.contentWarnings).toMatch(/at most 10/);
    expect(validateSubmissionDraft(validDraft({ contentWarnings: ['x'.repeat(201)] }), data, index).fieldErrors.contentWarnings).toMatch(/at most 200/);
    expect(validateSubmissionDraft(validDraft({ contentWarnings: ['call me at player@example.com'] }), data, index).fieldErrors.contentWarnings).toMatch(/email/);
    expect(validateSubmissionDraft(validDraft({ turnOrder: 'Turns 1 -> 2 <b>bold</b>' }), data, index).fieldErrors.turnOrder).toMatch(/HTML/);
    expect(validateSubmissionDraft(validDraft({ weakness: 'Use the Compendium route' }), data, index).fieldErrors.weakness).toMatch(/forbidden provider/);
    const bounds: [keyof SubmissionDraft, number, RegExp][] = [
      ['turnOrder', 1200, /at most 1200/], ['macros', 1200, /at most 1200/], ['statPriorities', 800, /at most 800/],
      ['matchups', 800, /at most 800/], ['weakness', 600, /at most 600/], ['whenToUse', 500, /at most 500/],
      ['gate', 800, /at most 800/], ['mandatory', 800, /at most 800/], ['anointNotes', 800, /at most 800/],
      ['relicNotes', 800, /at most 800/], ['changelog', 400, /at most 400/],
    ];
    for (const [key, max, re] of bounds) {
      const over = validateSubmissionDraft(validDraft({ [key]: 'c'.repeat(max + 1) } as Partial<SubmissionDraft>), data, index);
      expect(over.ok, key).toBe(false);
      expect(over.fieldErrors[key as keyof typeof over.fieldErrors], key).toMatch(re);
      expect(validateSubmissionDraft(validDraft({ [key]: 'c'.repeat(max) } as Partial<SubmissionDraft>), data, index).ok, key).toBe(true);
    }
    const maxed: Partial<SubmissionDraft> = {
      strategy: 's'.repeat(4000), turnOrder: 't'.repeat(1200), macros: 'm'.repeat(1200), statPriorities: 'p'.repeat(800),
      matchups: 'x'.repeat(800), weakness: 'w'.repeat(600), whenToUse: 'u'.repeat(500), gate: 'g'.repeat(800),
      mandatory: 'd'.repeat(800), anointNotes: 'a'.repeat(800), relicNotes: 'r'.repeat(800), changelog: 'l'.repeat(400),
    };
    const overTotal = validateSubmissionDraft(validDraft(maxed), data, index);
    expect(overTotal.ok).toBe(false);
    expect(overTotal.blockers.some((b) => b.id === 'commentary-total')).toBe(true);
    expect(overTotal.fieldErrors.commentary).toMatch(/12000/);
    expect(validateSubmissionDraft(validDraft({ ...maxed, turnOrder: 't'.repeat(500) }), data, index).ok).toBe(true);

    const cases: [Partial<SubmissionDraft>, string, RegExp][] = [
      [{ title: 'ab' }, 'title', /at least 3/], [{ title: 'x'.repeat(71) }, 'title', /at most 70/],
      [{ title: 'Line\nBreak' }, 'title', /single line/], [{ credit: 'x' }, 'credit', /at least 2/],
      [{ credit: 'x'.repeat(61) }, 'credit', /at most 60/], [{ credit: 'Line\nBreak' }, 'credit', /single line/],
      [{ summary: 'too short' }, 'summary', /at least 20/], [{ summary: 'x'.repeat(161) }, 'summary', /at most 160/],
      [{ strategy: 'too short' }, 'strategy', /at least 80/], [{ strategy: 'x'.repeat(4001) }, 'strategy', /at most 4000/],
      [{ title: '   ' }, 'title', /required/],
    ];
    for (const [override, field, re] of cases) {
      const res = validateSubmissionDraft(validDraft(override), data, index);
      expect(res.ok).toBe(false);
      expect(res.fieldErrors[field as keyof typeof res.fieldErrors]).toMatch(re);
    }
    expect(validateSubmissionDraft(validDraft({ title: 'abc', credit: 'ab', summary: 'x'.repeat(20), strategy: 'x'.repeat(80) }), data, index).ok).toBe(true);
    expect(validateSubmissionDraft(validDraft({ title: 'x'.repeat(70), credit: 'x'.repeat(60), summary: 'x'.repeat(160), strategy: 'x'.repeat(4000) }), data, index).ok).toBe(true);

    expect(validateSubmissionDraft(validDraft({ stage: '' }), data, index).fieldErrors.stage).toBeTruthy();
    expect(validateSubmissionDraft(validDraft({ stage: 'unknown' as never }), data, index).fieldErrors.stage).toBeTruthy();
    for (const stage of ['story', 'post-story', 'gotg', 'guilds'] as const) {
      expect(validateSubmissionDraft(validDraft({ stage }), data, index).ok, stage).toBe(true);
    }
    expect(validateSubmissionDraft(validDraft({ rd: '' }), data, index).ok).toBe(true);
    expect(buildSubmissionPacket(validDraft({ rd: '' }), data, index, { now: FIXED_NOW, submissionId: 'sub_nord000001' }).packet!.content.rd).toBeNull();
    for (const rd of ['0', '601', '-5', '1.5', 'abc', '1e2', ' 60 ']) {
      const res = validateSubmissionDraft(validDraft({ rd }), data, index);
      if (rd === ' 60 ') expect(res.ok).toBe(true);
      else expect(res.fieldErrors.rd, rd).toBeTruthy();
    }
    expect(validateSubmissionDraft(validDraft({ tags: [...SUBMISSION_TAGS].slice(0, 4) }), data, index).ok).toBe(true);
    expect(validateSubmissionDraft(validDraft({ tags: [...SUBMISSION_TAGS].slice(0, 5) }), data, index).fieldErrors.tags).toMatch(/at most 4/);
    expect(validateSubmissionDraft(validDraft({ tags: ['not-a-tag'] }), data, index).fieldErrors.tags).toMatch(/Unknown tag/);
    expect(validateSubmissionDraft(validDraft({ tags: ['tanky', 'tanky'] }), data, index).fieldErrors.tags).toMatch(/more than once/);
    expect(validateSubmissionDraft(validDraft({ tags: [] }), data, index).ok).toBe(true);

    expect(validateSubmissionDraft(validDraft({ plannerUrl: '', sourceUrl: '' }), data, index).ok).toBe(true);
    for (const url of ['https://example.com/guide', 'https://berated-bert.github.io/siralim-planner/#not-source']) {
      expect(validateSubmissionDraft(validDraft({ sourceUrl: url }), data, index).ok, url).toBe(true);
    }
    for (const url of ['https://berated-bert.github.io/siralim-planner', 'https://berated-bert.github.io/siralim-planner/?x=1']) {
      expect(validateSubmissionDraft(validDraft({ plannerUrl: url }), data, index).ok, url).toBe(true);
    }
    for (const url of [
      'javascript:alert(1)', 'http://example.com/guide', 'http://127.0.0.1:8080/x', 'https://localhost/guide',
      'https://192.168.1.5/x', 'https://[::1]/x', 'https://user:pass@example.com/x', 'https://example.com/<script>alert(1)</script>',
      'https://example.com/Compendium', 'not a url', 'https://internal/x', 'https://printer.local/x',
    ]) {
      expect(validateSubmissionDraft(validDraft({ sourceUrl: url }), data, index).fieldErrors.sourceUrl, url).toBeTruthy();
      expect(validateSubmissionDraft(validDraft({ plannerUrl: url }), data, index).fieldErrors.plannerUrl, url).toBeTruthy();
      expect(checkPublicUrl(url).ok, url).toBe(false);
    }
    for (const url of ['https://example.com/siralim-planner/', 'https://berated-bert.github.io/other', 'https://berated-bert.github.io/siralim-planner-extra']) {
      expect(validateSubmissionDraft(validDraft({ sourceUrl: url }), data, index).ok, url).toBe(true);
      expect(checkPlannerUrl(url).ok, url).toBe(false);
      expect(validateSubmissionDraft(validDraft({ plannerUrl: url }), data, index).ok, url).toBe(false);
    }
    expect(checkPublicUrl('https://example.com/a?b=1#c')).toEqual({ ok: true, url: 'https://example.com/a?b=1#c' });
    expect(validateSubmissionDraft(validDraft({ sourceUrl: 'http://example.com/guide' }), data, index).fieldErrors.sourceUrl).toMatch(/https/);
    expect(validateSubmissionDraft(validDraft({ summary: 'Contact me at player@example.com for the full Cleric setup.' }), data, index).fieldErrors.summary).toMatch(/email/);
    expect(validateSubmissionDraft(validDraft({ credit: 'Player <b>name</b>' }), data, index).fieldErrors.credit).toMatch(/HTML/);
    expect(validateSubmissionDraft(validDraft({ strategy: `${STRATEGY} <script>alert(1)</script>` }), data, index).fieldErrors.strategy).toMatch(/HTML/);
    const noted = sixCreatureBuild();
    noted.notes = 'DM me on discord: someone@example.com';
    expect(validateSubmissionDraft(validDraft({ build: noted }), data, index).blockers.some((b) => /Build notes.*email/.test(b.message))).toBe(true);
    const slotNoted = sixCreatureBuild();
    slotNoted.party[2].notes = '<img src=x onerror=alert(1)>';
    expect(validateSubmissionDraft(validDraft({ build: slotNoted }), data, index).ok).toBe(false);

    expect(validateSubmissionDraft(validDraft() as unknown as SubmissionDraft, data, index).ok).toBe(true);
    const withLegacy = validDraft() as unknown as Record<string, unknown>;
    withLegacy.license = 'mit';
    withLegacy.licenseAccepted = false;
    withLegacy.declarationAccepted = false;
    expect(validateSubmissionDraft(withLegacy as unknown as SubmissionDraft, data, index).ok).toBe(true);
    const legacyPacket = buildSubmissionPacket(withLegacy as unknown as SubmissionDraft, data, index, { now: FIXED_NOW, submissionId: 'sub_nolic000001' }).packet!;
    for (const key of ['license', 'licenseAccepted', 'declarationAccepted']) expect(key in legacyPacket.content).toBe(false);

    expect(packetByteLength('{"a":1}')).toBe(7);
    expect(packetByteLength('é')).toBe(2);
    const compact = JSON.stringify(buildSubmissionPacket(validDraft(), data, index, { now: FIXED_NOW, submissionId: 'sub_compact0001' }).packet);
    expect(compact).not.toContain('\n');
    expect(packetByteLength(compact)).toBe(new TextEncoder().encode(compact).length);
    const big = sixCreatureBuild('Oversized build');
    const longId = 'x'.repeat(SUBMISSION_LIMITS.idMax);
    big.notes = 'n'.repeat(SUBMISSION_LIMITS.notesMax);
    for (let i = 0; i < SUBMISSION_LIMITS.maxPerkRanks; i += 1) big.perkRanks[`${String(i).padStart(4, '0')}${longId}`] = 1;
    for (let i = 0; i < SUBMISSION_LIMITS.maxCardTargets; i += 1) big.cardTargets[`${String(i).padStart(4, '0')}${longId}`] = 1;
    for (let i = 0; i < SUBMISSION_LIMITS.maxGuildTargets; i += 1) big.guildTargets[`${String(i).padStart(4, '0')}${longId}`] = 1;
    for (let i = 0; i < SUBMISSION_LIMITS.maxAnointments; i += 1) big.anointments.push(`${String(i).padStart(4, '0')}${longId}`);
    big.party.forEach((slot) => {
      slot.notes = 'n'.repeat(SUBMISSION_LIMITS.slotNotesMax);
      slot.nether.note = 'm'.repeat(SUBMISSION_LIMITS.slotNotesMax);
      slot.gems = Array.from({ length: SUBMISSION_LIMITS.maxGems }, () => ({ spellId: longId, tier: 1, propertyIds: [longId, longId, longId] }));
    });
    for (let i = 0; i < SUBMISSION_LIMITS.maxRelics; i += 1) big.relics.push({ id: longId, relicId: longId, bearer: i % 6, rank: 1 });
    const bigRes = validateSubmissionDraft(validDraft({ build: big }), data, index);
    expect(bigRes).toMatchObject({ ok: false, submittable: false });
    expect(bigRes.fieldErrors.size).toMatch(/too large/);
    expect(buildSubmissionPacket(validDraft({ build: big }), data, index, { now: FIXED_NOW, submissionId: 'sub_big0000001' })).toMatchObject({ ok: false, packet: null });
  });

  it('canonicalizes build fields, strips private keys and omits blank optional URLs', () => {
    const anySpec = sixCreatureBuild();
    anySpec.specializationId = null;
    expect(validateSubmissionDraft(validDraft({ build: anySpec }), data, index)).toMatchObject({ ok: true, errorCount: 0, infoCount: 1 });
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
    const packet = buildSubmissionPacket(draft as unknown as SubmissionDraft, data, index, { now: FIXED_NOW, submissionId: 'sub_allow000001' }).packet!;
    expect(Object.keys(packet).sort()).toEqual(['clientChecks', 'content', 'format', 'formatVersion', 'submissionId', 'submittedAt']);
    expect(Object.keys(packet.content).sort()).toEqual([
      'build', 'credit', 'experimental', 'plannerUrl', 'rd', 'sourceUrl', 'stage', 'strategy', 'summary', 'tags', 'title',
    ]);
    expect(Object.keys(packet.content.build).sort()).toEqual([
      'anointments', 'ascensionAllSpecs', 'cardTargets', 'createdAt', 'dataVersion', 'guildTargets', 'id', 'name', 'notes',
      'party', 'perkRanks', 'relics', 'specializationId', 'updatedAt',
    ]);
    expect(Object.keys(packet.content.build.party[0]).sort()).toEqual(['artifact', 'artifactTraitId', 'creatureId', 'fusionId', 'gems', 'id', 'nether', 'notes']);
    const json = formatPacketJson(packet);
    for (const banned of ['private@example.com', 'privateNote', 'originCommunityId', 'originGuideId', 'originStageId', 'originSharedId', 'isSample', 'discordHandle']) {
      expect(json).not.toContain(banned);
    }
    const canonical = canonicalizeBuildForSubmission(build);
    for (const key of ['originGuideId', 'originStageId', 'originSharedId']) expect(key in canonical).toBe(false);

    const noUrls = buildSubmissionPacket(validDraft({ plannerUrl: '', sourceUrl: '' }), data, index, { now: FIXED_NOW, submissionId: 'sub_nourl00001' }).packet!;
    expect('plannerUrl' in noUrls.content || 'sourceUrl' in noUrls.content).toBe(false);
    const short = sixCreatureBuild();
    short.party = short.party.slice(0, 2);
    const padded = canonicalizeBuildForSubmission(short);
    expect(padded.party).toHaveLength(6);
    expect(padded.party[5]).toMatchObject({ gems: [] });
    expect(padded.party[5].artifact.statSlots).toEqual([null, null, null]);
    expect(padded.party[5].nether.traitIds).toEqual([null, null, null]);
    expect(short.party).toHaveLength(2);

    const bonus = sixCreatureBuild();
    bonus.party[0].gemSlotBonus = 2;
    bonus.party[1].gemSlotBonus = 99;
    bonus.party[2].gemSlotBonus = '3' as unknown as number;
    bonus.party[3].gemSlotBonus = -1;
    const bonusCanon = canonicalizeBuildForSubmission(bonus);
    expect(bonusCanon.party[0].gemSlotBonus).toBe(2);
    expect(bonusCanon.party[1].gemSlotBonus).toBe(8);
    expect('gemSlotBonus' in bonusCanon.party[2] || 'gemSlotBonus' in bonusCanon.party[3]).toBe(false);
    expect(isPristineEmptySlot({ creatureId: null, gemSlotBonus: 2, gems: [] })).toBe(false);
    expect(isPristineEmptySlot({ creatureId: null, gemSlotBonus: 0, gems: [] })).toBe(true);
    expect(buildSubmissionPacket(validDraft({ build: bonus }), data, index, { now: FIXED_NOW, submissionId: 'sub_manual0001' }).packet!.content.build.party[1].gemSlotBonus).toBe(8);

    const pers = sixCreatureBuild();
    pers.party[0].personality = ' personality:lazy ';
    pers.party[1].personality = 'personality:brave';
    const persCanon = canonicalizeBuildForSubmission(pers);
    expect(persCanon.party[0].personality).toBe('personality:lazy');
    expect(persCanon.party[1].personality).toBe('personality:brave');
    expect('personality' in persCanon.party[2]).toBe(false);
    expect(isPristineEmptySlot({ creatureId: null, personality: 'personality:lazy', gems: [] })).toBe(false);
    expect(buildFingerprint(validDraft({ build: pers }).build!)).not.toBe(buildFingerprint(sixCreatureBuild()));
    expect(buildSubmissionHash(validDraft({ build: pers }).build!)).not.toBe(buildSubmissionHash(sixCreatureBuild()));
  });
});

describe('sources, backend payloads, slugs and receipts', () => {
  it('resolves share codes/links, rejects build JSON and builds lean backend payloads and slugs', () => {
    const build = sixCreatureBuild('Resolved Build');
    const code = encodeBuild(build);
    const fromCode = resolveSubmissionSource(code, data, index);
    expect(fromCode).toMatchObject({ kind: 'share-code' });
    expect(fromCode.error).toBeUndefined();
    expect(fromCode.build?.party.map((s) => s.creatureId)).toEqual(build.party.map((s) => s.creatureId));
    const fromLink = resolveSubmissionSource(`https://atlas.example/#/import/${code}`, data, index);
    expect(fromLink).toMatchObject({ kind: 'share-link' });
    expect(fromLink.build?.party).toHaveLength(6);
    const fromQuery = resolveSubmissionSource(`https://atlas.example/app/?code=${encodeURIComponent(code)}#/build/x`, data, index);
    expect(fromQuery).toMatchObject({ kind: 'share-link' });
    expect(fromQuery.build?.specializationId).toBe('spec:cleric');
    const fromJson = resolveSubmissionSource(JSON.stringify(build), data, index);
    expect(fromJson).toMatchObject({ kind: 'unknown', build: null });
    expect(fromJson.error).toMatch(/Build JSON is no longer accepted/);
    expect(resolveSubmissionSource('', data, index)).toMatchObject({ build: null, kind: 'unknown' });
    for (const bad of ['  \n', 'not a build', '{bad json']) expect(resolveSubmissionSource(bad, data, index).error).toBeTruthy();
    expect(resolveSubmissionSource('https://berated-bert.github.io/siralim-planner/#abc', data, index).error).toMatch(/Planner link field/);
    expect(resolveSubmissionSource('https://example.com/not-atlas', data, index).error).toMatch(/not an Atlas share link/);

    const meta = buildAtlasSubmissionMeta({
      title: '  Cleric Angel Wall  ', credit: ' Test Player ', stage: 'post-story', rd: '', tags: ['tanky', 'beginner-friendly'],
      summary: '  Short summary text for the card.  ', strategy: '  Long strategy text.  ', turnOrder: '  Turn 1 buff.  ',
      macros: '', statPriorities: '   ',
    });
    expect(meta).toEqual({
      title: 'Cleric Angel Wall', credit: 'Test Player', era: 'post-story', summary: 'Short summary text for the card.',
      strategy: 'Long strategy text.', turnOrder: 'Turn 1 buff.', tags: ['tanky', 'beginner-friendly'],
    });
    expect('macros' in meta || 'statPriorities' in meta || 'realmDepth' in meta).toBe(false);
    const full = buildAtlasSubmissionMeta({
      title: 'T', credit: 'C', stage: 'guilds', rd: '430', tags: [], summary: 'S', strategy: 'G',
      turnOrder: '', macros: 'M', statPriorities: 'SP',
    }, { supersedes: 'cleric-angel-wall' });
    expect(full).toMatchObject({ era: 'guilds', realmDepth: 430, macros: 'M', statPriorities: 'SP', supersedes: 'cleric-angel-wall' });
    expect('tags' in full || 'turnOrder' in full).toBe(false);

    const res = buildSubmissionPacket(validDraft(), data, index, { now: FIXED_NOW, submissionId: 'sub_payload0001' });
    const request = buildAtlasSubmissionRequest(validDraft(), res.packet!.content.build, { supersedes: 'old-target' });
    expect(request.build.party).toHaveLength(6);
    expect(request.meta).toMatchObject({ title: 'Cleric Angel Wall', era: 'story', supersedes: 'old-target' });

    expect(slugifySubmission('Cleric Angel Wall!')).toBe('cleric-angel-wall');
    expect(slugifySubmission('  Ünïcode — Crème Brûlée  ')).toBe('unicode-creme-brulee');
    expect(slugifySubmission('---')).toBe('');
    expect(slugifySubmission('a'.repeat(100))).toHaveLength(64);
    expect(slugifySubmission('word '.repeat(30).trim())).toHaveLength(64);
    expect(slugifySubmission('word '.repeat(30).trim()).endsWith('-')).toBe(false);
    expect(slugHintFor('Cleric Angel Wall', 'Cleric')).toBe('cleric-cleric-angel-wall');
    expect(slugHintFor('Any Build Title', null)).toBe('any-build-title');
    expect(slugHintFor('Any Build Title', 'Any specialization')).toBe('any-build-title');
    expect(slugHintFor('!!!', null)).toBe('shared-build');
  });

  it('stores, updates and validates local receipts with caps and URL checks', () => {
    const receipt: SubmissionReceipt = {
      id: 'sub_receipt0001', title: 'Cleric Angel Wall', slugHint: 'cleric-cleric-angel-wall', buildId: 'build_123',
      createdAt: '2026-12-20T12:34:56.000Z', status: 'in-review',
    };
    expect(loadReceipts(null)).toEqual([]);
    expect(loadReceipts(receiptStorage())).toEqual([]);
    expect(() => loadReceipts()).not.toThrow();
    const storage = receiptStorage();
    expect(addReceipt(receipt, storage)).toEqual([receipt]);
    expect(loadReceipts(storage)).toEqual([receipt]);
    expect(storage.data[RECEIPTS_STORAGE_KEY]).toBeTruthy();
    const second: SubmissionReceipt = { ...receipt, id: 'sub_receipt0002', title: 'Second Build', createdAt: '2026-12-21T00:00:00.000Z' };
    expect(addReceipt(second, storage).map((r) => r.id)).toEqual(['sub_receipt0002', 'sub_receipt0001']);
    expect(saveReceipt({ ...receipt, title: 'Cleric Angel Wall v2' }, storage).map((r) => r.id)).toEqual(['sub_receipt0002', 'sub_receipt0001']);
    expect(loadReceipts(storage)[1].title).toBe('Cleric Angel Wall v2');
    const issueUrl = 'https://github.com/IrulanSB/siralim-atlas/issues/42';
    expect(updateReceipt('sub_receipt0001', { issueUrl, status: 'in-review' }, storage).find((r) => r.id === 'sub_receipt0001')?.issueUrl).toBe(issueUrl);
    expect(updateReceipt('sub_missing0001', { status: 'approved' }, storage)).toEqual(loadReceipts(storage));
    expect(removeReceipt('sub_receipt0002', storage).map((r) => r.id)).toEqual(['sub_receipt0001']);
    expect(saveReceipts([], storage)).toEqual([]);
    expect(loadReceipts(storage)).toEqual([]);

    for (const raw of ['{not json', 'null', '"hello"', '42', '{"id":"sub_x"}', '[]']) {
      expect(loadReceipts(receiptStorage({ [RECEIPTS_STORAGE_KEY]: raw })), raw).toEqual([]);
    }
    const mixed = JSON.stringify([
      null, 'junk', { id: '', title: 'x', createdAt: 'now' },
      { id: 'sub_good000001', title: 'Good One', slugHint: 'good-one', createdAt: '2026-01-01T00:00:00.000Z', email: 'private@example.com', issueUrl: 'javascript:alert(1)' },
      { id: 'sub_good000001', title: 'Duplicate id', slugHint: 'dup', createdAt: '2026-01-01T00:00:00.000Z' },
      { id: 'sub_badurl0001', title: 'Bad URL', createdAt: '2026-01-01T00:00:00.000Z', issueUrl: 'http://localhost/x' },
      { id: 'sub_offrepo0001', title: 'Off Repo URL', createdAt: '2026-01-01T00:00:00.000Z', issueUrl: 'https://github.com/Other/repo/issues/42' },
    ]);
    const loaded = loadReceipts(receiptStorage({ [RECEIPTS_STORAGE_KEY]: mixed }));
    expect(loaded.map((r) => r.id)).toEqual(['sub_good000001', 'sub_badurl0001', 'sub_offrepo0001']);
    expect('email' in loaded[0] || 'issueUrl' in loaded[0] || 'issueUrl' in loaded[1] || 'issueUrl' in loaded[2]).toBe(false);
    expect(saveReceipts([{ id: '', title: '', slugHint: '', createdAt: '' }, receipt], storage)).toEqual([receipt]);

    const throwing: ReceiptStorage = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('quota'); } };
    expect(loadReceipts(throwing)).toEqual([]);
    expect(addReceipt(receipt, throwing)).toEqual([receipt]);
    expect(updateReceipt(receipt.id, { issueUrl }, throwing)).toEqual([]);
    expect(removeReceipt(receipt.id, throwing)).toEqual([]);
    const many = Array.from({ length: MAX_RECEIPTS + 5 }, (_, i) => ({ ...receipt, id: `sub_cap${String(i).padStart(8, '0')}`, title: `Build ${i}` }));
    expect(saveReceipts(many, storage)).toHaveLength(MAX_RECEIPTS);
    expect(loadReceipts(storage)).toHaveLength(MAX_RECEIPTS);

    const packet = buildSubmissionPacket(validDraft(), data, index, { now: FIXED_NOW, submissionId: 'sub_packet00001' }).packet!;
    expect(receiptFromPacket(packet, { buildId: 'build_abc', slugHint: 'cleric-angel-wall' })).toEqual({
      id: 'sub_packet00001', title: 'Cleric Angel Wall', slugHint: 'cleric-angel-wall',
      createdAt: '2026-12-20T12:34:56.000Z', status: 'in-review', buildId: 'build_abc',
    });
    const hashed = receiptFromPacket(packet, { buildId: 'build_abc', buildHash: '0123456789ABCDEF' });
    expect(hashed.buildHash).toBe('0123456789abcdef');
    expect(receiptFromPacket(packet, { buildHash: 'not-a-hash' }).buildHash).toBeUndefined();
    saveReceipt(hashed, storage);
    expect(loadReceipts(storage)[0].buildHash).toBe('0123456789abcdef');
    const withIssue = receiptFromPacket(packet, { issueUrl: 'https://github.com/IrulanSB/siralim-atlas/issues/7' });
    expect(withIssue).toMatchObject({ slugHint: 'cleric-angel-wall', issueUrl: 'https://github.com/IrulanSB/siralim-atlas/issues/7' });
    expect('issueUrl' in receiptFromPacket(packet, { issueUrl: 'http://github.com/IrulanSB/siralim-atlas/issues/7' })).toBe(false);
    expect(checkIssueUrl('https://github.com/IrulanSB/siralim-atlas/issues/42').url).toBe('https://github.com/IrulanSB/siralim-atlas/issues/42');
    expect(checkIssueUrl('https://www.github.com/IrulanSB/siralim-atlas/issues/7/?x=1#issuecomment-2').ok).toBe(true);
    for (const bad of [
      'http://github.com/IrulanSB/siralim-atlas/issues/42', 'https://example.com/thread', 'https://github.com/Other/repo/issues/42',
      'https://github.com/IrulanSB/siralim-atlas/pull/3', 'https://github.com/IrulanSB/siralim-atlas/issues/new',
      'https://github.com/IrulanSB/siralim-atlas/issues/42/extra', 'https://github.com/IrulanSB/siralim-atlas/issues/',
    ]) {
      expect(checkIssueUrl(bad).ok, bad).toBe(false);
    }
    const rows = [
      { id: 'sub_http0000001', issueUrl: 'http://github.com/IrulanSB/siralim-atlas/issues/42' },
      { id: 'sub_evil0000001', issueUrl: 'https://evil.example/IrulanSB/siralim-atlas/issues/42' },
      { id: 'sub_valid000001', issueUrl: 'https://github.com/IrulanSB/siralim-atlas/issues/42/' },
    ].map((r) => ({ title: `Receipt ${r.id}`, createdAt: '2026-01-01T00:00:00.000Z', ...r }));
    const persisted = loadReceipts(receiptStorage({ [RECEIPTS_STORAGE_KEY]: JSON.stringify(rows) }));
    for (const r of persisted.slice(0, 2)) expect('issueUrl' in r, r.id).toBe(false);
    expect(persisted[2].issueUrl).toBe('https://github.com/IrulanSB/siralim-atlas/issues/42/');
    const updatedRows = updateReceipt('sub_valid000001', { issueUrl: 'https://github.com/Other/repo/issues/42' }, receiptStorage({ [RECEIPTS_STORAGE_KEY]: JSON.stringify(rows) }));
    expect('issueUrl' in updatedRows.find((r) => r.id === 'sub_valid000001')!).toBe(false);
  });

  it('builds backend-native receipts, merges updates and caps snapshot bloat', async () => {
    const build = sixCreatureBuild('Receipt Build');
    const receipt = receiptFromAtlasSubmission({
      id: 'sub_backend0001', status: 'in_review', slug: 'cleric-angel-wall',
      meta: { title: 'Cleric Angel Wall', credit: 'Test Player', era: 'story', summary: 'Summary', strategy: 'Strategy', tags: ['tanky'], realmDepth: 60 },
      reviewerNote: 'Looks good.', createdAt: '2026-12-22T10:00:00.000Z', revision: 2, supersedes: 'cleric-angel-wall-v1', build,
    }, { buildId: 'build_1', buildHash: '0123456789abcdef', now: new Date('2026-12-22T10:05:00.000Z') });
    expect(receipt).toMatchObject({
      id: 'sub_backend0001', status: 'in-review', slug: 'cleric-angel-wall', reviewerNote: 'Looks good.',
      revision: 2, supersedes: 'cleric-angel-wall-v1', buildId: 'build_1', buildHash: '0123456789abcdef',
      snapshot: { build: { name: 'Receipt Build' }, meta: { era: 'story' } },
    });
    const minimal = receiptFromAtlasSubmission({ id: 'sub_backend0002', status: 'approved', meta: { title: 'Minimal Build' } }, { now: new Date('2026-12-22T11:00:00.000Z') });
    expect(minimal).toMatchObject({ status: 'approved', createdAt: '2026-12-22T11:00:00.000Z' });
    expect(minimal.snapshot).toBeUndefined();
    expect(receiptStatusLabel('needs-changes')).toBe('Needs changes');
    expect(receiptStatusLabel('declined')).toBe('Declined');
    expect(receiptStatusLabel(undefined)).toBe('In review');

    const base: SubmissionReceipt = { id: 'sub_merge00001', title: 'Merge Build', slugHint: 'merge-build', createdAt: '2026-12-20T00:00:00.000Z', status: 'in-review', buildId: 'build_1' };
    const merged = mergeReceiptWithSubmission(base, {
      id: 'sub_merge00001', status: 'needs_changes', slug: 'merge-build', reviewerNote: 'Please add the relic tier.',
      updatedAt: '2026-12-21T00:00:00.000Z', meta: { title: 'Merge Build', credit: 'Author', era: 'guilds', summary: 'Summarized', strategy: 'Long strategy' }, build,
    });
    expect(merged).toMatchObject({
      status: 'needs-changes', reviewerNote: 'Please add the relic tier.', slug: 'merge-build',
      updatedAt: '2026-12-21T00:00:00.000Z', snapshot: { build: { name: 'Receipt Build' } },
    });
    expect(effectiveReceiptStatus({ id: 'sub_merge00001', status: 'needs-changes' }, [])).toBe('needs-changes');

    const storage = receiptStorage();
    const rows: SubmissionReceipt[] = Array.from({ length: 16 }, (_, i) => ({
      id: `sub_snap${String(i).padStart(4, '0')}`, title: `Build ${i}`, slugHint: `build-${i}`,
      createdAt: `2026-12-${String(1 + i).padStart(2, '0')}T00:00:00.000Z`, status: 'in-review' as const, buildId: `deleted_build_${i}`,
      snapshot: { build: sixCreatureBuild(`Snapshot ${i}`), meta: { title: `Build ${i}`, credit: 'A', era: 'story', summary: 's', strategy: 'g' } },
    }));
    resetReceiptSnapshotMemoryForTests();
    resetIdbStoreForTests();
    const saved = saveReceipts(rows, storage);
    expect(saved).toHaveLength(16);
    // localStorage holds metadata only; full snapshots live in IndexedDB (never localStorage).
    const rawMeta = JSON.parse(storage.data[RECEIPTS_STORAGE_KEY]!) as SubmissionReceipt[];
    expect(rawMeta).toHaveLength(16);
    expect(rawMeta.every((r) => !('snapshot' in r))).toBe(true);
    expect(storage.data[RECEIPTS_STORAGE_KEY]!.length).toBeLessThan(JSON.stringify(rows).length / 2);
    await awaitReceiptSnapshotWrites();
    const idbEntriesList = await idbEntries();
    const snapKeys = idbEntriesList.map(([key]) => key).filter((key) => key.startsWith(IDB_RECEIPT_SNAPSHOT_PREFIX));
    expect(snapKeys).toEqual(Array.from({ length: MAX_RECEIPT_SNAPSHOTS }, (_, i) => receiptSnapshotIdbKey(rows[i].id)).sort());
    const loaded = loadReceipts(storage);
    expect(loaded).toHaveLength(16);
    expect(loaded.every((r) => r.buildId?.startsWith('deleted_build_'))).toBe(true);
    expect(loaded.filter((r) => !!r.snapshot)).toHaveLength(MAX_RECEIPT_SNAPSHOTS);
    expect(loaded[MAX_RECEIPT_SNAPSHOTS - 1].snapshot).toBeDefined();
    expect(loaded[MAX_RECEIPT_SNAPSHOTS].snapshot).toBeUndefined();

    // A fresh session hydrates the 12 newest snapshots from IndexedDB.
    resetReceiptSnapshotMemoryForTests();
    expect(loadReceipts(storage).filter((r) => !!r.snapshot)).toHaveLength(0);
    expect(await hydrateReceiptSnapshots({ storage })).toBe(MAX_RECEIPT_SNAPSHOTS);
    const hydrated = loadReceipts(storage);
    expect(hydrated.filter((r) => !!r.snapshot)).toHaveLength(MAX_RECEIPT_SNAPSHOTS);
    expect(hydrated[0].snapshot?.build.name).toBe('Snapshot 0');
    await awaitReceiptSnapshotWrites();

    // Legacy localStorage snapshots migrate out of localStorage into IndexedDB/session on load.
    const legacyRows = rows.slice(0, 2);
    const legacyStorage = receiptStorage({ [RECEIPTS_STORAGE_KEY]: JSON.stringify(legacyRows) });
    resetReceiptSnapshotMemoryForTests();
    resetIdbStoreForTests();
    const migrated = loadReceipts(legacyStorage);
    expect(migrated.filter((r) => !!r.snapshot)).toHaveLength(2);
    const legacyMetaRaw = legacyStorage.data[RECEIPTS_STORAGE_KEY]!;
    expect(legacyMetaRaw).not.toContain('"snapshot"');
    await awaitReceiptSnapshotWrites();
    expect(await idbGet(receiptSnapshotIdbKey(legacyRows[0].id))).toBeTruthy();

    // Cap at 100 receipts still holds while snapshots remain capped at 12.
    const manyStorage = receiptStorage();
    resetReceiptSnapshotMemoryForTests();
    resetIdbStoreForTests();
    const many = Array.from({ length: 110 }, (_, i) => ({
      id: `sub_many${String(i).padStart(4, '0')}`, title: `Many ${i}`, slugHint: `many-${i}`,
      createdAt: `2026-12-${String(1 + (i % 28)).padStart(2, '0')}T00:00:00.000Z`, status: 'in-review' as const,
      ...(i < 20 ? { snapshot: { build: sixCreatureBuild(`Many ${i}`), meta: { title: `Many ${i}`, credit: 'A', era: 'story', summary: 's', strategy: 'g' } } } : {}),
    })) as SubmissionReceipt[];
    saveReceipts(many, manyStorage);
    await awaitReceiptSnapshotWrites();
    expect(loadReceipts(manyStorage)).toHaveLength(MAX_RECEIPTS);
    expect(loadReceipts(manyStorage).filter((r) => !!r.snapshot)).toHaveLength(MAX_RECEIPT_SNAPSHOTS);
    expect(await clearReceiptSnapshots()).toBe(MAX_RECEIPT_SNAPSHOTS);
    expect(loadReceipts(manyStorage).filter((r) => !!r.snapshot)).toHaveLength(0);

    // Memory fallback when the IDB backend throws (private mode): snapshots stay in memory, never localStorage.
    resetReceiptSnapshotMemoryForTests();
    const failingCache: IdbKvBackend = {
      get: async () => { throw new Error('blocked'); },
      set: async () => { throw new Error('blocked'); },
      delete: async () => { throw new Error('blocked'); },
      keys: async () => { throw new Error('blocked'); },
      entries: async () => { throw new Error('blocked'); },
      clear: async () => { throw new Error('blocked'); },
    };
    const fallbackStorage = receiptStorage();
    const fallbackReceipt = rows[0];
    const fallbackOut = saveReceipts([fallbackReceipt], fallbackStorage);
    expect(fallbackOut[0].snapshot).toBeDefined();
    expect(JSON.parse(fallbackStorage.data[RECEIPTS_STORAGE_KEY]!)[0].snapshot).toBeUndefined();
    expect(loadReceipts(fallbackStorage)[0].snapshot).toBeDefined();
    expect(await hydrateReceiptSnapshots({ storage: fallbackStorage, cache: failingCache })).toBe(0);
    expect(await clearReceiptSnapshots({ cache: failingCache })).toBe(0);

    expect(removeReceipt(saved[0].id, storage)).toHaveLength(15);
    await awaitReceiptSnapshotWrites();
  });
});

describe('approved shared matching, revision detection and simple diff', () => {
  const shared: SharedBuildLike[] = [
    { id: 'shared:approved-build', slug: 'approved-build', name: 'Approved Build', submissionId: 'sub_approved0001', credit: 'Old Author', author: 'Old Author', stage: 'post-story', description: 'Old summary text for the wall.', setup: 'Old strategy text for the wall.', turnOrder: 'Old turn order', macros: 'Old macros', statPriorities: 'Old priorities', rd: 90, tags: ['tanky'], publishedRevision: 2, approvedAt: '2026-12-10T00:00:00.000Z', build: sixCreatureBuild('Published Build') },
    { id: 'shared:other-build', slug: 'other-build', name: 'Other Build', submissionId: 'sub_other0000001', publishedRevision: 1, approvedAt: '2026-12-11T00:00:00.000Z', build: sixCreatureBuild('Other Build') },
  ];
  const receipts: SubmissionReceipt[] = [
    { id: 'sub_approved0001', title: 'Approved Build', slugHint: 'approved-build', createdAt: '2026-12-20T10:00:00.000Z', status: 'in-review', buildId: 'build_approved' },
    { id: 'sub_pending00001', title: 'Pending Build', slugHint: 'pending-build', createdAt: '2026-12-20T11:00:00.000Z', status: 'in-review', buildId: 'build_pending' },
  ];

  it('matches approved builds, blocks duplicates and derives saved-build submission badges', () => {
    const map = findApprovedSharedBuildForReceipts(receipts, shared);
    expect(map.size).toBe(1);
    expect(map.get('sub_approved0001')?.slug).toBe('approved-build');
    expect(receiptStatus(receipts[0], shared)).toBe('approved');
    expect(receiptStatus(receipts[1], shared)).toBe('in-review');
    expect(findApprovedSharedBuildForReceipts(receipts, null).size).toBe(0);
    expect(receiptStatus({ id: 'shared:approved-build' }, shared)).toBe('in-review');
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

    const canonical = canonicalizeBuildForSubmission(sixCreatureBuild('Fingerprint Build'));
    const fp = buildFingerprint(canonical);
    const hash = buildSubmissionHash(canonical);
    expect(fp.length).toBeGreaterThan(20);
    expect(hash).toMatch(/^[a-f0-9]{16}$/);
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
    const slotNote = copyBuild(canonical);
    slotNote.party[0].notes = 'different slot note';
    expect(buildFingerprint(slotNote)).not.toBe(fp);
    const otherSpec = copyBuild(canonical);
    otherSpec.specializationId = 'spec:animator';
    expect(buildFingerprint(otherSpec)).not.toBe(fp);

    const build = canonicalizeBuildForSubmission(sixCreatureBuild('Duplicate Build'));
    const sharedRecord: SharedBuildLike = {
      id: 'shared:dup-build', slug: 'dup-build', name: 'Duplicate Build', submissionId: 'sub_approved_dup',
      build: canonicalizeBuildForSubmission({ ...copyBuild(build), name: 'Cleric — Duplicate Build', notes: 'Approved build by someone.' }),
    };
    expect(findDuplicateSharedBuild(build, [sharedRecord])?.slug).toBe('dup-build');
    const changed = copyBuild(build);
    changed.party[0].notes = 'changed slot note';
    expect(findDuplicateSharedBuild(changed, [sharedRecord])).toBeNull();
    expect(findDuplicateSharedBuild(build, null)).toBeNull();
    const dataWithShared = { ...data, sharedBuilds: { meta: data.sharedBuilds.meta, builds: [sharedRecord] } } as unknown as typeof data;
    const draft = validDraft({ build: structuredClone(build) });
    const blocked = validateSubmissionDraft(draft, dataWithShared, index);
    expect(blocked).toMatchObject({ ok: false, submittable: true });
    expect(blocked.blockers.some((b) => b.id === 'duplicate-approved' && b.field === 'build' && b.advisory === true)).toBe(true);
    expect(blocked.fieldErrors.build).toMatch(/exact duplicate of an approved shared build/i);
    expect(buildSubmissionPacket(draft, dataWithShared, index, { now: FIXED_NOW, submissionId: 'sub_blocked00001' })).toMatchObject({ ok: false, packet: null });
    expect(validateSubmissionDraft(validDraft({ build: structuredClone(changed) }), dataWithShared, index).blockers.some((b) => b.id === 'duplicate-approved')).toBe(false);
    const inReview: SubmissionReceipt = { id: 'sub_inreview0001', title: 'Duplicate Build', slugHint: 'duplicate-build', createdAt: FIXED_NOW.toISOString(), status: 'in-review', buildHash: buildSubmissionHash(build) };
    expect(findInReviewDuplicateReceipt(build, [inReview], [])?.id).toBe('sub_inreview0001');
    expect(findInReviewDuplicateReceipt(build, [inReview], [{ ...sharedRecord, submissionId: inReview.id }])).toBeNull();
    const inReviewBlocked = validateSubmissionDraft(draft, data, index, { receipts: [inReview], sharedBuilds: [] });
    expect(inReviewBlocked.blockers.some((b) => b.id === 'duplicate-in-review' && b.advisory === true)).toBe(true);
    const declined: SubmissionReceipt = { ...inReview, status: 'declined' };
    expect(findInReviewDuplicateReceipt(build, [declined], [])).toBeNull();
    expect(validateSubmissionDraft(draft, data, index, { receipts: [], sharedBuilds: [] }).ok).toBe(true);

    expect(submissionStatusForSavedBuild({ id: 'build_approved' }, receipts, shared)).toMatchObject({
      status: 'approved', label: 'Approved', slug: 'approved-build', revision: 2, sharedBuild: shared[0], receipt: receipts[0],
    });
    expect(submissionStatusForSavedBuild({ id: 'build_pending' }, receipts, shared)).toMatchObject({
      status: 'in-review', label: 'In review', slug: null, revision: null, sharedBuild: null, receipt: receipts[1],
    });
    expect(submissionStatusForSavedBuild({ id: 'build_never' }, receipts, shared)).toBeNull();
    expect(submissionStatusForSavedBuild(null, receipts, shared)).toBeNull();
    expect(submissionStatusForSavedBuild({ id: 'build_pending' }, null, shared)).toBeNull();
  });

  it('detects revision targets and diffs submitted fields against the published build', () => {
    const revReceipts: SubmissionReceipt[] = [
      { id: 'sub_old0000001', title: 'Cleric Angel Wall', slugHint: 'cleric-angel-wall', createdAt: '2026-12-09T00:00:00.000Z', buildId: 'build_rev', status: 'approved' },
    ];
    const revShared: SharedBuildLike[] = [
      {
        id: 'shared:cleric-angel-wall', slug: 'cleric-angel-wall', name: 'Cleric Angel Wall', submissionId: 'sub_old0000001',
        credit: 'Old Author', author: 'Old Author', stage: 'post-story', description: 'Old summary text for the wall.',
        setup: 'Old strategy text for the wall.', turnOrder: 'Old turn order', macros: 'Old macros', statPriorities: 'Old priorities',
        rd: 90, tags: ['tanky'], publishedRevision: 2, approvedAt: '2026-12-10T00:00:00.000Z', build: sixCreatureBuild('Published Build'),
      },
      {
        id: 'shared:other-build', slug: 'other-build', name: 'Other Build', submissionId: 'sub_other0000001',
        publishedRevision: 1, approvedAt: '2026-12-11T00:00:00.000Z', build: sixCreatureBuild('Other Build'),
      },
    ];
    const publishedBuild = revShared[0].build as Build;
    const publishedShared = revShared[0];
    const target = detectBuildRevisionTarget('build_rev', revReceipts, revShared);
    expect(target).toMatchObject({ ref: 'cleric-angel-wall', publishedRevision: 2, nextRevision: 3, slug: 'cleric-angel-wall' });
    expect(detectBuildRevisionTarget('build_other', revReceipts, revShared)).toBeNull();
    expect(resolveRevisionTargetByRef('cleric-angel-wall', revShared, revReceipts)?.nextRevision).toBe(3);
    expect(resolveRevisionTargetByRef('shared:other-build', revShared, revReceipts)?.nextRevision).toBe(2);
    expect(resolveRevisionTargetByRef('sub_other0000001', revShared, revReceipts)?.ref).toBe('other-build');
    expect(resolveRevisionTargetByRef('missing', revShared, revReceipts)).toBeNull();
    const all = approvedRevisionTargets(revShared, revReceipts);
    expect(all.map((t) => t.ref)).toEqual(['other-build', 'cleric-angel-wall']);
    expect(all.find((t) => t.ref === 'cleric-angel-wall')?.receipt?.id).toBe('sub_old0000001');

    const same = diffSubmissionAgainstShared({
      title: 'Cleric Angel Wall', credit: 'Old Author', stage: 'post-story', rd: '90', tags: ['tanky'],
      summary: 'Old summary text for the wall.', strategy: 'Old strategy text for the wall.', turnOrder: 'Old turn order',
      macros: 'Old macros', statPriorities: 'Old priorities',
    }, publishedBuild, publishedShared, index);
    expect(same).toHaveLength(11);
    expect(same.every((row) => !row.changed)).toBe(true);
    const revised = diffSubmissionAgainstShared({
      title: 'Cleric Angel Wall v3', credit: 'New Author', stage: 'guilds', rd: '120', tags: ['tanky', 'endgame'],
      summary: 'New summary text for the wall.', strategy: 'Old strategy text for the wall.',
      turnOrder: 'New turn order', macros: 'Old macros', statPriorities: 'Old priorities',
    }, publishedBuild, publishedShared, index);
    expect(revised.filter((row) => row.changed).map((row) => row.field)).toEqual(['title', 'credit', 'era', 'summary', 'turnOrder', 'realmDepth', 'tags']);
    expect(revised.find((r) => r.field === 'era')?.to).toContain('Guilds');
    expect(revised.find((r) => r.field === 'realmDepth')?.to).toBe('RD 120');
    expect(revised.find((r) => r.field === 'tags')?.to).toBe('Endgame, Tanky');
  });
});

describe('local and per-build draft metadata', () => {
  it('bridges legacy and per-build draft storage while ignoring junk and normalizing fields', () => {
    const storage = receiptStorage();
    const meta = { ...validDraft(), build: undefined } as unknown as Omit<SubmissionDraft, 'build'>;
    saveDraftMeta(meta, storage);
    const restored = loadDraftMeta(storage);
    expect(restored).toMatchObject({
      credit: 'Test Player', title: 'Cleric Angel Wall', stage: 'story', rd: '60',
      tags: ['beginner-friendly', 'tanky'], summary: meta.summary, strategy: STRATEGY,
      turnOrder: '', macros: '', contentWarnings: [], slotNotes: ['', '', '', '', '', ''],
      plannerUrl: meta.plannerUrl, sourceUrl: meta.sourceUrl,
    });
    expect('declarationAccepted' in restored || 'licenseAccepted' in restored || 'license' in restored || 'build' in restored).toBe(false);
    const storedRaw = JSON.parse(storage.data['siralim-atlas.submit-draft.v1']) as Record<string, unknown>;
    expect('declarationAccepted' in storedRaw || 'licenseAccepted' in storedRaw || 'license' in storedRaw).toBe(false);
    expect(loadDraftMeta(receiptStorage({ 'siralim-atlas.submit-draft.v1': JSON.stringify({ credit: 'Legacy Player', declarationAccepted: true, license: 'cc-by-4.0' }) }))).toEqual({ credit: 'Legacy Player' });
    expect(loadDraftMeta(receiptStorage({ 'siralim-atlas.submit-draft.v1': '{"credit": 42, "stage": "nonsense", "tags": ["tanky", "evil", 3], "rd": 5}' }))).toEqual({ tags: ['tanky'] });
    expect(loadDraftMeta(receiptStorage({ 'siralim-atlas.submit-draft.v1': 'garbage' }))).toEqual({});
    expect(loadDraftMeta(null)).toEqual({});
    expect(() => saveDraftMeta(meta, null)).not.toThrow();

    const commentary = {
      ...emptySubmissionDraft(), title: 'Draft', strategy: STRATEGY, turnOrder: 'Buff -> Shield', macros: 'Shield macro',
      statPriorities: 'HP', matchups: 'Bosses', weakness: 'Dispel', whenToUse: 'Story', gate: 'Tier 50', mandatory: 'Healer',
      anointNotes: 'Sustain', relicNotes: 'Optional', changelog: 'v1', contentWarnings: ['Bright effects', 'Flashing'],
      slotNotes: ['Slot 1 note', '', 'Slot 3 note', '', '', ''], plannerUrl: 'https://berated-bert.github.io/siralim-planner/#x',
      sourceUrl: 'https://example.com/x', experimental: true,
    } as Omit<SubmissionDraft, 'build'>;
    saveDraftMeta(commentary, storage);
    expect(loadDraftMeta(storage)).toMatchObject({
      turnOrder: 'Buff -> Shield', macros: 'Shield macro', statPriorities: 'HP', matchups: 'Bosses', weakness: 'Dispel',
      whenToUse: 'Story', gate: 'Tier 50', mandatory: 'Healer', anointNotes: 'Sustain', relicNotes: 'Optional', changelog: 'v1',
      contentWarnings: ['Bright effects', 'Flashing'], slotNotes: ['Slot 1 note', '', 'Slot 3 note', '', '', ''],
    });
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
    expect(isPristineEmptySlot({ creatureId: null, gems: [{ spellId: 'spell:x', tier: 1, propertyIds: [null, null, null] }] })).toBe(false);

    const perBuild = receiptStorage();
    const { build: _b, ...metaBase } = emptySubmissionDraft();
    saveDraftMetaForBuild('build_a', { ...metaBase, title: 'Build A title', credit: 'Alice', strategy: 'A strategy' }, perBuild);
    saveDraftMetaForBuild('build_b', { ...metaBase, title: 'Build B title', credit: 'Bob', summary: 'B summary' }, perBuild);
    expect(loadDraftMetaForBuild('build_a', perBuild)).toMatchObject({ title: 'Build A title', credit: 'Alice' });
    expect(loadDraftMetaForBuild('build_b', perBuild)).toMatchObject({ title: 'Build B title', credit: 'Bob' });
    expect(loadDraftMetaForBuild('build_c', perBuild)).toEqual({});
    expect(loadDraftMetaForBuild('', perBuild)).toEqual({});
    expect(loadDraftMetaForBuild('build_a', null)).toEqual({});
    expect(Object.keys(JSON.parse(perBuild.getItem(SUBMIT_DRAFTS_STORAGE_KEY) ?? '{}')).sort()).toEqual(['build_a', 'build_b']);
    clearDraftMetaForBuild('build_a', perBuild);
    expect(loadDraftMetaForBuild('build_a', perBuild)).toEqual({});
    expect(loadDraftMetaForBuild('build_b', perBuild).title).toBe('Build B title');
    expect(loadDraftMetaForBuild('build_x', receiptStorage({ [SUBMIT_DRAFTS_STORAGE_KEY]: 'not json' }))).toEqual({});
    expect(loadDraftMeta(perBuild)).toEqual({});
    clearDraftMeta(perBuild);
    expect(loadDraftMeta(perBuild)).toEqual({});
  });
});

describe('submissionDiff', () => {
  function sourceFrom(build: Build, extra: Partial<DiffSourceInput> = {}): DiffSourceInput {
    return {
      build, title: 'Cleric Angel Wall', credit: 'Alice', era: 'story', summary: 'A short summary of the build.',
      strategy: 'A longer strategy description for the build.', tags: ['tanky'],
      extras: { turnOrder: 'Shield first.', realmDepth: 60 },
      evidence: { kind: 'simulated', score: 75, generatedAt: '2026-12-20T00:00:00.000Z' }, ...extra,
    };
  }
  const entry = (diff: ReturnType<typeof diffSubmissionRevision>, id: string): DiffEntry | undefined => diff.changed.find((item) => item.id === id);
  const baseBuild = (): Build => makeTestBuild({ id: 'build_diff', name: 'Cleric Wall', notes: 'Build notes text.' });

  it('diffs metadata, creatures/traits/personality and gear/nether/gems/relics/perks/anointments', () => {
    const live = { build: baseBuild(), title: 'Cleric Wall', credit: 'Alice', era: 'story', summary: 'S', strategy: 'St', tags: ['tanky'], extras: {}, meta: {} };
    const identical = diffSubmissionRevision(live, JSON.parse(JSON.stringify(live)), { index: testIndex, data: testData });
    expect(identical).toMatchObject({ identical: true, totalChanges: 0, changed: [], sections: [] });

    const base = sourceFrom(baseBuild());
    const proposed = {
      ...base, title: 'Cleric Angel Wall v2', credit: 'Alice & Bob', era: 'post-story', summary: 'Updated summary of the build.',
      strategy: 'Updated strategy description.', tags: ['tanky', 'budget'],
      extras: { turnOrder: 'Shield first, then heal.', realmDepth: 90, changelog: 'v2 changes' },
      evidence: { kind: 'simulated', score: 82, generatedAt: '2026-12-22T00:00:00.000Z' },
    };
    const diff = diffSubmissionRevision(base, proposed, { index: testIndex, data: testData });
    expect(diff.identical).toBe(false);
    expect(diff.changed.map((row) => row.label)).toEqual(expect.arrayContaining([
      'Title', 'Credit', 'Era', 'Short summary', 'Strategy & game plan', 'Tags', 'Turn order', 'Realm depth', 'Changelog', 'Simulated evidence',
    ]));
    expect(entry(diff, 'title')).toMatchObject({ from: 'Cleric Angel Wall', to: 'Cleric Angel Wall v2' });
    expect(entry(diff, 'era')).toMatchObject({ from: 'Story', to: 'Post-story' });
    expect(entry(diff, 'tags')).toMatchObject({ from: 'Tanky', to: 'Budget, Tanky' });
    expect(entry(diff, 'extras-realmDepth')).toMatchObject({ from: 'RD 60', to: 'RD 90' });
    expect(entry(diff, 'evidence')?.to).toContain('score 82');
    expect(diff.sections[0]).toMatchObject({ id: 'details', label: 'Submission details' });

    const aegis = testData.creatures.find((c) => c.name === 'Aegis Angel')!;
    const other = testData.creatures.find((c) => c.name === 'Diamond Paragon') ?? testData.creatures.find((c) => c.id !== aegis.id)!;
    const liveBuild = makeTestBuild({ id: 'build_traits' });
    liveBuild.party[0].creatureId = aegis.id;
    liveBuild.party[0].fusionId = null;
    liveBuild.party[0].artifactTraitId = null;
    const proposedBuild = JSON.parse(JSON.stringify(liveBuild)) as Build;
    proposedBuild.party[0].creatureId = other.id;
    proposedBuild.party[0].fusionId = aegis.id;
    proposedBuild.party[0].artifactTraitId = aegis.traitId;
    proposedBuild.party[0].personality = testData.rules.personalities?.[0]?.id ?? 'bold';
    proposedBuild.party[0].gemSlotBonus = 2;
    const traitDiff = diffSubmissionRevision({ build: liveBuild }, { build: proposedBuild }, { index: testIndex, data: testData });
    expect(traitDiff.changed.map((r) => r.label)).toEqual(expect.arrayContaining([
      'Slot 1 · Creature', 'Slot 1 · Fusion', 'Slot 1 · Innate trait', 'Slot 1 · Fused trait', 'Slot 1 · Artifact trait',
      'Slot 1 · Personality', 'Slot 1 · Gem slot bonus',
    ]));
    expect(entry(traitDiff, 'slot-1-creature')?.to).toContain(other.name);
    expect(entry(traitDiff, 'slot-1-gemSlotBonus')).toMatchObject({ from: 'None', to: '+2 gem slots' });
    expect(entry(traitDiff, 'slot-1-artifact')?.to).toBe(testIndex.traitById.get(aegis.traitId)?.name ?? aegis.traitId);

    const gearLive = makeTestBuild({ id: 'build_gear' });
    const gearProposed = JSON.parse(JSON.stringify(gearLive)) as Build;
    const slot = gearProposed.party[0];
    const artType = Array.from(testIndex.artifactTypeById.keys())[0];
    const statMod = Array.from(testIndex.artModById.values()).find((m) => m.category === 'stat')!;
    const trickMod = Array.from(testIndex.artModById.values()).find((m) => m.category === 'trick');
    const spell = Array.from(testIndex.spellById.values()).find((s) => !s.legacyApiOnly) ?? Array.from(testIndex.spellById.values())[0];
    slot.artifact = { typeId: artType, tier: 25, extraUpgrade: true, statSlots: [statMod.id, null, null], trickSlots: trickMod ? [trickMod.id, null] : [null, null], spellSlotId: spell.id };
    slot.nether = { enabled: true, rarity: 4, traitIds: [testData.creatures[0].traitId, null, null], spellIds: [spell.id, null, null], extraGemSlots: 2, note: 'Use the extra gem slot on a defensive spell.' };
    const gemProp = Array.from(testIndex.gemPropById.values())[0];
    slot.gems[0] = { spellId: spell.id, tier: 5, propertyIds: [gemProp?.id ?? null, null, null] };
    gearProposed.relics = [{ id: 'relic_1', relicId: Array.from(testIndex.relicById.keys())[0], bearer: 0, rank: 10 }];
    gearProposed.cardTargets = { [Array.from(testIndex.cardById.keys())[0]]: 3 };
    const guildId = testData.reference.guilds[0]?.id;
    if (guildId) gearProposed.guildTargets = { [guildId]: 12 };
    const perk = testData.perks[0];
    gearProposed.perkRanks = { [perk.id]: 3 };
    const anoint = testData.perks.find((p) => p.id !== perk.id) ?? perk;
    gearProposed.anointments = [anoint.id];
    const gearDiff = diffSubmissionRevision({ build: gearLive }, { build: gearProposed }, { index: testIndex, data: testData });
    expect(gearDiff.changed.map((r) => r.label)).toEqual(expect.arrayContaining([
      'Slot 1 · Artifact type', 'Slot 1 · Artifact tier', 'Slot 1 · Artifact stat materials', 'Slot 1 · Netherstone',
      'Slot 1 · Netherstone rarity', 'Slot 1 · Netherstone traits', 'Slot 1 · Netherstone extra gem slots',
      'Slot 1 · Netherstone note', 'Slot 1 · Spell gems', 'Relics', 'Card targets', 'Perk ranks', 'Anointments',
    ]));
    expect(entry(gearDiff, 'slot-1-tier')).toMatchObject({ from: 'None', to: 'Tier 25 · extra upgrade' });
    expect(entry(gearDiff, 'slot-1-netherstone')).toMatchObject({ from: 'Off', to: 'Enabled' });
    expect(entry(gearDiff, 'slot-1-netherstone-extra')).toMatchObject({ from: 'None', to: '+2 gem slots' });
    expect(entry(gearDiff, 'slot-1-gems')?.to).toContain('T5');
    expect(entry(gearDiff, 'relics')?.to).toContain('rank 10');
    expect(entry(gearDiff, 'cards')?.to).toContain('Tier 3');
    expect(entry(gearDiff, 'perk-ranks')?.to).toContain('rank 3');
    expect(entry(gearDiff, 'anointments')?.to).toContain(testIndex.perkById.get(anoint.id)?.name ?? anoint.id);
  });

  it('diffs notes/macros and handles missing builds defensively', () => {
    const liveBuild = makeTestBuild({ id: 'build_notes', notes: 'Original notes.' });
    const proposedBuild = JSON.parse(JSON.stringify(liveBuild)) as Build;
    proposedBuild.party[0].notes = 'Slot one note changed.';
    proposedBuild.itemNotes = { 'artifact:1': 'Use a fire artifact here.' };
    proposedBuild.notes = 'Updated build notes.';
    const { build: withMacro } = addMacro(proposedBuild, { id: 'mac_1', name: 'Opening combo' });
    const diff = diffSubmissionRevision({ build: liveBuild }, { build: withMacro }, { index: testIndex, data: testData });
    expect(diff.changed.map((r) => r.label)).toEqual(expect.arrayContaining(['Slot 1 note', 'Slot 1 · Artifact note', 'Build notes', 'Macros']));
    expect(entry(diff, 'slot-1-note')).toMatchObject({ from: 'None', to: 'Slot one note changed.' });
    expect(entry(diff, 'item-note-artifact:1')).toMatchObject({ from: 'None', to: 'Use a fire artifact here.' });
    expect(entry(diff, 'build-notes')?.to).toBe('Updated build notes.');
    expect(entry(diff, 'macros')?.to).toContain('Opening combo');
    expect(diff.sections.find((section) => section.id === 'notes')?.entries.length).toBe(4);
    const defensive = diffSubmissionRevision(
      { title: 'Old', extras: { realmDepth: 30 }, meta: { credit: 'A' } } as DiffSourceInput,
      { title: 'New' }, { index: testIndex },
    );
    expect(entry(defensive, 'title')).toMatchObject({ from: 'Old', to: 'New' });
    expect(entry(defensive, 'credit')).toMatchObject({ from: 'A', to: 'None' });
    expect(entry(defensive, 'extras-realmDepth')).toMatchObject({ from: 'RD 30', to: 'None' });
  });
});

function apiStorage() {
  const entries = new Map<string, string>();
  return {
    entries,
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => { entries.set(key, value); },
    removeItem: (key: string) => { entries.delete(key); },
  };
}
const SESSION: AuthSession = {
  token: 'session-token-abc', expiresAt: '2099-01-01T00:00:00.000Z',
  user: { id: 'usr_abc123', username: 'alice_01', displayName: 'Alice', createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z' },
};
function signedInStorage() {
  const storage = apiStorage();
  saveAuthSession(SESSION, storage);
  return storage;
}
function jsonResponse(body: unknown, status = 200): Response {
  return { ok: status >= 200 && status < 300, status, headers: new Headers(), json: async () => body } as unknown as Response;
}
function mockFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    return handler(url, init);
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}
const headersOf = (init?: RequestInit): Record<string, string> => (init?.headers ?? {}) as Record<string, string>;
const LIST_BODY = {
  ok: true,
  submissions: [{
    id: 'sub_owned001', title: 'Cleric Angel Wall', status: 'approved', slug: 'cleric-angel-wall', reviewerNote: 'Nice build',
    approvedAt: '2026-12-20T00:00:00.000Z', createdAt: '2026-12-19T00:00:00.000Z', updatedAt: '2026-12-20T00:00:00.000Z',
    revisionNumber: 2,
    openRevision: { id: 'rev_open1', status: 'pending', revisionNumber: 3, createdAt: '2026-12-22T00:00:00.000Z', updatedAt: '2026-12-22T00:00:00.000Z', reviewerNote: null },
    latestRevision: { id: 'rev_open1', status: 'pending', revisionNumber: 3, title: 'Cleric Angel Wall v3', createdAt: '2026-12-22T00:00:00.000Z', updatedAt: '2026-12-22T00:00:00.000Z', reviewerNote: null, reviewedAt: null, approvedAt: null },
  }],
  count: 1, hasMore: false, limit: 50, offset: 0,
};
const request = (): AtlasSubmitRequest => ({
  build: makeTestBuild({ id: 'build_submit1', name: 'Cleric Wall' }),
  meta: { title: 'Cleric Wall', credit: 'Alice', era: 'story', summary: 'Summary', strategy: 'Strategy' },
  turnstileToken: 'tok',
});

describe('revisionApi and auth-aware submission', () => {
  it('lists/loads/creates owned submissions with session handling and revision errors', async () => {
    const storage = signedInStorage();
    const listMock = mockFetch(() => jsonResponse(LIST_BODY));
    const res = await listOwnSubmissions({ limit: 50, offset: 25 }, { apiBaseUrl: 'https://api.example/', storage, fetchImpl: listMock.fetchImpl });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.submissions[0]).toMatchObject({
        id: 'sub_owned001', title: 'Cleric Angel Wall', status: 'approved', slug: 'cleric-angel-wall', revisionNumber: 2,
        openRevision: { id: 'rev_open1', status: 'pending', revisionNumber: 3 },
        latestRevision: { id: 'rev_open1', title: 'Cleric Angel Wall v3' },
      });
      expect(res.data.hasMore).toBe(false);
    }
    expect(listMock.calls[0].url).toBe('https://api.example/v1/me/submissions?limit=50&offset=25');
    expect(headersOf(listMock.calls[0].init).Authorization).toBe('Bearer session-token-abc');
    expect(listMock.calls[0].init?.cache).toBe('no-store');
    const guest = await listOwnSubmissions({}, { apiBaseUrl: 'https://api.example', storage: apiStorage(), fetchImpl: listMock.fetchImpl });
    expect(guest).toMatchObject({ ok: false, error: 'not_signed_in', sessionExpired: true });
    const expiredStorage = signedInStorage();
    const rejected = mockFetch(() => jsonResponse({ ok: false, error: 'invalid_session', message: 'Session expired.' }, 401));
    const rejectedRes = await listOwnSubmissions({}, { apiBaseUrl: 'https://api.example', storage: expiredStorage, fetchImpl: rejected.fetchImpl });
    expect(rejectedRes).toMatchObject({ ok: false, error: 'invalid_session', status: 401, sessionExpired: true });
    expect(loadAuthSession(expiredStorage)).toBeNull();
    expect(expiredStorage.entries.has(AUTH_STORAGE_KEY)).toBe(false);

    const detailStorage = signedInStorage();
    const build = makeTestBuild({ id: 'build_owned', name: 'Cleric Wall' });
    const detailMock = mockFetch(() => jsonResponse({
      ok: true,
      submission: {
        id: 'sub_owned001', title: 'Cleric Wall', status: 'needs_changes', slug: null, credit: 'Alice', era: 'story',
        summary: 'Old summary', strategy: 'Old strategy', tags: ['tanky'], extras: { realmDepth: 60 }, meta: { title: 'Cleric Wall' },
        build, evidence: null, reviewerNote: 'Fix notes', reviewer: 'Owner', reviewedAt: '2026-12-21T00:00:00.000Z',
        approvedAt: null, createdAt: '2026-12-19T00:00:00.000Z', updatedAt: '2026-12-21T00:00:00.000Z',
        revisionNumber: 1, revisionHistory: [], openRevision: null,
      },
      revisions: [{
        id: 'rev_1', submissionId: 'sub_owned001', revisionNumber: 2, status: 'needs_changes', title: 'Cleric Wall v2',
        credit: 'Alice', era: 'story', summary: 'New summary', strategy: 'New strategy', tags: ['tanky'], extras: { turnOrder: 'Shield first' },
        meta: { title: 'Cleric Wall v2' }, build, evidence: null, reviewerNote: 'Fix notes', reviewer: 'Owner',
        reviewedAt: '2026-12-21T00:00:00.000Z', approvedAt: null, createdAt: '2026-12-20T00:00:00.000Z', updatedAt: '2026-12-21T00:00:00.000Z',
      }],
    }));
    const detail = await getOwnSubmission('sub_owned001', { apiBaseUrl: 'https://api.example', storage: detailStorage, fetchImpl: detailMock.fetchImpl });
    expect(detailMock.calls[0].url).toBe('https://api.example/v1/me/submissions/sub_owned001');
    expect(detail.ok).toBe(true);
    if (detail.ok) {
      expect(detail.data.submission.build?.id).toBe('build_owned');
      expect(detail.data.revisions[0]).toMatchObject({ id: 'rev_1', revisionNumber: 2, status: 'needs_changes', title: 'Cleric Wall v2' });
    }
    const missing = mockFetch(() => jsonResponse({ ok: false, error: 'submission_not_found', message: 'Not found.' }, 404));
    expect(await getOwnSubmission('sub_other', { apiBaseUrl: 'https://api.example', storage: detailStorage, fetchImpl: missing.fetchImpl }))
      .toMatchObject({ ok: false, status: 404, error: 'submission_not_found' });

    const revStorage = signedInStorage();
    const revBuild = makeTestBuild();
    const revMock = mockFetch((url) => {
      if (url.includes('sub_open')) return jsonResponse({ ok: false, error: 'open_revision_exists', message: 'Open revision exists.', openRevision: { id: 'rev_old', status: 'in_review', revisionNumber: 4, createdAt: '2026-12-22T00:00:00.000Z', updatedAt: '2026-12-22T00:00:00.000Z', reviewerNote: null } }, 409);
      if (url.includes('sub_limited')) return jsonResponse({ ok: false, error: 'rate_limited', message: 'Too many requests.', retryAfter: 45 }, 429);
      return jsonResponse({
        ok: true,
        revision: {
          id: 'rev_new', submissionId: 'sub_owned001', revisionNumber: 3, status: 'pending', title: 'T', credit: 'C', era: 'story',
          summary: 'S', strategy: 'Strat', tags: [], extras: {}, meta: {}, build: revBuild, evidence: null, reviewerNote: null, reviewer: null,
          reviewedAt: null, approvedAt: null, createdAt: '2026-12-23T00:00:00.000Z', updatedAt: '2026-12-23T00:00:00.000Z',
        },
      }, 201);
    });
    const created = await createSubmissionRevision('sub_owned001', {
      build: revBuild, title: 'Title', credit: 'Credit', era: 'story', summary: 'Summary', strategy: 'Strategy',
      tags: ['tanky'], extras: { turnOrder: 'First' }, evidence: null, turnstileToken: 'tok-1',
    }, { apiBaseUrl: 'https://api.example', storage: revStorage, fetchImpl: revMock.fetchImpl });
    expect(created.ok).toBe(true);
    expect(revMock.calls[0].url).toBe('https://api.example/v1/me/submissions/sub_owned001/revisions');
    expect(revMock.calls[0].init?.method).toBe('POST');
    expect(JSON.parse(String(revMock.calls[0].init?.body))).toMatchObject({
      title: 'Title', credit: 'Credit', era: 'story', summary: 'Summary', strategy: 'Strategy',
      tags: ['tanky'], extras: { turnOrder: 'First' }, evidence: null, turnstileToken: 'tok-1',
    });
    const conflict = await createSubmissionRevision('sub_open', { build: revBuild }, { apiBaseUrl: 'https://api.example', storage: revStorage, fetchImpl: revMock.fetchImpl });
    expect(conflict).toMatchObject({ ok: false, status: 409, error: 'open_revision_exists' });
    if (!conflict.ok) {
      expect(conflict.openRevision).toMatchObject({ id: 'rev_old', status: 'in_review', revisionNumber: 4 });
      expect(describeRevisionError(conflict)).toContain('Revision v4 is already awaiting review');
    }
    const limited = await createSubmissionRevision('sub_limited', { build: revBuild }, { apiBaseUrl: 'https://api.example', storage: revStorage, fetchImpl: revMock.fetchImpl });
    expect(limited).toMatchObject({ ok: false, status: 429, error: 'rate_limited', retryAfter: 45 });
    if (!limited.ok) expect(describeRevisionError(limited)).toContain('45s');

    expect(await listOwnSubmissions({}, { apiBaseUrl: '', fetchImpl: listMock.fetchImpl })).toMatchObject({ ok: false, disabled: true });
    for (const [failure, text] of [
      [{ ok: false, error: 'network_error' }, 'Network unavailable'], [{ ok: false, error: 'turnstile_failed' }, 'Verification failed'],
      [{ ok: false, error: 'content_rejected' }, 'content checks'], [{ ok: false, error: 'payload_too_large' }, 'too large'],
      [{ ok: false, error: 'invalid_session' }, 'session expired'], [{ ok: false, error: 'submission_not_found' }, 'not found'],
    ] as const) {
      expect(describeRevisionError(failure)).toContain(text);
    }
    expect(describeRevisionError({ ok: false, error: 'invalid_revision', fieldErrors: { title: 'Is required.' } })).toBe('Is required.');
  });

  it('submits auth-aware payloads and maps revision forms, edit state and links', async () => {
    const storage = signedInStorage();
    const body = { ok: true, submission: { id: 'sub_new01', status: 'pending', slug: null, meta: { title: 'Cleric Wall' } } };
    const authedMock = mockFetch(() => jsonResponse(body, 201));
    const authed = await submitAtlasSubmissionAuthed(request(), { apiBaseUrl: 'https://api.example', storage, fetchImpl: authedMock.fetchImpl });
    expect(authed.ok).toBe(true);
    expect(headersOf(authedMock.calls[0].init).Authorization).toBe('Bearer session-token-abc');
    expect(authedMock.calls[0].url).toBe('https://api.example/v1/atlas/submissions');
    const guestStorage = apiStorage();
    await submitAtlasSubmissionAuthed(request(), { apiBaseUrl: 'https://api.example', storage: guestStorage, fetchImpl: authedMock.fetchImpl });
    expect(headersOf(authedMock.calls[1].init).Authorization).toBeUndefined();
    const expiredStorage = signedInStorage();
    const expiredMock = mockFetch(() => jsonResponse({ ok: false, error: 'invalid_session', message: 'Session expired.' }, 401));
    const expired = await submitAtlasSubmissionAuthed(request(), { apiBaseUrl: 'https://api.example', storage: expiredStorage, fetchImpl: expiredMock.fetchImpl });
    expect(expiredMock.calls).toHaveLength(1);
    expect(expired).toMatchObject({ ok: false, status: 401, error: 'invalid_session', reasonCode: 'invalid_session' });
    expect(loadAuthSession(expiredStorage)).toBeNull();

    // Ambiguous/transient auth failures keep the stored session and surface a retryable result.
    const transientStorage = signedInStorage();
    for (const [status, body] of [
      [401, { ok: false, error: 'unauthorized', message: 'Authentication required.' }],
      [429, { ok: false, error: 'rate_limited', message: 'Too many requests.' }],
      [503, { ok: false, error: 'database_unavailable', message: 'Try again.' }],
    ] as const) {
      const transientMock = mockFetch(() => jsonResponse(body, status));
      const failed = await submitAtlasSubmissionAuthed(request(), { apiBaseUrl: 'https://api.example', storage: transientStorage, fetchImpl: transientMock.fetchImpl });
      expect(failed).toMatchObject({ ok: false, status, error: body.error });
      expect(loadAuthSession(transientStorage)?.token).toBe(SESSION.token);
    }
    const transientList = await listOwnSubmissions({}, {
      apiBaseUrl: 'https://api.example',
      storage: transientStorage,
      fetchImpl: mockFetch(() => jsonResponse({ ok: false, error: 'http_401' }, 401)).fetchImpl,
    });
    expect(transientList).toMatchObject({ ok: false, status: 401, error: 'http_401' });
    expect(transientList.ok === false && transientList.sessionExpired).toBeFalsy();
    expect(loadAuthSession(transientStorage)?.token).toBe(SESSION.token);
    const unavailableList = await listOwnSubmissions({}, {
      apiBaseUrl: 'https://api.example',
      storage: transientStorage,
      fetchImpl: mockFetch(() => Promise.reject(new Error('offline'))).fetchImpl,
    });
    expect(unavailableList).toMatchObject({ ok: false, error: 'network_error', network: true });
    expect(loadAuthSession(transientStorage)?.token).toBe(SESSION.token);

    const build = makeTestBuild({ id: 'build_payload', name: 'Cleric Wall' });
    const { payload, sizeError } = buildRevisionPayload({
      meta: {
        title: '  Cleric Wall v2  ', credit: 'Alice', stage: 'post-story', rd: '90', tags: ['tanky', 'not-a-tag', 'budget'],
        summary: 'Summary text', strategy: 'Strategy text', turnOrder: 'Shield first', macros: '', statPriorities: 'Defense',
        contentWarnings: ['Flashing lights'], experimental: true, plannerUrl: '', sourceUrl: '',
      },
      build, evidence: { kind: 'simulated', score: 80, generatedAt: '2026-12-23T00:00:00.000Z' }, turnstileToken: 'tok',
    });
    expect(sizeError).toBeNull();
    expect(payload).toMatchObject({
      build, title: 'Cleric Wall v2', credit: 'Alice', era: 'post-story', summary: 'Summary text', strategy: 'Strategy text',
      tags: ['tanky', 'budget'], turnstileToken: 'tok',
      extras: { turnOrder: 'Shield first', macros: null, statPriorities: 'Defense', matchups: null, contentWarnings: ['Flashing lights'], realmDepth: 90, experimental: true, plannerUrl: null, sourceUrl: null },
      evidence: { kind: 'simulated', score: 80 },
    });
    const oversized = buildRevisionPayload({ meta: { title: 'T', credit: 'C', stage: 'story', rd: '', tags: [], summary: 'S', strategy: 'S' }, build: { ...build, notes: 'x'.repeat(140000) } });
    expect(oversized.sizeError).toContain('too large');
    expect(checkRevisionPayloadSize({ build })).toBeNull();
    expect(metaStateFromSubmissionSource({
      title: 'Cleric Wall', credit: 'Alice', era: 'guilds', summary: 'Short summary', strategy: 'Long strategy',
      tags: ['tanky', 'bogus', 'budget'], extras: { turnOrder: 'First', realmDepth: 415, contentWarnings: ['Flashing'], experimental: true },
      meta: { title: 'Cleric Wall' },
    })).toMatchObject({
      title: 'Cleric Wall', credit: 'Alice', stage: 'guilds', summary: 'Short summary', strategy: 'Long strategy',
      tags: ['tanky', 'budget'], turnOrder: 'First', rd: '415', contentWarnings: ['Flashing'], experimental: true,
    });

    const liveBuild = makeTestBuild({ id: 'build_live', name: 'Live' });
    const revBuild = makeTestBuild({ id: 'build_rev', name: 'Proposed' });
    const submission: OwnedSubmissionDetail = {
      id: 'sub_1', title: 'Live', status: 'approved', slug: 'live', credit: 'Alice', era: 'story', summary: '', strategy: '',
      tags: [], extras: {}, meta: {}, build: liveBuild, evidence: null, reviewerNote: null, reviewer: null, reviewedAt: null,
      approvedAt: null, createdAt: '', updatedAt: '', revisionNumber: 1, revisionHistory: [], openRevision: null,
    };
    const revision = (overrides: Partial<OwnedRevision>): OwnedRevision => ({
      id: 'rev_1', submissionId: 'sub_1', revisionNumber: 2, status: 'needs_changes', title: 'Proposed', credit: 'Alice', era: 'story',
      summary: '', strategy: '', tags: [], extras: {}, meta: {}, build: revBuild, evidence: null, reviewerNote: 'Fix', reviewer: 'Owner',
      reviewedAt: null, approvedAt: null, createdAt: '', updatedAt: '', ...overrides,
    });
    const makeDetail = (overrides: Partial<OwnedSubmissionDetailResponse> = {}): OwnedSubmissionDetailResponse => ({ submission, revisions: [], ...overrides });
    expect(pickRevisionBase(makeDetail())).toMatchObject({ kind: 'live', build: { id: 'build_live' } });
    expect(pickRevisionBase(makeDetail({ revisions: [revision({})] }))).toMatchObject({ kind: 'needs_changes', build: { id: 'build_rev' } });
    expect(pickRevisionBase(makeDetail({ revisions: [revision({ status: 'declined' })] }))).toMatchObject({ kind: 'declined', build: { id: 'build_rev' } });
    const openRev = revision({ id: 'rev_open', revisionNumber: 3, status: 'in_review' });
    const openDetail = makeDetail({
      submission: { ...submission, openRevision: { id: 'rev_open', status: 'in_review', revisionNumber: 3, createdAt: '', updatedAt: '', reviewerNote: null } },
      revisions: [openRev, revision({})],
    });
    expect(pickRevisionBase(openDetail)).toMatchObject({ kind: 'open', build: { id: 'build_rev' } });
    const openState = describeRevisionOpenState(openDetail);
    expect(openState).toMatchObject({ canSubmitRevision: false, nextRevisionNumber: 4, open: { id: 'rev_open', revisionNumber: 3 } });
    expect(openState.reason).toContain('Revision v3 is awaiting review');
    expect(describeRevisionOpenState(makeDetail({ revisions: [revision({})] }))).toMatchObject({ canSubmitRevision: true, nextRevisionNumber: 3 });

    const linkStorage = apiStorage();
    expect(getSubmissionEditLink('sub_1', linkStorage)).toBeNull();
    saveSubmissionEditLink({ submissionId: 'sub_1', buildId: 'build_local1', title: 'Cleric Wall', linkedAt: '2026-12-23T00:00:00.000Z' }, linkStorage);
    expect(getSubmissionEditLink('sub_1', linkStorage)).toEqual({
      submissionId: 'sub_1', buildId: 'build_local1', title: 'Cleric Wall', linkedAt: '2026-12-23T00:00:00.000Z',
    });
    expect(linkStorage.entries.has(SUBMISSION_EDIT_LINKS_KEY)).toBe(true);
    linkStorage.setItem(SUBMISSION_EDIT_LINKS_KEY, '{bad json');
    expect(loadSubmissionEditLinks(linkStorage)).toEqual({});
    expect(revisionStatusLabel('pending')).toBe('Pending');
    expect(revisionStatusLabel('in_review')).toBe('In review');
    expect(revisionStatusLabel('needs_changes')).toBe('Needs changes');
    expect(revisionStatusTone('in_review')).toBe('review');
    expect(revisionStatusTone('approved')).toBe('approved');
    expect(revisionStatusTone('pending', true)).toBe('declined');
  });
});

describe('syncReceiptsWithBackend', () => {
  const baseReceipt: SubmissionReceipt = {
    id: 'sub_sync01', title: 'Sync Build', slugHint: 'sync-build', createdAt: '2026-12-20T00:00:00.000Z',
    status: 'in-review', buildId: 'build_sync',
  };
  function cacheStorage(): CacheStorage & { entries: Map<string, string> } {
    const entries = new Map<string, string>();
    return { entries, getItem: (k) => entries.get(k) ?? null, setItem: (k, v) => { entries.set(k, v); }, removeItem: (k) => { entries.delete(k); } };
  }

  it('syncs receipt status/notes from backend, persists, and degrades cleanly', async () => {
    const calls: string[] = [];
    const okFetch = ((input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      calls.push(url);
      return Promise.resolve(jsonResponse({
        ok: true,
        submission: {
          id: 'sub_sync01', status: 'needs_changes', slug: 'sync-build',
          meta: { title: 'Sync Build', credit: 'Author', era: 'story', summary: 'S', strategy: 'G' },
          reviewerNote: 'Please add relic tiers.', revision: 2, updatedAt: '2026-12-22T12:00:00.000Z',
        },
      }));
    }) as typeof fetch;
    const syncCache = () => createMemoryKvBackend();
    const result = await syncReceiptsWithBackend([baseReceipt], { apiBaseUrl: 'https://mock-api.test', fetchImpl: okFetch, storage: cacheStorage(), cache: syncCache() });
    expect(result).toMatchObject({ changed: true, checked: 1 });
    expect(calls[0]).toBe('https://mock-api.test/v1/atlas/submissions/sub_sync01');
    expect(result.receipts[0]).toMatchObject({
      status: 'needs-changes', reviewerNote: 'Please add relic tiers.', slug: 'sync-build', revision: 2, updatedAt: '2026-12-22T12:00:00.000Z',
    });
    const disabled = await syncReceiptsWithBackend([baseReceipt], { apiBaseUrl: '', fetchImpl: (() => { throw new Error('should not fetch'); }) as unknown as typeof fetch });
    expect(disabled).toMatchObject({ changed: false, disabled: true });
    expect(disabled.receipts[0]).toEqual(baseReceipt);
    const notFound = (() => Promise.resolve(jsonResponse({ ok: false, error: 'submission_not_found' }, 404))) as unknown as typeof fetch;
    const res404 = await syncReceiptsWithBackend([baseReceipt], { apiBaseUrl: 'https://mock-api.test', fetchImpl: notFound, storage: cacheStorage(), cache: syncCache() });
    expect(res404).toMatchObject({ changed: false });
    expect(res404.receipts[0].status).toBe('in-review');
    const failing = (() => Promise.reject(new Error('offline'))) as unknown as typeof fetch;
    const resNet = await syncReceiptsWithBackend([baseReceipt], { apiBaseUrl: 'https://mock-api.test', fetchImpl: failing, storage: cacheStorage(), cache: syncCache() });
    expect(resNet).toMatchObject({ changed: false });
    expect(resNet.receipts[0]).toEqual(baseReceipt);
    expect(await syncReceiptsWithBackend([], { apiBaseUrl: 'https://mock-api.test' })).toMatchObject({ changed: false, checked: 0 });

    const persisted = cacheStorage();
    persisted.setItem('siralim-atlas.submissions.v1', JSON.stringify([baseReceipt]));
    const persistedFetch = (() => Promise.resolve(jsonResponse({
      ok: true, submission: { id: 'sub_sync01', status: 'approved', slug: 'sync-build', meta: { title: 'Sync Build', credit: 'Author', era: 'story', summary: 'S', strategy: 'G' }, reviewerNote: 'Approved.' },
    }))) as unknown as typeof fetch;
    const persistedResult = await syncReceiptsWithBackend(undefined, { apiBaseUrl: 'https://mock-api.test', fetchImpl: persistedFetch, storage: persisted, cache: syncCache() });
    expect(persistedResult).toMatchObject({ changed: true });
    expect(persistedResult.receipts[0].status).toBe('approved');
    const stored = JSON.parse(persisted.entries.get('siralim-atlas.submissions.v1') ?? '[]');
    expect(stored[0]).toMatchObject({ status: 'approved', reviewerNote: 'Approved.' });

    const next = applySubmissionToReceipt(baseReceipt, {
      id: 'sub_sync01', status: 'approved', slug: 'sync-build', meta: { title: 'Sync Build', credit: 'Author', era: 'story', summary: 'S', strategy: 'G' }, reviewerNote: 'Looks good.',
    });
    expect(next).toMatchObject({ status: 'approved', slug: 'sync-build' });
    expect(baseReceipt.status).toBe('in-review');
  });
});
