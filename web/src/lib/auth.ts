import {
  signUp, confirmSignUp, resendSignUpCode, signIn, confirmSignIn, signOut,
  fetchAuthSession, getCurrentUser,
  setUpTOTP, verifyTOTPSetup, fetchMFAPreference, updateMFAPreference
} from 'aws-amplify/auth';
import { config } from '../config';
import { rememberCsrf, clearCsrf, csrfForApi } from './graphql';

export const register = (email: string, handle: string, password: string) =>
  signUp({
    username: email,
    password,
    options: {
      userAttributes: {
        email,
        name: handle,
        updated_at: String(Math.floor(Date.now() / 1000)),
        'custom:handle': handle,
      },
    },
  });
export const confirmRegistration = (email:string, code:string) => confirmSignUp({username:email,confirmationCode:code});
export const resendRegistrationCode = (email:string) => resendSignUpCode({username:email});
export const login = (email:string,password:string) => signIn({username:email,password,options:{authFlowType:'USER_SRP_AUTH'}});
export const continueLogin = (challengeResponse:string) => confirmSignIn({challengeResponse});
export async function startPasswordReset(email:string) {
  return apiPost('/auth/password-recovery',{email},false);
}
export async function finishPasswordReset(email:string,code:string,newPassword:string) {
  return apiPut('/auth/password-recovery',{email,confirmationCode:code,newPassword});
}
export const logoutCognito = () => signOut({global:true});
export const getMfaState = () => fetchMFAPreference();
export async function startTotp() {
  const setup = await setUpTOTP();
  const uri = setup.getSetupUri('CTF-arisksec');
  return {uri:uri.href,sharedSecret:setup.sharedSecret};
}
export const verifyTotp = (code:string) => verifyTOTPSetup({code});
export const enableTotp = () => updateMFAPreference({totp:'PREFERRED'});

async function cognitoTokens() {
  const session = await fetchAuthSession();
  if (!session.tokens?.accessToken || !session.tokens?.idToken) throw new Error('Your sign-in session is missing. Please sign in again.');
  return {accessToken:session.tokens.accessToken.toString(),idToken:session.tokens.idToken.toString()};
}
async function apiPost(path:string,body:any,csrf=true) {
  const headers:Record<string,string>={'Content-Type':'application/json',Accept:'application/json'};
  if (csrf) headers['X-CSRF-Token']=await csrfForApi();
  const response=await fetch(`${config.apiBase}${path}`,{method:'POST',credentials:'include',headers,body:JSON.stringify(body)});
  const payload=await response.json().catch(()=>({}));
  if(!response.ok) throw new Error(payload.error||'The security request could not be completed.');
  return payload;
}
async function apiPut(path:string,body:any) {
  const headers:Record<string,string>={'Content-Type':'application/json',Accept:'application/json'};
  const response=await fetch(`${config.apiBase}${path}`,{method:'PUT',credentials:'include',headers,body:JSON.stringify(body)});
  if(response.status===204) return {ok:true};
  const payload=await response.json().catch(()=>({}));
  if(!response.ok) throw new Error(payload.error||'The security request could not be completed.');
  return payload;
}
export async function openBackendSession() {
  const payload=await apiPost('/auth/session',await cognitoTokens(),false);
  rememberCsrf(payload.csrfToken);
  return payload.user;
}
export async function restoreBackendSession() {
  const response=await fetch(`${config.apiBase}/auth/session`,{credentials:'include',headers:{Accept:'application/json'}});
  if(!response.ok){clearCsrf();return null;}
  const payload=await response.json(); rememberCsrf(payload.csrfToken||''); return payload.user??null;
}
export async function closeBackendSession() {
  const csrf = await csrfForApi();
  const response = await fetch(`${config.apiBase}/auth/session`, {
    method: 'DELETE', credentials: 'include',
    headers: { 'X-CSRF-Token': csrf, 'Content-Type': 'application/json' }
  });
  if (!response.ok) {
    // The Rails cookie is HttpOnly, so the browser cannot safely clear it
    // itself. Keep the UI signed in and report failure unless the server
    // confirms revocation of all local sessions.
    throw new Error('Secure sign-out could not be confirmed. Check your connection and retry.');
  }
  clearCsrf();
  await logoutCognito().catch(() => undefined);
}
export async function currentCognitoUser() { return getCurrentUser(); }

function fromB64Url(value:string):ArrayBuffer {
  const normalized=value.replace(/-/g,'+').replace(/_/g,'/');
  const padded=normalized+'='.repeat((4-normalized.length%4)%4);
  const binary=atob(padded); const bytes=new Uint8Array(binary.length);
  for(let i=0;i<binary.length;i++) bytes[i]=binary.charCodeAt(i);
  return bytes.buffer;
}
function toB64Url(value:ArrayBuffer):string {
  const bytes=new Uint8Array(value); let binary='';
  for(let i=0;i<bytes.byteLength;i++) binary+=String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}
function creationOptions(raw:any):PublicKeyCredentialCreationOptions {
  const options=raw as any;
  return {...options,challenge:fromB64Url(options.challenge),user:{...options.user,id:fromB64Url(options.user.id)},
    excludeCredentials:(options.excludeCredentials||[]).map((c:any)=>({...c,id:fromB64Url(c.id)}))} as PublicKeyCredentialCreationOptions;
}
function requestOptions(raw:any):PublicKeyCredentialRequestOptions {
  const options=raw as any;
  return {...options,challenge:fromB64Url(options.challenge),allowCredentials:(options.allowCredentials||[]).map((c:any)=>({...c,id:fromB64Url(c.id)}))} as PublicKeyCredentialRequestOptions;
}
function serializeCredential(credential:PublicKeyCredential) {
  const response=credential.response;
  const base:any={id:credential.id,rawId:toB64Url(credential.rawId),type:credential.type,clientExtensionResults:credential.getClientExtensionResults(),authenticatorAttachment:credential.authenticatorAttachment};
  if(response instanceof AuthenticatorAttestationResponse) return {...base,response:{attestationObject:toB64Url(response.attestationObject),clientDataJSON:toB64Url(response.clientDataJSON),transports:response.getTransports?.()||[]}};
  if(response instanceof AuthenticatorAssertionResponse) return {...base,response:{authenticatorData:toB64Url(response.authenticatorData),clientDataJSON:toB64Url(response.clientDataJSON),signature:toB64Url(response.signature),userHandle:response.userHandle?toB64Url(response.userHandle):null}};
  throw new Error('The authenticator returned an unsupported credential response.');
}
async function reauthenticateForSensitiveAction(email:string) {
  const password=window.prompt('Re-enter your account password to authorize this passkey change.');
  if(!password) throw new Error('Recent authentication is required.');
  await signOut({global:false}).catch(()=>undefined);
  let result:any=await signIn({username:email,password,options:{authFlowType:'USER_SRP_AUTH'}});
  let step=result.nextStep?.signInStep;
  if(step==='CONTINUE_SIGN_IN_WITH_MFA_SETUP_SELECTION' || step==='CONTINUE_SIGN_IN_WITH_MFA_SELECTION') {
    result=await confirmSignIn({challengeResponse:'TOTP'});
    step=result.nextStep?.signInStep;
  }
  if(step==='CONTINUE_SIGN_IN_WITH_TOTP_SETUP') {
    const setupUri=result.nextStep.totpSetupDetails.getSetupUri('CTF-arisksec').href;
    if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(setupUri).catch(()=>undefined);
    window.alert('TOTP setup is required. The authenticator setup URI was copied when clipboard access was available. Complete authenticator setup, then retry this action.');
    throw new Error('Enable TOTP MFA and sign in again before changing passkeys.');
  }
  if(step==='CONFIRM_SIGN_IN_WITH_TOTP_CODE') {
    const code=window.prompt('Enter the current six-digit authenticator code.');
    if(!code) throw new Error('TOTP verification is required.');
    result=await confirmSignIn({challengeResponse:code.trim()});
  }
  if(!result.isSignedIn) throw new Error('Complete Cognito reauthentication before changing passkeys.');
  await apiPost('/auth/reauthenticate',await cognitoTokens(),true);
}

export async function addPasskey(email:string) {
  if(!navigator.credentials?.create) throw new Error('This browser does not support passkeys. Use a recent browser over HTTPS.');
  await reauthenticateForSensitiveAction(email);
  const init=await apiPost('/auth/passkeys/registration/options',{});
  const credential=await navigator.credentials.create({publicKey:creationOptions(init.options)});
  if(!(credential instanceof PublicKeyCredential)) throw new Error('Passkey registration was cancelled.');
  await apiPost('/auth/passkeys/registration/verify',{challengeId:init.challengeId,credential:serializeCredential(credential),label:'My passkey'});
}
export async function loginWithPasskey() {
  if(!navigator.credentials?.get) throw new Error('This browser does not support passkeys. Use a recent browser over HTTPS.');
  const init=await apiPost('/auth/passkeys/authentication/options',{},false);
  const credential=await navigator.credentials.get({publicKey:requestOptions(init.options)});
  if(!(credential instanceof PublicKeyCredential)) throw new Error('Passkey sign-in was cancelled.');
  const payload=await apiPost('/auth/passkeys/authentication/verify',{challengeId:init.challengeId,credential:serializeCredential(credential)},false);
  rememberCsrf(payload.csrfToken);
  return payload.user;
}
export async function listPasskeys() {
  const csrf=await csrfForApi();
  const response=await fetch(`${config.apiBase}/graphql`,{method:'POST',credentials:'include',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({query:'query { myPasskeys { credentialId friendlyCredentialName } }'})});
  if(!response.ok)return [];
  const payload=await response.json(); if(payload.errors?.length) throw new Error(payload.errors[0].message);
  return payload.data.myPasskeys||[];
}
export async function deletePasskey(credentialId:string,email:string) {
  await reauthenticateForSensitiveAction(email);
  const csrf=await csrfForApi();
  const response=await fetch(`${config.apiBase}/auth/passkeys/${encodeURIComponent(credentialId)}`,{method:'DELETE',credentials:'include',headers:{'X-CSRF-Token':csrf}});
  if(!response.ok){const data=await response.json().catch(()=>({}));throw new Error(data.error||'Could not remove passkey.');}
}
