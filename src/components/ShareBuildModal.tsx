import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Copy, Send } from 'lucide-react';
import type { Build } from '../lib/types';
import { buildShareUrl } from '../lib/codec';
import { copyTextToClipboard } from '../lib/submissions';
import { Modal } from './ui';
import './shareModal.css';

export interface ShareBuildModalProps {
  build: Build | null;
  open: boolean;
  onClose: () => void;
  /** Optional callback so host pages can also surface their own toast. */
  onNotice?: (message: string) => void;
}

type NoticeTone = 'ok' | 'warn';

export function ShareBuildModal({ build, open, onClose, onNotice }: ShareBuildModalProps) {
  const urlId = useId();
  const urlRef = useRef<HTMLTextAreaElement>(null);
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [noticeTone, setNoticeTone] = useState<NoticeTone>('ok');

  const show = open && !!build;
  const shareUrl = useMemo(() => (show && build ? buildShareUrl(build) : ''), [show, build]);

  useEffect(() => {
    if (!show) return;
    setCopied(false);
    setNotice(null);
    setNoticeTone('ok');
  }, [show, build?.id]);

  const announce = (message: string, tone: NoticeTone) => {
    setNotice(message);
    setNoticeTone(tone);
    onNotice?.(message);
  };

  const copy = async () => {
    const ok = await copyTextToClipboard(shareUrl);
    if (ok) {
      setCopied(true);
      announce('Share link copied.', 'ok');
      return;
    }
    setCopied(false);
    urlRef.current?.focus();
    urlRef.current?.select();
    announce('Clipboard is blocked — the text is selected; copy it manually with Ctrl/Cmd+C.', 'warn');
  };

  return (
    <Modal open={show} onClose={onClose} title="Share build" size="md">
      {build && (
        <div className="share-modal">
          <div className="share-field">
            <label className="share-field-label" htmlFor={urlId}>Share link</label>
            <textarea
              id={urlId}
              ref={urlRef}
              className="input share-textarea"
              readOnly
              rows={2}
              value={shareUrl}
              aria-label="Share link"
              onFocus={(e) => e.currentTarget.select()}
            />
          </div>

          {notice && (
            <div className={`share-notice${noticeTone === 'warn' ? ' is-warn' : ''}`} role="status" aria-live="polite">
              {notice}
            </div>
          )}

          <div className="share-modal-actions">
            <button type="button" className="btn btn-sm btn-primary" onClick={() => void copy()}>
              {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
              {copied ? 'Copied' : 'Copy link'}
            </button>
            <Link
              className="btn btn-sm"
              to={`/build/${encodeURIComponent(build.id)}/submit`}
              onClick={onClose}
            >
              <Send size={13} aria-hidden="true" /> Submit build
            </Link>
          </div>
        </div>
      )}
    </Modal>
  );
}
