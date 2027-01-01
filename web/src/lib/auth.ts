import {
  signUp,
  confirmSignUp,
  resendSignUpCode,
  signIn,
  confirmSignIn,
  signOut,
  fetchAuthSession,
  getCurrentUser,
  setUpTOTP,
  verifyTOTPSetup,
  fetchMFAPreference,
  updateMFAPreference,
} from 'aws-amplify/auth';

import { config } from '../config';
import { rememberCsrf, clearCsrf, csrfForApi } from './graphql';

type ApiPayload = {
  error?: string;
  csrfToken?: string;
  user?: any;
  [key: string]: any;
};

const HANDLE_PATTERN = /^[A-Za-z0-9_-]{3,24}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 15;
const MAX_PASSWORD_LENGTH = 128;

function normalizeEmail(email: string): string {
  const value = email.trim().toLowerCase();
  if (!EMAIL_PATTERN.test(value) || value.length > 254) {
    throw new Error('Enter a valid email address.');
  }
  return value;
}

function normalizeHandle(handle: string): string {
  const value = handle.trim();
  if (!HANDLE_PATTERN.test(value)) {
    throw new Error(
      'Handle must be 3–24 characters and contain only letters, numbers, underscores or hyphens.',
    );
  }
  return value;
}

function validateNewPassword(password: string): void {
  if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
    throw new Error('Use a unique passphrase between 15 and 128 characters.');
  }
}

function apiUrl(path: string): string {
  // API helpers accept only local paths, never an arbitrary external URL.
  if (!path.startsWith('/') || path.startsWith('//')) {
    throw new Error('Invalid API path.');
  }

  const base = new URL(config.apiBase);
  if (base.protocol !== 'https:' && base.hostname !== 'localhost') {
    throw new Error('The API must use HTTPS outside local development.');
  }

  return new URL(path, base).toString();
}

async function readApiPayload(response: Response): Promise<ApiPayload> {
  const body = await response.text();
  if (!body) return {};

  try {
    return JSON.parse(body) as ApiPayload;
  } catch {
    return {};
  }
}

function apiError(payload: ApiPayload, status: number): Error {
  const message =
    typeof payload.error === 'string' && payload.error.length <= 500
      ? payload.error
      : `The security request could not be completed (HTTP ${status}).`;
  return new Error(message);
}

/**
 * This Cognito pool uses email as a sign-in alias.
 * Therefore the Cognito username must be the user's handle, not their email.
 * The email is stored as the email attribute and can be used for sign-in.
 */
export async function register(email: string, handle: string, password: string) {
  const normalizedEmail = normalizeEmail(email);
  const cognitoUsername = normalizeHandle(handle);
  validateNewPassword(password);

  return signUp({
    username: cognitoUsername,
    password,
    options: {
      userAttributes: {
        email: normalizedEmail,
        name: cognitoUsername,
        updated_at: String(Math.floor(Date.now() / 1000)),
        'custom:handle': cognitoUsername,
      },
    },
  });
}

/** Confirmation and resend must use the original Cognito username (handle). */
export async function confirmRegistration(handle: string, code: string) {
  const username = normalizeHandle(handle);
  const confirmationCode = code.trim();

  if (!/^[0-9]{4,10}$/.test(confirmationCode)) {
    throw new Error('Enter the numeric verification code sent to your email.');
  }

  return confirmSignUp({ username, confirmationCode });
}

export async function resendRegistrationCode(handle: string) {
  return resendSignUpCode({ username: normalizeHandle(handle) });
}

function isAlreadyAuthenticatedError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;

  const value = error as { name?: unknown; message?: unknown };
  const name = typeof value.name === 'string' ? value.name : '';
  const message = typeof value.message === 'string' ? value.message : '';

  return (
    name === 'UserAlreadyAuthenticatedException' ||
    name === 'AuthUserAlreadyAuthenticatedException' ||
    /there is already a signed in user/i.test(message)
  );
}

/** Email sign-in is intentional because email is configured as a Cognito alias. */
export async function login(email: string, password: string) {
  if (!password) throw new Error('Enter your password.');

  const input = {
    username: normalizeEmail(email),
    password,
    options: { authFlowType: 'USER_SRP_AUTH' as const },
  };

  try {
    return await signIn(input);
  } catch (error) {
    // A prior failed API exchange can leave Amplify signed in even though the
    // React application remains on the login screen. Recover that local state
    // once, then retry the user's explicit sign-in attempt.
    if (!isAlreadyAuthenticatedError(error)) throw error;

    await abortAuthentication();
    return signIn(input);
  }
}

export async function continueLogin(challengeResponse: string) {
  // Do not trim the answer: Cognito may request a password challenge, and
  // leading/trailing spaces can be part of a user's password.
  if (typeof challengeResponse !== 'string' || !challengeResponse.trim() || challengeResponse.length > 2048) {
    throw new Error('Enter the requested verification response.');
  }
  return confirmSignIn({ challengeResponse });
}

export async function startPasswordReset(email: string) {
  return apiPost('/auth/password-recovery', { email: normalizeEmail(email) }, false);
}

export async function finishPasswordReset(
  email: string,
  code: string,
  newPassword: string,
) {
  validateNewPassword(newPassword);
  const confirmationCode = code.trim();
  if (!/^[0-9]{4,10}$/.test(confirmationCode)) {
    throw new Error('Enter the numeric password recovery code sent to your email.');
  }

  return apiPut('/auth/password-recovery', {
    email: normalizeEmail(email),
    confirmationCode,
    newPassword,
  });
}

export const logoutCognito = () => signOut({ global: true });
export const getMfaState = () => fetchMFAPreference();

export async function startTotp() {
  const setup = await setUpTOTP();
  const uri = setup.getSetupUri('CTF-arisksec');

  // The URI contains the TOTP secret. Do not log or persist it.
  return { uri: uri.href };
}

export async function verifyTotp(code: string) {
  const value = code.trim();
  if (!/^[0-9]{6}$/.test(value)) {
    throw new Error('Enter the six-digit authenticator code.');
  }
  return verifyTOTPSetup({ code: value });
}

export const enableTotp = () => updateMFAPreference({ totp: 'PREFERRED' });

async function cognitoTokens() {
  const session = await fetchAuthSession();
  const accessToken = session.tokens?.accessToken;
  const idToken = session.tokens?.idToken;

  if (!accessToken || !idToken) {
    throw new Error('Your sign-in session is missing. Please sign in again.');
  }

  return {
    accessToken: accessToken.toString(),
    idToken: idToken.toString(),
  };
}

async function apiPost(
  path: string,
  body: unknown,
  requireCsrf = true,
): Promise<ApiPayload> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };

  if (requireCsrf) headers['X-CSRF-Token'] = await csrfForApi();

  const response = await fetch(apiUrl(path), {
    method: 'POST',
    credentials: 'include',
    headers,
    body: JSON.stringify(body),
    cache: 'no-store',
    redirect: 'error',
  });

  const payload = await readApiPayload(response);
  if (!response.ok) throw apiError(payload, response.status);
  return payload;
}

async function apiPut(path: string, body: unknown): Promise<ApiPayload> {
  const response = await fetch(apiUrl(path), {
    method: 'PUT',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(body),
    cache: 'no-store',
    redirect: 'error',
  });

  if (response.status === 204) return { ok: true };

  const payload = await readApiPayload(response);
  if (!response.ok) throw apiError(payload, response.status);
  return payload;
}

export async function openBackendSession() {
  const payload = await apiPost('/auth/session', await cognitoTokens(), false);

  if (!payload.csrfToken || !payload.user || typeof payload.user !== 'object') {
    throw new Error('The API did not establish a valid authenticated session.');
  }

  rememberCsrf(payload.csrfToken);
  return payload.user;
}

export async function restoreBackendSession() {
  const response = await fetch(apiUrl('/auth/session'), {
    credentials: 'include',
    headers: { Accept: 'application/json' },
    cache: 'no-store',
    redirect: 'error',
  });

  if (!response.ok) {
    clearCsrf();
    return null;
  }

  const payload = await readApiPayload(response);
  if (!payload.csrfToken || !payload.user || typeof payload.user !== 'object') {
    clearCsrf();
    return null;
  }

  rememberCsrf(payload.csrfToken);
  return payload.user;
}

async function revokeBackendSession(): Promise<void> {
  const csrf = await csrfForApi();
  const response = await fetch(apiUrl('/auth/session'), {
    method: 'DELETE',
    credentials: 'include',
    headers: {
      Accept: 'application/json',
      'X-CSRF-Token': csrf,
    },
    cache: 'no-store',
    redirect: 'error',
  });

  if (!response.ok) {
    throw new Error(
      'Secure sign-out could not be confirmed. Check your connection and retry.',
    );
  }
}

/**
 * Abort a Cognito sign-in that did not become a usable Rails API session.
 * Server-side revocation is attempted first, but local Cognito sign-out is
 * always attempted even when the API/DNS is unavailable. The browser never
 * edits or clears the HttpOnly API cookie itself.
 */
export async function abortAuthentication(): Promise<void> {
  try {
    await revokeBackendSession();
  } catch {
    // The API may be unavailable or the session may not have been created.
    // Keep the failure local; do not leave the Cognito user signed in.
  } finally {
    clearCsrf();
  }

  // Only this browser's Cognito session is cleared. Do not globally revoke
  // the user's sessions on other devices during a failed login attempt.
  await signOut({ global: false });
}

export async function closeBackendSession() {
  await revokeBackendSession();
  clearCsrf();
  // The UI labels this action "Sign out everywhere", so preserve the
  // explicit global sign-out behavior for a confirmed user-initiated logout.
  await logoutCognito().catch(() => undefined);
}

export async function currentCognitoUser() {
  return getCurrentUser();
}

function fromB64Url(value: string): ArrayBuffer {
  if (!value || !/^[A-Za-z0-9_-]+$/.test(value)) {
    throw new Error('The server returned invalid WebAuthn challenge data.');
  }

  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);

  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function toB64Url(value: ArrayBuffer): string {
  const bytes = new Uint8Array(value);
  let binary = '';

  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }

  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function creationOptions(raw: unknown): PublicKeyCredentialCreationOptions {
  const options = raw as any;

  if (
    !options ||
    typeof options.challenge !== 'string' ||
    !options.user ||
    typeof options.user.id !== 'string'
  ) {
    throw new Error('The server returned invalid passkey registration options.');
  }

  return {
    ...options,
    challenge: fromB64Url(options.challenge),
    user: { ...options.user, id: fromB64Url(options.user.id) },
    excludeCredentials: (options.excludeCredentials || []).map((item: any) => ({
      ...item,
      id: fromB64Url(item.id),
    })),
  } as PublicKeyCredentialCreationOptions;
}

function requestOptions(raw: unknown): PublicKeyCredentialRequestOptions {
  const options = raw as any;

  if (!options || typeof options.challenge !== 'string') {
    throw new Error('The server returned invalid passkey authentication options.');
  }

  return {
    ...options,
    challenge: fromB64Url(options.challenge),
    allowCredentials: (options.allowCredentials || []).map((item: any) => ({
      ...item,
      id: fromB64Url(item.id),
    })),
  } as PublicKeyCredentialRequestOptions;
}

function serializeCredential(credential: PublicKeyCredential) {
  const response = credential.response;
  const base = {
    id: credential.id,
    rawId: toB64Url(credential.rawId),
    type: credential.type,
    clientExtensionResults: credential.getClientExtensionResults(),
    authenticatorAttachment: credential.authenticatorAttachment,
  };

  if (response instanceof AuthenticatorAttestationResponse) {
    return {
      ...base,
      response: {
        attestationObject: toB64Url(response.attestationObject),
        clientDataJSON: toB64Url(response.clientDataJSON),
        transports: response.getTransports?.() || [],
      },
    };
  }

  if (response instanceof AuthenticatorAssertionResponse) {
    return {
      ...base,
      response: {
        authenticatorData: toB64Url(response.authenticatorData),
        clientDataJSON: toB64Url(response.clientDataJSON),
        signature: toB64Url(response.signature),
        userHandle: response.userHandle ? toB64Url(response.userHandle) : null,
      },
    };
  }

  throw new Error('The authenticator returned an unsupported credential response.');
}

async function reauthenticateForSensitiveAction(email: string) {
  if (!window.isSecureContext) {
    throw new Error('Sensitive account changes require a secure HTTPS session.');
  }

  const usernameAlias = normalizeEmail(email);
  const password = window.prompt(
    'Re-enter your account password to authorize this passkey change.',
  );
  if (!password) throw new Error('Recent authentication is required.');

  // Start a fresh SRP authentication before the backend accepts this sensitive action.
  await signOut({ global: false }).catch(() => undefined);

  let result: any = await signIn({
    username: usernameAlias,
    password,
    options: { authFlowType: 'USER_SRP_AUTH' },
  });
  let step = result.nextStep?.signInStep;

  if (
    step === 'CONTINUE_SIGN_IN_WITH_MFA_SETUP_SELECTION' ||
    step === 'CONTINUE_SIGN_IN_WITH_MFA_SELECTION'
  ) {
    result = await confirmSignIn({ challengeResponse: 'TOTP' });
    step = result.nextStep?.signInStep;
  }

  if (step === 'CONTINUE_SIGN_IN_WITH_TOTP_SETUP') {
    const setupUri =
      result.nextStep.totpSetupDetails.getSetupUri('CTF-arisksec').href;

    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(setupUri).catch(() => undefined);
    }

    window.alert(
      'TOTP setup is required. Complete authenticator setup, then retry this action.',
    );
    throw new Error('Enable TOTP MFA and sign in again before changing passkeys.');
  }

  if (step === 'CONFIRM_SIGN_IN_WITH_TOTP_CODE') {
    const code = window.prompt('Enter the current six-digit authenticator code.');
    if (!code || !/^[0-9]{6}$/.test(code.trim())) {
      throw new Error('A valid six-digit TOTP code is required.');
    }
    result = await confirmSignIn({ challengeResponse: code.trim() });
  }

  if (!result.isSignedIn) {
    throw new Error('Complete Cognito reauthentication before changing passkeys.');
  }

  await apiPost('/auth/reauthenticate', await cognitoTokens(), true);
}

export async function addPasskey(email: string) {
  if (
    !window.isSecureContext ||
    !navigator.credentials?.create ||
    typeof PublicKeyCredential === 'undefined'
  ) {
    throw new Error(
      'This browser does not support passkeys. Use a recent browser over HTTPS.',
    );
  }

  await reauthenticateForSensitiveAction(email);

  const init = await apiPost('/auth/passkeys/registration/options', {});
  if (!init.options || typeof init.challengeId !== 'string') {
    throw new Error('The server returned invalid passkey registration data.');
  }

  const credential = await navigator.credentials.create({
    publicKey: creationOptions(init.options),
  });

  if (!(credential instanceof PublicKeyCredential)) {
    throw new Error('Passkey registration was cancelled.');
  }

  await apiPost('/auth/passkeys/registration/verify', {
    challengeId: init.challengeId,
    credential: serializeCredential(credential),
    label: 'My passkey',
  });
}

export async function loginWithPasskey() {
  if (
    !window.isSecureContext ||
    !navigator.credentials?.get ||
    typeof PublicKeyCredential === 'undefined'
  ) {
    throw new Error(
      'This browser does not support passkeys. Use a recent browser over HTTPS.',
    );
  }

  const init = await apiPost('/auth/passkeys/authentication/options', {}, false);
  if (!init.options || typeof init.challengeId !== 'string') {
    throw new Error('The server returned invalid passkey authentication data.');
  }

  const credential = await navigator.credentials.get({
    publicKey: requestOptions(init.options),
  });

  if (!(credential instanceof PublicKeyCredential)) {
    throw new Error('Passkey sign-in was cancelled.');
  }

  const payload = await apiPost(
    '/auth/passkeys/authentication/verify',
    {
      challengeId: init.challengeId,
      credential: serializeCredential(credential),
    },
    false,
  );

  if (!payload.csrfToken || !payload.user || typeof payload.user !== 'object') {
    throw new Error('The API did not establish a valid passkey session.');
  }

  rememberCsrf(payload.csrfToken);
  return payload.user;
}

export async function listPasskeys() {
  const csrf = await csrfForApi();
  const response = await fetch(apiUrl('/graphql'), {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-CSRF-Token': csrf,
    },
    body: JSON.stringify({
      query: 'query { myPasskeys { credentialId friendlyCredentialName } }',
    }),
    cache: 'no-store',
    redirect: 'error',
  });

  const payload = await readApiPayload(response);
  if (!response.ok) throw apiError(payload, response.status);

  if (payload.errors?.length) {
    throw new Error(payload.errors[0]?.message || 'Could not retrieve passkeys.');
  }

  return Array.isArray(payload.data?.myPasskeys) ? payload.data.myPasskeys : [];
}

export async function deletePasskey(credentialId: string, email: string) {
  if (!credentialId || credentialId.length > 1024) {
    throw new Error('Invalid passkey identifier.');
  }

  await reauthenticateForSensitiveAction(email);
  const csrf = await csrfForApi();

  const response = await fetch(
    apiUrl(`/auth/passkeys/${encodeURIComponent(credentialId)}`),
    {
      method: 'DELETE',
      credentials: 'include',
      headers: {
        Accept: 'application/json',
        'X-CSRF-Token': csrf,
      },
      cache: 'no-store',
      redirect: 'error',
    },
  );

  if (!response.ok) {
    const payload = await readApiPayload(response);
    throw apiError(payload, response.status);
  }
}
