import type { ReactNode } from 'react';
import { Modal } from '../../../components/ui';
import { ReplayPanel, type ReplayPanelProps } from './ReplayPanel';
import './replay.css';

export interface ReplayModalProps extends Omit<ReplayPanelProps, 'title' | 'subtitle' | 'compact' | 'className'> {
  open: boolean;
  onClose: () => void;
  /** Dialog title; defaults to "Battle replay". */
  title?: ReactNode;
  /** Dialog subtitle; defaults to a short simulated-sequence note. */
  subtitle?: ReactNode;
}

/**
 * Dialog wrapper around ReplayPanel built on the foundation Modal
 * (focus trap, Escape/backdrop close, scroll lock). Used by Optimize/Compare for
 * on-demand full evaluations; Numbers embeds ReplayPanel directly in its Replay tab.
 */
export function ReplayModal({
  open,
  onClose,
  title = 'Battle replay',
  subtitle = 'Simulated sequence from the deterministic combat simulator.',
  ...rest
}: ReplayModalProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      subtitle={subtitle}
      size="xl"
      className="replay-modal"
      bodyClassName="replay-modal-body"
    >
      {open ? (
        <ReplayPanel
          {...rest}
          title={null}
          compact
          className="is-modal"
        />
      ) : null}
    </Modal>
  );
}

export default ReplayModal;
