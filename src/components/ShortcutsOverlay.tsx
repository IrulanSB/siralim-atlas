import { Keyboard } from 'lucide-react';
import { Modal } from './ui';
import { SHORTCUT_OVERLAY_GROUPS } from '../features/settings/shortcutsData';
import './shortcutsOverlay.css';

/**
 * Concise `?` keyboard shortcuts overlay: Global, Workbench, Pickers and Lists.
 * Built on the foundation Modal (focus trap, Esc closes + restores focus).
 */
export function ShortcutsOverlay({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Keyboard shortcuts"
      subtitle="Press ? outside text fields anytime. Esc closes this panel."
      size="lg"
      className="shortcuts-overlay-modal"
      bodyClassName="shortcuts-overlay-body"
    >
      <div className="shortcuts-overlay">
        <div className="shortcuts-overlay-intro" aria-hidden="true">
          <Keyboard size={14} />
          <span>Right-click, Shift+F10 / Menu key, or touch long-press opens context menus.</span>
        </div>
        <div className="shortcuts-overlay-grid">
          {SHORTCUT_OVERLAY_GROUPS.map((group) => (
            <section key={group.id} className="shortcuts-overlay-group" data-shortcut-group={group.id} aria-label={group.label}>
              <header className="shortcuts-overlay-head">
                <h3>{group.label}</h3>
                <p>{group.hint}</p>
              </header>
              <table className="shortcuts-overlay-table">
                <tbody>
                  {group.rows.map((row, index) => (
                    <tr key={`${group.id}-${index}-${row.description}`}>
                      <td className="shortcuts-overlay-keys">
                        {row.keys.map((combo, comboIndex) => (
                          <span key={`${combo}-${comboIndex}`} className="shortcuts-overlay-combo">
                            {comboIndex > 0 ? <span className="shortcuts-overlay-or">/</span> : null}
                            <kbd className="kbd">{combo}</kbd>
                          </span>
                        ))}
                      </td>
                      <td className="shortcuts-overlay-desc">{row.description}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ))}
        </div>
        <p className="shortcuts-overlay-foot">
          Full reference: Settings ▸ Shortcuts. Ctrl/⌘ combos stay global; other shortcuts ignore typing, dialogs and open menus.
        </p>
      </div>
    </Modal>
  );
}
