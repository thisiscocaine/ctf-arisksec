# CTF-arisksec v2.1 staging and release checklist

## AWS and domains
- [ ] `web/package-lock.json`, `infra-v2/package-lock.json`, and `api/Gemfile.lock` generated, reviewed and committed.
- [ ] `npm audit --audit-level=high` clean for both Node workspaces; Bundler audit and container vulnerability scan reviewed.
- [ ] Node.js 22.16.0 / Amazon Linux 2023 Amplify build image and Ruby 3.4.13 / Rails 8.0.5.2 runtime validated.
- [ ] Fresh environments use MySQL 8.4.13; any populated MySQL 8.0 database has a snapshot, rehearsed parallel migration and rollback plan.
- [ ] v1.2.2 Amplify settings, Cognito users, DynamoDB and all solve/certificate data backed up.
- [ ] ACM certificate for `api.sagarpanthi.com.np` is `Issued` in `us-west-2`.
- [ ] CDK diff reviewed and deployed to a staging account or isolated environment.
- [ ] The non-essential ECS `DatabaseBootstrap` container creates `ctf_app` using the RDS master secret, verifies the RDS TLS certificate, and fails closed on error.
- [ ] Rails container depends on bootstrap `SUCCESS`; inspect its task definition and environment to confirm it has no `DB_MASTER_PASSWORD` secret mapping.
- [ ] ECS task role has no Secrets Manager/S3 grants; only the ECS execution role injects the minimum required secrets into each container.
- [ ] API `api` CNAME points to the CDK `ApiLoadBalancerDnsName` output, not Amplify.
- [ ] `https://api.sagarpanthi.com.np/up` returns a healthy 200 response.
- [ ] Amplify has `VITE_API_BASE`, `VITE_AWS_REGION`, `VITE_COGNITO_USER_POOL_ID` and `VITE_COGNITO_CLIENT_ID` set.
- [ ] Amplify deploys `web/dist`; `www.sagarpanthi.com.np` remains the canonical frontend origin.
- [ ] `WEBAUTHN_RP_ID` explicitly matches the intended stable RP ID and is not changed after passkeys are enrolled.
- [ ] Canonical URL, robots.txt, sitemap, Open Graph and structured data verified with Google Search Console / Rich Results Test.
- [ ] AWS Budgets and billing alerts configured; expected ECS/RDS/ALB/NAT/WAF cost reviewed.

## Identity and session
- [ ] Verified email registration, email confirmation, SRP sign-in and logout tested.
- [ ] Password recovery and password change tested.
- [ ] TOTP setup QR, initial verification, subsequent login challenge and lost-device support procedure tested.
- [ ] Passkey add, passkey login, credential removal and revoked-session behavior tested on Android, Chrome, Firefox, Safari and supported desktop authenticator.
- [ ] Browser cookies show `Secure`, `HttpOnly`, `SameSite=Strict`, `Path=/`, and no `Domain` attribute.
- [ ] CSRF and Origin rejection tested from a disallowed origin.
- [ ] Requests larger than 1 MiB are rejected before Rails parameter parsing, including chunked requests.
- [ ] Cognito group membership controls admin access; non-admin cannot access organizer GraphQL mutations.

## Competition engine
- [ ] Every challenge flag set by an administrator; no plaintext flags appear in GraphQL or logs.
- [ ] Event cannot move to registration/live without at least one required challenge and every attached challenge active with a valid configured flag.
- [ ] Concurrent event launch and flag-rotation attempts serialize correctly; no flag changes after publication.
- [ ] A submission racing event end is accepted only if it acquires the event lock while the event is still live.
- [ ] Unregistered user cannot submit flags.
- [ ] Incorrect, correct, repeated and simultaneous flag submissions tested.
- [ ] Duplicate correct submissions cannot grant points twice.
- [ ] Certificate issues only after every required challenge is solved.
- [ ] Hall of Fame entries require completed event certificates.
- [ ] Team size limit and invite-code flow tested; team aggregate score not advertised until implemented.
- [ ] WASM lab clearly warns that browser execution is not a hostile-code VM.
- [ ] Training Center ten lessons, local-only workpad persistence, progress reset and mobile layout tested.
- [ ] Remote labs remain disabled until disposable microVM, egress denial, quotas, ephemeral credentials and teardown verification are independently tested.

## Credentials and operations
- [ ] Public credential verification record signature validated independently.
- [ ] Credly auto-issuance remains disabled until verified issuer organization, badge template and authorized API contract are configured.
- [ ] MySQL backup and restore drill completed.
- [ ] CloudWatch alerts, error monitoring, rate-limit and WAF false positives reviewed.
- [ ] Independent penetration test and remediation retest completed.
- [ ] Privacy policy, retention/deletion process and monitored security contact published.
- [ ] GA4 remains disabled without a configured measurement ID; with a real ID, tag/network requests are absent before consent, appear after acceptance, and stop after withdrawal.
- [ ] Rollback plan and old v1 infrastructure retained until migration accepted.

## Analytics and public pages

- [ ] Confirm `GTM-NFGJ9G48` and `GTM-MDVCNT8W` share the configured dataLayer and load only after an explicit analytics opt-in.
- [ ] Confirm the cookie settings control can withdraw consent on the React auth shell and standalone About/Security/Privacy pages.
- [ ] Configure the GA4 Google tag and Measurement ID inside one GTM container; prevent duplicate page_view events in the second container.
- [ ] Verify dashboard routes do not load GTM or send authenticated user navigation.
