import { Agent, fetch as undiciFetch } from 'undici';

/**
 * Undici's default connect timeout is 10s; TikTok (and some regions / VPNs) often need more.
 * This agent is used for outbound social API calls from the backend only.
 */
const socialOutboundAgent = new Agent({
  connectTimeout: 60_000,
  headersTimeout: 90_000,
  bodyTimeout: 120_000,
});

type UndiciFetchInit = NonNullable<Parameters<typeof undiciFetch>[1]>;

export function fetchSocialOutbound(
  input: string | URL,
  init?: Omit<UndiciFetchInit, 'dispatcher'>,
): ReturnType<typeof undiciFetch> {
  return undiciFetch(input, {
    ...init,
    dispatcher: socialOutboundAgent,
  });
}
