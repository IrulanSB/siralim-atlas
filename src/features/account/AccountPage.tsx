import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  AlertTriangle, Check, Cloud, Copy, Download, HardDrive, KeyRound, Lock, LogOut, RefreshCw, ShieldCheck,
  Upload, User, UserPlus,
} from 'lucide-react';
import { getIruApiConfig } from '../../lib/iruApi';
import {
  ACCOUNT_LIMIT_DEFAULTS, changePassword, describeAccountError, login, logout, recover, register, saveAuthSession,
  validateDisplayName, validatePassword, validateUsername,
  type AccountLimits, type AccountUsage, type AuthSession, type AuthWithRecoveryCodes,
  type BackupDailyStatus, type BackupGlobalStatus,
} from '../../lib/accountApi';
import { formatByteSize, type CloudConflict, type ConflictResolution } from '../../lib/cloudSync';
import { formatDateTime, formatNumber, initials, pluralize } from '../../lib/format';
import { useBuilds } from '../../lib/store';
import { Accordion, InfoTip } from '../../components/obsidian';
import { useAccountSyncSummary, useCloudSync } from './CloudSyncProvider';
import { ConflictCard, UploadCandidateList, UploadResultList } from './AccountCards';
import { CloudTrashPanel, CloudVersionsPanel } from './CloudBackupPanels';
import {
  autoBackupStateCopy, buildCloudUsageRows, describeCloudStatus, formatResetsAt,
} from './accountHelpers';
import { MySubmissionsPanel } from './MySubmissionsPanel';
import { ProfileLocalReceipts } from './ProfileLocalReceipts';
import './account.css';

type AuthMode = 'login' | 'register' | 'recover';

interface PendingRecovery {
  session: AuthSession;
  codes: string[];
  kind: 'register' | 'recover';
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to selection fallback
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

function downloadText(filename: string, text: string): void {
  try {
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch {
    // Download unavailable: copy remains available.
  }
}

function FieldError({ id, message }: { id: string; message?: string | null }) {
  if (!message) return null;
  return <div className="account-field-error" id={id} role="alert">{message}</div>;
}

function GeneralError({ message }: { message?: string | null }) {
  if (!message) return null;
  return (
    <div className="account-alert is-error" role="alert">
      <AlertTriangle size={13} aria-hidden="true" /> <span>{message}</span>
    </div>
  );
}

function StatusNotice({ message }: { message?: string | null }) {
  if (!message) return null;
  return (
    <div className="account-alert is-ok" role="status">
      <Check size={13} aria-hidden="true" /> <span>{message}</span>
    </div>
  );
}

function useConfigState() {
  const [configLoaded, setConfigLoaded] = useState(false);
  const [apiBase, setApiBase] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let cancelled = false;
    setConfigLoaded(false);
    getIruApiConfig({ force: retry > 0 })
      .then((cfg) => {
        if (cancelled) return;
        setApiBase(cfg.apiBaseUrl);
        setConfigLoaded(true);
      })
      .catch(() => {
        if (cancelled) return;
        setApiBase('');
        setConfigLoaded(true);
      });
    return () => { cancelled = true; };
  }, [retry]);
  return { configLoaded, apiBase, retryConfig: () => setRetry((n) => n + 1) };
}

// ---------------------------------------------------------------------------
// Page shell
// ---------------------------------------------------------------------------

export function AccountPage() {
  const session = useCloudSync().session;
  const { configLoaded, apiBase, retryConfig } = useConfigState();
  return (
    <main className="page-wrap account-page">
      <header className="account-head">
        <div className="account-head-main">
          <span className="eyebrow">Profile &amp; cloud sync</span>
          <h1>Account</h1>
          <p className="account-lead">
            Optional account for syncing builds and owning editable submissions.
          </p>
        </div>
        {session ? <UserBadge session={session} /> : null}
      </header>

      {!configLoaded ? (
        <section className="obs-panel account-panel" aria-busy="true">
          <p className="account-note">Checking account availability…</p>
        </section>
      ) : session ? (
        <SignedInView apiBase={apiBase} session={session} />
      ) : (
        <SignedOutView apiBase={apiBase} onRetryConfig={retryConfig} />
      )}
    </main>
  );
}

function UserBadge({ session }: { session: AuthSession }) {
  const name = session.user.displayName || session.user.username;
  return (
    <div className="account-user-badge" aria-label={`Signed in as ${name} (@${session.user.username})`}>
      <span className="account-avatar account-avatar-lg" aria-hidden="true">{initials(name)}</span>
      <span className="account-user-badge-text">
        <span className="account-user-badge-name">{name}</span>
        <span className="account-user-badge-handle">@{session.user.username}</span>
      </span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Signed-out: sign in / create account / recover / recovery codes
// ---------------------------------------------------------------------------

function SignedOutView({ apiBase, onRetryConfig }: { apiBase: string; onRetryConfig: () => void }) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [pendingRecovery, setPendingRecovery] = useState<PendingRecovery | null>(null);

  if (pendingRecovery) {
    return (
      <RecoveryCodesStep
        pending={pendingRecovery}
        onContinue={() => {
          // Persist the session only after the user confirms the one-time codes are saved.
          saveAuthSession(pendingRecovery.session);
          setPendingRecovery(null);
        }}
      />
    );
  }

  if (!apiBase) {
    return (
      <div className="account-dashboard">
        <section className="obs-panel account-panel" aria-labelledby="account-offline-title">
          <header className="account-panel-head">
            <span className="account-panel-icon" aria-hidden="true"><Cloud size={16} /></span>
            <div>
              <h2 id="account-offline-title">Accounts are unavailable</h2>
              <p className="account-note">
                Backend not configured — sign-in and cloud sync are off. Local builds, share codes and submissions still work.
              </p>
            </div>
          </header>
          <div className="account-actions">
            <button type="button" className="btn btn-sm" onClick={onRetryConfig}>
              <RefreshCw size={13} aria-hidden="true" /> Retry connection
            </button>
          </div>
        </section>
        <ProfileLocalReceipts apiBase={apiBase} />
      </div>
    );
  }

  return (
    <div className="account-dashboard">
      <div className="account-auth-layout">
        <section className="obs-panel account-panel account-auth-card" aria-label="Account access">
          <div className="account-tabs" role="tablist" aria-label="Account mode">
            <button
              type="button"
              role="tab"
              id="account-tab-login"
              aria-selected={mode === 'login' || mode === 'recover'}
              aria-controls="account-auth-panel"
              className={`account-tab${mode === 'login' || mode === 'recover' ? ' is-active' : ''}`}
              onClick={() => setMode('login')}
            >
              <User size={13} aria-hidden="true" /> Sign in
            </button>
            <button
              type="button"
              role="tab"
              id="account-tab-register"
              aria-selected={mode === 'register'}
              aria-controls="account-auth-panel"
              className={`account-tab${mode === 'register' ? ' is-active' : ''}`}
              onClick={() => setMode('register')}
            >
              <UserPlus size={13} aria-hidden="true" /> Create account
            </button>
          </div>
          <div id="account-auth-panel" role="tabpanel" aria-labelledby={mode === 'register' ? 'account-tab-register' : 'account-tab-login'}>
            {mode === 'login' ? (
              <LoginForm apiBase={apiBase} onRecover={() => setMode('recover')} />
            ) : mode === 'register' ? (
              <RegisterForm
                apiBase={apiBase}
                onCreated={(payload) => setPendingRecovery(payload)}
              />
            ) : (
              <RecoverForm
                apiBase={apiBase}
                onBack={() => setMode('login')}
                onRecovered={(payload) => setPendingRecovery(payload)}
              />
            )}
          </div>
        </section>

        <aside className="obs-panel account-panel account-auth-aside" aria-label="Account notes">
          <h2 className="account-aside-title"><ShieldCheck size={14} aria-hidden="true" /> What an account does</h2>
          <p className="account-note">Optional sync; recover with 10 one-time codes.</p>
          <p className="account-hint">
            Sessions last 30 days; signing out clears the token on this device.
          </p>
        </aside>
      </div>
      <ProfileLocalReceipts apiBase={apiBase} />
    </div>
  );
}

interface AuthFormProps {
  apiBase: string;
}

function LoginForm({ apiBase, onRecover }: AuthFormProps & { onRecover: () => void }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const aliveRef = useRef(true);
  useEffect(() => () => { aliveRef.current = false; }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const next: Record<string, string> = {};
    if (!username.trim()) next.username = 'Enter your username.';
    if (!password) next.password = 'Enter your password.';
    setErrors(next);
    setGeneral(null);
    if (Object.keys(next).length > 0) return;
    setBusy(true);
    const res = await login({ username, password }, { apiBaseUrl: apiBase });
    if (!aliveRef.current) return;
    setBusy(false);
    if (!res.ok) {
      if (res.fieldErrors) setErrors(res.fieldErrors);
      setGeneral(describeAccountError(res, 'login'));
      return;
    }
    setPassword('');
    setErrors({});
  };

  return (
    <form className="account-form" onSubmit={(e) => { void submit(e); }} noValidate>
      <div className="account-form-head">
        <h2>Sign in</h2>
        <p className="account-note">No email needed.</p>
      </div>
      <div className="account-field">
        <label className="account-label" htmlFor="account-login-username">Username</label>
        <input
          id="account-login-username"
          className="input account-input"
          type="text"
          value={username}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="your_username"
          aria-invalid={errors.username ? true : undefined}
          aria-describedby={errors.username ? 'account-login-username-error' : undefined}
          onChange={(e) => setUsername(e.target.value)}
        />
        <FieldError id="account-login-username-error" message={errors.username} />
      </div>
      <div className="account-field">
        <label className="account-label" htmlFor="account-login-password">Password</label>
        <input
          id="account-login-password"
          className="input account-input"
          type="password"
          value={password}
          autoComplete="current-password"
          placeholder="Your password"
          aria-invalid={errors.password ? true : undefined}
          aria-describedby={errors.password ? 'account-login-password-error' : undefined}
          onChange={(e) => setPassword(e.target.value)}
        />
        <FieldError id="account-login-password-error" message={errors.password} />
      </div>
      <GeneralError message={general} />
      <div className="account-form-actions">
        <button type="submit" className="btn btn-primary" disabled={busy}>
          <User size={13} aria-hidden="true" /> {busy ? 'Signing in…' : 'Sign in'}
        </button>
        <button type="button" className="account-link-btn" onClick={onRecover}>
          Forgot password? Use a recovery code
        </button>
      </div>
    </form>
  );
}

function RegisterForm({ apiBase, onCreated }: AuthFormProps & { onCreated: (payload: PendingRecovery) => void }) {
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const aliveRef = useRef(true);
  useEffect(() => () => { aliveRef.current = false; }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const next: Record<string, string> = {};
    const usernameError = validateUsername(username);
    if (usernameError) next.username = usernameError;
    const displayError = validateDisplayName(displayName);
    if (displayError) next.displayName = displayError;
    const passwordError = validatePassword(password);
    if (passwordError) next.password = passwordError;
    if (!next.password && password !== confirmPassword) next.confirmPassword = 'Passwords do not match.';
    setErrors(next);
    setGeneral(null);
    if (Object.keys(next).length > 0) return;
    setBusy(true);
    const res = await register(
      { username, password, displayName: displayName.trim() || undefined },
      { apiBaseUrl: apiBase, persistSession: false },
    );
    if (!aliveRef.current) return;
    setBusy(false);
    if (!res.ok) {
      const fields: Record<string, string> = {};
      if (res.fieldErrors) {
        for (const [key, value] of Object.entries(res.fieldErrors)) {
          if (key === 'turnstileToken') continue;
          fields[key] = value;
        }
      }
      setErrors(fields);
      setGeneral(describeAccountError(res, 'register'));
      return;
    }
    const data: AuthWithRecoveryCodes = res.data;
    setPassword('');
    setConfirmPassword('');
    onCreated({
      session: { token: data.token, expiresAt: data.expiresAt, user: data.user },
      codes: data.recoveryCodes,
      kind: 'register',
    });
  };

  return (
    <form className="account-form" onSubmit={(e) => { void submit(e); }} noValidate>
      <div className="account-form-head">
        <h2>Create account</h2>
        <p className="account-note">No email address collected.</p>
      </div>
      <div className="account-grid-2">
        <div className="account-field">
          <label className="account-label" htmlFor="account-register-username">Username</label>
          <input
            id="account-register-username"
            className="input account-input"
            type="text"
            value={username}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="e.g. builder_01"
            aria-invalid={errors.username ? true : undefined}
            aria-describedby="account-register-username-hint account-register-username-error"
            onChange={(e) => setUsername(e.target.value)}
          />
          <p className="account-hint" id="account-register-username-hint">3–24 letters, numbers or underscores.</p>
          <FieldError id="account-register-username-error" message={errors.username} />
        </div>
        <div className="account-field">
          <label className="account-label" htmlFor="account-register-display">Display name <span className="account-optional">optional</span></label>
          <input
            id="account-register-display"
            className="input account-input"
            type="text"
            value={displayName}
            autoComplete="nickname"
            placeholder="Shown on your profile"
            maxLength={60}
            aria-invalid={errors.displayName ? true : undefined}
            aria-describedby={errors.displayName ? 'account-register-display-error' : undefined}
            onChange={(e) => setDisplayName(e.target.value)}
          />
          <FieldError id="account-register-display-error" message={errors.displayName} />
        </div>
      </div>
      <div className="account-grid-2">
        <div className="account-field">
          <label className="account-label" htmlFor="account-register-password">Password</label>
          <input
            id="account-register-password"
            className="input account-input"
            type="password"
            value={password}
            autoComplete="new-password"
            placeholder="8–128 characters"
            aria-invalid={errors.password ? true : undefined}
            aria-describedby="account-register-password-hint account-register-password-error"
            onChange={(e) => setPassword(e.target.value)}
          />
          <p className="account-hint" id="account-register-password-hint">8–128 characters; recovery codes are the only reset path.</p>
          <FieldError id="account-register-password-error" message={errors.password} />
        </div>
        <div className="account-field">
          <label className="account-label" htmlFor="account-register-confirm">Confirm password</label>
          <input
            id="account-register-confirm"
            className="input account-input"
            type="password"
            value={confirmPassword}
            autoComplete="new-password"
            placeholder="Repeat password"
            aria-invalid={errors.confirmPassword ? true : undefined}
            aria-describedby={errors.confirmPassword ? 'account-register-confirm-error' : undefined}
            onChange={(e) => setConfirmPassword(e.target.value)}
          />
          <FieldError id="account-register-confirm-error" message={errors.confirmPassword} />
        </div>
      </div>
      <GeneralError message={general} />
      <div className="account-form-actions">
        <button type="submit" className="btn btn-primary" disabled={busy}>
          <UserPlus size={13} aria-hidden="true" /> {busy ? 'Creating account…' : 'Create account'}
        </button>
        <p className="account-hint">Recovery codes are shown once on the next step.</p>
      </div>
    </form>
  );
}

function RecoverForm({
  apiBase, onBack, onRecovered,
}: AuthFormProps & { onBack: () => void; onRecovered: (payload: PendingRecovery) => void }) {
  const [username, setUsername] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const aliveRef = useRef(true);
  useEffect(() => () => { aliveRef.current = false; }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const next: Record<string, string> = {};
    const usernameError = validateUsername(username);
    if (usernameError) next.username = usernameError;
    if (!recoveryCode.trim()) next.recoveryCode = 'Enter one of your recovery codes.';
    const passwordError = validatePassword(newPassword, 'New password');
    if (passwordError) next.newPassword = passwordError;
    if (!next.newPassword && newPassword !== confirmPassword) next.confirmPassword = 'Passwords do not match.';
    setErrors(next);
    setGeneral(null);
    if (Object.keys(next).length > 0) return;
    setBusy(true);
    const res = await recover(
      { username, recoveryCode, newPassword },
      { apiBaseUrl: apiBase, persistSession: false },
    );
    if (!aliveRef.current) return;
    setBusy(false);
    if (!res.ok) {
      const fields: Record<string, string> = {};
      if (res.fieldErrors) {
        for (const [key, value] of Object.entries(res.fieldErrors)) {
          if (key === 'turnstileToken') continue;
          fields[key] = value;
        }
      }
      setErrors(fields);
      setGeneral(describeAccountError(res, 'recover'));
      return;
    }
    const data = res.data;
    setNewPassword('');
    setConfirmPassword('');
    onRecovered({
      session: { token: data.token, expiresAt: data.expiresAt, user: data.user },
      codes: data.recoveryCodes,
      kind: 'recover',
    });
  };

  return (
    <form className="account-form" onSubmit={(e) => { void submit(e); }} noValidate>
      <div className="account-form-head">
        <h2>Recover account</h2>
        <p className="account-note">
          One single-use code sets a new password; other sessions sign out and ten new codes are issued.
        </p>
      </div>
      <div className="account-field">
        <label className="account-label" htmlFor="account-recover-username">Username</label>
        <input
          id="account-recover-username"
          className="input account-input"
          type="text"
          value={username}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          aria-invalid={errors.username ? true : undefined}
          aria-describedby={errors.username ? 'account-recover-username-error' : undefined}
          onChange={(e) => setUsername(e.target.value)}
        />
        <FieldError id="account-recover-username-error" message={errors.username} />
      </div>
      <div className="account-field">
        <label className="account-label" htmlFor="account-recover-code">Recovery code</label>
        <input
          id="account-recover-code"
          className="input account-input account-mono-input"
          type="text"
          value={recoveryCode}
          autoComplete="one-time-code"
          autoCapitalize="characters"
          spellCheck={false}
          placeholder="XXXX-XXXX-XXXX-XXXX"
          aria-invalid={errors.recoveryCode ? true : undefined}
          aria-describedby="account-recover-code-hint account-recover-code-error"
          onChange={(e) => setRecoveryCode(e.target.value)}
        />
        <p className="account-hint" id="account-recover-code-hint">Dashes and case ignored; each code works once.</p>
        <FieldError id="account-recover-code-error" message={errors.recoveryCode} />
      </div>
      <div className="account-grid-2">
        <div className="account-field">
          <label className="account-label" htmlFor="account-recover-password">New password</label>
          <input
            id="account-recover-password"
            className="input account-input"
            type="password"
            value={newPassword}
            autoComplete="new-password"
            placeholder="8–128 characters"
            aria-invalid={errors.newPassword ? true : undefined}
            aria-describedby={errors.newPassword ? 'account-recover-password-error' : undefined}
            onChange={(e) => setNewPassword(e.target.value)}
          />
          <FieldError id="account-recover-password-error" message={errors.newPassword} />
        </div>
        <div className="account-field">
          <label className="account-label" htmlFor="account-recover-confirm">Confirm new password</label>
          <input
            id="account-recover-confirm"
            className="input account-input"
            type="password"
            value={confirmPassword}
            autoComplete="new-password"
            placeholder="Repeat new password"
            aria-invalid={errors.confirmPassword ? true : undefined}
            aria-describedby={errors.confirmPassword ? 'account-recover-confirm-error' : undefined}
            onChange={(e) => setConfirmPassword(e.target.value)}
          />
          <FieldError id="account-recover-confirm-error" message={errors.confirmPassword} />
        </div>
      </div>
      <GeneralError message={general} />
      <div className="account-form-actions">
        <button type="submit" className="btn btn-primary" disabled={busy}>
          <KeyRound size={13} aria-hidden="true" /> {busy ? 'Resetting password…' : 'Reset password & sign in'}
        </button>
        <button type="button" className="account-link-btn" onClick={onBack}>Back to sign in</button>
      </div>
    </form>
  );
}

function RecoveryCodesStep({ pending, onContinue }: { pending: PendingRecovery; onContinue: () => void }) {
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  const codesText = pending.codes.join('\n');
  const fileText = [
    'Siralim Atlas recovery codes',
    `Account: ${pending.session.user.username}`,
    `Generated: ${new Date().toISOString()}`,
    '',
    ...pending.codes,
    '',
    'Each code can be used once to reset your password. Store these somewhere safe.',
  ].join('\n');

  const copyAll = async () => {
    setCopyError(null);
    const ok = await copyText(codesText);
    if (ok) {
      setCopied(true);
    } else {
      setCopied(false);
      setCopyError('Clipboard is unavailable — download the codes or select them manually.');
    }
  };

  const download = () => {
    downloadText(`siralim-atlas-recovery-codes-${pending.session.user.username}.txt`, fileText);
  };

  const displayName = pending.session.user.displayName || pending.session.user.username;
  return (
    <section className="obs-panel account-panel account-recovery" aria-labelledby="account-recovery-title">
      <header className="account-panel-head">
        <span className="account-panel-icon" aria-hidden="true"><ShieldCheck size={16} /></span>
        <div>
          <h2 id="account-recovery-title">Save your recovery codes</h2>
          <p className="account-note">
            {pending.kind === 'register'
              ? `Account created for ${displayName} (@${pending.session.user.username}).`
              : `Password reset for ${displayName} (@${pending.session.user.username}). Other sessions were signed out.`}
          </p>
        </div>
      </header>
      <div className="account-alert is-warn" role="note">
        <AlertTriangle size={13} aria-hidden="true" />
        <span>
          Shown once — cannot be viewed again. Each code resets your password once. No email recovery.
        </span>
      </div>
      {pending.codes.length > 0 ? (
        <ol className="account-code-grid" aria-label="Recovery codes">
          {pending.codes.map((code, index) => (
            <li key={`${code}-${index}`} className="account-code-item">
              <span className="account-code-index" aria-hidden="true">{index + 1}</span>
              <code data-testid="recovery-code">{code}</code>
            </li>
          ))}
        </ol>
      ) : (
        <p className="account-alert is-error" role="alert">
          <AlertTriangle size={13} aria-hidden="true" /> The server did not return recovery codes.
        </p>
      )}
      <div className="account-recovery-actions">
        <button type="button" className="btn btn-sm" onClick={() => { void copyAll(); }} disabled={pending.codes.length === 0}>
          {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
          {copied ? 'Copied all codes' : 'Copy all codes'}
        </button>
        <button type="button" className="btn btn-sm" onClick={download} disabled={pending.codes.length === 0}>
          <Download size={13} aria-hidden="true" /> Download .txt
        </button>
      </div>
      {copyError ? <p className="account-inline-error" role="alert">{copyError}</p> : null}
      <label className="account-check">
        <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
        <span>I have saved my recovery codes somewhere safe</span>
      </label>
      <div className="account-form-actions">
        <button type="button" className="btn btn-primary" disabled={!saved || pending.codes.length === 0} onClick={onContinue}>
          Continue to account
        </button>
        <p className="account-hint">Continuing signs you in on this device.</p>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Signed-in dashboard
// ---------------------------------------------------------------------------

function SignedInView({ apiBase, session }: { apiBase: string; session: AuthSession }) {
  const cloud = useCloudSync();
  const { builds } = useBuilds();
  const summary = useAccountSyncSummary();
  const [loggingOut, setLoggingOut] = useState(false);
  const {
    user: contextUser, syncState, syncing, busyAction, lastError, pending, outboxPending, conflicts, localOnly,
    uploadCandidates, me, meLoading, meError, refreshMe, autoBackup, usage, limits, global, daily, paused,
  } = cloud;
  const user = contextUser ?? session.user;
  const backupCopy = autoBackupStateCopy(autoBackup, builds.length);
  const cloudStatus = describeCloudStatus({
    signedIn: true,
    autoBackup,
    syncing,
    initialized: syncState.initialized,
    lastSyncedAt: syncState.lastSyncedAt,
    outboxPending,
    pendingChanges: pending.pendingCount,
    dirtySince: syncState.dirtySince,
    lastEditAt: syncState.lastEditAt,
    notBackedUp: cloud.notBackedUpCount,
    guardedDeletes: pending.guardedDeleteIds.length,
    pause: syncState.pause,
    global,
    lastError,
    daily,
    now: Date.now(),
  });
  const usageLimits = limits ?? ACCOUNT_LIMIT_DEFAULTS;
  const pauseNotice = paused && syncState.pause
    ? formatResetsAt(syncState.pause.resetsAt ?? global?.resetsAt)
    : (global?.paused ? formatResetsAt(global.resetsAt) : '');

  const effectiveApiBase = apiBase || '';

  const doLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await logout({ apiBaseUrl: effectiveApiBase || undefined });
    } finally {
      setLoggingOut(false);
    }
  };

  return (
    <div className="account-dashboard">
      {autoBackup === 'unset' ? (
        <section className="obs-panel account-panel account-prompt" aria-labelledby="account-backup-optin-title" data-auto-backup-optin>
          <header className="account-panel-head">
            <span className="account-panel-icon" aria-hidden="true"><Upload size={16} /></span>
            <div>
              <h2 id="account-backup-optin-title">Turn on automatic backup?</h2>
              <p className="account-note">
                One-time choice for this account on this device. Nothing uploads until you choose.
              </p>
            </div>
          </header>
          <p className="account-note">
            Automatic backup uploads <strong>all {pluralize(builds.length, 'local build')}</strong> now; after that, edits save locally
            instantly and back up to the cloud after 5 minutes without edits (or within 30 minutes of continuous editing).
            Free-tier cloud storage is limited (150 builds, 4 MB active, 16 MB total), usage is shown below, and your local library is never touched.
            Local-only keeps every build in this browser; you can turn backup on later.
          </p>
          {uploadCandidates.length > 0 ? <UploadCandidateList candidates={uploadCandidates} /> : null}
          <div className="account-actions">
            <button
              type="button"
              className="btn btn-primary"
              disabled={busyAction !== null || syncing}
              onClick={() => { void cloud.setAutoBackup('enabled'); }}
            >
              <Upload size={13} aria-hidden="true" />
              {busyAction === 'upload' || syncing ? 'Uploading…' : 'Turn on automatic backup'}
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={busyAction !== null || syncing}
              onClick={() => { void cloud.setAutoBackup('local_only'); }}
            >
              Local-only
            </button>
          </div>
        </section>
      ) : autoBackup === 'local_only' ? (
        <section className="obs-panel account-panel account-prompt" aria-labelledby="account-backup-local-title" data-auto-backup-local>
          <header className="account-panel-head">
            <span className="account-panel-icon" aria-hidden="true"><HardDrive size={16} /></span>
            <div>
              <h2 id="account-backup-local-title">Local-only — automatic backup is off</h2>
              <p className="account-note">{backupCopy.detail}</p>
            </div>
          </header>
          <div className="account-actions">
            <button
              type="button"
              className="btn btn-primary"
              disabled={busyAction !== null || syncing}
              onClick={() => { void cloud.setAutoBackup('enabled'); }}
            >
              <Upload size={13} aria-hidden="true" />
              {busyAction === 'upload' || syncing ? 'Uploading…' : `Turn on automatic backup (${pluralize(builds.length, 'build')})`}
            </button>
            <span className="account-hint">Uploads every local build, then new edits back up after 5 minutes without edits.</span>
          </div>
        </section>
      ) : null}

      <MySubmissionsPanel apiBase={effectiveApiBase} />

      <div className="account-columns">
        <div className="account-col-main">
          <section className="obs-panel account-panel" aria-labelledby="account-sync-title">
            <header className="account-panel-head">
              <span className="account-panel-icon" aria-hidden="true"><Cloud size={16} /></span>
              <div>
                <h2 id="account-sync-title">Cloud build sync</h2>
                <p className="account-note">Saved builds sync across devices; conflicts never overwrite.</p>
              </div>
              <InfoTip
                label="Cloud backup timing"
                placement="left"
                content="Local saves are instant. Automatic cloud backup runs after 5 minutes without edits, or within 30 minutes while you keep editing — no action needed. Manual sync is optional for an immediate upload. Background checks for remote changes run at most every 5 minutes."
              />
              <span className={`account-status-chip is-${summary.tone}`}>{summary.label}</span>
            </header>

            <dl className="account-facts">
              <div>
                <dt>Last synced</dt>
                <dd>{syncState.lastSyncedAt ? formatDateTime(syncState.lastSyncedAt) : 'Not yet'}</dd>
              </div>
              <div>
                <dt>Automatic backup</dt>
                <dd>{backupCopy.label}</dd>
              </div>
              <div>
                <dt>Pending changes</dt>
                <dd>{pending.pendingCount}</dd>
              </div>
              <div>
                <dt>Outbox</dt>
                <dd>{outboxPending === 0 ? 'Empty' : `${outboxPending} queued`}</dd>
              </div>
              <div>
                <dt>Conflicts</dt>
                <dd>{conflicts.length}</dd>
              </div>
              <div>
                <dt>Daily credits</dt>
                <dd>
                  {daily
                    ? `${formatNumber(daily.creditsRemaining)} / ${formatNumber(daily.creditsLimit)} left`
                    : '—'}
                </dd>
              </div>
              <div>
                <dt>Account</dt>
                <dd>@{user.username}</dd>
              </div>
            </dl>

            <div className="account-actions">
              <button
                type="button"
                className="btn btn-gold"
                disabled={syncing || busyAction !== null}
                onClick={() => { void cloud.syncNow(); }}
              >
                <RefreshCw size={13} aria-hidden="true" className={syncing ? 'is-spinning' : undefined} />
                {syncing ? 'Syncing…' : 'Sync now'}
              </button>
              {autoBackup === 'enabled' ? (
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  disabled={syncing || busyAction !== null}
                  onClick={() => { void cloud.setAutoBackup('local_only'); }}
                >
                  Switch to local-only
                </button>
              ) : null}
              <span className="account-hint">
                {syncing
                  ? 'Checking your account for changes…'
                  : cloudStatus.detail}
              </span>
            </div>

            {paused || syncState.pause ? (
              <div className="account-alert is-warn" role="status" data-cloud-paused>
                <AlertTriangle size={13} aria-hidden="true" />
                <span>
                  {syncState.pause?.message ?? cloudStatus.detail}
                  {pauseNotice ? ` Resets at ${pauseNotice}.` : ''} Local builds are safe; auto-retry stops
                  until the pause clears{pauseNotice ? ' or you press Sync now' : ''}.
                </span>
              </div>
            ) : null}
            {lastError && !paused ? (
              <div className={`account-alert ${lastError.retryable ? 'is-warn' : 'is-error'}`} role="alert">
                <AlertTriangle size={13} aria-hidden="true" />
                <span>
                  {lastError.message}
                  {lastError.retryable ? ' Your builds are safe on this device; sync will retry with backoff.' : ''}
                </span>
              </div>
            ) : null}
            {cloud.saveStateWarning ? (
              <div className="account-alert is-warn" role="alert" data-cloud-save-warning>
                <AlertTriangle size={13} aria-hidden="true" />
                <span>{cloud.saveStateWarning}</span>
              </div>
            ) : null}
            {pending.guardedDeleteIds.length > 0 ? (
              <div className="account-alert is-warn" role="status" data-cloud-delete-guard>
                <AlertTriangle size={13} aria-hidden="true" />
                <span>
                  Cloud backup kept {pending.guardedDeleteIds.length} cloud build{pending.guardedDeleteIds.length === 1 ? '' : 's'} because this device&apos;s local library is empty — nothing was deleted.
                </span>
              </div>
            ) : null}
            <StatusNotice message={cloud.actionNotice} />
            <GeneralError message={cloud.actionError} />
            {cloud.lastUploadResult && (cloud.lastUploadResult.uploaded.length > 0 || cloud.lastUploadResult.skipped.length > 0) ? (
              <UploadResultList uploaded={cloud.lastUploadResult.uploaded} skipped={cloud.lastUploadResult.skipped} />
            ) : null}
          </section>

          {conflicts.length > 0 ? (
            <section className="obs-panel account-panel account-conflicts-panel" aria-labelledby="account-conflicts-title">
              <header className="account-panel-head">
                <span className="account-panel-icon is-danger" aria-hidden="true"><AlertTriangle size={16} /></span>
                <div>
                  <h2 id="account-conflicts-title">Sync conflicts ({conflicts.length})</h2>
                  <p className="account-note">
                    Changed on this device and in your account. Sync won’t overwrite either side until you choose.
                  </p>
                </div>
              </header>
              <div className="account-conflict-list">
                {conflicts.map((conflict: CloudConflict) => (
                  <ConflictCard
                    key={conflict.id}
                    conflict={conflict}
                    localBuild={builds.find((b) => b.id === conflict.id) ?? null}
                    busy={busyAction === 'conflict'}
                    onResolve={(id, resolution: ConflictResolution) => { void cloud.resolveConflict(id, resolution); }}
                  />
                ))}
              </div>
            </section>
          ) : null}

          <CloudVersionsPanel />

          <CloudTrashPanel />

          <section className="obs-panel account-panel" aria-labelledby="account-local-title">
            <header className="account-panel-head">
              <span className="account-panel-icon" aria-hidden="true"><HardDrive size={16} /></span>
              <div>
                <h2 id="account-local-title">On this device only</h2>
                <p className="account-note">
                  {autoBackup === 'local_only'
                    ? 'Automatic backup is off; every build stays in this browser.'
                    : 'Local builds not in your cloud library (too large, invalid, local-only or failed).'}
                </p>
              </div>
            </header>
            {autoBackup === 'local_only' ? (
              <>
                <p className="account-empty">
                  {pluralize(builds.length, 'local build')} kept on this device. Turn on automatic backup to upload them.
                </p>
                <div className="account-actions">
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    disabled={busyAction !== null || syncing}
                    onClick={() => { void cloud.setAutoBackup('enabled'); }}
                  >
                    <Upload size={13} aria-hidden="true" /> {busyAction === 'upload' || syncing ? 'Uploading…' : 'Turn on automatic backup'}
                  </button>
                </div>
              </>
            ) : localOnly.length === 0 ? (
              <p className="account-empty">All device builds are in your cloud library.</p>
            ) : (
              <>
                <UploadCandidateList candidates={localOnly} />
                <div className="account-actions">
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={busyAction === 'upload' || syncing}
                    onClick={() => { void cloud.uploadLocal(localOnly.map((c) => c.id)); }}
                  >
                    <Upload size={13} aria-hidden="true" /> {busyAction === 'upload' ? 'Uploading…' : 'Upload all local builds'}
                  </button>
                  <span className="account-hint">
                    Local-only builds remain in this browser until uploaded here; oversized or over-quota builds are skipped and reported.
                  </span>
                </div>
              </>
            )}
          </section>
        </div>

        <div className="account-col-side">
          <section className="obs-panel account-panel" aria-labelledby="account-usage-title" data-account-usage>
            <header className="account-panel-head">
              <span className="account-panel-icon" aria-hidden="true"><Cloud size={16} /></span>
              <div>
                <h2 id="account-usage-title">Usage &amp; limits</h2>
                <p className="account-note">Free-tier cloud backup is limited and never unlimited.</p>
              </div>
              <InfoTip
                label="Cloud usage limits"
                placement="left"
                content={`Free tier: ${formatNumber(usageLimits.maxActiveBuilds)} active builds, ${formatByteSize(usageLimits.maxActiveBytes)} active storage, ${formatByteSize(usageLimits.maxBuildBytes)} per build, ${formatByteSize(usageLimits.maxTotalBytes)} total per account (${formatByteSize(usageLimits.maxHistoryBytes)} version history, ${formatByteSize(usageLimits.maxTrashBytes)} trash kept ${usageLimits.trashRetentionDays} days), last ${usageLimits.maxVersionsPerBuild} versions per build, ${formatNumber(usageLimits.dailyWriteCredits)} write credits/day and ${formatNumber(usageLimits.dailySyncCalls)} sync calls/day (UTC reset).`}
              />
            </header>
            {meError ? (
              <div className="account-alert is-error" role="alert">
                <AlertTriangle size={13} aria-hidden="true" /> <span>{meError}</span>
              </div>
            ) : null}
            {usage ? (
              <UsageBars
                usage={usage}
                limits={usageLimits}
                global={global}
                daily={daily}
                usageUpdatedAt={syncState.usageUpdatedAt}
              />
            ) : (
              <p className="account-note">{meLoading ? 'Loading usage…' : 'Usage is not loaded yet.'}</p>
            )}
            <div className="account-actions">
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => { void cloud.refreshUsage().then((ok) => { if (!ok) void refreshMe(); }); }}
                disabled={meLoading}
              >
                <RefreshCw size={13} aria-hidden="true" /> {meLoading ? 'Refreshing…' : 'Refresh usage'}
              </button>
              {syncState.usageUpdatedAt ? (
                <span className="account-hint">Updated {formatDateTime(syncState.usageUpdatedAt)}</span>
              ) : null}
            </div>
          </section>

          <section className="obs-panel account-panel" aria-labelledby="account-security-title">
            <header className="account-panel-head">
              <span className="account-panel-icon" aria-hidden="true"><Lock size={16} /></span>
              <div>
                <h2 id="account-security-title">Password &amp; session</h2>
                <p className="account-note">Changing your password signs out other devices.</p>
              </div>
            </header>
            <Accordion
              title="Change password"
              icon={<KeyRound size={14} aria-hidden="true" />}
              id="account-change-password"
              className="account-accordion"
            >
              <ChangePasswordForm apiBase={effectiveApiBase} />
            </Accordion>
            <div className="account-actions account-logout-row">
              <button type="button" className="btn btn-sm" onClick={() => { void doLogout(); }} disabled={loggingOut}>
                <LogOut size={13} aria-hidden="true" /> {loggingOut ? 'Signing out…' : 'Log out'}
              </button>
              <span className="account-hint">Signing out stops sync; local builds remain.</span>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

function UsageBars({
  usage, limits, global, daily, usageUpdatedAt,
}: {
  usage: AccountUsage;
  limits: AccountLimits;
  global: BackupGlobalStatus | null;
  daily: BackupDailyStatus | null;
  usageUpdatedAt: string | null;
}) {
  const rows = buildCloudUsageRows(usage, limits);
  return (
    <div className="account-usage">
      {global?.paused ? (
        <div className="account-alert is-warn" role="status">
          <AlertTriangle size={13} aria-hidden="true" />
          <span>
            Cloud backup is temporarily paused{global.reason ? ` (${global.reason})` : ''}
            {formatResetsAt(global.resetsAt) ? ` — resets at ${formatResetsAt(global.resetsAt)}` : ''}. Local saving keeps working.
          </span>
        </div>
      ) : null}
      {rows.map((row) => (
        <div key={row.id} className="account-usage-row" data-usage-row={row.id}>
          <div className="account-usage-head">
            <span className="account-usage-label">{row.label}</span>
            <span className="account-usage-value">{row.valueLabel}</span>
          </div>
          <div
            className={`account-bar${row.percent >= 90 ? ' is-high' : row.percent >= 75 ? ' is-warn' : ''}`}
            role="progressbar"
            aria-label={`${row.label} used`}
            aria-valuemin={0}
            aria-valuemax={row.limit}
            aria-valuenow={row.used}
          >
            <span style={{ width: `${row.percent}%` }} />
          </div>
        </div>
      ))}
      <dl className="account-usage-facts">
        <div><dt>Per-build cap</dt><dd>{formatByteSize(limits.maxBuildBytes)}</dd></div>
        <div><dt>Last versions</dt><dd>{limits.maxVersionsPerBuild} / build</dd></div>
        <div><dt>Trash retention</dt><dd>{limits.trashRetentionDays} days</dd></div>
        <div>
          <dt>Daily credits</dt>
          <dd>
            {daily
              ? `${formatNumber(daily.creditsRemaining)} / ${formatNumber(daily.creditsLimit)} left`
              : `${formatNumber(limits.dailyWriteCredits)} / day`}
          </dd>
        </div>
        <div>
          <dt>Daily sync calls</dt>
          <dd>
            {daily
              ? `${formatNumber(daily.syncCallsRemaining)} / ${formatNumber(daily.syncCallsLimit)} left`
              : `${formatNumber(limits.dailySyncCalls)} / day`}
          </dd>
        </div>
        <div>
          <dt>Resets</dt>
          <dd>{daily ? (formatResetsAt(daily.resetsAt) || '00:00 UTC') : '00:00 UTC'}</dd>
        </div>
        <div><dt>Tombstones</dt><dd>{formatNumber(usage.tombstonedCount)}</dd></div>
        <div><dt>Total rows</dt><dd>{formatNumber(usage.rows || usage.totalBuilds)}</dd></div>
      </dl>
      {usageUpdatedAt ? <p className="account-hint">Usage snapshot from {formatDateTime(usageUpdatedAt)}.</p> : null}
    </div>
  );
}

function ChangePasswordForm({ apiBase }: { apiBase: string }) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const aliveRef = useRef(true);
  useEffect(() => () => { aliveRef.current = false; }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const next: Record<string, string> = {};
    if (!currentPassword) next.currentPassword = 'Enter your current password.';
    const newError = validatePassword(newPassword, 'New password');
    if (newError) next.newPassword = newError;
    if (!next.newPassword && newPassword && currentPassword && newPassword === currentPassword) {
      next.newPassword = 'New password must be different from the current password.';
    }
    if (!next.newPassword && newPassword !== confirmPassword) next.confirmPassword = 'Passwords do not match.';
    setErrors(next);
    setGeneral(null);
    setNotice(null);
    if (Object.keys(next).length > 0) return;
    setBusy(true);
    const res = await changePassword({ currentPassword, newPassword }, { apiBaseUrl: apiBase || undefined });
    if (!aliveRef.current) return;
    setBusy(false);
    if (!res.ok) {
      const fields: Record<string, string> = {};
      if (res.fieldErrors) {
        if (res.fieldErrors.currentPassword) fields.currentPassword = res.fieldErrors.currentPassword;
        if (res.fieldErrors.newPassword) fields.newPassword = res.fieldErrors.newPassword;
      }
      setErrors(fields);
      setGeneral(describeAccountError(res, 'password'));
      return;
    }
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setErrors({});
    const other = res.data.revokedOtherSessions;
    setNotice(other > 0
      ? `Password changed; ${pluralize(other, 'other session')} signed out.`
      : 'Password changed.');
  };

  return (
    <form className="account-form account-password-form" onSubmit={(e) => { void submit(e); }} noValidate>
      <div className="account-field">
        <label className="account-label" htmlFor="account-password-current">Current password</label>
        <input
          id="account-password-current"
          className="input account-input"
          type="password"
          value={currentPassword}
          autoComplete="current-password"
          aria-invalid={errors.currentPassword ? true : undefined}
          aria-describedby={errors.currentPassword ? 'account-password-current-error' : undefined}
          onChange={(e) => setCurrentPassword(e.target.value)}
        />
        <FieldError id="account-password-current-error" message={errors.currentPassword} />
      </div>
      <div className="account-field">
        <label className="account-label" htmlFor="account-password-new">New password</label>
        <input
          id="account-password-new"
          className="input account-input"
          type="password"
          value={newPassword}
          autoComplete="new-password"
          placeholder="8–128 characters"
          aria-invalid={errors.newPassword ? true : undefined}
          aria-describedby={errors.newPassword ? 'account-password-new-error' : undefined}
          onChange={(e) => setNewPassword(e.target.value)}
        />
        <FieldError id="account-password-new-error" message={errors.newPassword} />
      </div>
      <div className="account-field">
        <label className="account-label" htmlFor="account-password-confirm">Confirm new password</label>
        <input
          id="account-password-confirm"
          className="input account-input"
          type="password"
          value={confirmPassword}
          autoComplete="new-password"
          aria-invalid={errors.confirmPassword ? true : undefined}
          aria-describedby={errors.confirmPassword ? 'account-password-confirm-error' : undefined}
          onChange={(e) => setConfirmPassword(e.target.value)}
        />
        <FieldError id="account-password-confirm-error" message={errors.confirmPassword} />
      </div>
      <GeneralError message={general} />
      <StatusNotice message={notice} />
      <div className="account-form-actions">
        <button type="submit" className="btn btn-sm btn-primary" disabled={busy}>
          <KeyRound size={13} aria-hidden="true" /> {busy ? 'Changing…' : 'Change password'}
        </button>
      </div>
    </form>
  );
}

export default AccountPage;
