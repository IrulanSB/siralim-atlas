import type { AppData, Build, CommunityBuildRecord, DataIndexes } from './types';

export interface CompareEntry {
  key: string;
  source: 'mine' | 'library';
  name: string;
  subtitle: string;
  build: Build;
  record?: CommunityBuildRecord;
}

export interface LibrarySuggestion {
  record: CommunityBuildRecord;
  score: number;
  reasons: string[];
}

export function communityEntry(record: CommunityBuildRecord): CompareEntry {
  const build: Build = { ...record.build, name: record.name, originCommunityId: record.id };
  return {
    key: `lib:${record.id}`,
    source: 'library',
    name: record.name,
    subtitle: `${record.specName ?? 'Any specialization'} · by ${record.author}${record.rd != null ? ` · RD ${record.rd}` : ''}`,
    build,
    record,
  };
}

export function myBuildEntry(build: Build): CompareEntry {
  return {
    key: `mine:${build.id}`,
    source: 'mine',
    name: build.name || 'Untitled build',
    subtitle: 'My build · saved in this browser',
    build,
  };
}

function partyTraitIds(build: Build, index: DataIndexes): Set<string> {
  const out = new Set<string>();
  for (const slot of build.party || []) {
    const p = slot.creatureId ? index.creatureById.get(slot.creatureId) : null;
    const f = slot.fusionId ? index.creatureById.get(slot.fusionId) : null;
    if (p?.traitId) out.add(p.traitId);
    if (f?.traitId) out.add(f.traitId);
    if (slot.artifactTraitId) out.add(slot.artifactTraitId);
    if (slot.nether?.enabled) for (const nt of slot.nether.traitIds || []) if (nt) out.add(nt);
  }
  return out;
}

function partyCreatureIds(build: Build): Set<string> {
  const out = new Set<string>();
  for (const slot of build.party || []) {
    if (slot.creatureId) out.add(slot.creatureId);
    if (slot.fusionId) out.add(slot.fusionId);
  }
  return out;
}

/**
 * Relevant community builds for an anchor build: same specialization, shared creatures/traits/fusions,
 * and similar author-stated stage / Realm Depth. Deterministic ranking for the Compare view.
 */
export function suggestRelevantLibrary(anchor: Build, data: AppData, index: DataIndexes, limit = 5): LibrarySuggestion[] {
  const anchorOrigin = anchor.originCommunityId
    ? data.communityBuilds.builds.find((b) => b.id === anchor.originCommunityId) ?? null
    : null;
  const anchorCreatures = partyCreatureIds(anchor);
  const anchorTraits = partyTraitIds(anchor, index);
  const anchorSpec = anchor.specializationId ? index.specById.get(anchor.specializationId)?.id ?? null : null;

  const scored: LibrarySuggestion[] = [];
  for (const record of data.communityBuilds.builds) {
    if (anchorOrigin && record.id === anchorOrigin.id) continue;
    let score = 0;
    const reasons: string[] = [];

    // Specialization match
    if (anchorSpec && record.specId === anchorSpec) {
      score += 50;
      reasons.push(`same specialization (${record.specName})`);
    } else if (record.anySpec) {
      score += 8;
    }

    // Shared creatures / fusions
    const recCreatures = partyCreatureIds(record.build);
    const sharedCreatures: string[] = [];
    for (const id of anchorCreatures) {
      if (recCreatures.has(id)) {
        const c = index.creatureById.get(id);
        if (c) sharedCreatures.push(c.name);
      }
    }
    if (sharedCreatures.length > 0) {
      score += sharedCreatures.length * 9;
      reasons.push(`shares ${sharedCreatures.slice(0, 3).join(', ')}${sharedCreatures.length > 3 ? ` +${sharedCreatures.length - 3} more` : ''}`);
    }

    // Shared traits (includes Artifact traits / Nether targets)
    const recTraits = partyTraitIds(record.build, index);
    const sharedTraits: string[] = [];
    for (const id of anchorTraits) {
      if (recTraits.has(id)) {
        const t = index.traitById.get(id);
        if (t) sharedTraits.push(t.name);
      }
    }
    if (sharedTraits.length > 0) {
      score += Math.min(24, sharedTraits.length * 4);
      reasons.push(`shares traits: ${sharedTraits.slice(0, 2).join(', ')}`);
    }

    // Similar author-stated stage / RD
    if (anchorOrigin) {
      if (anchorOrigin.stage === record.stage && record.stage !== 'unknown') {
        score += 12;
        reasons.push(`same stage (${record.stageLabel})`);
      }
      if (anchorOrigin.rd != null && record.rd != null) {
        const diff = Math.abs(anchorOrigin.rd - record.rd);
        score += Math.max(0, 10 - Math.min(10, diff / 20));
        if (diff <= 25) reasons.push('similar tested Realm Depth');
      }
    } else if (record.confidence === '2.0') {
      score += 1.5;
    }

    // Prefer builds that actually encode more pieces (less missing) slightly for fairer comparison
    const enc = (record.extras?.anointmentCount ?? 0) + (record.extras?.relicCount ?? 0) + (record.extras?.artifactTraitCount ?? 0);
    score += Math.min(4, enc / 4);

    // A bare minimum so a custom build with no overlap still gets useful same-role suggestions if any
    if (score <= 0) continue;
    if (reasons.length === 0) reasons.push(record.anySpec ? 'any-specialization build' : '2.0 community build');
    scored.push({ record, score: Math.round(score * 10) / 10, reasons });
  }
  scored.sort((a, b) => b.score - a.score || a.record.name.localeCompare(b.record.name));
  return scored.slice(0, limit);
}
