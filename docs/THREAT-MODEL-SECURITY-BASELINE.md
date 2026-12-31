# CTF-arisksec v2.1 — threat model and secure baseline

**Status:** design/source review; not a penetration-test report or production certification.

## Assets to protect

- Cognito identities, credentials, MFA factors, passkey private-key counterparts and session state.
- Participant email/handle, team membership, challenge submissions, scores and certificates.
- Challenge flags, HMAC/signing/encryption keys, invite-code pepper, database credentials and deployment credentials.
- Competition integrity, organizer actions, challenge artifacts and audit evidence.
- Availability of the API, database, edge services and any future lab fleet.

## Trust boundaries

1. **Browser → Amplify static frontend.** Browser state is attacker-controlled. `VITE_*` values are public identifiers only. UI role checks and local learning progress never grant authority.
2. **Browser → API.** The API validates exact `Origin`, CSRF token, host-only session cookie and session revocation state. Every GraphQL resolver and sensitive REST action checks authorization server-side.
3. **API → Cognito.** Access/ID token pairs are cryptographically verified and checked for issuer, client, subject, session binding and assurance. Live account/group state is rechecked before privileged access.
4. **API → database.** The API uses a schema-scoped DML account. A short-lived bootstrap/migration container alone receives the RDS master credential and creates scoped accounts. The DB is private and accepts MySQL only from the API security group.
5. **API/edge → AWS services.** ECS task egress is restricted to the database and required private AWS interface endpoints. The application task has no Secrets Manager or S3 IAM grant. ECS Exec is disabled by default.
6. **Browser WASM.** The browser worker applies module/import/memory/table/time limits, but browser execution is not a hostile-code OS boundary.
7. **Future remote labs.** They must be a separate control plane and execution boundary. No remote shell or arbitrary code executor is enabled by this release.

## Main threats and intended controls

| Threat | Baseline / verification |
|---|---|
| Credential theft, account takeover, phishing | Verified email, high password policy, short API sessions, Secure/HttpOnly/SameSite host-only cookie, WebAuthn user verification, TOTP assurance for admins, recent reauthentication for passkey changes. Test recovery and lost-factor paths. |
| CSRF, session fixation, replay | Exact Origin, session-bound CSRF, random opaque session secret stored as a digest, single-use short WebAuthn challenges, persistent revocation ledger and transactional row locks. |
| BOLA/IDOR, stale admin role, direct GraphQL mutation | Resolver/service-level authorization, live Cognito group/account checks, deny-by-default role logic and direct API negative tests. |
| GraphQL resource exhaustion | Request-body cap, query size/depth/complexity ceilings, pagination caps, shared atomic request counters, WAF rate controls. |
| Flag theft or score tampering | HMAC-only flag storage, constant-time compare, rate-limited attempts, unique solve constraint, locked event lifecycle transitions and no plaintext flag in seeds. |
| Database credential compromise | Private isolated RDS, TLS identity verification, separate DML/migrator/master principals, one-shot bootstrap, encrypted storage, deletion protection and backups. |
| Malicious request payloads | AWS WAF common, known-bad, SQLi and IP-reputation rule groups; Rails body cap and parameter filtering. Tune false positives in staging before production. |
| Supply-chain compromise | Exact direct dependency versions, CI `npm audit --audit-level=high`, Dependabot for npm/Bundler/GitHub Actions. **Lockfiles and a full transitive dependency scan remain release blockers.** |
| XSS / browser-side data leakage | CSP, `nosniff`, frame denial, restrictive Permissions Policy, no analytics until opt-in, no tokens in localStorage, static frontend with no arbitrary HTML insertion in the source reviewed. |
| Hostile lab workload escape | Not solved by browser WASM. Keep arbitrary native/network workloads disabled until a separately audited per-session microVM runner exists. |

## Secure development rules

- Never put credentials, flags, signing keys, private challenge material or API secrets in frontend variables, source control, build artifacts or logs.
- Treat all browser values, query variables, uploaded files, challenge output and retrieved content as untrusted.
- Authenticate and authorize on the server for each object and each state-changing operation. Never rely on UI visibility or a user-supplied role.
- Fail closed when Cognito, secrets, database authorization or abuse counters are unavailable.
- Keep production and staging accounts, user pools, database instances, secrets and signing keys separate.
- Make migrations additive and rehearsed; take restorable snapshots before schema or database-major changes.
- Require code review for IAM, WAF, network, secret, identity and runner changes.
- Do not merge a critical/high dependency finding without a recorded disposition and verified patch.

## Release gates that are still open

1. Generate and commit `web/package-lock.json`, `infra-v2/package-lock.json` and `api/Gemfile.lock` in a controlled network-enabled build.
2. Complete frontend and CDK full builds, Rails boot/tests, Docker build, CDK synthesis and WAF rule inspection.
3. Run a clean dependency audit, container image scan, secret scan and infrastructure policy scan.
4. Validate fresh MySQL 8.4.13 bootstrap and separately rehearse any populated MySQL 8.0 → 8.4 migration using snapshot + parallel DB + rollback.
5. Exercise Cognito login, TOTP, passkeys, password recovery, disabled-user behavior, role demotion/promotion, CSRF, CORS and concurrency in staging.
6. Test restore from backup, CloudWatch alerts, WAF false positives, rate-limit behavior and incident response contacts.
7. Complete independent penetration testing and remediation retest before public registration.

## Explicit non-goals of v2.1

- No guarantee of zero vulnerabilities.
- No production Kali/Linux shell, arbitrary binary execution, malware lab or network scanning service.
- No server-side execution of user-uploaded challenge code.
- No automatic migration of old users/solves/certificates or populated MySQL 8.0 data.
- No claim that local workpad entries are server-verified evidence or award points/certificates.
