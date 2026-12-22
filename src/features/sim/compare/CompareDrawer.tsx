import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Modal } from '../../../components/ui';

/**
 * Right-side sheet built on the foundation Modal (focus trap, Escape/backdrop close,
 * scroll lock, focus restore). CSS in compare.css turns `.compare-drawer` into a
 * full-height slide-over (full-screen on mobile).
 */
export function CompareDrawer({
  open, onClose, title, kicker, subtitle, children, footer, className = '',
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  kicker?: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
}) {
  const titleNode = (
    <span className="compare-drawer-title-wrap">
      {kicker ? <span className="obs-kicker compare-drawer-kicker">{kicker}</span> : null}
      <span className="compare-drawer-title">{title}</span>
    </span>
  );
  const modal = (
    <Modal
      open={open}
      onClose={onClose}
      title={titleNode}
      subtitle={subtitle}
      size="lg"
      className={`compare-drawer ${className}`.trim()}
      bodyClassName="compare-drawer-body"
      footer={footer}
    >
      {children}
    </Modal>
  );
  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
}
