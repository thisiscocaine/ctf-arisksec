# CTF-arisksec v2.1 — security-first source review and residual risk

**Review type:** Source-level remediation pass over the supplied archive. Ruby syntax checks, source assertions and targeted WebAssembly policy tests were run. This is not an independent penetration test, a completed dependency audit, a CDK synthesis, a deployed-AWS review or a security certification.

## Previously identified findings and remediation status

| Finding | Remediation in this source revision | Verification / residual |
|---|---|---|
| Conditional unauthenticated WebAuthn CBOR/RCE risk from vulnerable dependency resolution | Pin `webauthn` to `3.5.2`; require `cbor >= 0.6.2.2` and `cose >= 1.4.0`; remove unused AWS SDK gems | Source constraint checked. No `Gemfile.lock` could be generated in this environment; production dependency resolution still needs a lockfile and CVE scan. |
| WebAuthn origin substring / overly broad origin validation risk | Exact HTTPS origin list; no wildcard or substring origin; cross-origin embeddings rejected | Browser/device passkey integration tests still required. |
| WebAuthn verification did not explicitly enforce user verification | Browser requests required UV and both server verification calls pass `user_verification: true` | Real authenticator tests needed. |
| Event status could be set during creation, bypassing readiness transition checks | Event creation always creates `draft`; status changes go through locked lifecycle transition and flag readiness validation | Source assertions pass; GraphQL integration tests still required. |
| Event challenges/flags could be mutated after publication or race an event opening | Challenge attachment restricted to active challenges in drafts; flags are locked against the same event rows used by lifecycle transitions; launch checks every attached challenge is active and has a valid HMAC | Source reviewed; concurrent transition tests still required. |
| Concurrent accepted submissions could mark the wrong latest attempt | The exact newly-created submission row is marked accepted, and unique solve constraint remains the final duplicate guard | Database concurrency/load test still required. |
| Deterministic unsalted email hash in public certificate | Public recipient is now opaque per-credential UUID; no email or email hash is published | Review existing stored credentials before migration; already-issued old certificates are not rewritten. |
| Rails task inherited broad Secrets Manager and S3 permissions and RDS master password | separate non-essential ECS bootstrap container provisions `ctf_app` with TLS certificate verification; Rails depends on bootstrap success and has no master-secret mapping; task role has no Secrets Manager/S3 grants | Docker build and a staging deploy must verify the official RDS CA bundle, per-container ECS secret mappings, container dependency semantics and schema grants. A separate `ctf_migrator` account retains schema-scoped DDL rights only inside the project database; the Rails runtime `ctf_app` account has DML-only grants. |
| WebAssembly module could request unbounded memory / late-only check | Reject imports, multiple memory/table resources, shared/memory64 memory, missing memory max, memory over 16 MiB, and tables over 4096; worker is time-bounded | Targeted Node tests pass. This is still a browser worker, not an OS-enforced hostile-code sandbox. |
| Unbounded rate-limit and expired challenge/session rows | Hourly bounded cleanup of old counters, expired WebAuthn challenges and long-expired sessions | The cleanup uses per-process Rails memory cache; database load should be observed under production traffic. |
| Ranking/Hall-of-Fame resolvers loaded all competitors and records into application memory | Aggregate ranking queries now run in SQL and are capped | Query plans and performance under realistic row counts still required. |
| Challenge flag creation accepted impossible overlength values | Create and rotate operations enforce the same 12–256 byte bounds | Source validation only. |
| Certificate issuance could fail after a solve and never retry for an already-solved user | Resubmitting a solved challenge retries completion issuance; unique certificate creation is race-safe | Database failure/concurrency integration tests still required. |
| Unbounded participant ranking queries and passkey lists | Aggregate rankings in SQL; cap public lists, certificates and passkeys | Query-plan and UI pagination tests still required. |
| Late registration remained open after event went live | Registration mutation now locks event and accepts registrations only in `registration` state | Concurrent lifecycle test required. |

## Current security controls represented in source

| Surface | Controls |
|---|---|
| Identity and sessions | Cognito email verification, SRP, 15-character password policy, verified email, opaque API session, `__Host-` Secure/HttpOnly/SameSite=Strict cookie, 15-minute admin and 2-hour competitor maximum session lifetime |
| Passkeys | Exact configured WebAuthn origin and RP ID, patched library floor, short-lived one-use challenges, user verification enforced server-side, signature/counter validation, credential payload cap |
| API | Exact Origin and CSRF checks for mutations, credentialed exact-origin CORS, 1 MiB request-body cap before parameter parsing, request/query abuse counters, GraphQL query size/depth/complexity limits, parameter filtering, security headers |
| Authorization | Cognito `platform-admins` group mirrored into the server-side user record; organizer mutations and admin queries check the server-side role |
| CTF integrity | Keyed HMAC flag digests, constant-time verification, registration/live-event gates, rate-limited attempts, unique solve constraint, draft-only challenge attachment, no flag rotation after publication |
| Database and secrets | RDS private isolated subnets, TLS identity verification, encrypted storage, deletion protection, scoped `ctf_app` DB account, RDS master secret mapped only to a one-shot ECS bootstrap container, app secrets injected by ECS execution role, MySQL general query log not exported |
| AWS edge and compute | HTTPS ALB, HTTP redirect, AWS WAF managed rules and rate rule, private ECS tasks, container non-root user, S3 block-public-access/versioning/encryption |
| WebAssembly | 1 MiB module size cap, no imports, one non-shared memory with explicit maximum no higher than 16 MiB, one bounded function table, short-lived Worker timeout |
| Privacy and SEO | No analytics tag before opt-in, explicit accept/reject/withdraw, ad data disabled, no analytics pageviews for authenticated screens, public canonical/robots/sitemap/structured data |

## Remaining material limitations

1. **No dependency lockfiles were generated.** `npm install` timed out and Bundler is unavailable in this environment. The WebAuthn exact version is pinned in `Gemfile`, but the full transitive dependency graph is not frozen. Generate and commit `Gemfile.lock`, `web/package-lock.json`, and `infra-v2/package-lock.json` in a network-enabled controlled build, then run dependency vulnerability scanning.
2. **Full builds were not run.** No Rails test suite, full TypeScript type-check, CDK synth, Docker build, browser end-to-end test or live AWS deployment completed here. The one-shot ECS database bootstrap container is source-reviewed but not Docker-built or deployed/validated.
3. `ctf_app` now has only schema-scoped DML grants. The separate one-shot bootstrap container uses `ctf_migrator` for schema DDL; verify the actual grants with `SHOW GRANTS` during staging.
4. Cognito TOTP remains optional. Require passkeys and TOTP for every organizer operationally until the product implements enforced enrollment and recovery.
5. Cognito group membership is fetched from Cognito for each GraphQL request and during session issuance/passkey authentication. A role removal is enforced at the next authorization check; Cognito does not provide a transaction shared with the application database, so changes cannot be synchronized atomically at the instant an operator changes a group. Password-reset revocation uses `auth_time` (not `iat`) so refreshed tokens from a pre-reset authentication session remain blocked even if Cognito global sign-out is unavailable. New competitor-to-admin promotion revokes every pre-existing Rails session before the new privileged session is issued.
6. Browser WebAssembly is not a hostile-code VM and has no OS process, CPU or network quota. Use a disposable microVM/isolated runner for adversarial CTF payloads.
7. Account deletion, user data export, full retention schedule, operational alert routing, SOC/SIEM, incident response and automated secret rotation remain to be implemented and verified.
8. The privacy page is an operator template. Confirm legal identity, purpose, lawful basis, retention periods, contact, and applicable consent rules before enabling a real GA4 measurement ID.
9. Existing v1/v2 database rows and already-issued public certificates are not automatically migrated or rewritten by this patch. Back up and review existing records before deployment.

## Release decision

**Staging only — not production-approved.** Run the release checklist, create lockfiles in a controlled build environment, deploy into an isolated AWS account, validate the bootstrap custom resource and all auth/event flows, test concurrency and abuse controls, run dependency and container scans, perform a restore drill, and complete an independent penetration test before opening the service publicly.


## Retest update — discoverable passkey owner binding

A retest identified that the usernameless assertion path selected a passkey by credential ID but did not explicitly compare the returned WebAuthn `userHandle` with that credential owner's stored handle. The authentication transaction now rejects missing or mismatched handles using a length check and constant-time comparison before signature verification and counter mutation. This closes an account-binding gap in the discoverable passkey flow.


## Retest update — global sign-out and offline JWT validation

A retest identified that the previous Rails logout revoked only the current web session. Since Rails verifies Cognito JWTs locally, a still-valid signed token could be submitted again to provision a fresh Rails session even after Cognito global sign-out. Logout now advances the user's `cognito_tokens_valid_after` timestamp and revokes every Rails session for the immutable Cognito subject in one database transaction. The token provisioner rejects authentication sessions whose Cognito `auth_time` is at or before that cutoff.


## Retest update — one-attempt WebAuthn challenge lifecycle

A further review found that a failed WebAuthn verification raised inside the same transaction that marked its challenge used, causing the transaction to roll back and leave the challenge reusable until expiry. Registration and authentication now consume the challenge in a committed row-locked transaction before credential verification. Failed assertions require a fresh challenge. Passkey counter checks and writes remain serialized under a credential-row lock.


## Retest update — frontend sign-out acknowledgement

The browser previously ignored the HTTP status from the Rails session deletion endpoint and proceeded as though sign-out had succeeded. It now requires a successful response before clearing the local CSRF state or showing signed-out UI, because JavaScript cannot directly clear the HttpOnly session cookie.


## Retest update — live Cognito role and atomic session revocation

A further source review identified stale administrator role and login/revocation ordering risks. Rails now reads the live Cognito account `Enabled` state, immutable `sub`, verified email and paginated current group membership using `AdminGetUser` and `AdminListGroupsForUser`. It does not authorize a privileged action solely from cached JWT group claims or the database role. Password-based admin sessions require Cognito assurance level 4 (password + TOTP); a server-verified WebAuthn passkey with user verification establishes level 3 for normal admin access. A group member who signs in at lower assurance receives a competitor-level session and can configure TOTP; actual removal from the admin group demotes the user, advances the subject cutoff and revokes all Rails sessions.

A persistent `cognito_identity_states` row keyed by Cognito `sub` is now the serialization anchor for session creation, logout and password-recovery revocation. Login session creation locks the identity-state row before the user row and checks `auth_time` against the persistent cutoff while creating the session in the same transaction. Password recovery resolves the subject before changing the password, advances the cutoff even if no Rails user row exists, revokes all sessions, deletes passkeys and user-bound WebAuthn challenges, and then attempts Cognito global sign-out.

Passkey enrollment and deletion require recent Cognito reauthentication. For any current member of the admin group, the step-up flow requires level 4 even when the Rails role is temporarily competitor-level. Passkey login, registration, deletion and recovery follow the same identity-state -> user -> session/credential lock order; registration challenges are bound to a session and a passkey-generation value.

## Retest update — explicit AWS task egress and database configuration

The ALB and Rails task security groups no longer allow all outbound traffic. ALB egress is limited to Rails TCP/3000. Rails egress is limited to the database TCP/3306 and approved private interface endpoints TCP/443. Private endpoints are created for ECR API/Docker, CloudWatch Logs, Secrets Manager, Cognito IDP and SSM Messages. S3 is reserved encrypted storage only; the application task has no S3 egress or S3 IAM access, so no S3 prefix-list input is required. Production `DB_USERNAME` and `DB_NAME` no longer fall back to defaults.

Source-level regression assertions cover these controls. Full AWS CDK synthesis, container build, Cognito integration and concurrency tests still must be run in a controlled environment before production approval. Cognito group changes cannot be made atomic with Rails DB transactions; admin membership is rechecked on each GraphQL API request, but revocation occurs at the next such authorization check.

## Final remediation update — identity promotion and bootstrap race

A further logical review found that changing a user's shared Rails `role` from competitor to admin could have upgraded an already-open competitor session whose stored WebAuthn assurance was level 3. Both Cognito password+TOTP promotion and qualifying passkey promotion now revoke all existing Rails sessions while holding the subject and user locks; only the newly authenticated session is issued after that change. Low-assurance passkeys are also barred from admin login after Cognito group promotion.

The ECS service runs a non-essential database bootstrap container for every task. A MySQL advisory lock is now acquired before user provisioning and held until `db:prepare`/seed finishes, preventing multi-replica bootstrap/migration races. Application egress no longer includes S3 because no current application code or task role uses the reserved private bucket.

The static regression validator, all Ruby syntax checks (76 files), JavaScript syntax checks, TypeScript/TSX syntax parsing (8 files), and JSON/YAML configuration parsing pass. Frontend/CDK full type checks remain blocked by absent npm dependencies (`vite/client`, `aws-cdk-lib`, Node type definitions); no Rails dependency installation, Docker build, CDK synthesis or live Cognito/AWS integration test could be completed in this environment. These results are source-level checks only, not proof of exploit resistance.


## v2.1 security-first upgrade review (2026-12-31)

### Changes represented in source

- Added the signed-in Training Center with six pathways and ten guided practical modules covering web authorization/CSRF, API/GraphQL authorization and query cost, cloud/IAM segmentation, WASM boundaries, forensics and AI tool security. The workpad/progress state remains local to the browser profile and does not grant CTF points or certificates. This is not an interactive remote shell or arbitrary-code runner.
- Pinned direct frontend and CDK package versions, removed the unused Amplify UI package, and added npm audit checks to CI and Amplify build steps. Dependabot is configured for frontend, CDK, Bundler and GitHub Actions. These are not substitutes for committed npm/Bundler lockfiles: lockfiles are still absent and must be generated/reviewed in a controlled build.
- Updated the API runtime constraint to Ruby 3.4.13 and Rails 8.0.5.2. The application now requires only the model, record and controller railties used by the API instead of `rails/all`; Rails boot, routes, middleware, migration and integration checks are still required.
- Changed the fresh-stack RDS engine target to MySQL 8.4.13. This is a new-environment baseline only. No automated MySQL 8.0-to-8.4 data migration is implemented. For any existing populated database, take and verify a snapshot, validate compatibility in a parallel target database, rehearse cutover and rollback, and retain the source database until acceptance.
- Added AWS-managed WAF SQLi and Amazon IP reputation rule groups. WAF tuning and false-positive monitoring remain staging tasks.
- Updated Amplify build runtime to Node 22.16.0 and explicitly run `npm audit --audit-level=high`.

### v2.1 verification status

Source-level and syntax checks are the only completed local validations. The environment does not have installed frontend/CDK dependencies, Bundler, or Docker, and dependency download timed out. Consequently no full frontend type-check/build, npm audit result, Ruby bundle/runtime test, CDK synth, Docker image build, browser end-to-end test, RDS migration rehearsal, live AWS deployment or independent penetration test is claimed for this upgrade.

**Release status remains staging only.** Do not deploy this patch against an existing MySQL 8.0 database as an assumed in-place upgrade. Do not enable remote native/Kali labs until a separate microVM service passes isolation, resource-limit, egress-deny, credential-separation and teardown tests.
