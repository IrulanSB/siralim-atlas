import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import type { Build } from '../lib/types';
import { buildShareUrl, encodeBuild } from '../lib/codec';
import { copyTextToClipboard } from '../lib/submissions';
import { downloadBuildJson } from '../features/plan/export';
import { Modal } from './ui';
import './shareModal.css';

export interface ShareBuildModalProps {
  build: Build | null;
  open: boolean;
  onClose: () => void;
  /** Optional callback so host pages can also surface their own toast. */
  onNotice?: (message: string) => void;
}

type ShareTarget = 'url' | 'code';
type NoticeTone = 'ok' | 'warn';

export function ShareBuildModal({ build, open, onClose, onNotice }: ShareBuildModalProps) {
  const urlId = useId();
  const codeId = useId();
  const urlRef = useRef<HTMLTextAreaElement>(null);
  const codeRef = useRef<HTMLTextAreaElement>(null);
  const [copied, setCopied] = useState<ShareTarget | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [noticeTone, setNoticeTone] = useState<NoticeTone>('ok');

  const show = open && !!build;
  const shareUrl = useMemo(() => (show && build ? buildShareUrl(build) : ''), [show, build]);
  const shareCode = useMemo(() => (show && build ? encodeBuild(build) : ''), [show, build]);

  useEffect(() => {
    if (!show) return;
    setCopied(null);
    setNotice(null);
    setNoticeTone('ok');
  }, [show, build?.id]);

  const announce = (message: string, tone: NoticeTone) => {
    setNotice(message);
    setNoticeTone(tone);
    onNotice?.(message);
  };

  const copy = async (kind: ShareTarget) => {
    const text = kind === 'url' ? shareUrl : shareCode;
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopied(kind);
      announce(kind === 'url' ? 'Share link copied.' : 'Share code copied.', 'ok');
      return;
    }
    setCopied(null);
    const target = kind === 'url' ? urlRef.current : codeRef.current;
    target?.focus();
    target?.select();
    announce('Clipboard is blocked — the text is selected; copy it manually with Ctrl/Cmd+C.', 'warn');
  };

  const exportJson = () => {
    if (!build) return;
    downloadBuildJson(build);
    announce('Build exported as .atlas.json.', 'ok');
  };

  return (
    <Modal
      open={show}
      onClose={onClose}
      title="Share this build"
      subtitle="Saved builds stay on this device. A link, code, or exported file moves a build to another device."
      size="md"
    >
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
            <div className="share-field-actions">
              <button type="button" className="btn btn-sm btn-primary" onClick={() => void copy('url')}>
                {copied === 'url' ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
                {copied === 'url' ? 'Copied' : 'Copy link'}
              </button>
            </div>
          </div>

          <div className="share-field">
            <label className="share-field-label" htmlFor={codeId}>Share code</label>
            <textarea
              id={codeId}
              ref={codeRef}
              className="input share-textarea"
              readOnly
              rows={3}
              value={shareCode}
              aria-label="Share code"
              onFocus={(e) => e.currentTarget.select()}
            />
            <div className="share-field-actions">
              <button type="button" className="btn btn-sm" onClick={() => void copy('code')}>
                {copied === 'code' ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
                {copied === 'code' ? 'Copied' : 'Copy code'}
              </button>
            </div>
          </div>

          {notice && (
            <div className={`share-notice${noticeTone === 'warn' ? ' is-warn' : ''}`} role="status" aria-live="polite">
              {notice}
            </div>
          )}

          <div className="share-modal-actions">
            <button type="button" className="btn btn-sm" onClick={exportJson}>
              <Download size={13} aria-hidden="true" /> Export .atlas.json
            </button>
            <button type="button" className="btn btn-sm btn-ghost" onClick={onClose}>Close</button>
          </div>
        </div>
      )}
    </Modal>
  );
}
