# Instagram / Meta deauthorize and data deletion

Endpoints (no auth; Meta calls these server-to-server):

| Method | Path | Purpose |
|--------|------|---------|
| POST | `/auth/instagram/deauthorize` | User removed the app; body `application/x-www-form-urlencoded` with `signed_request`. |
| POST | `/auth/instagram/delete` | Data deletion request; same `signed_request`; responds with JSON `url` and `confirmation_code`. |
| GET | `/auth/instagram/data-deletion-status?confirmation_code=...` | Returns `{ "status": "completed" }` when the code from the delete response is valid. |

Register in the Meta app dashboard (exact production URLs):

- `https://api.kloudboard.com/auth/instagram/deauthorize`
- `https://api.kloudboard.com/auth/instagram/delete`

Environment: `INSTAGRAM_CLIENT_SECRET` must match the Meta app secret (same as Instagram OAuth token exchange).

## Matching users in the database

OAuth stores `meta_facebook_user_id` from Graph `GET /me?fields=id` on connect. Meta callbacks identify users by that Facebook app-scoped id. Rows created before this column existed stay without `meta_facebook_user_id` until the user reconnects Instagram.

## Manual test (signed_request)

`signed_request` is `base64url(signature).base64url(payload)` where payload is JSON (includes `user_id`, `algorithm: "HMAC-SHA256"`), and signature is HMAC-SHA256 of the **raw payload segment** using the app secret, then base64url-encoded.

Example Node script (replace `APP_SECRET` and `USER_ID`):

```javascript
const crypto = require('crypto');
const secret = process.env.INSTAGRAM_CLIENT_SECRET;
const USER_ID = '1234567890'; // Facebook app-scoped user id to test
const payload = Buffer.from(
  JSON.stringify({ algorithm: 'HMAC-SHA256', user_id: USER_ID, issued_at: Date.now() / 1000 }),
  'utf8',
).toString('base64url');
const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
const signed_request = `${sig}.${payload}`;
// curl -X POST http://localhost:5000/auth/instagram/deauthorize \
//   -H "Content-Type: application/x-www-form-urlencoded" \
//   --data-urlencode "signed_request=${signed_request}"
```

Use a real Facebook user id that exists in `social_connections.meta_facebook_user_id` to verify deletion, or any id to verify 200/400 behavior.
