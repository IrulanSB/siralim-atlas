import type { AppData, Build, CommunityBuildRecord } from './types';

export const COMMUNITY_DIRECTORY_URL = 'https://gamerofpassion.com/siralim-ultimate-build-directory';
export const COMMUNITY_DIRECTORY_LABEL = 'Gamer of Passion - Siralim Ultimate Community Build Directory';

export interface CommunityStageFilter {
  id: string;
  label: string;
  band: string;
  hint: string;
}

export const COMMUNITY_STAGE_FILTERS: CommunityStageFilter[] = [
  { id: 'story', label: 'Story', band: 'RD 1–64', hint: 'Story-era builds (tested around RD 60 or earlier)' },
  { id: 'post-story', label: 'Post-story', band: 'RD 65+', hint: 'Post-story builds (tested around RD 90)' },
  { id: 'gotg', label: 'Gate of the Gods', band: 'RD 240+', hint: 'Gate of the Gods era builds (tested around RD 245–340)' },
  { id: 'guilds', label: 'Guilds', band: 'RD 415+', hint: 'Guilds / endgame builds (tested around RD 415–540)' },
];

export function stageFilterFor(stage: string): CommunityStageFilter {
  return COMMUNITY_STAGE_FILTERS.find((s) => s.id === stage) ?? { id: stage, label: stage, band: '', hint: '' };
}

export function communityBuildsOf(data: AppData): CommunityBuildRecord[] {
  return data.communityBuilds?.builds ?? [];
}

export function communityBuildById(data: AppData, id: string | null | undefined): CommunityBuildRecord | null {
  if (!id) return null;
  const builds = communityBuildsOf(data);
  const direct = builds.find((b) => b.id === id);
  if (direct) return direct;
  return builds.find((b) => b.build.id === id || b.slug === id) ?? null;
}

/** The library record a local build was copied from (matched through originCommunityId). */
export function communityOriginOf(data: AppData, build: Build | null | undefined): CommunityBuildRecord | null {
  if (!build?.originCommunityId) return null;
  return communityBuildById(data, build.originCommunityId);
}

export function confidenceTone(confidence: CommunityBuildRecord['confidence']): 'success' | 'warning' | 'neutral' {
  if (confidence === '2.0') return 'success';
  if (confidence === '2.0-era') return 'warning';
  return 'neutral';
}

export function confidenceShort(confidence: CommunityBuildRecord['confidence']): string {
  if (confidence === '2.0') return '2.0';
  if (confidence === '2.0-era') return '2.0-era';
  return 'Legacy';
}

export function communitySpecLabel(b: CommunityBuildRecord): string {
  return b.specName ?? 'Any specialization';
}
