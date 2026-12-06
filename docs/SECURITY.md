# Security and privacy model

## Accounts and sessions

- Passwords are hashed with PBKDF2-SHA-256, a random 16-byte salt and 100,000 iterations (the
  Cloudflare Workers ceiling). Verification compares in constant time.
- Session tokens are random 32-byte values. D1 stores only their SHA-256 hash.
- The session cookie is `HttpOnly`, `SameSite=Lax`, `Path=/`, and `Secure` on HTTPS. Sessions expire
  after 30 days.
- Registration, login, messages and voice are throttled by a single conditional D1 increment, so
  concurrent isolates cannot pass the same check together. Messages allow 60/minute and voice
  uploads 10/minute per user.
- State-changing requests with an `Origin` header must match the request origin. A browser-attested
  cross-site `Sec-Fetch-Site` is rejected even when `Origin` is absent. Requests with neither header
  remain protected by the `SameSite=Lax` session cookie; non-browser clients cannot rely on that
  exemption to bypass authorization.
- Responses carry a Content-Security-Policy and HSTS on HTTPS. The CSP is delivered by the Worker but
  has not yet been audited in a browser console.

There is **no email verification and no password-reset email**. The invitation link is the only way
into a home; account recovery is an operator task.

## The two-person boundary

- `home_members.user_id` is unique: one account, one home.
- The `home_members_max_two` D1 trigger aborts a third insert, including concurrent requests.
- Accepting an invitation validates the hash, expiry, used flag and seat count in one batch. A trigger
  rejection becomes `409 home_full`; a used or expired link returns `410`.
- Invitation tokens are hashed at rest, shown once, and unusable after acceptance.

Every read and write resolves the caller's home from the session and scopes SQL by `home_id`. No API
accepts a client-supplied home id. A non-member receives `403 no_home` rather than an empty list, so
the existence of another home is not leaked.

## Privacy controls

`shareMood`, `shareActivity` and `shareVirtualRoom` are applied server-side when building the partner
view. When a setting is off, private mood/activity is omitted from payloads and broadcasts, and the
partner sees a neutral location instead of the room. Activities carry a server-computed expiry;
an expired activity is omitted from views, so “Studying — 30 minutes” cannot remain true for a day.

The settings screen explains that BAYN never reads message contents, never tracks real location, and
never listens without an explicit record gesture. Voice capture starts only on a tap, is
foreground-only, and stops the microphone on discard or send.

## Uploads and transport

- JSON and voice bodies are read as streams with an enforced byte ceiling; Content-Length is only
  an early hint. A request that exceeds the cap is cancelled while reading, not after buffering.
- Voice uploads are limited by content type, byte size, duration and total per-home storage. The
  quota is reserved atomically before the body is consumed, reconciled to actual bytes and released
  on failure, so two concurrent uploads cannot both spend the last free byte.
- The audio route requires a session and verifies membership before streaming, sends
  `Cache-Control: private, no-store`, and parses normal, open-ended and suffix ranges. Malformed or
  unsatisfiable ranges return `416` with `Content-Range: bytes */size`.
- Range requests are authenticated too; R2 object keys are not exposed as public URLs.
- Sites terminates TLS. The Worker sets `Secure` cookies based on the request protocol and uses the
  canonical `APP_ORIGIN` for invitation and ticket origins.
- No third-party analytics, crash reporting or font CDN is used at runtime; fonts are bundled.

## Realtime authorization

Tickets are issued only after session and membership checks. The client cannot request a different
room, another user id, or publish capability. The server derives the room from the D1 membership and
publishes only committed events. A non-member ticket request returns `403`.

## What is not provided

- **End-to-end encryption.** The operator of the Worker/D1/R2 account can read stored messages and
  voice objects. This is a private app for two trusted people, not a threat model against the host.
- **Content moderation or reporting.** There is no public surface and no stranger discovery.
- **Email delivery.** Invitation links must be sent by the two people themselves.
- **Row-level security in D1.** D1 has no RLS. Authorization lives in the Worker router and is backed
  by database constraints and the membership trigger. `docs/postgres-rls.sql` is not active runtime.

## Deletion and retention

Account deletion verifies the password, reassigns `homes.created_by` to the surviving member when one
remains, removes invitations that reference the account, and unlinks its R2 objects after the D1
transaction. A home with no members is deleted with its media. Maintenance removes expired sessions,
events older than 90 days, stale invitations, orphan member rows, expired activities and unreferenced
objects older than 24 hours. Voice bytes are accounted in `voice_usage` and returned when a recording
or account is deleted.

## Handling a suspected leaked link

Revoke the unused invitation from the UI, or rotate the home by removing the member. If a session
token is suspected compromised, delete its `sessions` row; that device is signed out on the next
request. Never put Cloudflare API tokens, account keys or secrets in the repository.
