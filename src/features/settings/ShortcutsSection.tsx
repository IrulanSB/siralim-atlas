import { Keyboard } from 'lucide-react';
import { SHORTCUT_GROUPS } from './shortcutsData';
import { SettingsSectionHeader } from './SettingsControls';
import { settingsSectionDomId } from './settingsSections';

export function ShortcutsSection() {
  return (
    <section
      className="settings-section"
      id={settingsSectionDomId('shortcuts')}
      data-section-id="shortcuts"
      aria-labelledby="settings-shortcuts-heading"
    >
      <SettingsSectionHeader
        icon={<Keyboard size={14} />}
        title="Shortcuts"
        titleId="settings-shortcuts-heading"
        helper="Keyboard shortcuts in the app — press ? outside text fields to open the quick overlay."
        tip="Ctrl/⌘ combos stay global across text fields and open pickers; Alt+R, ? and Workbench keys are ignored while typing or in a dialog/picker. Codex and Replay bindings apply when their panel has focus."
      />
      <div className="settings-shortcut-groups">
        {SHORTCUT_GROUPS.map((group) => (
          <div className="settings-shortcut-group" key={group.id} data-shortcut-group={group.id}>
            <div className="settings-shortcut-head">
              <span className="settings-sub-label">{group.label}</span>
              <span className="settings-shortcut-hint">{group.hint}</span>
            </div>
            <table className="settings-shortcut-table">
              <tbody>
                {group.rows.map((row, index) => (
                  <tr key={`${group.id}-${index}-${row.description}`}>
                    <td className="settings-shortcut-keys">
                      {row.keys.map((combo, comboIndex) => (
                        <span className="settings-kbd-combo" key={`${combo}-${comboIndex}`}>
                          {comboIndex > 0 ? <span className="settings-kbd-or">or</span> : null}
                          <kbd className="kbd">{combo}</kbd>
                        </span>
                      ))}
                    </td>
                    <td className="settings-shortcut-desc">{row.description}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </div>
    </section>
  );
}
