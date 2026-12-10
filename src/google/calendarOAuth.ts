const GOOGLE_IDENTITY_SCRIPT_URL = 'https://accounts.google.com/gsi/client';
const CALENDAR_EVENTS_READONLY_SCOPE =
  'https://www.googleapis.com/auth/calendar.events.readonly';

interface GoogleTokenResponse {
  access_token?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
  error_description?: string;
}

interface GoogleOAuthError {
  type: string;
  message?: string;
}

interface GoogleTokenClient {
  requestAccessToken(options?: { prompt?: string }): void;
}

interface GoogleIdentityServices {
  accounts: {
    oauth2: {
      initTokenClient(config: {
        client_id: string;
        scope: string;
        callback: (response: GoogleTokenResponse) => void;
        error_callback?: (error: GoogleOAuthError) => void;
      }): GoogleTokenClient;
    };
  };
}

declare global {
  interface Window {
    google?: GoogleIdentityServices;
  }
}

let scriptLoadPromise: Promise<void> | null = null;

/**
 * Loads Google Identity Services once for the current browser session.
 */
export function loadGoogleIdentityServices(): Promise<void> {
  if (window.google?.accounts?.oauth2) {
    return Promise.resolve();
  }

  if (scriptLoadPromise) {
    return scriptLoadPromise;
  }

  scriptLoadPromise = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = GOOGLE_IDENTITY_SCRIPT_URL;
    script.async = true;
    script.defer = true;

    script.onload = () => {
      if (window.google?.accounts?.oauth2) {
        resolve();
        return;
      }

      scriptLoadPromise = null;
      reject(new Error('Google authorization library loaded without the OAuth API.'));
    };

    script.onerror = () => {
      scriptLoadPromise = null;
      reject(new Error('Unable to load Google authorization. Check your network connection.'));
    };

    document.head.appendChild(script);
  });

  return scriptLoadPromise;
}

/**
 * Starts Google's user-consent flow and returns a short-lived read-only access token.
 * Call this directly from a user interaction, such as an Import button click.
 */
export function requestGoogleCalendarAccessToken(): Promise<string> {
  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined;

  if (!clientId) {
    return Promise.reject(
      new Error('VITE_GOOGLE_CLIENT_ID is missing. Add your Google OAuth web client ID to .env.local.')
    );
  }

  const oauth2 = window.google?.accounts?.oauth2;

  if (!oauth2) {
    return Promise.reject(
      new Error('Google authorization is not ready yet. Close this window and try again.')
    );
  }

  return new Promise<string>((resolve, reject) => {
    const tokenClient = oauth2.initTokenClient({
      client_id: clientId,
      scope: CALENDAR_EVENTS_READONLY_SCOPE,
      callback: (response) => {
        if (response.error) {
          reject(new Error(response.error_description || response.error));
          return;
        }

        if (!response.access_token) {
          reject(new Error('Google did not return an access token.'));
          return;
        }

        resolve(response.access_token);
      },
      error_callback: (error) => {
        reject(
          new Error(error.message || `Google authorization failed: ${error.type}`)
        );
      },
    });

    tokenClient.requestAccessToken();
  });
}
