# Fixing Twitter/X OAuth 2.0 "Something went wrong" (400 Bad Request)

If you see **"Something went wrong"** and the browser console shows **400 (Bad Request)** from `twitter.com/i/api/2/oauth2/authorize`, the request is being rejected by X before your callback is ever hit. Common causes and fixes:

---

## 1. User authentication not set up for OAuth 2.0

In the [X Developer Portal](https://developer.x.com/):

1. Open your **Project** → your **App**.
2. Go to **Settings** (or the app’s main page) and find **User authentication settings**.
3. If it says **Set up**, click it. If it’s already set up, click **Edit**.
4. Choose **OAuth 2.0** and set:
   - **Type of App:** e.g. **Web App, Automated App or Bot** → **Web App**.
   - **Callback URI / Redirect URL:** add exactly  
     `http://127.0.0.1:5000/api/social/twitter/callback`  
     (for production, add your real callback URL too).
   - **Website URL:** set to the URL of the app that starts the login (e.g. `http://localhost:3000` or `http://127.0.0.1:3000` for local dev). Leaving this blank can cause 400.
5. Set **App permissions** to at least **Read**.
6. Save. Wait a minute for changes to apply.

---

## 2. Use the OAuth 2.0 Client ID (not only API Key)

After you set up User authentication (OAuth 2.0), the portal shows:

- **Client ID** (for OAuth 2.0)
- **Client Secret** (for OAuth 2.0)

Use that **Client ID** as `NEXT_PUBLIC_TWITTER_CLIENT_ID` and that **Client Secret** as `TWITTER_CLIENT_SECRET` in your backend. Do not use the older “Consumer Key” / “API Key” for the OAuth 2.0 authorize URL if the portal shows a separate OAuth 2.0 Client ID.

---

## 3. Request only the scope your app has

The backend defaults to the **users.read** scope only. If your app has more permissions, you can add more scopes via env:

```bash
# Optional: request users.read and tweet.read (only if your app has Read permission and these scopes)
TWITTER_SCOPES="users.read tweet.read"
```

If you get 400 with `tweet.read`, remove it and use only `users.read` until the flow works.

---

## 4. Development / test app restrictions

If the app is in **Development** (or similar) mode:

- Only you and added **test users** can complete the flow.
- Make sure the X account you use to “Connect” is allowed (e.g. add it as a test user if required).

---

## 5. Callback URI must match exactly

The **Callback URI** in the portal must match the `redirect_uri` in the request **character-for-character**:

- No trailing slash.
- Same scheme: `http` or `https`.
- Same host and port (e.g. `127.0.0.1:5000` for local).
- Path: `/api/social/twitter/callback`.

The backend uses `http://127.0.0.1:5000/api/social/twitter/callback` for local dev (or the value of `TWITTER_REDIRECT_URI` if set).

---

## Quick checklist

- [ ] User authentication set up with **OAuth 2.0** and **Web App** (or correct type).
- [ ] **Callback URI** = `http://127.0.0.1:5000/api/social/twitter/callback` (and/or your production URL).
- [ ] **Website URL** set (e.g. `http://localhost:3000` for local).
- [ ] **App permissions** at least **Read**.
- [ ] Backend uses the **OAuth 2.0 Client ID and Client Secret** from the same app.
- [ ] No extra or wrong scopes (start with default `users.read` only).

After these match, restart the backend and try “Connect” again.
