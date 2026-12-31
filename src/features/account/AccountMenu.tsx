import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { LogOut, RefreshCw, User } from 'lucide-react';
import { logout } from '../../lib/accountApi';
import { isEscapeKeyEvent } from '../../lib/hotkeys';
import { initials } from '../../lib/format';
import { InfoTip } from '../../components/InfoTip';
import { TopbarIcon } from '../../components/TopbarIcon';
import { useAccountSyncSummary, useCloudSyncStatus } from './CloudSyncProvider';
import './account.css';

/**
 * Compact top-bar account entry:
 * - signed out: a single icon button that opens the profile route
 * - signed in: initials avatar button opening a small menu (Profile / Sync now / Log out)
 */
export function AccountMenu() {
  const { session, user, syncing, conflicts, pending, syncNow } = useCloudSyncStatus();
  const summary = useAccountSyncSummary();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<'sync' | 'logout' | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (isEscapeKeyEvent(event)) setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  if (!session || !user) {
    return (
      <InfoTip asChild content="Sign in or create account" placement="bottom">
        <button
          type="button"
          className={`topbar-tool topbar-account${pathname === '/profile' ? ' is-active' : ''}`}
          aria-label="Sign in or create account"
          aria-current={pathname === '/profile' ? 'page' : undefined}
          onClick={() => navigate('/profile')}
        >
          <TopbarIcon icon={User} />
        </button>
      </InfoTip>
    );
  }

  const name = user.displayName || user.username;
  const hasAttention = conflicts.length > 0 || pending.pendingCount > 0;

  const doSync = async () => {
    if (busy) return;
    setBusy('sync');
    try {
      await syncNow();
    } finally {
      setBusy(null);
      setOpen(false);
    }
  };

  const doLogout = async () => {
    if (busy) return;
    setBusy('logout');
    try {
      await logout();
    } finally {
      setBusy(null);
      setOpen(false);
    }
  };

  return (
    <div className="topbar-account-wrap" ref={wrapRef}>
      <InfoTip asChild content={`Account menu for ${name} (@${user.username})`} placement="bottom">
        <button
          type="button"
          className={`topbar-tool topbar-account${open || pathname === '/profile' ? ' is-active' : ''}`}
          aria-label={`Account menu for ${name} (@${user.username})`}
          aria-current={pathname === '/profile' && !open ? 'page' : undefined}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls="topbar-account-menu"
          onClick={() => setOpen((value) => !value)}
        >
          <TopbarIcon icon={User} />
          {hasAttention ? <span className="topbar-account-dot" aria-hidden="true" /> : null}
        </button>
      </InfoTip>
      {open ? (
        <div className="topbar-account-menu" id="topbar-account-menu" role="menu" aria-label="Account menu">
          <div className="topbar-account-menu-head">
            <span className="account-avatar" aria-hidden="true">{initials(name)}</span>
            <div className="topbar-account-menu-user">
              <strong>{name}</strong>
              <span>@{user.username}</span>
            </div>
          </div>
          <div className={`topbar-account-menu-status is-${summary.tone}`} role="status">
            <span className="topbar-account-status-dot" aria-hidden="true" /> {summary.label}
          </div>
          <div className="topbar-account-menu-sep" role="separator" />
          <button
            type="button"
            role="menuitem"
            className="topbar-account-menu-item"
            onClick={() => { setOpen(false); navigate('/profile'); }}
          >
            <User size={13} aria-hidden="true" /> Profile &amp; sync
          </button>
          <button
            type="button"
            role="menuitem"
            className="topbar-account-menu-item"
            disabled={busy !== null || syncing}
            onClick={() => { void doSync(); }}
          >
            <RefreshCw size={13} aria-hidden="true" className={syncing ? 'is-spinning' : undefined} />
            {busy === 'sync' || syncing ? 'Syncing…' : 'Sync now'}
          </button>
          <div className="topbar-account-menu-sep" role="separator" />
          <button
            type="button"
            role="menuitem"
            className="topbar-account-menu-item is-danger"
            disabled={busy !== null}
            onClick={() => { void doLogout(); }}
          >
            <LogOut size={13} aria-hidden="true" /> {busy === 'logout' ? 'Signing out…' : 'Log out'}
          </button>
        </div>
      ) : null}
    </div>
  );
}
