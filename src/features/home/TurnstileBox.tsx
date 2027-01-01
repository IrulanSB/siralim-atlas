import { useEffect, useRef, useState } from 'react';

const TURNSTILE_SCRIPT_ID = 'cf-turnstile-script';
const TURNSTILE_SCRIPT_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

export interface TurnstileApi {
  render: (container: HTMLElement, options: Record<string, unknown>) => string;
  remove?: (widgetId?: string) => void;
  reset?: (widgetId?: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

export type TurnstileTheme = 'dark' | 'light' | 'auto';
export type TurnstileAppearance = 'always' | 'execute' | 'interaction-only';
export type TurnstileStatus = 'idle' | 'ready' | 'expired' | 'error' | 'unavailable';

export interface TurnstileControllerCallbacks {
  onToken: (token: string) => void;
  onExpired: () => void;
  onError: () => void;
}

export interface TurnstileWidgetController {
  readonly widgetId: string | null;
  /** Explicitly renders the widget once; returns false when already mounted or rendering failed. */
  mount(api: TurnstileApi | undefined, host: HTMLElement | null, options: { siteKey: string; theme: TurnstileTheme; appearance?: TurnstileAppearance }): boolean;
  /** Resets the existing widget through the Turnstile JS API without tearing down/re-rendering it. */
  reset(api: TurnstileApi | undefined): boolean;
  /** Removes the widget (unmount or explicit site-key/theme change only). Idempotent. */
  remove(api: TurnstileApi | undefined): void;
}

/**
 * Thin wrapper around the explicit Turnstile JS API. Kept free of React/DOM globals so
 * reset-vs-remount behavior can be unit tested in Node.
 */
export function createTurnstileController(callbacks: TurnstileControllerCallbacks): TurnstileWidgetController {
  let widgetId: string | null = null;
  return {
    get widgetId() {
      return widgetId;
    },
    mount(api, host, options) {
      if (widgetId || !api || !host) return false;
      try {
        const id = api.render(host, {
          sitekey: options.siteKey,
          theme: options.theme,
          // Invisible unless Cloudflare requires visitor interaction (most visitors never see it).
          appearance: options.appearance ?? 'interaction-only',
          callback: (token: string) => {
            if (typeof token === 'string') callbacks.onToken(token);
          },
          'expired-callback': () => { callbacks.onExpired(); },
          'timeout-callback': () => { callbacks.onExpired(); },
          'error-callback': () => { callbacks.onError(); },
        });
        if (typeof id === 'string' && id) {
          widgetId = id;
          return true;
        }
      } catch {
        // Fall through to the error callback below.
      }
      callbacks.onError();
      return false;
    },
    reset(api) {
      if (!widgetId || !api?.reset) return false;
      try {
        api.reset(widgetId);
        return true;
      } catch {
        callbacks.onError();
        return false;
      }
    },
    remove(api) {
      const id = widgetId;
      if (!id) return;
      widgetId = null;
      if (api?.remove) {
        try { api.remove(id); } catch { /* ignore */ }
      }
    },
  };
}

export interface TurnstileBoxProps {
  /** Public Turnstile site key from api-config.json or /health; absent = no widget. */
  siteKey?: string | null;
  /** Called with the verification token, or null when expired/failed. */
  onToken: (token: string | null) => void;
  /** Increment to request a fresh token via turnstile.reset(widgetId); the widget is not re-rendered. */
  resetKey?: number;
  /** Optional observer for widget status changes (idle/ready/expired/error/unavailable). */
  onStatusChange?: (status: TurnstileStatus) => void;
  /** Widget theme; defaults to dark to match the Industrial palette. */
  theme?: TurnstileTheme;
  /** Visibility mode; defaults to interaction-only so most visitors never see a box. */
  appearance?: TurnstileAppearance;
  className?: string;
}

const STATUS_COPY: Record<Exclude<TurnstileStatus, 'idle' | 'ready'>, string> = {
  expired: 'Verification expired or timed out — retry for a fresh check.',
  error: 'Verification failed — retry before submitting.',
  unavailable: 'Verification unavailable — retry to request a fresh check.',
};

/**
 * Optional human-verification widget (Turnstile explicit render). Hidden unless interaction is
 * required; callers only mount it on interactive write surfaces. When no site key is configured
 * (or the script cannot load) it renders nothing and the backend decides whether a token is needed.
 */
export function TurnstileBox({
  siteKey, onToken, onStatusChange, resetKey = 0, theme = 'dark', appearance = 'interaction-only', className = '',
}: TurnstileBoxProps) {
  const key = (siteKey ?? '').trim();
  const hostRef = useRef<HTMLDivElement>(null);
  const controllerRef = useRef<TurnstileWidgetController | null>(null);
  const lastResetKeyRef = useRef(resetKey);
  const tokenRef = useRef(onToken);
  tokenRef.current = onToken;
  const statusCallbackRef = useRef(onStatusChange);
  statusCallbackRef.current = onStatusChange;
  const [status, setStatus] = useState<TurnstileStatus>('idle');
  const [retryNonce, setRetryNonce] = useState(0);

  useEffect(() => {
    statusCallbackRef.current?.(status);
  }, [status]);

  // Render once per mount/site key/theme; resetKey changes never tear the widget down.
  useEffect(() => {
    if (!key || typeof document === 'undefined') {
      tokenRef.current(null);
      setStatus('idle');
      return undefined;
    }
    let cancelled = false;
    let pollTimer: number | null = null;
    let script: HTMLScriptElement | null = null;
    let onLoad: (() => void) | null = null;
    let onScriptError: (() => void) | null = null;

    const updateStatus = (next: TurnstileStatus) => {
      if (!cancelled) setStatus(next);
    };
    const controller = createTurnstileController({
      onToken: (token) => {
        if (cancelled) return;
        setStatus('ready');
        tokenRef.current(token);
      },
      onExpired: () => {
        if (cancelled) return;
        setStatus('expired');
        tokenRef.current(null);
      },
      onError: () => {
        if (cancelled) return;
        setStatus('error');
        tokenRef.current(null);
      },
    });
    controllerRef.current = controller;

    const mount = () => {
      if (cancelled || !window.turnstile || !hostRef.current || controller.widgetId) return;
      hostRef.current.innerHTML = '';
      if (controller.mount(window.turnstile, hostRef.current, { siteKey: key, theme, appearance })) {
        updateStatus('ready');
      }
    };

    tokenRef.current(null);
    setStatus('idle');
    if (window.turnstile) {
      mount();
    } else {
      script = document.getElementById(TURNSTILE_SCRIPT_ID) as HTMLScriptElement | null;
      if (script && script.dataset.failed === '1') {
        script.remove();
        script = null;
      }
      if (!script) {
        script = document.createElement('script');
        script.id = TURNSTILE_SCRIPT_ID;
        script.src = TURNSTILE_SCRIPT_SRC;
        script.async = true;
        script.defer = true;
        document.head.appendChild(script);
      }
      onLoad = () => { if (!cancelled) mount(); };
      onScriptError = () => {
        if (cancelled) return;
        if (pollTimer != null) {
          window.clearInterval(pollTimer);
          pollTimer = null;
        }
        if (script) script.dataset.failed = '1';
        setStatus('unavailable');
        tokenRef.current(null);
      };
      script.addEventListener('load', onLoad);
      script.addEventListener('error', onScriptError);
      let tries = 0;
      pollTimer = window.setInterval(() => {
        if (cancelled) return;
        if (window.turnstile) {
          if (pollTimer != null) window.clearInterval(pollTimer);
          pollTimer = null;
          mount();
        } else if (++tries > 60) {
          if (pollTimer != null) window.clearInterval(pollTimer);
          pollTimer = null;
          if (script) script.dataset.failed = '1';
          setStatus('unavailable');
          tokenRef.current(null);
        }
      }, 160);
    }

    return () => {
      cancelled = true;
      if (pollTimer != null) window.clearInterval(pollTimer);
      if (script && onLoad) script.removeEventListener('load', onLoad);
      if (script && onScriptError) script.removeEventListener('error', onScriptError);
      controller.remove(typeof window !== 'undefined' ? window.turnstile : undefined);
      if (controllerRef.current === controller) controllerRef.current = null;
    };
  }, [key, theme, appearance, retryNonce]);

  // Fresh single-use token requests reset the mounted widget through the JS API.
  useEffect(() => {
    if (lastResetKeyRef.current === resetKey) return;
    lastResetKeyRef.current = resetKey;
    tokenRef.current(null);
    const controller = controllerRef.current;
    if (!controller?.widgetId) return;
    const api = typeof window !== 'undefined' ? window.turnstile : undefined;
    if (controller.reset(api)) setStatus('ready');
  }, [resetKey]);

  const retry = () => {
    tokenRef.current(null);
    const controller = controllerRef.current;
    if (controller?.widgetId) {
      const api = typeof window !== 'undefined' ? window.turnstile : undefined;
      if (controller.reset(api)) {
        setStatus('ready');
        return;
      }
    }
    setRetryNonce((n) => n + 1);
  };

  if (!key) return null;
  const message = status === 'idle' || status === 'ready' ? null : STATUS_COPY[status];
  return (
    <div className={`turnstile-box${className ? ` ${className}` : ''}`}>
      <div ref={hostRef} className="turnstile-widget" />
      {message && (
        <div className="turnstile-status">
          <span className="turnstile-fallback" role="status">{message}</span>
          <button type="button" className="btn btn-sm turnstile-retry" onClick={retry}>
            Retry
          </button>
        </div>
      )}
    </div>
  );
}
