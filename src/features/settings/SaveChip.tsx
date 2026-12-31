import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, Check, RefreshCw, Save } from 'lucide-react';
import { InfoTip } from '../../components/InfoTip';
import { TopbarIcon } from '../../components/TopbarIcon';
import { useSaveStatuses } from '../../lib/store';
import { readSaveIndicatorFromStorage, type SaveIndicatorState } from '../../lib/saveStatus';
import { settingsSectionPath } from './settingsSections';

function storage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

/**
 * Compact topbar save-status button (approved exception: not `.topbar-tool`, single save
 * status in the topbar): icon-only + status dot matching the other topbar tools. The
 * status label stays in aria-label/InfoTip. Click opens Settings → Storage Health.
 */
export function SaveChip() {
  const saveStatuses = useSaveStatuses();
  const navigate = useNavigate();
  const [, setTick] = useState(0);

  useEffect(() => {
    const bump = () => setTick((n) => n + 1);
    const timer = window.setInterval(bump, 1500);
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || /builds\.(journal|state)/.test(event.key)) bump();
    };
    window.addEventListener('storage', onStorage);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const indicator: SaveIndicatorState = readSaveIndicatorFromStorage(storage(), saveStatuses);
  const Icon = indicator.kind === 'error'
    ? AlertTriangle
    : indicator.kind === 'saving'
      ? RefreshCw
      : indicator.kind === 'journal'
        ? Save
        : Check;
  const aria = `Save status: ${indicator.label}. Open Storage Health in Settings.`;

  return (
    <InfoTip asChild content={indicator.detail} placement="bottom">
      <button
        type="button"
        className={`topbar-save-chip is-${indicator.kind}`}
        data-save-chip={indicator.kind}
        aria-label={aria}
        onClick={() => navigate(settingsSectionPath('storage'))}
      >
        <TopbarIcon icon={Icon} className={indicator.kind === 'saving' ? 'is-spinning' : undefined} />
        <span className="topbar-save-chip-dot" aria-hidden="true" />
      </button>
    </InfoTip>
  );
}
