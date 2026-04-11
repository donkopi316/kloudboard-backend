import { fetchSocialOutbound } from './social-outbound-fetch';

export const FACEBOOK_GRAPH_URL = 'https://graph.facebook.com/v17.0';

/** User-facing copy aligned with social-callback IG OAuth redirects. */
export const IG_GRAPH_MSG = {
  facebookAccounts:
    'We could not load your Facebook Pages. Confirm you granted access to the Pages you manage during login, and that this Facebook account owns or administers a Page.',
  noProfessionalInstagram:
    'No Instagram professional account is linked to a Facebook Page. In Instagram, switch this profile to Business or Creator, link it to a Facebook Page you manage, then try again.',
  instagramProfile:
    'We could not load your Instagram profile from Meta. Try again shortly. If it continues, confirm your Instagram is Business or Creator and linked to your Facebook Page.',
} as const;

export function parseFacebookGraphUserMessage(errBody: string): string | undefined {
  try {
    const j = JSON.parse(errBody) as {
      error?: { message?: string; error_user_msg?: string };
    };
    const m = j?.error?.error_user_msg || j?.error?.message;
    if (m && typeof m === 'string' && m.trim()) return m.trim();
  } catch {
    return undefined;
  }
  return undefined;
}

export type InstagramGraphResolved = {
  metaFacebookUserId?: string;
  /** Page token (preferred for IG Graph calls); falls back to user token. */
  pageAccessToken: string;
  instagramBusinessId: string;
  igProfile: {
    username?: string;
    name?: string;
    profile_picture_url?: string;
  };
};

export type InstagramGraphResolveErrorCode =
  | 'facebook_accounts_error'
  | 'no_instagram_business_account'
  | 'instagram_api_error';

export type InstagramGraphResolveResult =
  | { ok: true; data: InstagramGraphResolved }
  | { ok: false; code: InstagramGraphResolveErrorCode; message: string };

/**
 * Given a Facebook **user** access token (from OAuth or Nango), resolve the first Page-linked
 * Instagram Business account and profile fields for Graph API use.
 */
export async function resolveInstagramGraphFromUserAccessToken(
  userAccessToken: string,
): Promise<InstagramGraphResolveResult> {
  let metaFacebookUserId: string | undefined;
  try {
    const meUrl = `${FACEBOOK_GRAPH_URL}/me?fields=id&access_token=${encodeURIComponent(userAccessToken)}`;
    const meRes = await fetchSocialOutbound(meUrl);
    if (meRes.ok) {
      const meJson = (await meRes.json()) as { id?: string };
      if (meJson.id) metaFacebookUserId = String(meJson.id);
    } else {
      const errBody = await meRes.text().catch(() => '');
      console.warn('[InstagramGraph] /me id error:', meRes.status, errBody);
    }
  } catch (e: unknown) {
    console.warn('[InstagramGraph] /me id fetch failed:', e instanceof Error ? e.message : String(e));
  }

  const accountsUrl = `${FACEBOOK_GRAPH_URL}/me/accounts?fields=name,instagram_business_account,access_token&access_token=${encodeURIComponent(
    userAccessToken,
  )}`;

  const accountsRes = await fetchSocialOutbound(accountsUrl);
  if (!accountsRes.ok) {
    const errBody = await accountsRes.text().catch(() => '');
    console.warn('[InstagramGraph] /me/accounts error:', accountsRes.status, errBody);
    const metaMsg = parseFacebookGraphUserMessage(errBody);
    return {
      ok: false,
      code: 'facebook_accounts_error',
      message: metaMsg ? `${IG_GRAPH_MSG.facebookAccounts} Meta says: ${metaMsg}` : IG_GRAPH_MSG.facebookAccounts,
    };
  }

  const accountsJson = (await accountsRes.json()) as {
    data?: Array<{
      id?: string;
      name?: string;
      access_token?: string;
      instagram_business_account?: { id?: string };
    }>;
  };
  const pages = accountsJson.data || [];
  const pageWithInstagram = pages.find((page) => page.instagram_business_account?.id);
  if (!pageWithInstagram) {
    console.warn('[InstagramGraph] No Instagram business account on any Facebook Page');
    return {
      ok: false,
      code: 'no_instagram_business_account',
      message: IG_GRAPH_MSG.noProfessionalInstagram,
    };
  }

  const pageAccessToken = pageWithInstagram.access_token || userAccessToken;
  const instagramBusinessId = pageWithInstagram.instagram_business_account!.id!;

  const igFields = ['id', 'username', 'name', 'profile_picture_url'].join(',');
  const igUrl = `${FACEBOOK_GRAPH_URL}/${instagramBusinessId}?fields=${encodeURIComponent(
    igFields,
  )}&access_token=${encodeURIComponent(pageAccessToken)}`;

  const igRes = await fetchSocialOutbound(igUrl);
  if (!igRes.ok) {
    const errBody = await igRes.text().catch(() => '');
    console.warn('[InstagramGraph] IG account fetch error:', igRes.status, errBody);
    const metaMsg = parseFacebookGraphUserMessage(errBody);
    return {
      ok: false,
      code: 'instagram_api_error',
      message: metaMsg
        ? `${IG_GRAPH_MSG.instagramProfile} Meta says: ${metaMsg}`
        : IG_GRAPH_MSG.instagramProfile,
    };
  }

  const igJson = (await igRes.json()) as {
    id?: string;
    username?: string;
    name?: string;
    profile_picture_url?: string;
  };

  return {
    ok: true,
    data: {
      metaFacebookUserId,
      pageAccessToken,
      instagramBusinessId,
      igProfile: {
        username: igJson.username,
        name: igJson.name,
        profile_picture_url: igJson.profile_picture_url,
      },
    },
  };
}
