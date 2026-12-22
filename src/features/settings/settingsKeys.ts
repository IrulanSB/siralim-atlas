/**
 * Private Playbook localStorage keys mirrored as helpers so Settings can read, write and clear
 * exactly the same entries as src/lib/playbookStore.ts without changing that module's API.
 */
export const playbookDefaultsKey = (): string => 'atlas.playbook.defaults.v1';
export const playbookConfigGlobalKey = (): string => 'atlas.playbook.config.global.v2';
export const playbookBuildPrefix = (): string => 'atlas.playbook.build.';
export const playbookConfigBuildPrefix = (): string => 'atlas.playbook.config.build.';
export const playbookProgressPrefix = (): string => 'atlas.playbook.progress.';
export const playbookSnapshotPrefix = (): string => 'atlas.playbook.snapshot.v1.';
