import type { AppData, Build, SharedBuildRecord } from './types';
import type { CompareEntry } from './compare';

export interface SharedStageFilter {
  id: string;
  label: string;
  band: string;
  hint: string;
}

export const SHARED_STAGE_FILTERS: SharedStageFilter[] = [
  { id: 'story', label: 'Story', band: 'RD 1–64', hint: 'Story-era shared builds' },
  { id: 'post-story', label: 'Post-story', band: 'RD 65+', hint: 'Post-story shared builds' },
  { id: 'gotg', label: 'Gate of the Gods', band: 'RD 240+', hint: 'Gate of the Gods era shared builds' },
  { id: 'guilds', label: 'Guilds', band: 'RD 415+', hint: 'Guilds / endgame shared builds' },
];

export function stageFilterFor(stage: string): SharedStageFilter {
  return SHARED_STAGE_FILTERS.find((s) => s.id === stage) ?? {
    id: stage,
    label: stage === 'unknown' ? 'Stage not stated' : stage,
    band: '',
    hint: '',
  };
}

/** Owner-approved shared builds from the public shard (never throws on missing/broken data). */
export function sharedBuildsOf(data: AppData | null | undefined): SharedBuildRecord[] {
  const builds = data?.sharedBuilds?.builds;
  return Array.isArray(builds) ? builds.filter((b): b is SharedBuildRecord => !!b && typeof b === 'object') : [];
}

/** Find a shared build record by its list id, build id or slug. */
export function sharedBuildById(
  data: AppData | null | undefined,
  id: string | null | undefined,
): SharedBuildRecord | null {
  if (!id) return null;
  const builds = sharedBuildsOf(data);
  const direct = builds.find((b) => b.id === id);
  if (direct) return direct;
  return builds.find((b) => b.build?.id === id || b.slug === id) ?? null;
}

/** The shared record a saved build was copied from (matched through originSharedId). */
export function sharedOriginOf(
  data: AppData | null | undefined,
  build: Build | null | undefined,
): SharedBuildRecord | null {
  if (!build?.originSharedId) return null;
  return sharedBuildById(data, build.originSharedId);
}

/** CompareEntry for an owner-approved shared build; the copy build remembers originSharedId. */
export function sharedBuildEntry(record: SharedBuildRecord): CompareEntry {
  const build: Build = {
    ...record.build,
    name: record.buildName || record.build?.name || record.name,
    originSharedId: record.id,
  };
  const specLabel = record.specName ?? (record.anySpec ? 'Any specialization' : null) ?? 'Unknown specialization';
  const author = record.author || record.credit || 'Unknown submitter';
  return {
    key: `lib:${record.id}`,
    source: 'library',
    name: record.name,
    subtitle: `${specLabel} · Submitted by ${author}${record.rd != null ? ` · RD ${record.rd}` : ''}${record.experimental ? ' · experimental' : ''}`,
    build,
    record,
  };
}

export function sharedSpecLabel(record: Pick<SharedBuildRecord, 'specName'>): string {
  return record.specName || 'Any specialization';
}
