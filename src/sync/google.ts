import { GOOGLE_CLIENT_ID, GOOGLE_DRIVE_SCOPE } from '../config';

/** Google sign-in in the browser (Google Identity Services): gives a token that lasts about an hour. */

interface TokenResponse {
  access_token?: string;
  expires_in?: number | string;
  scope?: string;
  error?: string;
  error_description?: string;
}
interface TokenClient {
  requestAccessToken(o?: { prompt?: string }): void;
}
interface GoogleOAuth {
  initTokenClient(o: {
    client_id: string;
    scope: string;
    callback: (r: TokenResponse) => void;
    error_callback?: (e: { type?: string; message?: string }) => void;
  }): TokenClient;
  revoke(token: string, done?: () => void): void;
}

const oauth = () => (window as unknown as { google?: { accounts?: { oauth2?: GoogleOAuth } } }).google?.accounts?.oauth2;
const TOKEN_KEY = 'pianist.sync.token';

let loading: Promise<GoogleOAuth> | null = null;

/** Loads Google's script (only once syncing is wanted). */
export function loadGoogle(): Promise<GoogleOAuth> {
  loading ??= new Promise<GoogleOAuth>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => {
      const o = oauth();
      if (o) resolve(o);
      else reject(new Error('Google sign-in didn’t load.'));
    };
    s.onerror = () => {
      s.remove();
      reject(new Error('Google sign-in could not be loaded. Check your internet connection or ad blocker.'));
    };
    document.head.append(s);
  }).catch((err) => {
    loading = null;
    throw err;
  });
  return loading;
}

/** The current token, if it is still good (kept for this tab only). */
export function currentToken(): string | null {
  try {
    const t = JSON.parse(sessionStorage.getItem(TOKEN_KEY) ?? 'null') as { token: string; until: number } | null;
    return t && t.until > Date.now() + 60_000 ? t.token : null;
  } catch {
    return null;
  }
}

export function forgetToken(): void {
  sessionStorage.removeItem(TOKEN_KEY);
}

/** Opens Google's window; call it from a click. After the first time it usually closes by itself. */
export async function signIn(): Promise<string> {
  const google = await loadGoogle();
  return new Promise((resolve, reject) => {
    const client = google.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: GOOGLE_DRIVE_SCOPE,
      callback: (r) => {
        if (r.error || !r.access_token) {
          reject(new Error(r.error === 'access_denied' ? 'Google sign-in was refused. The account must be on the app’s list of test users.' : `Google sign-in failed: ${r.error_description ?? r.error ?? 'no answer'}.`));
          return;
        }
        if (!(r.scope ?? '').split(' ').includes(GOOGLE_DRIVE_SCOPE)) {
          reject(new Error('Pianist needs the Drive permission to sync. Connect again and tick its box.'));
          return;
        }
        sessionStorage.setItem(TOKEN_KEY, JSON.stringify({ token: r.access_token, until: Date.now() + Number(r.expires_in ?? 3600) * 1000 }));
        resolve(r.access_token);
      },
      error_callback: (e) =>
        reject(
          new Error(
            e.type === 'popup_closed'
              ? 'The Google window was closed before signing in.'
              : e.type === 'popup_failed_to_open'
                ? 'The browser blocked the Google window. Allow pop-ups for this site and try again.'
                : `Google sign-in failed${e.message ? `: ${e.message}` : ''}.`,
          ),
        ),
    });
    client.requestAccessToken({ prompt: '' });
  });
}

export async function revoke(): Promise<void> {
  const token = currentToken();
  forgetToken();
  if (!token) return;
  const google = await loadGoogle().catch(() => null);
  await new Promise<void>((done) => (google ? google.revoke(token, done) : done()));
}
