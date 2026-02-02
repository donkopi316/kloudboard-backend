# Fixing Google OAuth "Error 400: redirect_uri_mismatch"

## Why this error occurs

Google only allows redirects to URIs you have explicitly allowed. When your app starts "Connect Google Calendar" or "Sign in with Google", it sends a **redirect_uri** to Google. If that exact string is **not** listed in your OAuth 2.0 client’s **Authorized redirect URIs**, Google shows:

- *"You can’t sign in because this app sent an invalid request"*
- **Error 400: redirect_uri_mismatch**

So the fix is always: **add the exact redirect URI your app uses to Google Cloud Console.**

---

## Fix (do this once)

The app uses your **backend** URL for the redirect (not the frontend). So there is one fixed URI to add.

1. **Redirect URI the app sends**
   - If you set `GOOGLE_REDIRECT_URI` in the backend env, that value is used.
   - Otherwise: `{BACKEND_URL}/api/social/google/callback`  
     (e.g. `http://localhost:5000/api/social/google/callback` when the backend runs on port 5000).

2. **Add it in Google Cloud Console**
   - Open [Google Cloud Console](https://console.cloud.google.com/) → **APIs & Services** → **Credentials**.
   - Open your **OAuth 2.0 Client ID** (Web application).
   - Under **Authorized redirect URIs**, click **ADD URI** and add **exactly**:
     - **Local:** `http://localhost:5000/api/social/google/callback`
     - **Production:** `https://your-backend-domain.com/api/social/google/callback` (your real backend URL, no trailing slash).
   - Save.

3. **Optional: set it explicitly**
   In the backend `.env`:
   ```env
   GOOGLE_REDIRECT_URI=http://localhost:5000/api/social/google/callback
   ```
   Use the same value in Google Console.

4. **Backend env for Connect Google Calendar**

   For the "Connect Now" flow to complete (exchanging the code for tokens and saving the refresh token), the backend needs:
   - `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` (from the same OAuth 2.0 Client in Google Console).
   - A `users` table in Supabase with a `google_refresh_token` column (and optionally `updated_at`).

After adding the redirect URI and saving in Google Console, try "Connect Now" again.
