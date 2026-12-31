from pathlib import Path
import json, re, sys
root = Path(__file__).resolve().parents[1]
failures=[]
def require(condition, message):
    if not condition: failures.append(message)

required_paths = [
    'amplify.yml','customHttp.yml','web/package.json','web/src/App.tsx','web/src/theme.css',
    'web/src/lib/auth.ts','web/src/lib/graphql.ts','web/public/wasm-runner.js','web/public/security.html',
    'api/Gemfile','api/config/routes.rb','api/app/controllers/sessions_controller.rb',
    'api/app/controllers/passkeys_controller.rb','api/app/controllers/password_recoveries_controller.rb','api/app/graphql/ctf_arisksec_schema.rb',
    'web/src/lib/analytics.ts','web/src/components/AnalyticsConsent.tsx','web/public/analytics-consent.js','web/public/robots.txt',
    'web/public/sitemap.xml','web/public/about.html','web/public/privacy.html',
    'api/app/services/challenge_engine.rb','api/app/services/certificate_issuer.rb','api/app/services/cognito_token_verifier.rb','api/app/services/cognito_user_provisioner.rb','api/app/services/cognito_password_recovery.rb',
    'api/app/services/cognito_authorization_state.rb','api/app/services/cognito_session_revoker.rb','api/app/models/cognito_identity_state.rb',
    'api/db/migrate/20261231000000_add_atomic_identity_and_passkey_security.rb','api/db/migrate/20261231000001_revoke_legacy_passkeys_and_bind_enrollment_assurance.rb',
    'api/bin/bootstrap_db_user.rb','api/bin/start-api','api/lib/api_request_body_limit.rb',
    'infra-v2/lib/ctf-arisksec-stack.ts','docs/DEPLOYMENT-AWS-V2.md','docs/SECURITY-REVIEW-AWS-V2.md',
    'web/src/components/TrainingCenter.tsx','docs/THREAT-MODEL-SECURITY-BASELINE.md',
    'docs/REMOTE-LAB-SECURE-ARCHITECTURE.md','docs/RELEASE-CHECKLIST-V2.md',
    '.github/dependabot.yml','.github/workflows/validate.yml','api/Dockerfile','api/.ruby-version','.nvmrc'
]
for p in required_paths: require((root/p).is_file(), f'missing required file: {p}')
require(not (root/'site').exists(), 'stale v1 static site directory remains')
require(not (root/'infra').exists(), 'stale v1 Cloudflare/Worker infrastructure remains')

app=(root/'web/src/App.tsx').read_text()
theme=(root/'web/src/theme.css').read_text()
auth=(root/'web/src/lib/auth.ts').read_text()
controller=(root/'api/app/controllers/application_controller.rb').read_text()
passkeys=(root/'api/app/controllers/passkeys_controller.rb').read_text()
engine=(root/'api/app/services/challenge_engine.rb').read_text()
stack=(root/'infra-v2/lib/ctf-arisksec-stack.ts').read_text()
credly=(root/'api/app/services/credly_issuer.rb').read_text()
seeds=(root/'api/db/seeds.rb').read_text()
training=(root/'web/src/components/TrainingCenter.tsx').read_text()
web_package=json.loads((root/'web/package.json').read_text())
infra_package=json.loads((root/'infra-v2/package.json').read_text())
api_gemfile=(root/'api/Gemfile').read_text()
api_application=(root/'api/config/application.rb').read_text()
amplify=(root/'amplify.yml').read_text()
remote_lab=(root/'docs/REMOTE-LAB-SECURE-ARCHITECTURE.md').read_text()

require('CTF-arisksec' in app, 'organization branding missing')
require(all(v in theme for v in ['--bg:#101914','--green:#a7efbb','--shadow:']), 'dark green neumorphic theme tokens missing')
require('terminal' not in app.lower() and 'command prompt' not in app.lower(), 'terminal-style UI text remains')
require("from 'react'" in app and 'Hall of Fame' in app and 'Account security' in app, 'React UI modules missing')
require(all(v in auth for v in ['signUp','signIn','startPasswordReset','finishPasswordReset','setUpTOTP','navigator.credentials.create','navigator.credentials.get']), 'authentication controls incomplete')
require('resetPassword' not in auth and 'confirmResetPassword' not in auth, 'password reset must be brokered through the Rails recovery flow')
require('if (!response.ok)' in auth and 'Secure sign-out could not be confirmed' in auth, 'Frontend must not report sign-out success when Rails did not revoke the HttpOnly session')
require('catch(e:any){notify(e.message||' in app and 'Secure sign-out could not be confirmed. Retry.' in app, 'Logout failure must be visible without clearing the authenticated UI')
recovery=(root/'api/app/controllers/password_recoveries_controller.rb').read_text()
require('require_exact_origin!' in recovery and 'AbuseLimiter.enforce!' in recovery and 'GENERIC_START_MESSAGE' in recovery, 'Rails recovery flow lacks origin check, throttling, or anti-enumeration response')
provisioner=(root/'api/app/services/cognito_user_provisioner.rb').read_text()
verifier=(root/'api/app/services/cognito_token_verifier.rb').read_text()
require('origin_jti' in verifier and 'auth_time' in verifier and 'cognito:groups' in verifier, 'Cognito token pair binding and session-group checks missing')
require('platform-admins' in provisioner and 'authentication_time' in provisioner and 'fetch(:auth_time)' in provisioner and 'revoked_admin' in provisioner, 'Cognito provisioning must use live group state, auth_time cutoff and safe admin demotion')
auth_state=(root/'api/app/services/cognito_authorization_state.rb').read_text()
revoker=(root/'api/app/services/cognito_session_revoker.rb').read_text()
identity_state=(root/'api/app/models/cognito_identity_state.rb').read_text()
require('admin_get_user' in auth_state and 'admin_list_groups_for_user' in auth_state and 'enabled' in auth_state and 'secure_compare' in auth_state, 'Live Cognito enabled/sub/group authorization is missing')
require('CognitoIdentityState.create_or_find_by!' in revoker and 'state.lock!' in revoker and 'WebSession.where(user_id: user.id, revoked_at: nil).update_all' in revoker and 'remove_passkeys' in revoker, 'Subject-scoped persistent revocation ledger is incomplete')
require('cognito_sub' in identity_state and 'uniqueness: true' in identity_state and 'tokens_valid_after' in (root/'api/db/migrate/20261231000000_add_atomic_identity_and_passkey_security.rb').read_text(), 'Persistent immutable-subject revocation ledger model/migration is missing')
require('Passkey.lock.find_by!' in passkeys and 'WebauthnChallenge.lock.find_by!' in passkeys and 'sign_count' in passkeys and 'CognitoIdentityState.transaction' in passkeys, 'Passkey challenge/counter concurrency control missing')
require(passkeys.index('challenge.update!(used_at: Time.current)') < passkeys.index('credential.verify(challenge_value'), 'Passkey challenges must be consumed before attempting verification')
require("setKeyValueStorage(sessionStorage)" in (root/'web/src/main.tsx').read_text(), 'Cognito browser token storage is not tab-scoped')
require('__Host-ctfarisksec' in controller and 'HttpOnly' in controller and 'SameSite=Strict' in controller and 'Secure' in controller, 'secure session cookie attributes missing')
require('require_exact_origin!' in controller and 'secure_compare' in controller and 'require_csrf!' in controller, 'origin/CSRF controls missing')
sessions=(root/'api/app/controllers/sessions_controller.rb').read_text()
require('CognitoSessionRevoker.revoke!' in sessions and 'CognitoIdentityState.transaction' in sessions and 'User.lock.find(user.id)' in sessions and 'include_groups: true' in sessions, 'Logout/step-up do not use persistent revocation ledger, subject lock and live group membership')
require('ApiRequestBodyLimit' in (root/'api/config/application.rb').read_text() and 'MAX_BYTES = 1_048_576' in (root/'api/lib/api_request_body_limit.rb').read_text(), 'API request body cap is missing')
require("user_verification: 'required'" in passkeys and 'user_verification: true' in passkeys, 'WebAuthn user verification not enforced at verification')
require("gem 'webauthn', '= 3.5.2'" in (root/'api/Gemfile').read_text(), 'WebAuthn patched version is not pinned')
require('cbor' in (root/'api/Gemfile').read_text() and '0.6.2.2' in (root/'api/Gemfile').read_text(), 'Patched CBOR dependency floor is missing')
require('user_verification: true' in passkeys, 'WebAuthn server-side verification is missing')
require('credential.user_handle' in passkeys and 'webauthn_user_handle' in passkeys and 'secure_compare' in passkeys, 'Discoverable passkey userHandle is not bound to the credential owner')
require("recipient: { type: 'id', hashed: false" in (root/'api/app/services/certificate_issuer.rb').read_text(), 'Public certificate recipient still exposes a deterministic email hash')
require('grantRead(task.taskRole)' not in stack and 'grantReadWrite(task.taskRole)' not in stack, 'Application task role still has broad secret/S3 grants')
require("DB_MASTER_PASSWORD: ecs.Secret.fromSecretsManager(db.secret!, 'password')" in stack and 'DatabaseBootstrap' in stack and 'ContainerDependencyCondition.SUCCESS' in stack, 'RDS master credential is not isolated to the bootstrap container')
bootstrap=(root/'api/bin/bootstrap_db_user.rb').read_text()
require('ctf_migrator' in bootstrap and 'APP_GRANTS = %w[SELECT INSERT UPDATE DELETE]' in bootstrap and 'DB_MIGRATOR_PASSWORD' in bootstrap and "ENV.delete('DB_MASTER_PASSWORD')" in bootstrap and 'REVOKE ALL PRIVILEGES, GRANT OPTION' in bootstrap, 'DML and migration database principals are not isolated')
require("master_password.bytesize.between?(20, 256)" in bootstrap and "secret.bytesize.between?(32, 256)" in bootstrap, 'RDS generated master password length policy must be separate from app/migrator secrets')
require("SELECT GET_LOCK('#{BOOTSTRAP_LOCK}', #{BOOTSTRAP_LOCK_TIMEOUT})" in bootstrap and "SELECT RELEASE_LOCK('#{BOOTSTRAP_LOCK}')" in bootstrap and 'Rails database preparation failed' in bootstrap, 'ECS replica bootstrap/migration must be serialized with a MySQL advisory lock')
require('rails db:prepare' not in (root/'api/bin/start-api').read_text() and "DB_USERNAME: 'ctf_app'" in stack, 'Rails runtime still performs schema migrations or uses a DDL principal')
require('DB_MASTER_PASSWORD' not in (root/'api/bin/start-api').read_text(), 'Rails startup container receives the RDS master secret')
require("status: 'draft'" in (root/'api/app/graphql/mutations/create_event.rb').read_text() and 'argument :status' not in (root/'api/app/graphql/mutations/create_event.rb').read_text(), 'Event creation can bypass lifecycle transition checks')
analytics=(root/'web/src/lib/analytics.ts').read_text()
require('GTM-NFGJ9G48' in (root/'web/src/config.ts').read_text() and 'GTM-MDVCNT8W' in (root/'web/src/config.ts').read_text(), 'Both requested GTM containers are not configured')
require('window.dataLayer = window.dataLayer || []' in analytics and 'consent' in analytics and 'googletagmanager.com/gtm.js?id=' in analytics, 'Consent-gated shared GTM dataLayer integration missing')
require('Consent' in (root/'web/src/components/AnalyticsConsent.tsx').read_text() and 'enableAnalytics' in analytics, 'Consent interface missing')
require(all('analytics-consent.js' in (root/'web/public'/name).read_text() for name in ['about.html','privacy.html','security.html']), 'Standalone public pages lack consent-gated analytics loader')
require('Cookie settings' in (root/'web/public/analytics-consent.js').read_text() and 'updateConsent(false)' in (root/'web/public/analytics-consent.js').read_text(), 'Standalone pages lack a consent withdrawal/settings control')
require("choice === 'granted' && publicPage" in (root/'web/src/components/AnalyticsConsent.tsx').read_text(), 'GTM must not be loaded on authenticated dashboard pages')
require('sitemap.xml' in (root/'web/index.html').read_text() and 'application/ld+json' in (root/'web/index.html').read_text(), 'SEO metadata/sitemap/schema missing')
require('FLAG_HMAC_KEY' in engine and 'secure_compare' in engine and 'MAX_ATTEMPTS_PER_MINUTE' in engine, 'server-side flag verification controls missing')
require('max_depth 12' in (root/'api/app/graphql/ctf_arisksec_schema.rb').read_text(), 'GraphQL depth limit missing')
require('wafv2' in stack and 'PRIVATE_ISOLATED' in stack and 'deletionProtection: true' in stack and 'BLOCK_ALL' in stack and "ENABLE_ECS_EXEC === 'true'" in stack, 'AWS security infrastructure controls missing')
require("request.path == '/up' && request.get?" in (root/'api/config/environments/production.rb').read_text() and 'config.force_ssl = true' in (root/'api/config/environments/production.rb').read_text(), 'Production ALB health endpoint must stay healthy while all other HTTP requests are forced to HTTPS')
require('Cognito' in stack and 'TOTP' in (root/'docs/DEPLOYMENT-AWS-V2.md').read_text(), 'identity configuration docs missing')
require(all(action in stack for action in ['cognito-idp:AdminGetUser', 'cognito-idp:AdminListGroupsForUser', 'cognito-idp:AdminUserGlobalSignOut']), 'Cognito live authorization/recovery IAM permissions missing')
recovery_service=(root/'api/app/services/cognito_password_recovery.rb').read_text()
require('admin_get_user' in recovery_service and 'cognito_sub' in recovery_service and 'CognitoSessionRevoker.revoke!' in recovery_service, 'Password recovery does not revoke sessions by immutable Cognito subject')
require(recovery_service.index('admin_get_user') < recovery_service.index('confirm_forgot_password') < recovery_service.index('CognitoSessionRevoker.revoke!') < recovery_service.index('admin_user_global_sign_out'), 'Password recovery must resolve immutable sub, change password, persist revocation/remove passkeys, then global sign out')
consent=(root/'web/src/components/AnalyticsConsent.tsx').read_text()
require('publicPage' in consent and 'trackPageView' in consent, 'Public consent acceptance does not trigger first page view')
require('<AnalyticsConsent publicPage />' in app and '<AnalyticsConsent />' in app, 'Analytics tracking must be limited to signed-out/public shell')
require('Credly API adapter must be configured' in credly and 'approved' in credly, 'Credly adapter should fail closed before issuer contract')
require('not_connected' in (root/'api/app/services/certificate_issuer.rb').read_text(), 'Credly status should be honest when not configured')
require('flag_hmac = nil' in seeds, 'seeded challenge plaintext flags should not be shipped')
require(len(re.findall(r"\['[a-z0-9-]+','[^']+','(?:PQC|WEB|REVERSE|CLOUD|FORENSICS)'", seeds)) >= 10, 'synthetic challenge catalogue appears incomplete')
require('AWS_REGION' in stack and 'us-west-2' in stack, 'AWS Region guard missing')
require('security.html' in app, 'security policy link is not routed to a real page')

# v2.1 security-first and training contracts.
require("nvm use 22.16.0" in amplify and "npm audit --audit-level=high" in amplify, 'Amplify build must pin Node 22 and fail on high-severity npm audit findings')
require((root/'.nvmrc').read_text().strip() == '22.16.0', 'Root Node runtime pin is inconsistent')
require((root/'api/.ruby-version').read_text().strip() == '3.4.13' and "ruby '>= 3.4.13', '< 3.5'" in api_gemfile, 'Ruby runtime pin must match Ruby 3.4.13')
require("gem 'rails', '= 8.0.5.2'" in api_gemfile and 'FROM ruby:3.4.13-slim' in (root/'api/Dockerfile').read_text(), 'Rails security patch or Docker Ruby runtime pin missing')
require("require 'rails/all'" not in api_application and "require 'active_record/railtie'" in api_application and "require 'action_controller/railtie'" in api_application, 'Rails application should load only the railties required by this API')
require(web_package['dependencies'].get('react') == '19.3.1' and web_package['dependencies'].get('aws-amplify') == '6.22.3' and '@aws-amplify/ui-react' not in web_package['dependencies'], 'Frontend direct dependencies are not pinned or unused Amplify UI dependency remains')
require(infra_package['dependencies'].get('aws-cdk-lib') == '2.279.0' and infra_package['devDependencies'].get('aws-cdk') == '2.1151.0', 'CDK dependencies are not pinned to the declared release baseline')
require("MysqlEngineVersion.of('8.4.13', '8.4')" in stack, 'Fresh RDS environments must target MySQL 8.4.13')
require("AWSManagedRulesSQLiRuleSet" in stack and "AWSManagedRulesAmazonIpReputationList" in stack, 'WAF SQLi and Amazon IP reputation managed groups are missing')
require('AWSManagedKnownBadInputs' in stack and 'RateLimitPerIp' in stack, 'WAF known-bad-input and per-IP rate protections missing')
require('appSg.addEgressRule(dbSg' in stack and 'appSg.addEgressRule(endpointSg' in stack and 'Peer.prefixList(s3PrefixListId)' not in stack, 'Rails egress must be restricted to the database and approved private endpoints without S3 egress')
require('localStorage' in training and 'NOTES_STORAGE_KEY' in training and 'MAX_NOTE_CHARS = 4000' in training, 'Training workpad must be local-only and size-capped')
lesson_ids = re.findall(r"\{ id: '((?:web|api|cloud|wasm|forensics|ai)-[a-z0-9-]+)'", training)
require(len(lesson_ids) == 10 and len(set(lesson_ids)) == 10, 'Training Center must provide ten unique hands-on lesson modules')
require('not uploaded' in training and 'Not used for competition score or certificates' in training, 'Training progress/notes must be clearly labeled as local-only and non-competitive')
require('does not provision Kali/Linux' in training and 'disposable microVM' in remote_lab and 'deny' in remote_lab.lower(), 'Remote lab execution boundary and isolated microVM requirements must be explicit')
require('npm audit --audit-level=high' in (root/'.github/workflows/validate.yml').read_text() and 'package-ecosystem: npm' in (root/'.github/dependabot.yml').read_text(), 'CI dependency auditing or Dependabot configuration missing')
require('MySQL 8.0-to-8.4' in (root/'docs/SECURITY-REVIEW-AWS-V2.md').read_text() and 'snapshot' in (root/'docs/DEPLOYMENT-AWS-V2.md').read_text(), 'Existing MySQL major-version migration warning is missing')
require(not any((root/p).exists() for p in ['web/package-lock.json','infra-v2/package-lock.json','api/Gemfile.lock']), 'Lockfiles unexpectedly detected; update release gate if this build generated and reviewed them')

# Regression contracts for the third security review.
reauth = sessions[sessions.index('def reauthenticate'):sessions.index('def show')]
require('include_groups: true' in reauth and 'live_admin && identity.fetch(:authentication_level, 1).to_i < 4' in reauth, 'Admin passkey step-up must check live group membership and require password+TOTP assurance')
require('was_admin && !live_admin' in provisioner and 'revoked_admin' in provisioner, 'Only actual admin group removal should revoke all sessions; low-assurance login must remain able to enroll MFA')
require('promoted_admin' in provisioner and 'elsif promoted_admin' in provisioner and 'user.web_sessions.where(revoked_at: nil).update_all' in provisioner, 'Cognito competitor-to-admin promotion must revoke every pre-existing Rails session')
require('elsif !was_admin && is_admin' in passkeys and 'user.web_sessions.where(revoked_at: nil).update_all' in passkeys, 'Passkey-based competitor-to-admin promotion must revoke pre-existing lower-privilege sessions')
require('passkey_generation' in (root/'api/db/migrate/20261231000000_add_atomic_identity_and_passkey_security.rb').read_text() and 'security_generation' in (root/'api/db/migrate/20261231000000_add_atomic_identity_and_passkey_security.rb').read_text(), 'Passkey generation invalidation columns missing')
require("ENV.fetch('DB_USERNAME')" in (root/'api/config/database.yml').read_text() and "ENV.fetch('DB_USERNAME', 'admin')" not in (root/'api/config/database.yml').read_text(), 'Production database username must not fall back to a privileged default')
require("allowAllOutbound: false" in stack and 'AwsEndpointSecurityGroup' in stack and 'appSg.addEgressRule(dbSg' in stack and 'appSg.addEgressRule(endpointSg' in stack, 'Application/ALB egress is not restricted to the database and private AWS endpoints')
require('ECR_DOCKER' in stack and 'COGNITO_IDP' in stack and 'SSM_MESSAGES' in stack and 'No application code or task role currently accesses S3' in stack and 'Peer.prefixList(s3PrefixListId)' not in stack, 'Private VPC endpoints missing or unnecessary S3 egress remains enabled')
graphql=(root/'api/app/controllers/graphql_controller.rb').read_text()
require('include_groups: true' in graphql and 'identity_state.lock!' in graphql and 'User.lock.find(user.id)' in graphql and 'WebSession.lock.find(session.id)' in graphql and 'locked_session.authenticated_at <= cutoff' in graphql, 'GraphQL operations must recheck live groups and serialize execution against session revocation')
require("raise ActiveRecord::Rollback if result['errors'].present?" in graphql, 'GraphQL resolver errors must roll back partial database writes')
require('remove_passkeys: true' in recovery_service and 'passkey_generation' in revoker, 'Password recovery must revoke passkeys and invalidate outstanding registration generations')
require('remove_passkeys: true' in provisioner and 'remove_passkeys: true' in graphql and 'remove_passkeys: true' in passkeys and 'remove_passkeys: true' in sessions, 'Disabled/missing Cognito identities must revoke their passkeys as well as sessions')
require('required_assurance_level' in (root/'api/db/migrate/20261231000001_revoke_legacy_passkeys_and_bind_enrollment_assurance.rb').read_text(), 'Passkey enrollment assurance is not persisted with its challenge')
require("required_assurance_level: step_up_assurance" in passkeys and 'required_assurance.to_i < 4' in passkeys and "live.groups.include?('platform-admins') ? 4 : 1" in passkeys, 'Passkey enrollment does not re-check current admin membership against stored step-up assurance')
require('enrollment_assurance_level: required_assurance' in passkeys and 'stored.enrollment_assurance_level.to_i < 4' in passkeys, 'Existing low-assurance competitor passkeys must not become admin authenticators after later group promotion')
require("DELETE FROM passkeys" in (root/'api/db/migrate/20261231000001_revoke_legacy_passkeys_and_bind_enrollment_assurance.rb').read_text() and 'UPDATE web_sessions SET revoked_at' in (root/'api/db/migrate/20261231000001_revoke_legacy_passkeys_and_bind_enrollment_assurance.rb').read_text(), 'Legacy passkeys and pre-hardening sessions must be invalidated on upgrade')

# Ensure archive does not include accidental local secrets or build outputs.
for p in root.rglob('*'):
    if p.is_file() and p.name in {'.env','.env.production','.env.local','credentials','id_rsa'}:
        failures.append(f'potential secret file included: {p.relative_to(root)}')

if failures:
    print('VALIDATION FAILED')
    for item in failures: print(' -', item)
    sys.exit(1)
print(f'CTF-arisksec v2 source validation PASS ({len(required_paths)} required files, security/config contracts checked).')
