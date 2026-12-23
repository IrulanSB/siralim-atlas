import { useEffect, useRef, useState } from 'react';

const TURNSTILE_SCRIPT_ID = 'cf-turnstile-script';
const TURNSTILE_SCRIPT_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

interface TurnstileApi {
  render: (container: HTMLElement, options: Record<string, unknown>) => string;
  remove?: (widgetId?: string) => void;
  reset?: (widgetId?: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

export interface TurnstileBoxProps {
  /** Public Turnstile site key from api-config.json or /health; absent = no widget. */
  siteKey?: string | null;
  /** Called with the verification token, or null when expired/failed. */
  onToken: (token: string | null) => void;
  /** Increment to force a fresh widget/token (tokens are single-use). */
  resetKey?: number;
  /** Widget theme; defaults to dark to match the Industrial palette. */
  theme?: 'dark' | 'light' | 'auto';
  className?: string;
}

/**
 * Optional Cloudflare Turnstile widget. When no site key is configured (or the script
 * cannot load) it renders nothing and callers submit without a token; the backend decides
 * whether a token is required and returns a retryable error if so.
 */
export function TurnstileBox({ siteKey, onToken, resetKey = 0, theme = 'dark', className = '' }: TurnstileBoxProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const widgetIdRef = useRef<string | null>(null);
  const tokenRef = useRef(onToken);
  const [failed, setFailed] = useState(false);
  tokenRef.current = onToken;

  useEffect(() => {
    const key = (siteKey ?? '').trim();
    if (!key || typeof document === 'undefined') {
      tokenRef.current(null);
      return;
    }
    let cancelled = false;
    let pollTimer: number | null = null;

    const cleanupWidget = () => {
      if (widgetIdRef.current && window.turnstile?.remove) {
        try { window.turnstile.remove(widgetIdRef.current); } catch { /* ignore */ }
      }
      widgetIdRef.current = null;
    };

    const mount = () => {
      if (cancelled || !window.turnstile || !hostRef.current) return;
      setFailed(false);
      cleanupWidget();
      try {
        hostRef.current.innerHTML = '';
        widgetIdRef.current = window.turnstile.render(hostRef.current, {
          sitekey: key,
          theme,
          callback: (token: string) => {
            if (!cancelled && typeof token === 'string') tokenRef.current(token);
          },
          'expired-callback': () => { if (!cancelled) tokenRef.current(null); },
          'timeout-callback': () => { if (!cancelled) tokenRef.current(null); },
          'error-callback': () => {
            if (cancelled) return;
            setFailed(true);
            tokenRef.current(null);
          },
        });
      } catch {
        setFailed(true);
        tokenRef.current(null);
      }
    };

    tokenRef.current(null);
    if (window.turnstile) {
      mount();
    } else {
      let script = document.getElementById(TURNSTILE_SCRIPT_ID) as HTMLScriptElement | null;
      if (!script) {
        script = document.createElement('script');
        script.id = TURNSTILE_SCRIPT_ID;
        script.src = TURNSTILE_SCRIPT_SRC;
        script.async = true;
        script.defer = true;
        document.head.appendChild(script);
      }
      const onLoad = () => { if (!cancelled) mount(); };
      script.addEventListener('load', onLoad);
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
          setFailed(true);
          tokenRef.current(null);
        }
      }, 160);
      return () => {
        cancelled = true;
        if (pollTimer != null) window.clearInterval(pollTimer);
        script?.removeEventListener('load', onLoad);
        cleanupWidget();
      };
    }
    return () => {
      cancelled = true;
      cleanupWidget();
    };
  }, [siteKey, resetKey, theme]);

  if (!(siteKey ?? '').trim()) return null;
  return (
    <div className={`turnstile-box${className ? ` ${className}` : ''}`}>
      <div ref={hostRef} className="turnstile-widget" />
      {failed && (
        <span className="turnstile-fallback" role="status">
          Verification widget unavailable. You can still try submitting — the server may ask to retry.
        </span>
      )}
    </div>
  );
}
