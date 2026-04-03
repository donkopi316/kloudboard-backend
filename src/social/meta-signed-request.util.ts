import * as crypto from 'crypto';

export type MetaSignedRequestPayload = {
  user_id?: string;
  algorithm?: string;
  issued_at?: number;
  [key: string]: unknown;
};

/**
 * Parse and verify Facebook/Meta signed_request (POST body field).
 * @see https://developers.facebook.com/docs/facebook-login/security#signed-request
 */
export function parseSignedRequest(
  signedRequest: string | undefined,
  appSecret: string,
): MetaSignedRequestPayload | null {
  if (!signedRequest || typeof signedRequest !== 'string' || !appSecret) {
    return null;
  }
  const parts = signedRequest.split('.');
  if (parts.length !== 2) {
    return null;
  }
  const [encodedSig, payload] = parts;
  if (!encodedSig || !payload) {
    return null;
  }

  const expectedSig = crypto.createHmac('sha256', appSecret).update(payload).digest();

  let sig: Buffer;
  try {
    sig = Buffer.from(
      encodedSig.replace(/-/g, '+').replace(/_/g, '/'),
      'base64',
    );
  } catch {
    return null;
  }

  if (sig.length !== expectedSig.length || !crypto.timingSafeEqual(sig, expectedSig)) {
    return null;
  }

  let data: MetaSignedRequestPayload;
  try {
    const decoded = Buffer.from(
      payload.replace(/-/g, '+').replace(/_/g, '/'),
      'base64',
    ).toString('utf8');
    data = JSON.parse(decoded) as MetaSignedRequestPayload;
  } catch {
    return null;
  }

  if (data.algorithm && String(data.algorithm).toUpperCase() !== 'HMAC-SHA256') {
    return null;
  }

  return data;
}

/** Stateless token for Meta data-deletion status URL (HMAC over JSON payload). */
export function createDataDeletionConfirmationCode(
  facebookUserId: string,
  secret: string,
): string {
  const payload = JSON.stringify({ u: facebookUserId, ts: Date.now() });
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  return `${Buffer.from(payload, 'utf8').toString('base64url')}.${sig}`;
}

export function verifyDataDeletionConfirmationCode(
  code: string,
  secret: string,
): { facebookUserId: string } | null {
  if (!code || !secret) return null;
  const idx = code.indexOf('.');
  if (idx <= 0) return null;
  const encoded = code.slice(0, idx);
  const sig = code.slice(idx + 1);
  let payload: string;
  try {
    payload = Buffer.from(encoded, 'base64url').toString('utf8');
  } catch {
    return null;
  }
  const expectedSig = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  if (sig.length !== expectedSig.length) return null;
  let a: Buffer;
  let b: Buffer;
  try {
    a = Buffer.from(sig, 'hex');
    b = Buffer.from(expectedSig, 'hex');
  } catch {
    return null;
  }
  if (a.length !== b.length) return null;
  if (!crypto.timingSafeEqual(a, b)) return null;
  try {
    const { u } = JSON.parse(payload) as { u?: string };
    if (!u || typeof u !== 'string') return null;
    return { facebookUserId: u };
  } catch {
    return null;
  }
}
