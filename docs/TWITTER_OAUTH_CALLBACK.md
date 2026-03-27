# X (Twitter) OAuth "Something went wrong" / Callback URL

## Why the error appears

X (Twitter) can show **"Something went wrong"** and the API may return:

- **"Value passed for the redirect uri did not match the uri of the authorization code."**

This can mean either:

1. The **redirect_uri** in your authorize request is not in the app’s **OAuth 2.0** callback list in the [X Developer Portal](https://developer.x.com/), or  
2. The **redirect_uri** you send when **exchanging the code for tokens** is not **exactly** the same as the one used in the authorize request (X ties the code to that URI).

X also **does not allow `localhost`** in callback URLs. Use **`127.0.0.1`** for local development.

---

## What the backend sends

- **If `TWITTER_REDIRECT_URI` is set** in the backend env → that value is used.
- **Otherwise** → the backend uses `{BACKEND_URL}/api/social/twitter/callback`, and **replaces `localhost` with `127.0.0.1`** so the URL is valid for the X Developer Portal.

The backend **stores this redirect_uri in the OAuth state** and reuses the **exact same value** when exchanging the code, so the authorize and token steps always match.

For local dev with `BACKEND_URL=http://localhost:5000`, the redirect URI is:

- `http://127.0.0.1:5000/api/social/twitter/callback`

---

## What you need to do

1. **X Developer Portal – OAuth 2.0**
   - Open your app → **User authentication settings**.
   - Ensure **OAuth 2.0** is enabled (with the correct app type, e.g. Web App).
   - In the **OAuth 2.0** section, find **Callback URI / Redirect URL** (not the OAuth 1.0 callback).
   - Add the **exact** redirect URI your app uses (see above). For local dev that is:
     - `http://127.0.0.1:5000/api/social/twitter/callback`
   - For production, add your real backend callback URL (e.g. `https://api.kloudboard.com/api/social/twitter/callback`).
   - Do **not** use `http://localhost:...` — X will reject it.
   - Save. Changes can take a short time to apply.

2. **Same app and client_id**
   - The **Client ID** in your app’s authorize URL must be from the **same** app where you added the callback URIs. If you have multiple apps, add the callback to the app whose Client ID you use.

3. **User authentication settings (avoid 400 on authorize)**
   - In the app → **User authentication settings** → ensure **OAuth 2.0** is enabled and set up.
   - Set **App permissions** to at least **Read** (needed for `users.read` and `tweet.read`).
   - The backend requests **`offline.access`** so X issues a **refresh_token** (long-lived sync). Reconnect X after changing scopes.
   - If you use “Log in with X”, set **Website URL** to your app origin (e.g. `http://localhost:3000` or `http://127.0.0.1:3000` for local dev). Some 400 errors come from a missing or mismatched Website URL.
   - The backend uses **twitter.com** for the authorize URL (not x.com) to reduce 400s from X’s internal API.

4. **Optional: override redirect URI**
   - Set `TWITTER_REDIRECT_URI` in the backend env to the exact URL you added in the portal (e.g. for production or a custom port). The auth and callback controllers will use it when state does not contain a redirect URI.

After the OAuth 2.0 callback URL in the portal matches the redirect_uri your app sends (and both authorize and token exchange use the same value), "Connect" for X (Twitter) should complete without the "Something went wrong" page.

---

## Troubleshooting: "Nothing in the backend log"

If you see **no backend logs** when you click "Connect" for Twitter:

1. **The auth request may be going to a different server.** The frontend uses `NEXT_PUBLIC_BACKEND_URL` (or `BACKEND_URL`) to proxy `/api/*` to the backend. If that points to production (e.g. `https://api.kloudboard.com`), the **production** backend handles the request and your **local** backend never sees it.
2. **For local testing:** In the **frontend** `.env.local`, set:
   - `NEXT_PUBLIC_BACKEND_URL=http://127.0.0.1:5000` (or your local backend URL)
   - Restart the Next.js dev server so the rewrite uses this value.
3. **Pin the redirect URI:** In the **backend** `.env`, set:
   - `TWITTER_REDIRECT_URI=http://127.0.0.1:5000/api/social/twitter/callback` (for local; use your real backend URL in production)
   - Add that **exact** URL in the X Developer Portal (OAuth 2.0 → Callback URI).
   This way both the auth and callback use the same value regardless of headers or other env.

After this, when you click "Connect" you should see in the **local** backend log:
- `[Twitter OAuth] GET /auth requested – building auth URL`
- `[Twitter OAuth] redirect_uri sent to X (must match X Developer Portal exactly): ...`

If the error still appears on X’s page, copy that printed `redirect_uri` and ensure it appears **character-for-character** in the X Developer Portal under **OAuth 2.0** callback URIs.
