/**
 * Shared logic for building the Twitter OAuth redirect_uri so the authorize request
 * and the token exchange always use the same value (required by X's API).
 * X requires https for production callback URLs.
 */

const TWITTER_CALLBACK_PATH = '/api/social/twitter/callback';

/** Force https for production hosts (X rejects http callback URLs for non-localhost). */
function ensureHttpsForProduction(url: string): string {
  try {
    const parsed = new URL(url.startsWith('http') ? url : `https://${url}`);
    const host = parsed.hostname?.toLowerCase() || '';
    if (host === 'localhost' || host === '127.0.0.1') return url;
    if (parsed.protocol === 'https:') return url;
    parsed.protocol = 'https:';
    return parsed.toString();
  } catch {
    return url;
  }
}

export interface TwitterRedirectUriOptions {
  backendUrl: string;
  explicitRedirect?: string;
  /** Optional base URL from client (e.g. x-callback-base header); used only when building auth URL. */
  callbackBase?: string;
}

/**
 * Returns the redirect_uri to use for Twitter OAuth (authorize URL and token exchange).
 * Use the same options in both auth and callback so token exchange matches the authorize request.
 * When state is available in the callback, prefer payload.redirectUri from state; use this
 * as fallback when state is missing (e.g. multi-instance) so env-based value is consistent.
 */
export function getTwitterRedirectUri(options: TwitterRedirectUriOptions): string {
  const { backendUrl, explicitRedirect, callbackBase } = options;
  const base = backendUrl.replace(/\/$/, '').replace(/\/api\/?$/, '');

  if (explicitRedirect?.trim()) {
    let uri = explicitRedirect.trim().replace(/\/$/, '');
    if (!uri.endsWith(TWITTER_CALLBACK_PATH)) {
      uri = `${uri.replace(/\/api\/social\/twitter\/callback\/?$/, '')}${TWITTER_CALLBACK_PATH}`;
    }
    return ensureHttpsForProduction(uri);
  }

  const baseForTwitter = normalizeTwitterCallbackBase(base, callbackBase);
  const uri = `${baseForTwitter.replace(/\/$/, '')}${TWITTER_CALLBACK_PATH}`;
  return ensureHttpsForProduction(uri);
}

/**
 * X does not allow "localhost" in callback URLs; use 127.0.0.1.
 * If client sends a callback base (e.g. x-callback-base) that matches our backend, use it.
 */
function normalizeTwitterCallbackBase(backendUrl: string, clientCallbackBase?: string): string {
  const defaultBase = backendUrl.replace(/localhost/g, '127.0.0.1');
  if (!clientCallbackBase || typeof clientCallbackBase !== 'string') {
    return defaultBase;
  }
  try {
    const base = clientCallbackBase.trim().replace(/\/$/, '').replace(/\/api\/?$/, '');
    const url = new URL(base);
    const backend = new URL(backendUrl.startsWith('http') ? backendUrl : `http://${backendUrl}`);
    if (url.hostname === '127.0.0.1' || (url.hostname === backend.hostname && url.port === backend.port)) {
      return base.replace(/localhost/g, '127.0.0.1');
    }
  } catch {
    // ignore invalid URL
  }
  return defaultBase;
}
