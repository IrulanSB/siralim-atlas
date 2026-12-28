import type { AppData, Build, DataIndexes } from './types';
import { buildSemanticFingerprint } from './buildFingerprint';
import {
  acquisitionScopeKey, buildAcquisitionTasks, summarizeAcquisitionScopes,
  type AcquisitionBoxKind, type AcquisitionScopeProgress, type AcquisitionTask,
} from './acquisition';

interface AcquisitionTasksCacheEntry {
  data: AppData;
  index: DataIndexes;
  tasks: AcquisitionTask[];
}

const MAX_CACHED_BUILDS = 16;
const tasksCache = new Map<string, AcquisitionTasksCacheEntry>();

/**
 * Cached `buildAcquisitionTasks`: task lists depend on semantic build content only,
 * so ticks (`acquisitionDone`), display-only name edits and free-form notes reuse the
 * previous list instead of walking every item/source claim again.
 */
export function buildAcquisitionTasksForBuild(build: Build, data: AppData, index: DataIndexes): AcquisitionTask[] {
  const fingerprint = buildSemanticFingerprint(build, data);
  const hit = tasksCache.get(fingerprint);
  if (hit && hit.data === data && hit.index === index) {
    tasksCache.delete(fingerprint);
    tasksCache.set(fingerprint, hit);
    return hit.tasks;
  }
  const tasks = buildAcquisitionTasks(build, data, index);
  tasksCache.set(fingerprint, { data, index, tasks });
  while (tasksCache.size > MAX_CACHED_BUILDS) {
    const first = tasksCache.keys().next().value as string | undefined;
    if (first == null) break;
    tasksCache.delete(first);
  }
  return tasks;
}

/** Acquisition progress per box/slot scope, reusing the cached task list. */
export function acquisitionScopesForBuild(
  build: Build,
  data: AppData,
  index: DataIndexes,
): Record<string, AcquisitionScopeProgress> {
  return summarizeAcquisitionScopes(buildAcquisitionTasksForBuild(build, data, index), build.acquisitionDone);
}

/** Progress for one visual box/slot scope (null when no tasks apply). */
export function acquisitionProgressForBox(
  build: Build,
  data: AppData,
  index: DataIndexes,
  box: AcquisitionBoxKind,
  slotIndex?: number | null,
): AcquisitionScopeProgress | null {
  const scopes = acquisitionScopesForBuild(build, data, index);
  return scopes[acquisitionScopeKey(box, slotIndex)] ?? null;
}
