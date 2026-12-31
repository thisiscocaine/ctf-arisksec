# CTF-arisksec v2 API overview

Production API base: `https://api.sagarpanthi.com.np`  
GraphQL: `POST /graphql`  
Health: `GET /up`

## Session endpoints

- `POST /auth/session` — exchange Cognito access/ID tokens for an opaque server-side session; requires the exact configured frontend Origin.
- `GET /auth/session` — restore current session and return a CSRF token.
- `POST /auth/password-recovery` — request a Cognito recovery code through Rails; replies do not disclose account existence.
- `PUT /auth/password-recovery` — confirm the recovery code, resolve the immutable Cognito subject, attempt Cognito global sign-out, and revoke local sessions.
- `DELETE /auth/session` — advance the Cognito `auth_time` cutoff, revoke every Rails session for the user, and clear the current HttpOnly cookie; requires Origin and CSRF token.

The session cookie is `__Host-ctfarisksec`, Secure, HttpOnly, SameSite=Strict, Path=/ and host-only. Do not expose it to JavaScript.

## WebAuthn endpoints

- `POST /auth/passkeys/registration/options`
- `POST /auth/passkeys/registration/verify`
- `POST /auth/passkeys/authentication/options`
- `POST /auth/passkeys/authentication/verify`
- `DELETE /auth/passkeys/:credential_id`

Registration/removal require an authenticated API session, exact Origin and CSRF token. Authentication verifies a committed single-use short-lived WebAuthn challenge, credential signature, matching discoverable `userHandle`, RP/origin and required user verification; counter writes are serialized under the credential lock. Registration and authentication challenges are consumed before credential parsing/verification, so failed attempts must request a fresh challenge.

## GraphQL

The `/graphql` route requires an active API session, exact frontend Origin and CSRF token, and applies depth/complexity bounds. Core operations include:

Queries: `dashboard`, `me`, `events`, `challenges(eventSlug)`, `leaderboard`, `hallOfFame`, `myCertificates`, `myPasskeys`, `myTeam`, plus admin-only `organizerEvents` and `challengeCatalogue`.

Mutations: `registerForEvent`, `submitFlag`, `createTeam`, `joinTeam`, and admin-only `createEvent`, `createChallenge`, `setChallengeFlag`, `attachChallenge`, `setEventStatus`.

Public credentials: `GET /credentials/:uuid`, `GET /issuer.json`, `GET /badges/:slug.json`.

Never return plaintext challenge flags. Organizer writes store keyed HMAC digests. Solve uniqueness is enforced by MySQL unique indexes.
