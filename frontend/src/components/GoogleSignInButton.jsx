import { useEffect, useRef, useState } from 'react';

const GOOGLE_SCRIPT_ID = 'syncdoc-google-identity';
let scriptPromise;

const loadGoogleIdentity = () => {
  if (window.google?.accounts?.id) return Promise.resolve();
  if (!scriptPromise) {
    scriptPromise = new Promise((resolve, reject) => {
      let script = document.getElementById(GOOGLE_SCRIPT_ID);
      if (!script) {
        script = document.createElement('script');
        script.id = GOOGLE_SCRIPT_ID;
        script.src = 'https://accounts.google.com/gsi/client';
        script.async = true;
        script.defer = true;
        document.head.appendChild(script);
      }
      script.addEventListener('load', resolve, { once: true });
      script.addEventListener(
        'error',
        () => reject(new Error('Không tải được dịch vụ đăng nhập Google')),
        { once: true }
      );
      if (window.google?.accounts?.id) resolve();
    }).catch((error) => {
      scriptPromise = undefined;
      throw error;
    });
  }
  return scriptPromise;
};

export default function GoogleSignInButton({ onCredential, disabled = false }) {
  const containerRef = useRef(null);
  const callbackRef = useRef(onCredential);
  const [error, setError] = useState('');
  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;

  useEffect(() => {
    callbackRef.current = onCredential;
  }, [onCredential]);

  useEffect(() => {
    let active = true;
    const container = containerRef.current;
    if (!clientId || !container) return undefined;
    loadGoogleIdentity()
      .then(() => {
        if (!active) return;
        window.google.accounts.id.initialize({
          client_id: clientId,
          callback: (response) => {
            if (!response?.credential) {
              setError('Google không trả về thông tin đăng nhập.');
              return;
            }
            setError('');
            callbackRef.current(response.credential);
          },
          auto_select: false,
        });
        window.google.accounts.id.renderButton(container, {
          type: 'standard',
          theme: 'outline',
          size: 'large',
          text: 'continue_with',
          shape: 'rectangular',
          width: Math.min(container.clientWidth || 320, 376),
          logo_alignment: 'left',
        });
      })
      .catch((cause) => {
        if (active) setError(cause.message);
      });
    return () => {
      active = false;
      container.replaceChildren();
    };
  }, [clientId]);

  if (!clientId)
    return (
      <p className="google-auth-unavailable" role="status">
        Đăng nhập Google hiện chưa được cấu hình.
      </p>
    );

  return (
    <div className="google-auth-control">
      <div
        ref={containerRef}
        className={
          disabled ? 'google-auth-button is-disabled' : 'google-auth-button'
        }
        aria-busy={disabled}
      />
      {error && (
        <p className="google-auth-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
