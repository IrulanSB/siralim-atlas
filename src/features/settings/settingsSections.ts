export const SETTINGS_SECTIONS = [
  { id: 'backup', label: 'Data backup' },
  { id: 'sim', label: 'Sim & replay' },
  { id: 'optimizer', label: 'Optimizer' },
  { id: 'playbook', label: 'Playbook' },
  { id: 'advisor', label: 'Advisor' },
  { id: 'compare', label: 'Compare' },
  { id: 'tools', label: 'Data tools' },
  { id: 'shortcuts', label: 'Shortcuts' },
  { id: 'app', label: 'App & updates' },
] as const;

export type SettingsSectionId = (typeof SETTINGS_SECTIONS)[number]['id'];

export function settingsSectionDomId(id: SettingsSectionId): string {
  return `settings-sec-${id}`;
}
