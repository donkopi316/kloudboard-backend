/**
 * User-facing hints when outbound calls to social APIs fail (proxy, DNS, hosts file).
 */
const PRIVATE_IP_IN_MESSAGE =
  /\b(10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})\b/;

export function formatTikTokReachabilityMessage(detail: string): string {
  const base = `Could not reach TikTok (${detail}).`;
  const parts: string[] = [base];

  if (/\bECONNREFUSED\b/i.test(detail) && PRIVATE_IP_IN_MESSAGE.test(detail)) {
    parts.push(
      'The error points at a private LAN IP — not TikTok’s public servers. Typical causes: HTTPS_PROXY/HTTP_PROXY pointing at a dead internal proxy, a VPN or “security” tool intercepting HTTPS, or an /etc/hosts line forcing open.tiktokapis.com to a wrong address.',
    );
    parts.push(
      'Fix: unset HTTP_PROXY/HTTPS_PROXY for this dev server, add NO_PROXY=open.tiktokapis.com,*.tiktokapis.com, or correct hosts/VPN so TikTok resolves to the real internet.',
    );
  } else if (/\bETIMEDOUT\b|Connect Timeout/i.test(detail)) {
    parts.push(
      'Try again on a network that allows outbound HTTPS to open.tiktokapis.com, or increase timeouts if the link is very slow.',
    );
  }

  if (process.env.HTTPS_PROXY || process.env.HTTP_PROXY || process.env.ALL_PROXY) {
    parts.push(
      'This Node process has HTTP(S)_PROXY or ALL_PROXY set — that often explains odd IPs or refusals during local dev.',
    );
  }

  return parts.join(' ').slice(0, 1800);
}

export function formatYouTubeReachabilityMessage(detail: string): string {
  const base = `Could not reach YouTube/Google APIs (${detail}).`;
  const parts: string[] = [base];

  if (/\bECONNREFUSED\b/i.test(detail) && PRIVATE_IP_IN_MESSAGE.test(detail)) {
    parts.push(
      'The error points at a private LAN IP — not Google public APIs. Typical causes: HTTPS_PROXY/HTTP_PROXY pointing at a dead internal proxy, a VPN or security tool intercepting HTTPS, or an /etc/hosts line forcing googleapis.com to a wrong address.',
    );
    parts.push(
      'Fix: unset HTTP_PROXY/HTTPS_PROXY for this dev server, add NO_PROXY=googleapis.com,*.googleapis.com, or correct hosts/VPN so Google APIs resolve to the public internet.',
    );
  } else if (/\bETIMEDOUT\b|Connect Timeout/i.test(detail)) {
    parts.push(
      'Try again on a network that allows outbound HTTPS to oauth2.googleapis.com and www.googleapis.com.',
    );
  }

  if (process.env.HTTPS_PROXY || process.env.HTTP_PROXY || process.env.ALL_PROXY) {
    parts.push(
      'This Node process has HTTP(S)_PROXY or ALL_PROXY set — that often explains odd IPs or refusals during local dev.',
    );
  }

  return parts.join(' ').slice(0, 1800);
}
