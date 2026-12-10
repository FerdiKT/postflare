# Account security

Security hardening of 10 Dec 2026 (studioflare report rp_uUM2zP2OubQl6DFn). Code: `worker/lib/mfa.ts`,
`worker/lib/audit.ts`, `worker/routes/workspaces.ts` (`/me/*`), `worker/routes/auth.ts`; tests
`test/workers/mfa.test.ts`.

## Password and email changes

- Only from a **web session** (cookie). An API key (`pf_…`, CLI, MCP) or an iOS device token gets
  `403 {code: "session_required"}`. A leaked API key can no longer take over the account.
- Both need the **current password**: `POST /api/me/password {current, next}`, `PATCH /api/me {email, currentPassword}`
  (`400 code password_required / wrong_password`). Name changes need neither.
- Wrong current passwords are throttled per user: 5 in 15 minutes, then `429` (`settings` key `pw_fail:<userId>`).
- A password change signs out every session and iOS device of the user; the browser that made it gets a fresh session.
  API keys keep working (revoke them in Profile → API keys).
- Sign-in was already throttled (5 failures per IP or /64, 10 per email in 15 minutes, Turnstile after 3).

## Two-step verification (TOTP)

Ported from Studioflare (commit 3a88b6a, docs/mfa.md), per user instead of one CEO.

- **Off by default.** Each user turns it on in Profile → Two-step verification: scan the QR code
  (`otpauth://`, RFC 6238: SHA-1, 6 digits, 30 s, ±1 step), confirm with a code, save the 10 recovery codes.
- When on:
  - `POST /api/auth/login`, `POST /api/auth/device` (iOS app) and `POST /api/auth/magic-link/verify` need `otp`
    (a 6-digit code or a recovery code). Without it: `401 {code: "mfa_required", mfaRequired: true}`; the sign-in
    form then shows the code field. A sign-in link is not used up until the code is right.
  - Turning it on signs out the user's other sessions and iOS devices.
  - **Not affected:** API keys, MCP connections, scheduled posts, connected social accounts, signing in on the web
    with an already signed-in iPhone (docs/app-login-spec.md), pairing codes created from a web session.
- Routes (web session only): `GET /api/me/mfa`, `POST /api/me/mfa/setup` (`{otp}` when replacing an active factor:
  "New phone", the old one keeps working until the new one is confirmed), `POST /api/me/mfa/enable {code}`,
  `POST /api/me/mfa/disable {otp}`, `POST /api/me/mfa/recovery {otp}`.
- The secret is encrypted with `encryptJson` (AES-GCM under `SECRET_KEY`). A TOTP code is accepted once
  (`user_mfa.last_step`). Recovery codes are stored as sha256 and are single use. Wrong codes: 10 per user in
  15 minutes, then `429`.
- Lost phone and recovery codes: an instance admin turns it off in Admin → Users (shield icon,
  `DELETE /api/users/:id/mfa`); the user is signed out everywhere and signs in with the password. Break-glass for the
  only admin: `npx wrangler d1 execute <db> --remote --command "DELETE FROM user_mfa WHERE user_id = '<id>'"`.

## Audit log

Table `audit_log` (180 days, pruned by the daily cron). Events: `login.success`, `login.fail`, `login.mfa_fail`,
`password.change`, `password.fail`, `email.change`, `mfa.setup|enable|replace|disable|recovery|recovery_used|fail`,
`apikey.create|delete`, with IP, user agent and actor (`session`, `device`, `api_key:<id>`, `anonymous`).

- `GET /api/me/security-log` (web session or device): the user's own events, shown in Profile → Security activity.
- `GET /api/admin/audit-log?userId=&before=&limit=` (instance admins).

## HSTS

`Strict-Transport-Security: max-age=31536000; includeSubDomains` on every Worker response off localhost
(`worker/lib/headers.ts`) and on static assets (`public/_headers`).
