import { describe, expect, it } from 'vitest';
import type { Build, PartySlot } from './types';
import { createEmptyBuild, createEmptySlot, makeEmptyNether } from './build';
import {
  canonicalItemNoteKey, canonicalItemNotesForPublish, cardNoteKey, collectBuildNoteFields, collectBuildNoteTexts,
  getItemNote, guildNoteKey, itemNoteCount, normalizeBuildItemNotes, parseSlotNoteKey, relicNoteKey,
  sanitizeBuildItemNotes, sanitizeItemNotes, setItemNote, slotNoteKey,
} from './itemNotes';
import { encodeBuild, decodeBuild } from './codec';
import { migrateStoredBuilds } from './buildMigration';
import { validateBackup, exportBackup } from './backup';
import { sanitizeLiveBuild } from './iruApi';
import { buildFingerprint, buildSubmissionHash, canonicalizeBuildForSubmission } from './submissions';

function slot(creatureId: string | null = null): PartySlot {
  return { ...createEmptySlot(3), creatureId };
}

function sampleBuild(): Build {
  const b = createEmptyBuild('2026-12-27', 'Notes Test');
  b.party[0] = slot('creature:aegis-angel');
  b.party[0].notes = 'Legacy slot note';
  b.party[0].nether = { ...makeEmptyNether(), enabled: true, note: 'Legacy nether note' };
  b.relics = [{ id: 'relic_plan_0', relicId: 'relic:amalgam', bearer: 0, rank: 10 }];
  b.cardTargets = { 'cardset:abomination': 2 };
  b.guildTargets = { death: 5 };
  return b;
}

describe('itemNotes keys + sanitization', () => {
  it('accepts canonical slot/artifact/nether/gems and entity keys only', () => {
    expect(canonicalItemNoteKey('slot:1')).toBe('slot:1');
    expect(canonicalItemNoteKey('artifact:6')).toBe('artifact:6');
    expect(canonicalItemNoteKey('nether:2')).toBe('nether:2');
    expect(canonicalItemNoteKey('gems:3')).toBe('gems:3');
    expect(canonicalItemNoteKey('relic:relic:amalgam')).toBe('relic:relic:amalgam');
    expect(canonicalItemNoteKey('card:cardset:abomination')).toBe('card:cardset:abomination');
    expect(canonicalItemNoteKey('guild:death')).toBe('guild:death');
    expect(canonicalItemNoteKey('slot:0')).toBeNull();
    expect(canonicalItemNoteKey('slot:7')).toBeNull();
    expect(canonicalItemNoteKey('artifact:01')).toBeNull();
    expect(canonicalItemNoteKey('unknown:1')).toBeNull();
    expect(canonicalItemNoteKey('slot:1 ')).toBeNull();
    expect(canonicalItemNoteKey('relic:bad key')).toBeNull();
    expect(canonicalItemNoteKey('')).toBeNull();
    expect(canonicalItemNoteKey(42)).toBeNull();
    expect(parseSlotNoteKey('gems:4')).toEqual({ kind: 'gems', slotIndex: 3 });
    expect(parseSlotNoteKey('relic:relic:amalgam')).toBeNull();
  });

  it('sanitizes maps: trims text, drops blanks/invalid keys, sorts keys and enforces limits', () => {
    const cleaned = sanitizeItemNotes({
      'slot:2': '  second  ',
      'artifact:1': 'artifact <note>',
      'bad key': 'ignored',
      'gems:1': '   ',
      'relic:relic:amalgam': 'relic\tnote',
      'card:cardset:angel': 5,
    });
    expect(cleaned).toEqual({
      'artifact:1': 'artifact <note>',
      'relic:relic:amalgam': 'relic\tnote',
      'slot:2': 'second',
    });
    expect(Object.keys(cleaned)).toEqual(['artifact:1', 'relic:relic:amalgam', 'slot:2']);
    expect(sanitizeItemNotes({ 'slot:1': 'x'.repeat(600) })['slot:1']).toHaveLength(500);
    expect(sanitizeItemNotes(null)).toEqual({});
    expect(sanitizeItemNotes([])).toEqual({});
  });
});

describe('legacy compatibility + migration', () => {
  it('reads legacy slot/nether notes without materializing itemNotes, and migrates on normalize', () => {
    const legacy = sampleBuild();
    expect(legacy.itemNotes).toBeUndefined();
    expect(getItemNote(legacy, slotNoteKey('slot', 0))).toBe('Legacy slot note');
    expect(getItemNote(legacy, slotNoteKey('nether', 0))).toBe('Legacy nether note');
    // Share-code round-trip keeps legacy builds byte-compatible (no itemNotes added).
    const decoded = decodeBuild(encodeBuild(legacy)).build!;
    expect(decoded.itemNotes).toBeUndefined();
    expect(decoded.party[0].notes).toBe('Legacy slot note');
    expect(getItemNote(decoded, slotNoteKey('slot', 0))).toBe('Legacy slot note');
    // sanitize-only keeps legacy untouched.
    expect(sanitizeBuildItemNotes(legacy).itemNotes).toBeUndefined();

    const migrated = normalizeBuildItemNotes(legacy);
    expect(migrated.itemNotes).toEqual({
      'nether:1': 'Legacy nether note',
      'slot:1': 'Legacy slot note',
    });
    expect(migrated.party[0].notes).toBe('Legacy slot note');
    expect(migrated.party[0].nether.note).toBe('Legacy nether note');
    // Idempotent.
    expect(normalizeBuildItemNotes(migrated)).toBe(migrated);
  });

  it('setItemNote writes itemNotes and mirrors slot/nether legacy fields; clearing removes the key', () => {
    const b = sampleBuild();
    const withSlot = setItemNote(b, slotNoteKey('slot', 0), 'Updated slot note');
    expect(withSlot.itemNotes?.['slot:1']).toBe('Updated slot note');
    expect(withSlot.party[0].notes).toBe('Updated slot note');
    expect(b.party[0].notes).toBe('Legacy slot note'); // pure

    const withNether = setItemNote(withSlot, slotNoteKey('nether', 0), 'Updated nether');
    expect(withNether.itemNotes?.['nether:1']).toBe('Updated nether');
    expect(withNether.party[0].nether.note).toBe('Updated nether');

    const withArtifact = setItemNote(withNether, slotNoteKey('artifact', 0), 'Artifact plan');
    expect(withArtifact.itemNotes?.['artifact:1']).toBe('Artifact plan');
    expect(withArtifact.party[0].notes).toBe('Updated slot note');

    const cleared = setItemNote(withArtifact, slotNoteKey('slot', 0), '   ');
    expect(cleared.itemNotes?.['slot:1']).toBeUndefined();
    expect(cleared.party[0].notes).toBe('');
    expect(getItemNote(cleared, slotNoteKey('slot', 0))).toBe('');
  });

  it('canonical publish notes drop mirrored slot/nether duplicates so old and migrated builds fingerprint identically', () => {
    const legacy = sampleBuild();
    const migrated = normalizeBuildItemNotes(legacy);
    expect(buildFingerprint(migrated)).toBe(buildFingerprint(legacy));
    expect(buildSubmissionHash(migrated)).toBe(buildSubmissionHash(legacy));

    const canonical = canonicalizeBuildForSubmission({
      ...migrated,
      itemNotes: {
        ...migrated.itemNotes,
        'artifact:1': 'Artifact note',
        'gems:1': 'Gems note',
        'relic:relic:amalgam': 'Relic note',
        'card:cardset:abomination': 'Card note',
        'guild:death': 'Guild note',
      },
    });
    expect(canonical.itemNotes).toEqual({
      'artifact:1': 'Artifact note',
      'card:cardset:abomination': 'Card note',
      'gems:1': 'Gems note',
      'guild:death': 'Guild note',
      'relic:relic:amalgam': 'Relic note',
    });
    // Legacy-only builds stay without an itemNotes key in canonical packets.
    expect(canonicalizeBuildForSubmission(legacy).itemNotes).toBeUndefined();
    // Any item note change alters the submission/fingerprint hash.
    const noted = { ...legacy, itemNotes: { 'artifact:1': 'Changed' } };
    expect(buildFingerprint(noted)).not.toBe(buildFingerprint(legacy));
    expect(buildSubmissionHash(noted)).not.toBe(buildSubmissionHash(legacy));
    const gemsNote = { ...legacy, itemNotes: { 'gems:1': 'Gem note' } };
    expect(buildFingerprint(gemsNote)).not.toBe(buildFingerprint(noted));
  });

  it('sanitizeLiveBuild keeps itemNotes and legacy fallbacks intact', () => {
    const legacy = sampleBuild();
    const live = sanitizeLiveBuild(
      { ...legacy, itemNotes: { 'artifact:1': 'Live artifact note', 'slot:1': 'Live slot note' } },
      { id: 'sub_test', createdAt: '2026-12-27T00:00:00Z', updatedAt: '2026-12-27T00:00:00Z', meta: { title: '', credit: '', era: '', summary: '', strategy: '' } },
      'slug',
      'Build',
      '2026-12-27T00:00:00Z',
    );
    expect(live.itemNotes?.['artifact:1']).toBe('Live artifact note');
    expect(getItemNote(live, slotNoteKey('nether', 0))).toBe('Legacy nether note');
    expect(live.party[0].notes).toBe('Live slot note');
  });

  it('migrates stored builds and backups; backup validation accepts itemNotes and rejects bad shapes', () => {
    const legacy = sampleBuild();
    const [migrated] = migrateStoredBuilds([legacy]);
    expect(migrated.itemNotes?.['slot:1']).toBe('Legacy slot note');

    const storage = {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
    };
    const exported = exportBackup(storage, [{ ...sampleBuild(), itemNotes: { 'artifact:1': 'Kept' } }], { now: new Date('2026-12-27T00:00:00Z') });
    const text = JSON.stringify(exported);
    const validated = validateBackup(text);
    expect(validated.ok).toBe(true);
    if (validated.ok) {
      expect(validated.backup.builds?.[0].itemNotes?.['artifact:1']).toBe('Kept');
      expect(validated.backup.builds?.[0].itemNotes?.['slot:1']).toBe('Legacy slot note');
    }
    const bad = { ...exported, builds: [{ ...sampleBuild(), itemNotes: { 'bad key': 'x' } }] };
    const badResult = validateBackup(JSON.stringify(bad));
    expect(badResult.ok).toBe(false);
    if (!badResult.ok) expect(badResult.error).toMatch(/invalid item note/i);
  });
});

describe('note collection for Submit / Playbook', () => {
  it('encode/decode preserves itemNotes and legacy mirrors through share codes', () => {
    const b = setItemNote(sampleBuild(), slotNoteKey('artifact', 0), 'Artifact note');
    const withEntity = setItemNote(b, relicNoteKey('relic:amalgam'), 'Relic note');
    const res = decodeBuild(encodeBuild(withEntity));
    expect(res.error).toBeUndefined();
    const decoded = res.build!;
    expect(decoded.itemNotes?.['artifact:1']).toBe('Artifact note');
    expect(decoded.itemNotes?.['relic:relic:amalgam']).toBe('Relic note');
    expect(decoded.party[0].notes).toBe('Legacy slot note');
    expect(decoded.party[0].nether.note).toBe('Legacy nether note');
  });

  it('collects active slot/entity fields with stable keys and labels', () => {
    const b = sampleBuild();
    b.party[0].artifact = { typeId: 'shield', tier: 10, extraUpgrade: false, statSlots: [null, null, null], trickSlots: [null, null], spellSlotId: null };
    b.party[0].gems[0] = { spellId: 'spell:fireball', tier: 5, propertyIds: [null, null, null] };
    const withNotes = setItemNote(setItemNote(b, slotNoteKey('artifact', 0), 'Artifact note'), slotNoteKey('gems', 0), 'Gem note');
    const fields = collectBuildNoteFields(withNotes);
    const byKey = new Map(fields.map((f) => [f.key, f]));
    expect(byKey.get('slot:1')?.value).toBe('Legacy slot note');
    expect(byKey.get('artifact:1')?.value).toBe('Artifact note');
    expect(byKey.get('nether:1')?.value).toBe('Legacy nether note');
    expect(byKey.get('gems:1')?.value).toBe('Gem note');
    expect(byKey.get('slot:1')?.label).toBe('Slot 01 note');
    expect(byKey.get('relic:relic:amalgam')?.label).toContain('Relic —');
    expect(byKey.get('card:cardset:abomination')?.label).toContain('Cards —');
    expect(byKey.get('guild:death')?.label).toContain('Guild —');
    // Empty slots are omitted from the Submit list.
    expect(byKey.has('slot:2')).toBe(false);
    expect(itemNoteCount(withNotes)).toBeGreaterThan(0);
  });

  it('collects every note text (build, legacy slot/nether and itemNotes) for policy validation', () => {
    const b = sampleBuild();
    b.notes = 'Build strategy';
    const next = setItemNote(b, relicNoteKey('relic:amalgam'), 'Relic text');
    const texts = collectBuildNoteTexts(next).map((t) => t.text);
    expect(texts).toContain('Build strategy');
    expect(texts).toContain('Legacy slot note');
    expect(texts).toContain('Legacy nether note');
    expect(texts).toContain('Relic text');
  });

  it('canonicalItemNotesForPublish keeps entity notes and drops mirrored legacy duplicates', () => {
    const b = normalizeBuildItemNotes(sampleBuild());
    const withEntity = {
      ...b,
      itemNotes: {
        ...b.itemNotes,
        [cardNoteKey('cardset:abomination')]: 'Card note',
        [guildNoteKey('death')]: 'Guild note',
        [relicNoteKey('relic:amalgam')]: 'Relic note',
      },
    };
    expect(canonicalItemNotesForPublish(withEntity)).toEqual({
      'card:cardset:abomination': 'Card note',
      'guild:death': 'Guild note',
      'relic:relic:amalgam': 'Relic note',
    });
  });
});
