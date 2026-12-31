/**
 * Shared copy/duplicate prompt for build copies that carry Acquisition ticks.
 *
 * Ticks stay build-owned (`Build.acquisitionDone`); when a build with ≥1 tick is
 * duplicated or saved as a copy, ask whether the copy resets progress or keeps it.
 * Builds with zero ticks copy directly without a modal.
 */
import { useCallback, useState, type ReactNode } from 'react';
import type { Build } from '../../lib/types';
import { Modal } from '../../components/ui';
import {
  acquisitionProgressCount,
  applyAcquisitionCopyChoice,
  type AcquisitionCopyChoice,
} from '../../lib/acquisition';

export type AcquisitionCopySource = Pick<Build, 'name' | 'acquisitionDone'>;

export interface AcquisitionCopyDialogProps {
  open: boolean;
  buildName: string;
  tickCount: number;
  onReset: () => void;
  onKeep: () => void;
  onCancel: () => void;
}

export function AcquisitionCopyDialog({
  open,
  buildName,
  tickCount,
  onReset,
  onKeep,
  onCancel,
}: AcquisitionCopyDialogProps) {
  const name = buildName.trim() || 'This build';
  return (
    <Modal
      open={open}
      onClose={onCancel}
      title="Copy build with acquisition progress?"
      subtitle={buildName.trim() || 'Untitled build'}
      size="sm"
      className="acq-copy-modal"
      footer={(
        <div className="acq-copy-actions" data-acq-copy-dialog="">
          <button type="button" className="btn btn-ghost acq-copy-cancel" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="btn btn-ghost acq-copy-reset" onClick={onReset}>
            Reset progress
          </button>
          <button type="button" className="btn btn-primary acq-copy-keep" data-autofocus onClick={onKeep}>
            Keep progress
          </button>
        </div>
      )}
    >
      <p className="acq-copy-text">
        {name} has {tickCount} acquisition item{tickCount === 1 ? '' : 's'} ticked.
      </p>
      <p className="acq-copy-sub">
        Reset progress starts the copy with no ticks. Keep progress carries the same ticks onto the copy.
      </p>
    </Modal>
  );
}

export interface AcquisitionCopyPromptController {
  /**
   * Ask before copying a build when it has acquisition ticks. `run` receives the
   * chosen copy mode; zero-tick builds call `run('keep')` immediately.
   */
  requestCopy: (source: AcquisitionCopySource, run: (choice: AcquisitionCopyChoice) => void) => void;
  dialog: ReactNode;
  /** Exposed for tests: pending source tick count, or 0 when closed. */
  pendingTicks: number;
}

interface PendingCopy {
  buildName: string;
  tickCount: number;
  run: (choice: AcquisitionCopyChoice) => void;
}

export function useAcquisitionCopyPrompt(): AcquisitionCopyPromptController {
  const [pending, setPending] = useState<PendingCopy | null>(null);

  const requestCopy = useCallback((source: AcquisitionCopySource, run: (choice: AcquisitionCopyChoice) => void) => {
    const tickCount = acquisitionProgressCount(source);
    if (tickCount <= 0) {
      run('keep');
      return;
    }
    setPending({ buildName: source.name ?? '', tickCount, run });
  }, []);

  const finish = useCallback((choice: AcquisitionCopyChoice) => {
    const current = pending;
    setPending(null);
    current?.run(choice);
  }, [pending]);

  const dialog = (
    <AcquisitionCopyDialog
      open={!!pending}
      buildName={pending?.buildName ?? ''}
      tickCount={pending?.tickCount ?? 0}
      onReset={() => finish('reset')}
      onKeep={() => finish('keep')}
      onCancel={() => setPending(null)}
    />
  );

  return { requestCopy, dialog, pendingTicks: pending?.tickCount ?? 0 };
}

/** Convenience helper for copy call sites that hand the source Build to importBuild. */
export function buildForCopy(source: Build, choice: AcquisitionCopyChoice): Build {
  return applyAcquisitionCopyChoice(source, choice);
}
