# CTF-arisksec Global Arena v2.1 — Security-First Training Upgrade

**Organization:** CTF-arisksec  
**Frontend:** `https://www.sagarpanthi.com.np`
**Release candidate:** `v2.1-security-first`  
**Backend API:** `https://api.sagarpanthi.com.np`  
**AWS Region:** `us-west-2` (Oregon)

A full-stack CTF platform release candidate built around a clean, dark graphite **neumorphic** React interface with light-green accents. The competitor-facing UI has no decorative terminal/CLI hero or terminal-style dashboard.

## Technology stack

- **Frontend:** React 19, TypeScript, JavaScript, CSS, Vite, AWS Amplify Hosting.
- **Identity:** Amazon Cognito, verified email sign-up, SRP password login, password recovery and TOTP assurance for administrator access (ordinary competitor TOTP remains opt-in).
- **Passkeys:** WebAuthn/FIDO2 through the Rails API, using discoverable resident credentials, exact origin/RP binding, authenticator user verification, one-time challenges and sign-counter checks.
- **Backend API:** Ruby 3.4.13 + Rails 8.0.5.2 with GraphQL plus REST endpoints for authentication sessions, passkeys and public credentials.
- **Database:** Amazon RDS MySQL 8.4.13 for fresh environments, in private isolated subnets. Existing MySQL 8.0 data needs a separately tested migration.
- **Infrastructure:** AWS CDK 2.279.0, ECS Fargate, Application Load Balancer, AWS WAF managed common/known-bad/SQLi/IP-reputation rules, Secrets Manager, S3 and CloudWatch.
- **Research languages/labs:** JavaScript/TypeScript, Ruby, GraphQL, SQL/MySQL and WebAssembly. A new Training Center provides guided practical tracks, evidence tasks, knowledge checks and a device-local research workpad. The client-side WASM lab remains educational only; it is not a hostile-code VM.

## Included features

- Modern responsive dark-neumorphic UI with light green accent, accessible focus states and reduced-motion support.
- Email registration and verification, password sign-in, password recovery and password update.
- Authenticator app (TOTP) enrollment and verification; password-based admin sessions require password + TOTP assurance, while verified passkeys provide the separately defined WebAuthn assurance path. Ordinary competitor TOTP enrollment is optional.
- Passkey registration and discoverable, email-independent WebAuthn sign-in with an exact origin allow-list, patched WebAuthn dependency, and server-enforced user verification.
- API-only opaque server sessions using `__Host-` Secure, HttpOnly, SameSite=Strict cookies.
- CTF events, challenge arena, server-side HMAC flag verification, rate-limited submissions and unique solve constraints.
- Individual global ranking, Hall of Fame, event completion certificate and public credential verification.
- Team creation and six-person invitation/join flow. Team aggregate scoring and team tournament brackets are not complete; current rankings are individual.
- Organizer Studio for event creation, challenge creation, flag configuration and event lifecycle. Admin access comes from the Cognito `platform-admins` group.
- Twelve synthetic PQC, GraphQL, WASM, cloud and forensics research challenges. The event stays draft until an administrator configures flags and opens it.
- WebAssembly browser lab with module-size limit, no host imports, an explicit 16 MiB linear-memory ceiling, bounded tables and a short Worker timeout. It is not suitable for hostile binaries or malware.

## Architecture

`Amplify React frontend → ALB HTTPS → ECS Fargate Rails GraphQL API → private RDS MySQL`.

Cognito handles email/password identity, verified-email recovery and optional TOTP. Rails implements WebAuthn passkeys separately. A private encrypted/versioned S3 bucket is provisioned as reserved storage; application-level S3 artifact access is not implemented in this release. Secrets are held in Secrets Manager. A short-lived, non-essential ECS bootstrap container provisions a schema-scoped MySQL app user over verified TLS and exits; ECS starts Rails only when bootstrap succeeds. The master secret is mapped only to the bootstrap container, never to Rails. The task role has no Secrets Manager/S3 IAM grants. WAF and CloudWatch cover edge protection and monitoring.

## Credentials and Credly

When the Rails API verifies all required challenge solves for an eligible event, it issues one completion credential with a public verification record and HMAC integrity proof. The website exposes the verification record and Open Badges-style JSON assertion.

**Automatic Credly issuance is not enabled.** CTF-arisksec must first have a verified Credly issuer organization, published badge template, organization ID and approved write authorization/API contract. The current Credly adapter deliberately fails closed; it does not call an undocumented endpoint. Do not present a locally issued credential as a Credly badge. See [Credly issuer FAQ](https://info.credly.com/credly-frequently-asked-question) and [Credly issued badges documentation](https://www.credly.com/docs/issued_badges).

## Local development

### Frontend

```bash
cd web
cp .env.example .env.local
npm install
npm run dev
```

`VITE_COGNITO_USER_POOL_ID` and `VITE_COGNITO_CLIENT_ID` are public IDs required for the frontend identity SDK; they are not AWS credentials. Never place API secrets, AWS keys or signing keys in a Vite variable.

### Rails API

Use Ruby 3.4.13, Bundler 2.5+, MySQL 8.4 and OpenSSL. The Docker image and CI are pinned to Ruby 3.4.13:

```bash
cd api
bundle install
cp .env.example .env
bin/rails db:create db:migrate db:seed
bin/rails server -p 3000
```

For local development use `FRONTEND_ORIGIN=http://localhost:5173`, `API_PUBLIC_BASE=http://localhost:3000` and `WEBAUTHN_RP_ID=localhost`. Generate unique local secrets; never reuse production values.

## Deploy to AWS Amplify

Follow [docs/DEPLOYMENT-AWS-V2.md](docs/DEPLOYMENT-AWS-V2.md). The React frontend builds from `web/` and Amplify publishes `web/dist`. The backend is deployed separately through `infra-v2/` to ECS Fargate/RDS behind an HTTPS ALB. `api.sagarpanthi.com.np` is a DNS CNAME to the ALB output; it is not an Amplify branch subdomain.

This archive does not deploy into your AWS account automatically. You must review CDK changes, provide the ACM certificate ARN and Amplify build-time Cognito IDs, configure DNS, and run staging validation.

## Training Center

The signed-in **Training center** section adds six learning paths: Web Application Security, API & GraphQL Security, Cloud & IAM Security, Reverse Engineering & WASM, Digital Forensics, and AI Application Security. Every lesson includes a scenario, an explicit hands-on task, evidence to record, a hint and a knowledge check. The workpad and completion state are saved only in the current browser profile; they are not uploaded and do not award competition points or certificates.

This release does not provision a Kali/Linux terminal or execute arbitrary native binaries. A production remote-lab control plane is intentionally not included until its disposable microVM isolation and network controls can be separately validated. See `docs/REMOTE-LAB-SECURE-ARCHITECTURE.md`.

## Migration and risk notes

- This is a new v2 identity pool and MySQL schema. Existing v1.2.2 users, solves, teams and certificates are not migrated automatically. Keep old AWS resources and backups until a separate migration is designed and validated.
- Team create/join works, but team aggregate scoring/rankings are not finished.
- The browser WASM runner is educational only. Adversarial native/pwn/malware/network challenge execution requires a separately designed disposable microVM runner with hard OS resource and network controls.
- Google Analytics 4 is optional and loads only after explicit consent; leave `VITE_GOOGLE_ANALYTICS_ID` blank until the operator has a real GA4 ID and has completed privacy review. Authenticated application views are not sent as Analytics pageviews.
- TOTP is opt-in for ordinary competitors. The server refuses administrator role assurance without password + TOTP; organizers should also register a phishing-resistant passkey and retain a tested recovery path.
- Credly auto-issue integration needs a verified issuer contract and approved API access.
- Fresh infrastructure targets MySQL 8.4.13. Existing MySQL 8.0 resources are not upgraded automatically; use a snapshot and rehearsed parallel migration.
- No software can guarantee zero vulnerabilities. This release is a staging candidate, not production-certified.

## Validation status

All Ruby files pass `ruby -c`; JavaScript syntax and targeted WebAssembly policy tests pass; TypeScript files are syntax-parsed; and source/security assertions pass. Full dependency installs timed out, so full TypeScript type-check, Rails bundle/runtime tests, CDK synthesis, Docker image build, browser end-to-end tests, load tests and live AWS deployment could not be performed in this build environment. `web/package-lock.json`, `infra-v2/package-lock.json` and `api/Gemfile.lock` must be generated in a network-enabled controlled build and committed before production deployment. Do not interpret syntax validation as a successful production build.

See [Security Review](docs/SECURITY-REVIEW-AWS-V2.md) and [Release Checklist](docs/RELEASE-CHECKLIST-V2.md).


## Security retest and release gate

The latest security patch uses a persistent Cognito-subject revocation ledger to serialize login/session creation against logout and password recovery. Rails rechecks Cognito account status and current admin group membership server-side; admin password sessions require password + TOTP assurance, and WebAuthn passkey sessions require server-side user verification. Passkey add/remove operations require recent reauthentication. Password recovery revokes all Rails sessions and removes passkeys before Cognito global sign-out. AWS ALB/task egress is allow-listed to the database and required private AWS service endpoints; unnecessary application S3 egress is disabled.

These changes are not a guarantee of perfect security. Do not deploy publicly until dependency lockfiles, full builds, CDK synthesis, Docker builds, database migration checks, Cognito end-to-end tests, concurrency tests and an independent penetration test pass in an isolated staging AWS account. See `docs/SECURITY-REVIEW-AWS-V2.md` and `docs/DEPLOYMENT-AWS-V2.md`.

### Privilege-promotion session invalidation

When a Cognito user is promoted from competitor to `platform-admins`, the application now revokes every existing Rails session before the newly authenticated level-4 session is issued. The same rule applies when a qualifying passkey is used after promotion. This prevents a competitor session that was created earlier with level-3 passkey assurance from inheriting administrator permissions just because the shared Rails user record changes role. Admin-group removal continues to demote the record and revoke existing sessions.

The one-shot ECS database bootstrap obtains a MySQL advisory lock before changing database principals and holds it through `db:prepare`/seed. This serializes bootstrap and migration across ECS replicas during scaling and rolling deployments. Only the bootstrap container receives the RDS master secret; it removes that variable before starting the Rails migration child process.


### v2.1 security-first upgrade notes

The application and infrastructure manifests now use exact direct dependency versions. The unused `@aws-amplify/ui-react` package was removed from the frontend bundle. CI performs `npm audit --audit-level=high`, uses the pinned Node/Ruby runtimes and runs the source-security contract suite. Dependabot is configured for the frontend, infrastructure, Bundler and GitHub Actions. These checks do not replace committed lockfiles or a full dependency/container scan.

The Rails runtime is pinned to the Rails 8.0 security patch line and Ruby 3.4.13. AWS WAF adds managed SQL injection and Amazon IP reputation rule groups. Fresh databases use RDS MySQL 8.4.13; do not apply this major-version change directly to an existing MySQL 8.0 database without a separately rehearsed migration.
