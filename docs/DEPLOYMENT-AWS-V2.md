# CTF-arisksec v2.1 — AWS Amplify + Rails deployment

This is a **new v2 architecture**, not an in-place update of the old v1.2.2 Lambda/DynamoDB stack. It uses Amplify Hosting for the React frontend and ECS Fargate + Rails GraphQL + MySQL for the API. Do not delete the old AWS stack, user pool or DynamoDB table until you have backed up and intentionally migrated any live participants, solves and certificates.

## Production names and Region

The prior Amplify domain settings showed the apex domain redirecting to `www`, so the default production frontend origin is:

- Frontend: `https://www.sagarpanthi.com.np`
- API: `https://api.sagarpanthi.com.np`
- AWS Region: `us-west-2` (Oregon)
- WebAuthn RP ID: `sagarpanthi.com.np`

The API subdomain is **not** an Amplify branch subdomain. Do not add `api` to Amplify's branch mapping. It is a DNS CNAME to the API Application Load Balancer created by CDK.

## 0. Prerequisites and cost warning

Use a protected Git repository, AWS CLI v2, Node.js 22.16.0 (minimum 22.12 for Vite 8), npm, Docker, and a Linux/macOS shell. For local API development use Ruby 3.4.13, Bundler 2.5+, and MySQL 8.4. The Amplify build image must be Amazon Linux 2023 with Node.js 22 support.

The API stack is not a free-tier-only design: it provisions a VPC with a NAT Gateway, an internet-facing Application Load Balancer, ECS Fargate tasks, an RDS MySQL instance, AWS WAF, Secrets Manager and CloudWatch. Review current prices for `us-west-2`, set AWS Budgets and billing alerts, and understand the expected monthly cost before deploying. Start in a non-production/staging AWS account if possible.

## 1. Back up the existing v1 deployment

Before changing DNS or Amplify's main branch:

1. Make a private copy of the current Git repository.
2. Export/backup the old DynamoDB data and preserve the v1.2.2 deployment outputs.
3. Record the current Amplify build settings and domain configuration.
4. Do not delete the v1 Cognito pool or DynamoDB table. v2 creates a new Cognito pool and new MySQL database; **there is no automatic v1 user/solve migration in this package**.

## 2. Request the API TLS certificate

Open AWS Certificate Manager in `us-west-2` and request a public certificate for:

`api.sagarpanthi.com.np`

Choose DNS validation. Add the exact validation CNAME record ACM provides at the DNS provider that is authoritative for `sagarpanthi.com.np`. Wait for the certificate status to become `Issued`. Do not guess the validation record or certificate ARN.

## 3. Install and deploy the AWS CDK backend

**Database major-version warning:** the new infrastructure definition targets RDS MySQL 8.4.13. Existing MySQL 8.0 is no longer on standard support and is only covered by RDS Extended Support. Do not treat the CDK engine change as a safe in-place migration. For any populated database, take and verify a snapshot, create a parallel MySQL 8.4 environment, rehearse schema/data compatibility and cutover/rollback, and retain the original DB until acceptance. The source does not automate that data migration.

From the repository root:

```bash
cd infra-v2
npm install
npm audit --audit-level=high
```

Set the deployment environment. Replace only the certificate ARN and AWS account settings with values from your account:

```bash
export AWS_REGION=us-west-2
export CDK_DEFAULT_REGION=us-west-2
export CDK_DEFAULT_ACCOUNT="$(aws sts get-caller-identity --query Account --output text)"
export FRONTEND_ORIGIN=https://www.sagarpanthi.com.np
export API_DOMAIN=api.sagarpanthi.com.np
# Keep this RP ID stable after users enroll passkeys. For www.sagarpanthi.com.np,
# the parent-domain RP ID is sagarpanthi.com.np.
export WEBAUTHN_RP_ID=sagarpanthi.com.np
export API_CERTIFICATE_ARN=arn:aws:acm:us-west-2:YOUR_ACCOUNT_ID:certificate/YOUR_CERTIFICATE_ID
export API_TASK_COUNT=1
# Rails task egress is restricted to MySQL and listed private interface endpoints.
# No S3 prefix-list ID is required; application S3 access is not enabled in this release.
```

Bootstrap once for this AWS account and Region:

```bash
npx cdk bootstrap aws://$CDK_DEFAULT_ACCOUNT/us-west-2
```

Review the infrastructure diff first:

```bash
npx cdk diff
```

Then deploy:

```bash
npx cdk deploy
```

The stack provisions Cognito, a private RDS MySQL 8.4.13 instance for a fresh environment, encrypted private S3, Secrets Manager keys, a VPC, ECS Fargate Rails API tasks, an HTTPS ALB and WAF. AWS WAF applies managed common, known-bad-input, SQLi and Amazon IP-reputation rule groups plus a per-IP rate rule. ALB and Rails task security groups use explicit egress allow-lists: ALB to Rails TCP/3000; Rails to MySQL TCP/3306 and approved private AWS interface endpoints TCP/443. The S3 bucket is reserved only; no application task has S3 egress or S3 IAM access. ECR API/Docker, CloudWatch Logs, Secrets Manager, Cognito IDP and SSM Messages interface endpoints use private DNS and accept traffic only from the Rails task security group. This reduces general outbound access but adds per-AZ interface endpoint charges; check AWS pricing before deployment. A short-lived, non-essential ECS `DatabaseBootstrap` container alone receives the RDS master password, provisions separate schema-scoped `ctf_app` (DML-only) and `ctf_migrator` (DDL) principals over TLS identity verification, and exits. ECS starts the Rails container only after that container exits successfully. The Rails container receives only the separate `ctf-arisksec/mysql-app` password; it never receives the RDS master secret, and the task role has no Secrets Manager or S3 permissions. The bootstrap container fails closed if scoped-user provisioning fails; only after a successful exit does it run `rails db:prepare` and idempotent seed data as `ctf_migrator`; the long-running Rails container starts as `ctf_app`. RDS exports error and slow-query logs, not the general query log, so bootstrap password DDL is not written to the general SQL log. Keep `API_TASK_COUNT=1` for the first database bootstrap/migration deployment. ECS Exec is disabled by default; enable it only for a time-limited operational need by explicitly setting `ENABLE_ECS_EXEC=true` and reviewing the associated IAM permissions. After `/up` is healthy and database setup is complete, you can scale to two or more tasks through the CDK environment and redeploy. For later schema changes, follow the release migration procedure; do not run destructive migrations automatically against live participant data.

Record these CDK outputs:

- `ApiLoadBalancerDnsName`
- `ApiCustomDomain`
- `CognitoUserPoolId`
- `CognitoWebClientId`
- `DatabaseEndpoint`
- `ChallengeAssetsBucket`
- `EcsClusterName`
- `EcsServiceName`
- `AdminGroupName`

## 4. Create the API DNS record

At your authoritative DNS provider (Route 53 only if Route 53 hosts the zone), create:

| Type | Name | Value |
|---|---|---|
| CNAME | `api` | Exact `ApiLoadBalancerDnsName` CDK output |

Do not point `api` at Amplify. Do not put an `api` branch row in Amplify Domain Management. Wait for DNS to resolve and verify:

```bash
curl -i https://api.sagarpanthi.com.np/up
```

Expected health body includes `"ok":true`, service `ctf-arisksec-api`, version `2.1.0`.

## 5. Configure Amplify build-time environment variables

In Amplify Hosting, use the Amazon Linux 2023 build image. The repository `amplify.yml` selects Node.js 22.16.0 with `nvm use`; verify `node --version` in the build log. Vite 8 requires Node.js 20.19+ or 22.12+.

Open AWS Amplify → your `cipherforge-global` app → Hosting → Environment variables. Add:

| Variable | Value |
|---|---|
| `VITE_API_BASE` | `https://api.sagarpanthi.com.np` |
| `VITE_AWS_REGION` | `us-west-2` |
| `VITE_COGNITO_USER_POOL_ID` | CDK `CognitoUserPoolId` output |
| `VITE_COGNITO_CLIENT_ID` | CDK `CognitoWebClientId` output |
| `VITE_PUBLIC_SITE_URL` | `https://www.sagarpanthi.com.np` |
| Google Analytics | Configure the GA4 Google tag and Measurement ID (`G-...`) inside your GTM container(s); this build loads only the two supplied GTM containers after explicit consent on the public/authentication UI and standalone public pages. |

These are public Cognito identifiers, not secrets. Never add AWS access keys, database passwords, Cognito client secrets, Rails keys, flag keys or Credly tokens to Amplify frontend variables.

Connect your private Git repository and production branch `main`. Keep repository root as the app root. Amplify reads the root `amplify.yml`; it installs the React dependencies in `web/`, runs `npm audit --audit-level=high` and `npm run build`, and deploys `web/dist`. Commit and use the generated `web/package-lock.json` and `infra-v2/package-lock.json` before production; change build installs to `npm ci` once those reviewed lockfiles exist.

Keep the existing `www.sagarpanthi.com.np` frontend domain mapping and apex-to-www redirect. Do not create the `api` subdomain in Amplify. Trigger a new deployment after adding the environment variables. Google Analytics is not loaded until a visitor explicitly accepts optional analytics; rejecting or withdrawing consent disables collection. Complete the privacy notice and applicable consent/legal review before enabling the real measurement ID.

## 6. First administrator

1. Register a new account through `https://www.sagarpanthi.com.np` and verify its email.
2. Find its exact Cognito username (normally the email) in the v2 user pool.
3. Add that account to the `platform-admins` group:

```bash
aws cognito-idp admin-add-user-to-group \
  --region us-west-2 \
  --user-pool-id YOUR_COGNITO_USER_POOL_ID \
  --username 'YOUR_VERIFIED_EMAIL' \
  --group-name platform-admins
```

4. Sign in once. Until the account completes the required authentication assurance, it is provisioned with competitor-level access so the account can reach Account Security and configure TOTP.
5. Enable and verify TOTP in Account Security, sign out, and sign in again. The Rails API checks the current Cognito `platform-admins` group through Cognito Admin APIs and requires live group membership plus Cognito authentication assurance level 4 (password + TOTP) for password-based admin sessions. A server-verified WebAuthn passkey with user verification can establish level 3 for normal administrator access.
6. Verify non-admin users receive an authorization failure for all organizer mutations. Removing a user from `platform-admins` causes subsequent Rails authorization checks to demote the account and revoke its sessions. Group changes are not transactionally synchronized with Cognito; allow for the time until the next authorization check.

Do not make an account administrator by changing a browser-side role or database row manually.

## 7. Prepare the first CTF event

The Rails seed file creates a **draft** PQC/research event and 12 synthetic educational challenge records. No plaintext flags are shipped in the archive. As an administrator:

1. Open Organizer Studio.
2. Configure unique flags for all required challenges. Only HMAC digests are persisted.
3. Confirm the event has at least one required challenge and every required challenge has a flag.
4. Open registration, register competitors, and then move the event to live.
5. Test correct, incorrect, repeated and concurrent submissions in staging before the public launch.

The challenge records are synthetic learning tasks. They do not claim to break production ML-KEM, ML-DSA, Falcon or other real cryptographic systems.

## 8. Security settings for users

- Sign-up requires a verified email and a password with at least 15 characters plus the configured complexity rules.
- Password recovery uses Cognito's verified-email flow. After a successful password change, Rails advances an immutable-Cognito-subject revocation ledger, revokes every Rails session, deletes all passkeys and outstanding user-bound challenges, and then requests Cognito global sign-out.
- Authenticator-app TOTP is opt-in for ordinary competitors. Password-based access to the `platform-admins` role requires Cognito assurance level 4 (password + TOTP). A user who belongs to the admin group but signs in at lower assurance receives competitor-level access until TOTP is configured.
- Passkeys are discoverable WebAuthn credentials managed by Rails, with resident credentials and server-enforced user verification. A verified passkey login establishes assurance level 3 for normal admin access. Adding or removing a passkey always requires recent password reauthentication; members of the admin group must satisfy level 4 for that sensitive change. The API pins WebAuthn 3.5.2 and patched CBOR/COSE minimums; origin matching uses an exact allow-list. Keep `WEBAUTHN_RP_ID` stable after enrollment because changing an RP ID invalidates existing passkeys. Passkey sign-in does not ask for an email first, reducing account-enumeration leakage. It is an alternate phishing-resistant path, not Cognito's native passwordless passkey flow.
- Cognito ID/access token pairs are checked for issuer, signature, audience/client, subject, `origin_jti`, `auth_time`, and matching assurance claims. Rails also checks account enabled state and current group membership through Cognito Admin APIs. Session creation, logout and password-recovery revocation serialize on a subject-scoped database ledger. The API exchanges Cognito tokens server-side for a host-only `__Host-ctfarisksec` cookie. The browser cannot read this cookie. Mutating GraphQL requests require an exact Origin and CSRF token.

Ordinary competitors may opt in to TOTP. The backend will not issue administrator role assurance until the current Cognito admin group and level-4 password + TOTP assurance are both verified. Require an enrolled passkey as an additional operational control for organizers and maintain a tested recovery process.

## 9. Certificates and Credly

When the server confirms every required challenge for a registered competitor is solved, Rails creates a unique public verification record with a signed integrity proof and an Open Badges 2.0-style assertion. The `Certificates` page links to the verification record and assertion JSON.

Automatic Credly issuance is intentionally disabled. It requires CTF-arisksec to have a verified Credly issuer organization, a published badge template, the issuer organization ID, and an approved write authorization/API contract. Do not invent endpoint payloads or place tokens in frontend code. Credly's own FAQ says issuer organizations pass a legal contracting/verification process before issuing credentials. After the issuer contract is supplied, complete and test the Credly adapter server-side; keep its token in Secrets Manager. Until then the website must show `Credly not connected`, not claim a badge was transferred.

## 10. Known boundaries before public launch

- Existing v1.2.2 DynamoDB users, scores and certificates are not migrated automatically to v2 MySQL/Cognito.
- Team creation and invitation are available; team aggregate scoring and team tournament brackets are not complete. Current rankings are individual.
- The browser WASM lab rejects imports, requires bounded non-shared memory with an explicit maximum (16 MiB), limits tables, and runs in a timed Worker. It is still not a hostile-code VM and has no hard OS-level process quota. Do not run malware, native pwn binaries or network services there.
- A separate disposable microVM runner, network egress deny-by-default policy, CPU/memory/PID quotas, ephemeral credentials and teardown verification are required for genuinely hostile CTF workloads.
- TOTP is opt-in for ordinary competitors, while administrator sessions require password + TOTP assurance. Account deletion, email notifications, full admin recovery workflow, Credly API issuance and independent SOC monitoring are not implemented in this package. The one-shot ECS bootstrap container provisions `ctf_app` with schema-scoped DML-only grants and `ctf_migrator` with schema-scoped DDL grants; Rails runtime does not run schema migrations. Rotate the app secret only through a coordinated database-user update and ECS redeployment; automatic rotation is not configured.
- SEO metadata, structured data, canonical URLs, a sitemap, robots.txt and public informational pages are included. Google Analytics is opt-in and remains disabled until a real GA4 ID is configured. Search indexing and analytics data collection must be verified after deployment.
- No source code can guarantee zero vulnerabilities. Complete staging penetration testing, concurrency/load tests, backup restore drills and independent review before inviting external participants.

## 11. Rollback

Keep the old Amplify branch and v1 AWS resources until v2 is accepted. To roll back the frontend, redeploy the previous Git commit in Amplify. To roll back the API DNS, restore the prior DNS record only if it exists and is healthy. Do not delete the retained RDS or S3 resources during rollback; investigate and restore from backups.


## Authentication recovery and Google Tag Manager

The Rails API handles Cognito password recovery at `POST /auth/password-recovery` and `PUT /auth/password-recovery`. Keep the Cognito app client public (no client secret in the browser); Rails uses the user-pool public recovery operations through the AWS SDK and has `cognito-idp:AdminGetUser` and `cognito-idp:AdminUserGlobalSignOut` permissions scoped to this user pool. The API validates the exact frontend Origin and rate-limits recovery by IP and normalized email. The frontend no longer calls Cognito password-reset methods directly.

Google Tag Manager container IDs are configured in `web/src/config.ts`: `GTM-NFGJ9G48` and `GTM-MDVCNT8W`. They share one `window.dataLayer` and are downloaded only after explicit analytics acceptance. Configure a GA4 Google tag and its Measurement ID within one of the GTM containers; do not install a separate `gtag.js` snippet. Avoid duplicate GA4 page-view tags across the two containers. Ensure every analytics/advertising tag is consent-aware and does not use Custom HTML to bypass the consent settings. The strict Content Security Policy may require adding only the exact additional tag origins needed by approved GTM tags.

### Security upgrade note — legacy sessions and passkeys

The `20261231000001` migration intentionally revokes all pre-hardening Rails sessions and deletes all previously registered passkeys and outstanding WebAuthn challenges. Earlier versions did not persist an independently verifiable step-up assurance level for credential enrollment, so those credentials are not grandfathered. Users must sign in again and register passkeys after fresh reauthentication. For Cognito users who belong to `platform-admins`, passkey enrollment/removal requires a fresh password + TOTP (ACR level 4); the verified challenge persists the assurance level and the API checks current Cognito group membership again during verification.

The one-shot DB bootstrap validates the RDS-generated master password separately from the application/migrator secrets: RDS-generated credentials must be at least 20 bytes, while application and migration credentials must be at least 32 bytes. This avoids rejecting a valid RDS-generated password while retaining high-entropy app credentials.

Passkeys now persist the assurance level at enrollment. If an existing competitor is later added to `platform-admins`, any passkey enrolled below level 4 is not accepted for administrator login; the user must perform a fresh password + TOTP authentication and register a new passkey. This prevents a previously low-assurance credential from silently inheriting administrator privileges.

The production Rails SSL middleware exempts only `GET /up` from HTTP-to-HTTPS redirect because the private ALB target health check connects to the container over HTTP and expects status 200. All other paths remain behind forced HTTPS, and the task is reachable only from the ALB security group.

### Multi-replica database bootstrap and privilege promotion

Every ECS task has a short-lived bootstrap container. It obtains the MySQL advisory lock `ctf_arisksec_schema_bootstrap` before creating/updating `ctf_app` and `ctf_migrator`, then holds the lock while Rails runs `db:prepare` and seed. This prevents simultaneous bootstrap/migration work when the service scales or performs a rolling deployment. The API container starts only after bootstrap exits successfully. Verify that the bootstrap task can reach RDS and that the MySQL account supports named advisory locks.

When an account is added to `platform-admins`, previously issued Rails sessions are revoked before a newly verified level-4 session can become an administrator session. Passkey enrollment assurance is stored with each credential. Old sessions and passkeys are intentionally deleted by migration `20261231000001`; each user must sign in again and register passkeys after the upgrade.


## 12. v2.1 build and supply-chain gates

- The repo pins direct frontend and CDK package versions and declares Node 22.16.0. `amplify.yml` selects this runtime; use an Amazon Linux 2023 build image.
- Rails is pinned to 8.0.5.2 and Ruby 3.4.13. The Docker runtime image is non-root and removes `curl` after installing the RDS CA bundle.
- CI runs `npm audit --audit-level=high` for both Node workspaces and Dependabot is enabled for npm, Bundler and GitHub Actions. An audit result is still required from the actual network-enabled CI run.
- This source archive does not contain `web/package-lock.json`, `infra-v2/package-lock.json` or `api/Gemfile.lock` because dependency registry access was unavailable during preparation. Generate, review and commit all three in a controlled environment. Production deployment remains blocked until this is complete, then run the container scan and full build.
- The Training Center records learning progress and research notes only in browser localStorage. These records do not affect server scoring and are not transmitted to the API.


## v2.1 security-first changes and release gates

- The source adds a Training Center with six guided research pathways and ten practical lesson modules. Its research workpad and lesson completion state are stored in the browser profile only; they do not change CTF points or certificates.
- Rails is pinned to 8.0.5.2 and Ruby 3.4.13. The application loads only the Rails railties used by this API; verify Rails boot, routes, migrations and controller tests in CI before deployment.
- Fresh database stacks target RDS MySQL 8.4.13. Existing MySQL 8.0 data must be migrated through a separately rehearsed snapshot/parallel-database process; this project does not automatically upgrade or migrate populated data.
- AWS WAF includes managed common, known-bad-input, SQL injection and Amazon IP reputation groups plus per-IP rate limiting. Review WAF sampled requests and false positives during staging.
- The Rails application task is denied general outbound access and receives only database and approved private interface-endpoint egress. S3 is provisioned as reserved encrypted storage but is not accessible to the application task.
- Remote Kali/Linux terminals and arbitrary native-code execution are intentionally not enabled. Read `REMOTE-LAB-SECURE-ARCHITECTURE.md` before implementing a separate disposable microVM service.
- No lockfiles have been committed by this source patch. Generate and review them in a controlled network-enabled build, run npm/Bundler/container vulnerability scans, then synthesize CDK and test on an isolated AWS staging account.
