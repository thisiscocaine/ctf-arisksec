# Authentication, recovery, and passkey security flows

## Cognito sign-in and Rails provisioning

1. The browser signs in with Cognito using SRP. Cognito prompts for TOTP when MFA is enabled for the user; this user pool is configured for optional, not universally required, MFA.
2. The browser sends the Cognito access token and ID token to `POST /auth/session` over the configured exact frontend origin.
3. Rails verifies RS256 signatures against the Cognito JWKS, issuer, expiration, token use, app client ID, verified email, subject, `origin_jti`, `auth_time`, and matching group claims.
4. `CognitoUserProvisioner` performs a transactionally serialized upsert by Cognito `sub`. Privilege comes only from the verified access-token `platform-admins` group. An authentication session whose `auth_time` predates `cognito_tokens_valid_after` is rejected, including refreshed tokens from an authentication session that predates the password reset or global sign-out cutoff.
5. Rails issues a random opaque `__Host-` HttpOnly, Secure, SameSite=Strict session cookie. The raw cookie is never stored; only its SHA-256 digest is stored. Mutations require exact Origin and a session-bound CSRF token. Logout advances the user's `auth_time` cutoff and revokes all Rails sessions for that immutable Cognito subject, because offline JWT signature checks do not consult Cognito's revocation state. The browser treats logout as successful only after the Rails endpoint confirms the revocation transaction and clears the HttpOnly cookie.

## Password recovery

1. The browser sends email to `POST /auth/password-recovery`; Rails enforces exact Origin, IP throttling and hashed-email throttling.
2. Rails calls Cognito `ForgotPassword`. The response is deliberately generic so account existence is not disclosed.
3. The user submits email, Cognito code, and new password to `PUT /auth/password-recovery` over TLS.
4. Before changing the password, Rails resolves the supplied email alias with `AdminGetUser` and obtains the immutable Cognito `sub`. Lookup and invalid-code failures return the same public error, so this does not reveal account existence. A lookup outage occurs before the password is changed.
5. Rails calls Cognito `ConfirmForgotPassword`. After Cognito accepts the code, Rails first advances the local `cognito_tokens_valid_after` cutoff and revokes every Rails session for that `sub` in one DB transaction. Only then does it attempt Cognito global sign-out; that upstream revocation is best-effort because Rails already rejects previously issued tokens locally.
6. The Cognito password policy remains authoritative; the frontend never receives Cognito service credentials.

The API task role receives only `cognito-idp:AdminGetUser` and `cognito-idp:AdminUserGlobalSignOut`, scoped to the project's user pool. The Rails runtime database identity is DML-only; the separate one-shot bootstrap/migration container uses a database-scoped `ctf_migrator` principal for schema changes. `ForgotPassword` and `ConfirmForgotPassword` are Cognito public user-pool operations.

## Passkey lifecycle

- Registration options are issued only to an authenticated, CSRF-protected session.
- Registration and authentication challenges are random, single-use, and expire after three minutes. They are committed as consumed before credential verification, including failed attempts, so one challenge cannot be retried as a verification oracle.
- Credential rows are locked during signature/user-verification checks and counter updates; concurrent assertions cannot verify against a stale authenticator counter.
- Authentication is discoverable and does not disclose an account lookup/allow-list. The returned WebAuthn `userHandle` is mandatory and constant-time compared with the owner’s stored `webauthn_user_handle`; credential ID alone cannot select an account.
- Credential sign counters never decrease. A nonzero counter rollback is rejected by the WebAuthn library; the DB update is serialized under the credential row lock.
- User-verification is requested and enforced server-side.

## Google Tag Manager

The two requested GTM containers (`GTM-NFGJ9G48` and `GTM-MDVCNT8W`) share exactly one `window.dataLayer`. The data layer's default consent is denied before any container script is downloaded. Both containers are downloaded only after the visitor accepts optional analytics on the public/authentication shell; GTM is not loaded on authenticated dashboard pages; standalone public About, Security and Privacy pages use the same consent key and a consent-gated loader. On later rejection, consent is updated to denied. Configure each GTM container so every analytics/advertising tag has the appropriate consent requirements, and do not use Custom HTML tags to bypass consent. Avoid configuring duplicate GA4 page-view tags in both containers.

