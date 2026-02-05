# Fixing Google OAuth "Error 400: redirect_uri_mismatch"

## Why this error occurs

Google only allows redirects to URIs you have explicitly allowed. When your app starts "Connect Google Calendar" or "Sign in with Google", it sends a **redirect_uri** to Google. If that exact string is **not** listed in your OAuth 2.0 client’s **Authorized redirect URIs**, Google shows:

- *"You can’t sign in because this app sent an invalid request"*
- **Error 400: redirect_uri_mismatch**

So the fix is always: **add the exact redirect URI your app uses to Google Cloud Console.**

---

## A. "Sign in with Google" on the login page (Supabase Auth)

If the error happens when you click **Sign in with Google** on the app’s login page, the redirect URI is set by **Supabase**, not your app.

1. **Redirect URI Supabase sends to Google**
   - Supabase always uses: `https://<YOUR_SUPABASE_PROJECT_REF>.supabase.co/auth/v1/callback`
   - Get the project ref from your Supabase URL: `NEXT_PUBLIC_SUPABASE_URL` (e.g. `https://abcdefgh.supabase.co` → ref is `abcdefgh`).

2. **Add it in Google Cloud Console**
   - Open [Google Cloud Console](https://console.cloud.google.com/) → **APIs & Services** → **Credentials**.
   - Open the **OAuth 2.0 Client ID** that you use for Supabase (the same Client ID you configured in [Supabase Dashboard](https://supabase.com/dashboard) → **Authentication** → **Providers** → **Google**).
   - Under **Authorized redirect URIs**, click **ADD URI** and add **exactly**:
     - `https://<YOUR_SUPABASE_PROJECT_REF>.supabase.co/auth/v1/callback`
   - No trailing slash. Save.

3. **Optional: second OAuth client**
   - If you use one Google OAuth client for Supabase login and another for “Connect Google Calendar”, add the Supabase redirect URI to the client used by Supabase (see step 2), and keep the backend redirect URI on the client used by the backend (see section B).

After saving, try “Sign in with Google” again.

---

## B. "Connect Google Calendar" / "Connect YouTube" in the app (Nest backend)

**This is the flow used when you click "Connect Now" (Calendar) or "Connect" for YouTube.** The redirect URI is your **backend** URL, not Supabase. If you only added the Supabase callback (section A), add the backend callback(s) below as well (same OAuth client if you use one client for both).

The backend uses its own URL for the redirect. Add that URI in the **same or different** OAuth 2.0 client (see note in A.3).

1. **Redirect URI the backend sends**
   - If you set `GOOGLE_REDIRECT_URI` in the backend env, that **single** value is used for both Google Calendar and YouTube (backend distinguishes by `state`).
   - Otherwise the backend uses:
     - **Google Calendar:** `{BACKEND_URL}/api/social/google/callback`
     - **YouTube:** `{BACKEND_URL}/api/social/youtube/callback`  
     (e.g. `http://localhost:5000/api/social/youtube/callback` when the backend runs on port 5000).

2. **Add them in Google Cloud Console**
   - Open [Google Cloud Console](https://console.cloud.google.com/) → **APIs & Services** → **Credentials**.
   - Open your **OAuth 2.0 Client ID** (Web application).
   - Under **Authorized redirect URIs**, click **ADD URI** and add **exactly** (no trailing slash):
     - **Local:**  
       - `http://localhost:5000/api/social/google/callback`  
       - `http://localhost:5000/api/social/youtube/callback`
     - **Production:**  
       - `https://your-backend-domain.com/api/social/google/callback`  
       - `https://your-backend-domain.com/api/social/youtube/callback`
   - If you set `GOOGLE_REDIRECT_URI` to one shared URL, you only need that one URI in the list.
   - Save.

3. **Optional: set it explicitly**
   In the backend `.env` (use one URI for both; backend uses `state` to know Calendar vs YouTube):
   ```env
   GOOGLE_REDIRECT_URI=http://localhost:5000/api/social/youtube/callback
   ```
   Then add that **exact** URI in Google Console. Use the same value for both flows.

4. **Backend env for Connect Google Calendar**

   For the "Connect Now" flow to complete (exchanging the code for tokens and saving the refresh token), the backend needs:
   - `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` (from the same OAuth 2.0 Client in Google Console).
   - A `users` table in Supabase with a `google_refresh_token` column (and optionally `updated_at`).

After adding the redirect URI and saving in Google Console, try "Connect Now" again.
