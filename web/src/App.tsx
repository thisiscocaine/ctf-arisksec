import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import QRCode from 'qrcode';
import {
  ArrowRight, Award, BadgeCheck, BookOpen, ChevronRight, CircleHelp,
  Code2, Cpu, FileBadge, Fingerprint, Globe2, KeyRound, LayoutDashboard,
  LockKeyhole, LogOut, Medal, Menu, Network, Radar, RefreshCw, Search, Shield,
  ShieldCheck, ShieldEllipsis, Smartphone, Trophy, UserRound, Upload, Play, Eye,
  Users, X, Zap
} from 'lucide-react';
import { isAuthConfigured } from './config';
import {
  addPasskey, closeBackendSession, confirmRegistration, continueLogin, deletePasskey,
  enableTotp, finishPasswordReset, getMfaState, login, loginWithPasskey,
  openBackendSession, register, resendRegistrationCode, restoreBackendSession,
  startPasswordReset, startTotp, verifyTotp
} from './lib/auth';
import { graphQL } from './lib/graphql';
import AnalyticsConsent from './components/AnalyticsConsent';
import TrainingCenter from './components/TrainingCenter';
import { trackPageView } from './lib/analytics';

type View = 'overview'|'training'|'events'|'arena'|'wasm'|'teams'|'rankings'|'hall'|'certificates'|'security'|'profile'|'organizer';
type User = {id:string;email:string;handle:string;role?:string};
type Challenge = {id:string;slug:string;title:string;category:string;difficulty:string;points:number;description:string;solved:boolean;attempts:number};
type Event = {id:string;slug:string;title:string;summary:string;status:string;startsAt?:string;endsAt?:string;requiredChallenges:number;completedChallenges:number;registered:boolean};
type Team = {id:string;name:string;memberCount:number;isOwner:boolean};
type Dashboard = {me:User;points:number;solves:number;rank:number;eventsPlayed:number;certificates:number;events:Event[];myTeam:Team|null;leaderboard:Array<{rank:number;handle:string;points:number;solves:number}>;hallOfFame:Array<{rank:number;handle:string;points:number;completedEvents:number}>;certificatesList:Array<{id:string;uuid:string;eventTitle:string;issuedAt:string;verificationUrl:string;credlyStatus:string}>;mfa:{totpEnabled:boolean};passkeys:Array<{credentialId:string;friendlyCredentialName?:string}>};

const NAV: Array<{id:View;label:string;icon:any}> = [
  {id:'overview',label:'Overview',icon:LayoutDashboard},{id:'training',label:'Training center',icon:BookOpen},{id:'events',label:'CTF events',icon:Globe2},
  {id:'arena',label:'Challenge arena',icon:Radar},{id:'wasm',label:'WASM lab',icon:Code2},{id:'teams',label:'Teams',icon:Users},{id:'rankings',label:'Rankings',icon:Trophy},
  {id:'hall',label:'Hall of Fame',icon:Medal},{id:'certificates',label:'Certificates',icon:FileBadge},
  {id:'security',label:'Account security',icon:ShieldCheck},{id:'profile',label:'Profile',icon:UserRound}
];
const DASHBOARD_QUERY = `query Dashboard { dashboard { me { id email handle role } points solves rank eventsPlayed certificates passkeys { credentialId friendlyCredentialName } events { id slug title summary status startsAt endsAt requiredChallenges completedChallenges registered } myTeam { id name memberCount isOwner } leaderboard { rank handle points solves } hallOfFame { rank handle points completedEvents } certificatesList { id uuid eventTitle issuedAt verificationUrl credlyStatus } } }`;
const EVENT_CHALLENGES_QUERY = `query EventChallenges($eventSlug:String!) { challenges(eventSlug:$eventSlug) { id slug title category difficulty points description solved attempts } }`;

const PENDING_SIGNUP_HANDLE_KEY = 'ctf-arisksec.pending-signup-handle';
const HANDLE_PATTERN = /^[A-Za-z0-9_-]{3,24}$/;

function readPendingSignupHandle(): string {
  try {
    const value = window.sessionStorage.getItem(PENDING_SIGNUP_HANDLE_KEY) || '';
    return HANDLE_PATTERN.test(value) ? value : '';
  } catch {
    return '';
  }
}

function storePendingSignupHandle(handle: string): void {
  try {
    window.sessionStorage.setItem(PENDING_SIGNUP_HANDLE_KEY, handle);
  } catch {
    // Verification form still allows the user to enter the handle manually.
  }
}

function clearPendingSignupHandle(): void {
  try {
    window.sessionStorage.removeItem(PENDING_SIGNUP_HANDLE_KEY);
  } catch {
    // No action required when browser storage is unavailable.
  }
}

export default function App() {
  const [view,setView] = useState<View>('overview');
  const [user,setUser] = useState<User|null>(null);
  const [data,setData] = useState<Dashboard|null>(null);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [success,setSuccess] = useState('');
  const [mobileNav,setMobileNav] = useState(false);
  const [selectedEvent,setSelectedEvent] = useState<string>('');
  const [eventChallenges,setEventChallenges] = useState<Challenge[]>([]);
  const [selectedChallenge,setSelectedChallenge] = useState<Challenge|null>(null);
  const [flag,setFlag] = useState('');
  const [authTab,setAuthTab] = useState<'login'|'register'|'recover'>(() =>
    readPendingSignupHandle() ? 'register' : 'login'
  );
  const [authEmail,setAuthEmail] = useState('');
  const [authPassword,setAuthPassword] = useState('');
  const [handle,setHandle] = useState<string>(() => readPendingSignupHandle());
  const [code,setCode] = useState('');
  const [resetCode,setResetCode] = useState('');
  const [newPassword,setNewPassword] = useState('');
  const [authStep,setAuthStep] = useState(() =>
    readPendingSignupHandle() ? 'CONFIRM_SIGN_UP' : ''
  );
  const [challengeOptions,setChallengeOptions] = useState<string[]>([]);
  const [challengeSelection,setChallengeSelection] = useState('');
  const [signInTotpQr,setSignInTotpQr] = useState('');
  const [signInTotpUri,setSignInTotpUri] = useState('');
  const [signInNewPassword,setSignInNewPassword] = useState('');
  const [resetStep,setResetStep] = useState(false);
  const [totpUri,setTotpUri] = useState('');
  const [totpQr,setTotpQr] = useState('');
  const [totpCode,setTotpCode] = useState('');
  const [passkeys,setPasskeys] = useState<Array<{credentialId:string;friendlyCredentialName?:string}>>([]);
  const [mobileSearch,setMobileSearch] = useState('');
  const [createdInvite,setCreatedInvite] = useState('');

  const notify = (message:string, ok=false) => { setError(ok?'':message); setSuccess(ok?message:''); };
  const refresh = useCallback(async () => {
    const payload = await graphQL<{ dashboard: Dashboard }>(DASHBOARD_QUERY);
    if (!payload?.dashboard?.me) {
      throw new Error('The API returned an incomplete account profile.');
    }

    let mfa = { totpEnabled: false };
    try {
      const state: any = await getMfaState();
      mfa = {
        totpEnabled: Boolean(
          state?.enabled?.includes?.('TOTP') || state?.preferred === 'TOTP'
        ),
      };
    } catch {
      // MFA preferences are optional and must not block a valid session.
    }

    const keys = Array.isArray(payload.dashboard.passkeys)
      ? payload.dashboard.passkeys
      : [];
    const dashboard = { ...payload.dashboard, mfa, passkeys: keys };

    setData(dashboard);
    setUser(dashboard.me);
    setPasskeys(keys);

    if (!selectedEvent && payload.dashboard.events?.length) {
      setSelectedEvent(payload.dashboard.events[0].slug);
    }

    return dashboard;
  }, [selectedEvent]);

  const finishAuth = useCallback(async () => {
    setBusy(true);
    setError('');

    try {
      await openBackendSession();
      await refresh();

      setAuthStep('');
      setCode('');
      setChallengeOptions([]);
      setChallengeSelection('');
      setSignInTotpQr('');
      setSignInTotpUri('');
      setSignInNewPassword('');
      setAuthPassword('');
      setSuccess('Secure session created. Welcome to CTF-arisksec.');
    } catch (error: any) {
      // Do not leave a half-authenticated browser state if API provisioning fails.
      setUser(null);
      setData(null);
      await closeBackendSession().catch(() => undefined);
      throw new Error(
        error?.message || 'Could not establish your secure platform session.'
      );
    } finally {
      setBusy(false);
    }
  }, [refresh]);

  useEffect(()=>{ (async()=>{ try { const u=await restoreBackendSession(); if(u){setUser(u); await refresh();} } catch { /* remain signed out */ } })(); },[refresh]);
  useEffect(()=>{ if(success){const t=setTimeout(()=>setSuccess(''),5000);return()=>clearTimeout(t);} },[success]);
  const event = useMemo(()=>data?.events?.find(e=>e.slug===selectedEvent)||data?.events?.[0], [data,selectedEvent]);
  const loadEventChallenges = useCallback(async () => { if (!selectedEvent) { setEventChallenges([]); return; } const payload = await graphQL<{challenges:Challenge[]}>(EVENT_CHALLENGES_QUERY,{eventSlug:selectedEvent}); setEventChallenges(payload.challenges||[]); },[selectedEvent]);
  useEffect(()=>{ if (user && selectedEvent) { loadEventChallenges().catch(e=>setError(e.message)); } },[user?.id,selectedEvent,loadEventChallenges]);
  const visibleChallenges = useMemo(()=> eventChallenges.filter(c=>!mobileSearch || `${c.title} ${c.category} ${c.difficulty}`.toLowerCase().includes(mobileSearch.toLowerCase())),[eventChallenges,mobileSearch]);

  function clearSignInChallenge() {
    setAuthStep('');
    setCode('');
    setChallengeOptions([]);
    setChallengeSelection('');
    setSignInTotpQr('');
    setSignInTotpUri('');
    setSignInNewPassword('');
  }

  async function applySignInResult(result: any) {
    if (result?.isSignedIn) {
      clearSignInChallenge();
      await finishAuth();
      return;
    }

    const next = result?.nextStep;
    const step = String(next?.signInStep || '');

    if (!step) {
      throw new Error('Cognito did not return a supported sign-in step.');
    }

    setAuthStep(step);
    setCode('');
    setChallengeSelection('');
    setSignInNewPassword('');
    setSignInTotpQr('');
    setSignInTotpUri('');

    if (
      step === 'CONTINUE_SIGN_IN_WITH_MFA_SELECTION' ||
      step === 'CONTINUE_SIGN_IN_WITH_MFA_SETUP_SELECTION' ||
      step === 'CONTINUE_SIGN_IN_WITH_FIRST_FACTOR_SELECTION'
    ) {
      const rawOptions = Array.isArray(next.allowedMFATypes)
        ? next.allowedMFATypes
        : Array.isArray(next.availableChallenges)
          ? next.availableChallenges
          : [];

      const options = rawOptions
        .map((item: any) => {
          if (typeof item === 'string') return item;
          if (typeof item?.type === 'string') return item.type;
          if (typeof item?.challengeName === 'string') return item.challengeName;
          return '';
        })
        .filter((item: string) => /^[A-Z0-9_]+$/.test(item));

      setChallengeOptions(options);
      setChallengeSelection(options[0] || '');

      if (!options.length) {
        setError(
          'Cognito requires an authentication method selection but did not provide any available methods. Check the User Pool MFA and app-client configuration.'
        );
        return;
      }
    } else {
      setChallengeOptions([]);
    }

    if (step === 'CONTINUE_SIGN_IN_WITH_TOTP_SETUP') {
      const setupDetails = next?.totpSetupDetails;

      if (!setupDetails || typeof setupDetails.getSetupUri !== 'function') {
        throw new Error('Cognito did not provide TOTP setup details.');
      }

      const setupUri = setupDetails.getSetupUri('CTF-arisksec').href;
      const qr = await QRCode.toDataURL(setupUri, {
        width: 220,
        margin: 1,
        color: { dark: '#b9f6c8', light: '#18251e' },
      });

      // Keep the setup URI/QR only in component memory; never persist or log it.
      setSignInTotpUri(setupUri);
      setSignInTotpQr(qr);
    }

    if (step === 'RESET_PASSWORD') {
      setAuthTab('recover');
      setAuthStep('');
      setResetStep(false);
      setSuccess(
        'This account requires a password reset. Use the recovery form to request a fresh code.'
      );
      return;
    }

    setSuccess('Additional authentication is required to finish sign-in.');
  }

  async function onRegister(e: FormEvent) {
    e.preventDefault();

    const signupHandle = handle.trim();
    if (!HANDLE_PATTERN.test(signupHandle)) {
      setError(
        'Handle must be 3–24 characters and contain only letters, numbers, underscores or hyphens.'
      );
      return;
    }

    setBusy(true);
    setError('');
    setSuccess('');

    try {
      const result: any = await register(
        authEmail.trim(),
        signupHandle,
        authPassword
      );
      const nextStep = String(result?.nextStep?.signUpStep || '');

      setHandle(signupHandle);
      if (nextStep === 'CONFIRM_SIGN_UP') {
        storePendingSignupHandle(signupHandle);
        setAuthStep(nextStep);
        setSuccess(
          'Account created. Check your email for the verification code.'
        );
      } else {
        clearPendingSignupHandle();
        setAuthStep('');
        setSuccess('Account registration completed. You can now sign in.');
        setAuthTab('login');
        setAuthPassword('');
      }
    } catch (err: any) {
      const errorName = String(err?.name || err?.constructor?.name || '');
      if (errorName === 'UsernameExistsException') {
        setError(
          'That handle is already registered. For an unverified account, choose “Already registered? Verify email” and enter the original handle.'
        );
      } else {
        setError(err?.message || 'Account registration failed.');
      }
    } finally {
      setBusy(false);
    }
  }

  async function onConfirmRegister(e: FormEvent) {
    e.preventDefault();

    const signupHandle = (handle.trim() || readPendingSignupHandle()).trim();
    if (!HANDLE_PATTERN.test(signupHandle)) {
      setError('Enter the original display handle used when creating this account.');
      return;
    }

    setBusy(true);
    setError('');
    setSuccess('');

    try {
      await confirmRegistration(signupHandle, code);
      clearPendingSignupHandle();
      setHandle(signupHandle);
      setCode('');
      setAuthPassword('');
      notify('Email confirmed. You can now sign in.', true);
      setAuthTab('login');
      setAuthStep('');
    } catch (err: any) {
      setError(err?.message || 'Email verification failed.');
    } finally {
      setBusy(false);
    }
  }

  async function onResendRegistrationCode() {
    const signupHandle = (handle.trim() || readPendingSignupHandle()).trim();
    if (!HANDLE_PATTERN.test(signupHandle)) {
      setError('Enter the original display handle used when creating this account.');
      return;
    }

    setBusy(true);
    setError('');
    setSuccess('');

    try {
      await resendRegistrationCode(signupHandle);
      setHandle(signupHandle);
      storePendingSignupHandle(signupHandle);
      setSuccess('A new verification code has been sent to your email.');
    } catch (err: any) {
      setError(err?.message || 'Could not resend the verification code.');
    } finally {
      setBusy(false);
    }
  }

  async function onLogin(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setSuccess('');
    clearSignInChallenge();

    try {
      const result: any = await login(authEmail, authPassword);
      await applySignInResult(result);
    } catch (err: any) {
      const errorName = String(err?.name || err?.constructor?.name || '');

      if (errorName === 'UserNotConfirmedException') {
        setAuthTab('register');
        setAuthStep('CONFIRM_SIGN_UP');
        setSuccess(
          'This account still needs email verification. Enter the original display handle and request a verification code.'
        );
      } else {
        setError(err?.message || 'Sign-in could not be completed.');
      }
    } finally {
      setBusy(false);
    }
  }

  async function onChallengeSignIn(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setSuccess('');

    try {
      let challengeResponse = '';

      if (
        authStep === 'CONTINUE_SIGN_IN_WITH_MFA_SELECTION' ||
        authStep === 'CONTINUE_SIGN_IN_WITH_MFA_SETUP_SELECTION' ||
        authStep === 'CONTINUE_SIGN_IN_WITH_FIRST_FACTOR_SELECTION'
      ) {
        if (!challengeOptions.includes(challengeSelection)) {
          throw new Error('Select one of the authentication methods provided by Cognito.');
        }
        challengeResponse = challengeSelection;
      } else if (authStep === 'CONTINUE_SIGN_IN_WITH_EMAIL_SETUP') {
        challengeResponse = authEmail.trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(challengeResponse)) {
          throw new Error('Enter a valid email address to continue email MFA setup.');
        }
      } else if (authStep === 'CONFIRM_SIGN_IN_WITH_NEW_PASSWORD_REQUIRED') {
        if (signInNewPassword.length < 15 || signInNewPassword.length > 128) {
          throw new Error('Use a new passphrase between 15 and 128 characters.');
        }
        challengeResponse = signInNewPassword;
      } else if (authStep === 'CONFIRM_SIGN_IN_WITH_PASSWORD') {
        if (!authPassword) throw new Error('Enter your account password.');
        challengeResponse = authPassword;
      } else {
        challengeResponse = code.trim();
        if (!challengeResponse) {
          throw new Error('Enter the verification response requested by Cognito.');
        }
        if (
          authStep === 'CONFIRM_SIGN_IN_WITH_TOTP_CODE' &&
          !/^[0-9]{6}$/.test(challengeResponse)
        ) {
          throw new Error('Enter the six-digit authenticator code.');
        }
        if (
          (authStep === 'CONFIRM_SIGN_IN_WITH_EMAIL_CODE' ||
            authStep === 'CONFIRM_SIGN_IN_WITH_SMS_CODE') &&
          !/^[0-9]{4,10}$/.test(challengeResponse)
        ) {
          throw new Error('Enter the numeric one-time code sent to you.');
        }
      }

      const result: any = await continueLogin(challengeResponse);
      await applySignInResult(result);
    } catch (err: any) {
      setError(err?.message || 'The sign-in challenge could not be completed.');
    } finally {
      setBusy(false);
    }
  }

  async function onPasskey(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setSuccess('');

    try {
      await loginWithPasskey();
      await refresh();
      setSuccess('Passkey verified. Secure session established.');
    } catch (err: any) {
      await closeBackendSession().catch(() => undefined);
      setUser(null);
      setData(null);
      setError(err?.message || 'Passkey sign-in could not be completed.');
    } finally {
      setBusy(false);
    }
  }

  async function onRecover(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setSuccess('');

    try {
      await startPasswordReset(authEmail);
      setResetCode('');
      setNewPassword('');
      setResetStep(true);
      // Keep the response generic so the UI does not reveal whether an account exists.
      setSuccess(
        'If an account exists for that address, a recovery code will be sent.'
      );
    } catch (err: any) {
      const message = String(err?.message || '');
      setError(
        err?.name === 'TypeError' || /failed to fetch|networkerror/i.test(message)
          ? 'Password recovery is not reachable. The CTF-arisksec API must be deployed and accessible before password recovery can work.'
          : message || 'Password recovery could not be started.'
      );
    } finally {
      setBusy(false);
    }
  }

  async function onReset(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setSuccess('');

    try {
      await finishPasswordReset(authEmail, resetCode, newPassword);
      setResetStep(false);
      setResetCode('');
      setNewPassword('');
      setAuthPassword('');
      setAuthTab('login');
      setSuccess('Password updated. Sign in with your new password.');
    } catch (err: any) {
      setError(err?.message || 'Password recovery could not be completed.');
    } finally {
      setBusy(false);
    }
  }

  async function onTotpSetup(){setBusy(true);setError('');try{const setup=await startTotp();setTotpUri(setup.uri);setTotpQr(await QRCode.toDataURL(setup.uri,{width:220,margin:1,color:{dark:'#b9f6c8',light:'#18251e'}}));}catch(e:any){setError(e.message);}finally{setBusy(false);}}
  async function onTotpVerify(e:FormEvent){e.preventDefault();setBusy(true);try{await verifyTotp(totpCode);await enableTotp();setTotpUri('');setTotpCode('');notify('Authenticator app is now enabled as your preferred second factor.',true);await refresh();}catch(e:any){setError(e.message);}finally{setBusy(false);}}
  async function onAddPasskey(){setBusy(true);try{await addPasskey(user?.email||'');notify('Passkey added to your account.',true);await refresh();}catch(e:any){setError(e.message);}finally{setBusy(false);}}
  async function onDeletePasskey(id:string){setBusy(true);try{await deletePasskey(id,user?.email||'');await refresh();notify('Passkey removed.',true);}catch(e:any){setError(e.message);}finally{setBusy(false);}}
  async function onLogout(){setBusy(true);setError('');try{await closeBackendSession();setUser(null);setData(null);setView('overview');notify('You have been signed out.',true);}catch(e:any){notify(e.message||'Secure sign-out could not be confirmed. Retry.');}finally{setBusy(false);}}
  async function onSubmitFlag(e:FormEvent){e.preventDefault();if(!selectedChallenge || !event)return;setBusy(true);try{const r:any=await graphQL<{submitFlag:{result:{correct:boolean;alreadySolved:boolean;points:number;eventCompleted:boolean;certificateId?:string;message:string}}}>(`mutation SubmitFlag($eventSlug:String!,$challengeId:ID!,$flag:String!){submitFlag(eventSlug:$eventSlug,challengeId:$challengeId,flag:$flag){result{correct alreadySolved points eventCompleted certificateId message}}}`,{eventSlug:event.slug,challengeId:selectedChallenge.id,flag});const result=r.submitFlag.result;notify(result.message,!!result.correct);setFlag('');setSelectedChallenge(null);await refresh();await loadEventChallenges();if(result.eventCompleted)notify('All required challenges solved. Your certificate is ready!',true);}catch(e:any){setError(e.message);}finally{setBusy(false);}}

  useEffect(() => {
    const pageTitle = user ? (NAV.find((item) => item.id === view)?.label || 'Overview') : 'Global Cybersecurity CTF Platform';
    const description = 'CTF-arisksec is an advanced cybersecurity competition platform for web security, cloud, reverse engineering, cryptography and post-quantum research challenges.';
    document.title = user ? `${pageTitle} | CTF-arisksec` : 'CTF-arisksec | Global Cyber Arena';
    const descriptionMeta = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    if (descriptionMeta) descriptionMeta.content = description;
    // Do not send authenticated dashboard/organizer navigation to analytics.
    if (!user) trackPageView('/', document.title);
  }, [user, view]);

  if (!user) return <><AuthLayout
    error={error}
    success={success}
    setError={setError}
    setSuccess={setSuccess}
    authTab={authTab}
    setAuthTab={setAuthTab}
    setAuthStep={setAuthStep}
    email={authEmail}
    setEmail={setAuthEmail}
    password={authPassword}
    setPassword={setAuthPassword}
    handle={handle}
    setHandle={setHandle}
    code={code}
    setCode={setCode}
    resetCode={resetCode}
    setResetCode={setResetCode}
    newPassword={newPassword}
    setNewPassword={setNewPassword}
    authStep={authStep}
    resetStep={resetStep}
    setResetStep={setResetStep}
    busy={busy}
    challengeOptions={challengeOptions}
    challengeSelection={challengeSelection}
    setChallengeSelection={setChallengeSelection}
    signInTotpQr={signInTotpQr}
    signInTotpUri={signInTotpUri}
    signInNewPassword={signInNewPassword}
    setSignInNewPassword={setSignInNewPassword}
    clearSignInChallenge={clearSignInChallenge}
    onRegister={onRegister}
    onLogin={onLogin}
    onConfirmRegister={onConfirmRegister}
    onResendRegistrationCode={onResendRegistrationCode}
    onChallengeSignIn={onChallengeSignIn}
    onPasskey={onPasskey}
    onRecover={onRecover}
    onReset={onReset}
  /><AnalyticsConsent publicPage /></>;

  return <><div className="shell">
    <aside className={`sidebar ${mobileNav?'open':''}`}>
      <div className="brand"><div className="brand-mark"><ShieldCheck size={23}/></div><div><b>CTF-arisksec</b><span>GLOBAL CYBER ARENA</span></div><button className="mobile-close" onClick={()=>setMobileNav(false)}><X/></button></div>
      <div className="workspace-label">WORKSPACE</div>
      <nav className="main-nav">{NAV.map(item=>{const Icon=item.icon;return <button key={item.id} className={`nav-item ${view===item.id?'active':''}`} onClick={()=>{setView(item.id);setMobileNav(false);}}><Icon size={17}/><span>{item.label}</span>{item.id==='hall'&&<span className="nav-dot"/>}</button>;})}{user.role==='admin'&&<button className={`nav-item ${view==='organizer'?'active':''}`} onClick={()=>{setView('organizer');setMobileNav(false);}}><ShieldEllipsis size={17}/><span>Organizer studio</span></button>}</nav>
      <div className="sidebar-bottom"><div className="secure-card"><div className="secure-icon"><Shield size={17}/></div><b>Protected session</b><span>HttpOnly cookie · CSRF checks</span><small><i/> Server-side authorization</small></div><button className="profile-mini" onClick={()=>setView('profile')}><span className="avatar">{user.handle?.slice(0,1).toUpperCase()}</span><span><b>{user.handle}</b><small>{user.role||'COMPETITOR'}</small></span><ChevronRight size={16}/></button></div>
    </aside>
    <main className="main-area">
      <header className="topbar"><button className="menu-toggle" onClick={()=>setMobileNav(!mobileNav)}><Menu/></button><div className="breadcrumb">CTF-arisksec <ChevronRight size={14}/> <span>{NAV.find(n=>n.id===view)?.label}</span></div><div className="top-actions"><div className="status-pill"><i/> SECURE SESSION</div><button className="icon-button" title="Refresh data" onClick={()=>refresh()}><RefreshCw size={17}/></button><button className="icon-button logout" title="Sign out" onClick={onLogout}><LogOut size={17}/></button></div></header>
      <div className="page-wrap">
        {(error||success)&&<div className={`toast ${error?'toast-error':'toast-success'}`}>{error||success}<button onClick={()=>{setError('');setSuccess('');}}><X size={15}/></button></div>}
        {view==='overview'&&<Overview data={data} user={user} setView={setView} setSelectedEvent={setSelectedEvent}/>}
        {view==='training'&&<TrainingCenter onOpenWasm={()=>setView('wasm')}/>} 
        {view==='events'&&<EventsView events={data?.events||[]} setSelectedEvent={setSelectedEvent} setView={setView} onRegister={async (slug:string)=>{try{await graphQL(`mutation Register($eventSlug:String!){registerForEvent(eventSlug:$eventSlug){id}}`,{eventSlug:slug});await refresh();notify('You are registered for this event.',true);}catch(e:any){notify(e.message);}}}/>}
        {view==='arena'&&<ArenaView event={event} challenges={visibleChallenges} search={mobileSearch} setSearch={setMobileSearch} onOpen={setSelectedChallenge}/>}
        {view==='wasm'&&<WasmLabView />}
        {view==='teams'&&<TeamsView team={data?.myTeam||null} busy={busy} inviteCode={createdInvite} onCreate={async (name:string)=>{setBusy(true);try{const r:any=await graphQL(`mutation CreateTeam($name:String!){createTeam(name:$name){team{id name memberCount isOwner} inviteCode}}`,{name});setCreatedInvite(r.createTeam.inviteCode);await refresh();notify('Team created. Copy your one-time invitation code.',true);}catch(e:any){notify(e.message);}finally{setBusy(false);}}} onJoin={async (inviteCode:string)=>{setBusy(true);try{await graphQL(`mutation JoinTeam($inviteCode:String!){joinTeam(inviteCode:$inviteCode){id name memberCount isOwner}}`,{inviteCode});await refresh();notify('You joined the team.',true);}catch(e:any){notify(e.message);}finally{setBusy(false);}}}/>}
        {view==='rankings'&&<RankingsView rows={data?.leaderboard||[]}/>}
        {view==='hall'&&<HallView rows={data?.hallOfFame||[]}/>}
        {view==='certificates'&&<CertificatesView rows={data?.certificatesList||[]}/>}
        {view==='security'&&<SecurityView totpEnabled={!!data?.mfa?.totpEnabled} passkeys={passkeys} busy={busy} qr={totpQr} showTotp={!!totpUri} totpCode={totpCode} setTotpCode={setTotpCode} onSetup={onTotpSetup} onVerify={onTotpVerify} onAddPasskey={onAddPasskey} onDeletePasskey={onDeletePasskey}/>}
        {view==='profile'&&<ProfileView user={user} data={data} onLogout={onLogout}/>}{view==='organizer'&&user.role==='admin'&&<OrganizerView/>}
      </div>
      <footer className="footer"><span>© {new Date().getFullYear()} CTF-arisksec</span><span>Built for advanced security learning and fair competition</span><a href="/security.html">Security</a><a href="/privacy.html">Privacy</a><a href="/about.html">About</a></footer>
    </main>
    {selectedChallenge&&<div className="modal-backdrop" onClick={()=>setSelectedChallenge(null)}><section className="challenge-modal" onClick={e=>e.stopPropagation()}><button className="modal-close" onClick={()=>setSelectedChallenge(null)}><X/></button><div className="eyebrow">CHALLENGE BRIEF</div><div className="modal-title-row"><h2>{selectedChallenge.title}</h2><span className={`difficulty ${selectedChallenge.difficulty.toLowerCase()}`}>{selectedChallenge.difficulty}</span></div><p className="muted">{selectedChallenge.description}</p><div className="challenge-meta"><span>{selectedChallenge.category}</span><span>{selectedChallenge.points} points</span><span>{selectedChallenge.attempts} attempts</span></div><form onSubmit={onSubmitFlag} className="flag-form"><label htmlFor="flag">Submit challenge flag</label><input id="flag" value={flag} onChange={e=>setFlag(e.target.value)} autoComplete="off" required placeholder="CTF{your_verified_solution}"/><button className="primary-button" disabled={busy}>{busy?'Checking…':'Submit flag'} <ArrowRight size={17}/></button></form><p className="tiny-note">Flags are verified server-side. Never include secrets or personal information in a submission.</p></section></div>}
  </div><AnalyticsConsent /></>;
}

function AuthLayout(p: any) {
  const {
    error,
    success,
    setError,
    setSuccess,
    authTab,
    setAuthTab,
    setAuthStep,
    email,
    setEmail,
    password,
    setPassword,
    handle,
    setHandle,
    code,
    setCode,
    resetCode,
    setResetCode,
    newPassword,
    setNewPassword,
    authStep,
    resetStep,
    setResetStep,
    busy,
    challengeOptions,
    challengeSelection,
    setChallengeSelection,
    signInTotpQr,
    signInTotpUri,
    signInNewPassword,
    setSignInNewPassword,
    clearSignInChallenge,
    onRegister,
    onLogin,
    onConfirmRegister,
    onResendRegistrationCode,
    onChallengeSignIn,
    onPasskey,
    onRecover,
    onReset,
  } = p;

  const challenge = String(authStep || '');
  const isSignupConfirmation =
    authTab === 'register' && challenge === 'CONFIRM_SIGN_UP';

  const isMfaSelection =
    challenge === 'CONTINUE_SIGN_IN_WITH_MFA_SELECTION' ||
    challenge === 'CONTINUE_SIGN_IN_WITH_MFA_SETUP_SELECTION' ||
    challenge === 'CONTINUE_SIGN_IN_WITH_FIRST_FACTOR_SELECTION';

  const isTotpSetup = challenge === 'CONTINUE_SIGN_IN_WITH_TOTP_SETUP';
  const isEmailSetup = challenge === 'CONTINUE_SIGN_IN_WITH_EMAIL_SETUP';
  const isNewPassword =
    challenge === 'CONFIRM_SIGN_IN_WITH_NEW_PASSWORD_REQUIRED';
  const isPasswordConfirmation =
    challenge === 'CONFIRM_SIGN_IN_WITH_PASSWORD';

  const isTotpCode = challenge === 'CONFIRM_SIGN_IN_WITH_TOTP_CODE';
  const isEmailCode = challenge === 'CONFIRM_SIGN_IN_WITH_EMAIL_CODE';
  const isSmsCode = challenge === 'CONFIRM_SIGN_IN_WITH_SMS_CODE';
  const challengeLabel = isTotpCode || isTotpSetup
    ? 'Authenticator code'
    : isEmailCode
      ? 'Email verification code'
      : isSmsCode
        ? 'SMS verification code'
        : 'Verification response';

  const challengeInputIsNumeric =
    isTotpCode || isTotpSetup || isEmailCode || isSmsCode;

  const challengeOptionLabel = (value: string) => {
    const labels: Record<string, string> = {
      TOTP: 'Authenticator app (TOTP)',
      EMAIL: 'Email one-time code',
      SMS: 'SMS one-time code',
      EMAIL_OTP: 'Email one-time code',
      SMS_OTP: 'SMS one-time code',
      PASSWORD: 'Password',
      PASSWORD_SRP: 'Password (SRP)',
      WEB_AUTHN: 'Security key / passkey',
    };
    return labels[value] || value.replace(/_/g, ' ');
  };

  function switchTab(tab: 'login' | 'register' | 'recover') {
    clearSignInChallenge();
    setResetStep(false);
    setResetCode('');
    setNewPassword('');
    setAuthTab(tab);

    if (tab === 'register') {
      const pendingHandle = readPendingSignupHandle();
      if (pendingHandle) {
        setHandle(pendingHandle);
        setAuthStep('CONFIRM_SIGN_UP');
      }
    }
  }

  return (
    <div className="auth-shell">
      <div className="auth-left">
        <div className="auth-brand">
          <div className="brand-mark"><ShieldCheck size={25}/></div>
          <div><b>CTF-arisksec</b><span>GLOBAL CYBER ARENA</span></div>
        </div>

        <div className="auth-hero">
          <div className="eyebrow">
            <span className="eyebrow-dot"/> ADVANCED SECURITY COMPETITION
          </div>
          <h1>Prove your<br/><em>craft.</em> Earn your<br/>place in history.</h1>
          <p>
            A research-grade CTF platform built for curious minds, rigorous
            security engineering and verifiable achievement.
          </p>

          <div className="seo-intro">
            <h2>Advanced cybersecurity challenges</h2>
            <p>
              Explore web application security, cloud security, reverse engineering,
              applied cryptography, post-quantum cryptography and digital forensics
              in controlled capture-the-flag competitions. Solve evidence-based
              challenges, build practical security skills and earn verifiable credentials.
            </p>
            <div>
              <a href="/about.html">About the platform</a>
              <a href="/security.html">Security policy</a>
              <a href="/privacy.html">Privacy notice</a>
            </div>
          </div>

          <div className="auth-points">
            <div><ShieldCheck/><span><b>Security-first identity</b><small>Passkeys, authenticator MFA and protected sessions</small></span></div>
            <div><Cpu/><span><b>Advanced research tracks</b><small>Cloud, binary, cryptography, PQC and AI security</small></span></div>
            <div><Award/><span><b>Verifiable credentials</b><small>Achievement records and portable digital badges</small></span></div>
          </div>
        </div>

        <div className="auth-footer">
          © {new Date().getFullYear()} CTF-arisksec · Compete responsibly
        </div>
      </div>

      <div className="auth-right">
        <div className="auth-card">
          <div className="auth-card-head">
            <div className="eyebrow">MEMBER ACCESS</div>
            <h2>
              {authTab === 'register'
                ? (isSignupConfirmation ? 'Verify your account' : 'Create your account')
                : authTab === 'recover'
                  ? 'Reset your password'
                  : 'Welcome back'}
            </h2>
            <p>
              {authTab === 'register'
                ? (isSignupConfirmation
                    ? 'Enter the original display handle and the code sent to your email.'
                    : 'Create a secure identity to enter the arena.')
                : authTab === 'recover'
                  ? 'Use your verified email address to recover account access.'
                  : 'Sign in to continue your research journey.'}
            </p>
          </div>

          <div className="auth-tabs">
            <button
              className={authTab === 'login' ? 'selected' : ''}
              onClick={() => switchTab('login')}
              type="button"
            >
              Sign in
            </button>
            <button
              className={authTab === 'register' ? 'selected' : ''}
              onClick={() => switchTab('register')}
              type="button"
            >
              Create account
            </button>
            <button
              className={authTab === 'recover' ? 'selected' : ''}
              onClick={() => switchTab('recover')}
              type="button"
            >
              Recover
            </button>
          </div>

          {!isAuthConfigured && (
            <div className="inline-alert warn">
              <CircleHelp size={16}/>
              Cognito configuration is incomplete. Add the Amplify environment
              variables before enabling account access.
            </div>
          )}

          {error && <div className="inline-alert error">{error}</div>}
          {success && <div className="inline-alert success">{success}</div>}

          {isSignupConfirmation ? (
            <form className="auth-form" onSubmit={onConfirmRegister}>
              <label>
                Display handle
                <input
                  value={handle}
                  onChange={(event) => setHandle(event.target.value)}
                  minLength={3}
                  maxLength={24}
                  pattern="[A-Za-z0-9_-]{3,24}"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                  placeholder="Enter the handle used during registration"
                />
              </label>

              <label>
                Email verification code
                <input
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                  required
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{4,10}"
                  maxLength={10}
                />
              </label>

              <button className="primary-button full" disabled={busy}>
                {busy ? 'Verifying…' : 'Verify email'} <ArrowRight size={16}/>
              </button>

              <button
                className="text-button"
                type="button"
                disabled={busy}
                onClick={onResendRegistrationCode}
              >
                Resend verification code
              </button>
            </form>
          ) : authTab === 'register' ? (
            <form className="auth-form" onSubmit={onRegister}>
              <label>
                Display handle
                <input
                  value={handle}
                  onChange={(event) => setHandle(event.target.value)}
                  minLength={3}
                  maxLength={24}
                  pattern="[A-Za-z0-9_-]{3,24}"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                  placeholder="security_researcher"
                />
              </label>

              <label>
                Email address
                <input
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  required
                  autoComplete="email"
                  autoCapitalize="none"
                  spellCheck={false}
                  maxLength={254}
                  placeholder="you@example.com"
                />
              </label>

              <label>
                Password
                <input
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  minLength={15}
                  maxLength={128}
                  required
                  autoComplete="new-password"
                  placeholder="15+ characters recommended"
                />
              </label>

              <div className="password-hint">
                <LockKeyhole size={14}/>
                Use a unique passphrase with at least 15 characters.
              </div>

              <button
                className="primary-button full"
                disabled={busy || !isAuthConfigured}
              >
                {busy ? 'Creating account…' : 'Create secure account'}
                <ArrowRight size={16}/>
              </button>

              <button
                className="text-button"
                type="button"
                disabled={busy}
                onClick={() => {
                  setCode('');
                  setAuthStep('CONFIRM_SIGN_UP');
                  setError('');
                  setSuccess('Enter the original display handle, then request a new verification code.');
                }}
              >
                Already registered? Verify email
              </button>
            </form>
          ) : authTab === 'recover' ? (
            resetStep ? (
              <form className="auth-form" onSubmit={onReset}>
                <label>
                  Recovery email
                  <input
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    autoComplete="email"
                    autoCapitalize="none"
                    spellCheck={false}
                    maxLength={254}
                    required
                  />
                </label>

                <label>
                  Recovery code
                  <input
                    value={resetCode}
                    onChange={(event) => setResetCode(event.target.value)}
                    required
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="[0-9]{4,10}"
                    maxLength={10}
                  />
                </label>

                <label>
                  New password
                  <input
                    type="password"
                    value={newPassword}
                    onChange={(event) => setNewPassword(event.target.value)}
                    minLength={15}
                    maxLength={128}
                    required
                    autoComplete="new-password"
                  />
                </label>

                <button className="primary-button full" disabled={busy}>
                  {busy ? 'Updating…' : 'Update password'} <ArrowRight size={16}/>
                </button>

                <button
                  className="text-button"
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setResetStep(false);
                    setResetCode('');
                    setNewPassword('');
                    setError('');
                    setSuccess('');
                  }}
                >
                  Request another recovery code
                </button>
              </form>
            ) : (
              <form className="auth-form" onSubmit={onRecover}>
                <label>
                  Verified email
                  <input
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    required
                    autoComplete="email"
                    autoCapitalize="none"
                    spellCheck={false}
                    maxLength={254}
                  />
                </label>

                <button className="primary-button full" disabled={busy}>
                  {busy ? 'Requesting code…' : 'Send password reset code'}
                  <ArrowRight size={16}/>
                </button>
              </form>
            )
          ) : authStep ? (
            <form className="auth-form" onSubmit={onChallengeSignIn}>
              {isMfaSelection ? (
                <>
                  <div className="mfa-prompt">
                    <ShieldCheck size={25}/>
                    <b>Select an authentication method</b>
                    <small>Choose one of the methods currently allowed by Cognito.</small>
                  </div>
                  <label>
                    Authentication method
                    <select
                      value={challengeSelection}
                      onChange={(event) => setChallengeSelection(event.target.value)}
                      required
                      disabled={!challengeOptions.length}
                    >
                      <option value="" disabled>Select a method</option>
                      {challengeOptions.map((option: string) => (
                        <option key={option} value={option}>
                          {challengeOptionLabel(option)}
                        </option>
                      ))}
                    </select>
                  </label>
                  {!challengeOptions.length && (
                    <div className="inline-alert warn">
                      No authentication methods were returned by Cognito. Review the User Pool MFA configuration.
                    </div>
                  )}
                </>
              ) : isTotpSetup ? (
                <>
                  <div className="mfa-prompt">
                    <Smartphone size={25}/>
                    <b>Set up your authenticator</b>
                    <small>Scan this QR code with your authenticator app, then enter its current six-digit code.</small>
                  </div>
                  {signInTotpQr && (
                    <div className="totp-setup">
                      <img src={signInTotpQr} alt="Cognito authenticator setup QR code"/>
                      {signInTotpUri && (
                        <a href={signInTotpUri}>Open authenticator app</a>
                      )}
                    </div>
                  )}
                  <label>
                    Six-digit authenticator code
                    <input
                      value={code}
                      onChange={(event) => setCode(event.target.value)}
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      pattern="[0-9]{6}"
                      maxLength={6}
                      required
                    />
                  </label>
                </>
              ) : isEmailSetup ? (
                <>
                  <div className="mfa-prompt">
                    <ShieldCheck size={25}/>
                    <b>Set up email verification</b>
                    <small>Confirm the email address Cognito should use for this sign-in method.</small>
                  </div>
                  <label>
                    Email address
                    <input
                      type="email"
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      autoComplete="email"
                      autoCapitalize="none"
                      spellCheck={false}
                      required
                    />
                  </label>
                </>
              ) : isNewPassword ? (
                <>
                  <div className="mfa-prompt">
                    <LockKeyhole size={25}/>
                    <b>Choose a new password</b>
                    <small>Your account requires a new password before sign-in can finish.</small>
                  </div>
                  <label>
                    New password
                    <input
                      type="password"
                      value={signInNewPassword}
                      onChange={(event) => setSignInNewPassword(event.target.value)}
                      minLength={15}
                      maxLength={128}
                      autoComplete="new-password"
                      required
                    />
                  </label>
                </>
              ) : isPasswordConfirmation ? (
                <label>
                  Confirm password
                  <input
                    type="password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    autoComplete="current-password"
                    required
                  />
                </label>
              ) : (
                <>
                  <div className="mfa-prompt">
                    <Smartphone size={25}/>
                    <b>Verify your identity</b>
                    <small>
                      {isTotpCode
                        ? 'Enter the current code from your authenticator app.'
                        : isEmailCode
                          ? 'Enter the one-time code sent to your email.'
                          : isSmsCode
                            ? 'Enter the one-time code sent to your phone.'
                            : 'Enter the verification response requested by Cognito.'}
                    </small>
                  </div>
                  <label>
                    {challengeLabel}
                    <input
                      value={code}
                      onChange={(event) => setCode(event.target.value)}
                      inputMode={challengeInputIsNumeric ? 'numeric' : 'text'}
                      autoComplete="one-time-code"
                      pattern={
                        isTotpCode
                          ? '[0-9]{6}'
                          : isEmailCode || isSmsCode
                            ? '[0-9]{4,10}'
                            : undefined
                      }
                      maxLength={challengeInputIsNumeric ? 10 : 128}
                      required
                    />
                  </label>
                </>
              )}

              <button className="primary-button full" disabled={busy || (isMfaSelection && !challengeOptions.length)}>
                {busy ? 'Verifying…' : 'Continue securely'} <ArrowRight size={16}/>
              </button>

              <button
                className="text-button"
                type="button"
                disabled={busy}
                onClick={() => {
                  clearSignInChallenge();
                  setError('');
                  setSuccess('');
                }}
              >
                Cancel sign-in challenge
              </button>
            </form>
          ) : (
            <>
              <form className="auth-form" onSubmit={onLogin}>
                <label>
                  Email address
                  <input
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    required
                    autoComplete="username"
                    autoCapitalize="none"
                    spellCheck={false}
                    maxLength={254}
                    placeholder="you@example.com"
                  />
                </label>

                <label>
                  Password
                  <input
                    type="password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    required
                    autoComplete="current-password"
                  />
                </label>

                <button
                  className="primary-button full"
                  disabled={busy || !isAuthConfigured}
                >
                  {busy ? 'Signing in…' : 'Sign in securely'}
                  <ArrowRight size={16}/>
                </button>
              </form>

              <div className="auth-divider"><span>OR USE A PASSKEY</span></div>

              <form onSubmit={onPasskey}>
                <button
                  className="passkey-button"
                  type="submit"
                  disabled={busy || !isAuthConfigured}
                >
                  <Fingerprint size={20}/> Continue with passkey
                </button>
              </form>

              <button
                className="text-button forgot"
                type="button"
                onClick={() => switchTab('recover')}
              >
                Forgot password?
              </button>
            </>
          )}

          <div className="auth-legal">
            <ShieldCheck size={15}/>
            Your account is protected by verified identity and encrypted sessions.
          </div>
        </div>
      </div>
    </div>
  );
}

function PageHeader({eyebrow,title,sub,action}:{eyebrow:string;title:string;sub:string;action?:any}){return <div className="page-header"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1><p>{sub}</p></div>{action}</div>}
function Overview({data,user,setView,setSelectedEvent}:any){return <><div className="welcome-banner"><div><div className="eyebrow"><span className="eyebrow-dot"/> YOUR RESEARCH ARENA</div><h1>Welcome back, <em>{user.handle}</em></h1><p>Every verified solve moves you closer to the Hall of Fame.</p><button className="primary-button" onClick={()=>setView('events')}>Explore competitions <ArrowRight size={16}/></button></div><div className="welcome-art"><div className="orb orb-one"/><div className="orb orb-two"/><div className="shield-art"><ShieldCheck size={75}/></div><span className="orbit orbit-a"/><span className="orbit orbit-b"/></div></div><div className="stat-grid"><Stat icon={Zap} label="TOTAL POINTS" value={data?.points||0} hint="Verified score"/><Stat icon={BadgeCheck} label="CHALLENGES SOLVED" value={data?.solves||0} hint="Accepted solutions"/><Stat icon={Trophy} label="GLOBAL RANK" value={data?.rank?`#${data.rank}`:'—'} hint="Across competitors"/><Stat icon={Award} label="CERTIFICATES" value={data?.certificates||0} hint="Earned credentials"/></div><div className="content-grid"><section className="panel"><div className="panel-head"><div><div className="eyebrow">COMPETITION SCHEDULE</div><h2>Active events</h2></div><button className="subtle-button" onClick={()=>setView('events')}>View all <ArrowRight size={15}/></button></div>{data?.events?.length?data.events.slice(0,3).map((e:Event)=><EventRow key={e.id} e={e} onClick={()=>{setSelectedEvent(e.slug);setView('arena');}}/>):<Empty text="No events are published yet. New competitions will appear here."/>}</section><section className="panel highlight-panel"><div className="panel-head"><div><div className="eyebrow">YOUR SECURITY</div><h2>Protect your identity</h2></div><ShieldCheck className="green-icon"/></div><p>Use a passkey and authenticator app to harden your competitor account.</p><div className="security-mini"><span><Fingerprint/> Passkey</span><span><Smartphone/> Authenticator</span></div><button className="secondary-button" onClick={()=>setView('security')}>Review security settings <ChevronRight size={16}/></button></section></div><div className="content-grid"><section className="panel"><div className="panel-head"><div><div className="eyebrow">GLOBAL STANDINGS</div><h2>Top competitors</h2></div><button className="subtle-button" onClick={()=>setView('rankings')}>Full rankings <ArrowRight size={15}/></button></div><RankingTable rows={(data?.leaderboard||[]).slice(0,5)}/></section><section className="panel"><div className="panel-head"><div><div className="eyebrow">ACHIEVEMENTS</div><h2>Hall of Fame</h2></div><Medal className="green-icon"/></div><p className="muted">Complete every required challenge in an eligible event to earn a verified achievement credential.</p><button className="secondary-button" onClick={()=>setView('hall')}>Explore Hall of Fame <ChevronRight size={16}/></button></section></div></>}
function Stat({icon:Icon,label,value,hint}:any){return <div className="stat-card"><div className="stat-icon"><Icon size={19}/></div><small>{label}</small><b>{value}</b><span>{hint}</span></div>}
function EventRow({e,onClick}:any){return <button className="event-row" onClick={onClick}><span className="event-glyph"><Cpu/></span><span className="event-main"><b>{e.title}</b><small>{e.summary||'Advanced cybersecurity competition'}</small></span><span className={`event-status ${e.status}`}>{e.status}</span><ChevronRight size={17}/></button>}
function Empty({text}:{text:string}){return <div className="empty-state"><div className="empty-graphic"><Search size={25}/></div><b>Nothing to show yet</b><p>{text}</p></div>}
function EventsView({events,setSelectedEvent,setView,onRegister}:any){return <><PageHeader eyebrow="COMPETITIONS" title="CTF events" sub="Discover research challenges, register and compete for verified standing."/><div className="event-grid">{events.length?events.map((e:Event)=><article className="event-card" key={e.id}><div className="event-card-top"><div className="event-glyph large"><Network/></div><span className={`event-status ${e.status}`}>{e.status}</span></div><h3>{e.title}</h3><p>{e.summary}</p><div className="progress-line"><span style={{width:`${e.requiredChallenges?Math.min(100,(e.completedChallenges/e.requiredChallenges)*100):0}%`}}/></div><div className="event-card-meta"><span>{e.completedChallenges}/{e.requiredChallenges} required solves</span><span>{e.registered?'Registered':'Open'}</span></div><div className="event-card-actions">{!e.registered && (e.status==='registration'||e.status==='live') && <button className="secondary-button" onClick={()=>onRegister(e.slug)}>Register <ArrowRight size={15}/></button>}<button className="secondary-button" onClick={()=>{setSelectedEvent(e.slug);setView('arena');}}>Open event <ArrowRight size={16}/></button></div></article>):<Empty text="No public events yet. Check back when organizers publish the next event."/>}</div></>}
function ArenaView({event,challenges,search,setSearch,onOpen}:any){return <><PageHeader eyebrow="CHALLENGE WORKSPACE" title="Challenge arena" sub={event?`${event.title} · Complete required challenges to earn your credential.`:'Select an active event to begin.'} action={<div className="status-pill"><i/> SERVER VERIFIED</div>}/><div className="arena-summary"><div><span className="eyebrow">EVENT PROGRESS</span><b>{event?.completedChallenges||0}<small> / {event?.requiredChallenges||0}</small></b><span>Required challenges solved</span></div><div className="arena-progress"><div className="progress-line"><span style={{width:`${event?.requiredChallenges?Math.min(100,(event.completedChallenges/event.requiredChallenges)*100):0}%`}}/></div><small>{event?.requiredChallenges?Math.round((event.completedChallenges/event.requiredChallenges)*100):0}% complete</small></div></div><div className="search-row"><div className="search-box"><Search size={17}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search challenges, categories or difficulty"/></div><div className="status-pill"><ShieldCheck size={15}/> Verified submissions</div></div><div className="challenge-grid">{challenges.map((c:Challenge)=><article className={`challenge-card ${c.solved?'solved':''}`} key={c.id}><div className="challenge-card-head"><span className="challenge-category">{c.category}</span><span className={`difficulty ${c.difficulty.toLowerCase()}`}>{c.difficulty}</span></div><div className="challenge-icon"><Code2 size={22}/>{c.solved&&<BadgeCheck className="solved-mark" size={18}/>}</div><h3>{c.title}</h3><p>{c.description}</p><div className="challenge-card-foot"><span>{c.points} pts</span><span>{c.solved?'Solved':`${c.attempts} attempts`}</span><button onClick={()=>onOpen(c)} disabled={c.solved}>{c.solved?'Completed':'Open challenge'} <ArrowRight size={14}/></button></div></article>)}</div>{!challenges.length&&<Empty text="No challenges are available for this event yet."/>}</>}
function WasmLabView(){
  const [file,setFile]=useState<File|null>(null); const [bytes,setBytes]=useState<ArrayBuffer|null>(null);
  const [exports,setExports]=useState<string[]>([]); const [functionName,setFunctionName]=useState('');
  const [args,setArgs]=useState(''); const [result,setResult]=useState(''); const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  async function loadFile(next:File){setError('');setResult('');if(next.size===0||next.size>1024*1024){setError('Module must be non-empty and no larger than 1 MiB.');return;}const data=await next.arrayBuffer();setFile(next);setBytes(data);setExports([]);setFunctionName('');}
  async function loadSample(){try{const response=await fetch('/labs/starter.wasm',{cache:'no-store'});if(!response.ok)throw new Error('Sample module is not available in this deployment.');const data=await response.arrayBuffer();setFile(new File([data],'starter.wasm',{type:'application/wasm'}));setBytes(data);setExports([]);setFunctionName('');setError('');setResult('Sample module loaded. Inspect its exports before running a function.');}catch(e:any){setError(e.message);}}
  function run(operation:'inspect'|'call'){if(!bytes){setError('Choose a WebAssembly module first.');return;}setBusy(true);setError('');setResult('');const worker=new Worker('/wasm-runner.js',{name:'ctf-wasm-lab'});const timer=window.setTimeout(()=>{worker.terminate();setBusy(false);setError('Execution time limit reached. The worker was stopped.');},2500);worker.onmessage=(event)=>{window.clearTimeout(timer);worker.terminate();setBusy(false);if(!event.data?.ok){setError(event.data?.error||'Module operation failed.');return;}if(operation==='inspect'){const items=event.data.exports as string[];setExports(items);setFunctionName(items[0]||'');setResult(`Module inspected. ${items.length} exported function(s) are available.`);}else{setResult(JSON.stringify(event.data.result));}};worker.onerror=()=>{window.clearTimeout(timer);worker.terminate();setBusy(false);setError('The isolated browser worker failed.');};worker.postMessage({operation,bytes,exportName:functionName,args:args.split(',').map(v=>v.trim()).filter(Boolean).map(Number)});}
  return <><PageHeader eyebrow="WEBASSEMBLY RESEARCH" title="WASM laboratory" sub="Inspect small educational modules and invoke numeric exports in a disposable browser worker." action={<span className="status-pill"><ShieldCheck size={14}/> BOUNDED LAB</span>}/><div className="wasm-layout"><section className="panel wasm-main"><div className="panel-head"><div><div className="eyebrow">MODULE WORKSPACE</div><h2>Choose a WebAssembly module</h2></div><Code2 className="green-icon"/></div><div className="wasm-drop"><Upload size={27}/><b>{file?.name||'No module selected'}</b><span>{file?`${(file.size/1024).toFixed(1)} KiB loaded`:'Upload a .wasm file up to 1 MiB'}</span><label className="secondary-button">Choose file<input type="file" accept=".wasm,application/wasm" onChange={e=>{const next=e.target.files?.[0];if(next)void loadFile(next);}} hidden/></label><button className="text-button" onClick={loadSample}>Load sample module</button></div><div className="wasm-controls"><button className="secondary-button" disabled={!bytes||busy} onClick={()=>run('inspect')}><Eye size={15}/> Inspect exports</button><label>Exported function<select value={functionName} onChange={e=>setFunctionName(e.target.value)} disabled={!exports.length}>{exports.map(name=><option key={name}>{name}</option>)}</select></label><label>Numeric arguments<input value={args} onChange={e=>setArgs(e.target.value)} placeholder="19, 23"/></label><button className="primary-button" disabled={!bytes||!functionName||busy} onClick={()=>run('call')}><Play size={15}/> {busy?'Running…':'Run function'}</button></div>{error&&<div className="inline-alert error">{error}</div>}{result&&<div className="wasm-result"><span>RESULT</span><b>{result}</b></div>}</section><aside className="panel wasm-aside"><div className="security-feature-icon"><ShieldCheck size={24}/></div><h2>Safety boundaries</h2><p>This educational runner rejects host imports, caps module upload size and terminates the worker after 2.5 seconds.</p><ul><li>No direct DOM or application API access is provided to the module.</li><li>Only numeric function arguments are supported.</li><li>Do not run malware or hostile challenge binaries here.</li></ul><div className="inline-alert warn">A browser Worker is not a hostile-code virtual machine and does not provide a hard OS memory boundary. Use a disposable server-side microVM runner for untrusted native or adversarial workloads.</div></aside></div></>;
}

function RankingTable({rows}:any){return rows.length?<div className="table-wrap"><table><thead><tr><th>RANK</th><th>COMPETITOR</th><th>POINTS</th><th>SOLVES</th></tr></thead><tbody>{rows.map((r:any)=><tr key={r.handle}><td><span className={`rank-number ${r.rank<=3?'podium':''}`}>{String(r.rank).padStart(2,'0')}</span></td><td><b>{r.handle}</b></td><td>{r.points.toLocaleString()}</td><td>{r.solves}</td></tr>)}</tbody></table></div>:<Empty text="Rankings will appear after competitors submit verified solves."/>}
function RankingsView({rows}:any){return <><PageHeader eyebrow="GLOBAL COMPETITION" title="Rankings" sub="Live individual standings based on verified competition points."/><section className="panel"><div className="panel-head"><div><div className="eyebrow">ALL-TIME STANDINGS</div><h2>Global leaderboard</h2></div><span className="status-pill"><i/> LIVE</span></div><RankingTable rows={rows}/></section></>}
function HallView({rows}:any){return <><PageHeader eyebrow="RECOGNITION" title="Hall of Fame" sub="A record of competitors who completed every required challenge in an eligible event."/><div className="hall-hero"><div className="hall-medal"><Medal size={54}/></div><div><div className="eyebrow">CTF-ARISKSEC DISTINCTION</div><h2>Earn your place among the complete solvers.</h2><p>Only verified event completion qualifies. No manually edited client score can grant Hall of Fame status.</p></div></div><section className="panel"><div className="panel-head"><div><div className="eyebrow">HONOURED COMPETITORS</div><h2>Inducted members</h2></div></div>{rows.length?<div className="hall-list">{rows.map((r:any)=><div className="hall-row" key={r.handle}><span className="hall-rank">{String(r.rank).padStart(2,'0')}</span><span className="avatar">{r.handle.slice(0,1).toUpperCase()}</span><span className="hall-person"><b>{r.handle}</b><small>{r.completedEvents} completed events</small></span><b className="points">{r.points.toLocaleString()} pts</b><BadgeCheck className="green-icon"/></div>)}</div>:<Empty text="No one has completed all required challenges for an eligible event yet."/>}</section></>}
function CertificatesView({rows}:any){return <><PageHeader eyebrow="VERIFIABLE ACHIEVEMENT" title="Certificates" sub="Issued automatically after the server verifies every required challenge in an eligible event."/><div className="credential-note"><Award size={23}/><div><b>Portable digital credentials</b><p>Each certificate has a signed verification record and an Open Badges-compatible JSON assertion. Credly auto-issuance activates after CTF-arisksec has an approved Credly issuer organization, badge template and API authorization.</p></div></div><div className="certificate-grid">{rows.length?rows.map((c:any)=><article className="certificate-card" key={c.uuid}><div className="certificate-art"><ShieldCheck size={43}/><span>CTF-ARISKSEC</span></div><div className="eyebrow">CERTIFICATE OF COMPLETION</div><h3>{c.eventTitle}</h3><p>Issued {new Date(c.issuedAt).toLocaleDateString()}</p><div className="certificate-id">ID · {c.uuid}</div><div className="certificate-actions"><a className="secondary-button" href={c.verificationUrl} target="_blank" rel="noreferrer">Verify <ArrowRight size={15}/></a><a className="secondary-button" href={c.verificationUrl} target="_blank" rel="noreferrer">Open Badge JSON <FileBadge size={15}/></a><span className={`event-status ${c.credlyStatus==='issued'?'active':'pending'}`}>{c.credlyStatus==='issued'?'Credly issued':'Credly not connected'}</span></div></article>):<Empty text="Your certificates will appear here when you complete all required challenges in an eligible event."/>}</div></>}
function SecurityView({totpEnabled,passkeys,busy,qr,showTotp,totpCode,setTotpCode,onSetup,onVerify,onAddPasskey,onDeletePasskey}:any){return <><PageHeader eyebrow="IDENTITY PROTECTION" title="Account security" sub="Protect your account with phishing-resistant passkeys and authenticator MFA."/><div className="security-grid"><section className="panel security-panel"><div className="security-feature-icon"><Fingerprint size={25}/></div><div className="security-feature-head"><div><h2>Passkeys</h2><p>Sign in with your device biometrics or security key. Passkeys are phishing-resistant and bound to your authenticator.</p></div><span className="event-status active">{passkeys.length} registered</span></div><button className="primary-button" disabled={busy} onClick={onAddPasskey}>Add a passkey <ArrowRight size={16}/></button>{passkeys.length>0&&<div className="passkey-list">{passkeys.map((p:any)=><div className="passkey-row" key={p.credentialId}><Fingerprint size={17}/><span>{p.friendlyCredentialName||'Registered passkey'}</span><button className="danger-button" onClick={()=>onDeletePasskey(p.credentialId)}>Remove</button></div>)}</div>}</section><section className="panel security-panel"><div className="security-feature-icon"><Smartphone size={25}/></div><div className="security-feature-head"><div><h2>Authenticator app (TOTP)</h2><p>Use an authenticator app to generate rotating one-time login codes.</p></div><span className={`event-status ${totpEnabled?'active':'pending'}`}>{totpEnabled?'Enabled':'Not enabled'}</span></div>{!totpEnabled&&!showTotp&&<button className="primary-button" disabled={busy} onClick={onSetup}>Set up authenticator <ArrowRight size={16}/></button>}{showTotp&&<><div className="totp-setup"><img src={qr} alt="Authenticator setup QR code"/><span>Scan this QR with your authenticator app. Keep the secret private.</span></div><form className="inline-verify" onSubmit={onVerify}><input value={totpCode} onChange={e=>setTotpCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" placeholder="6-digit code" required/><button className="primary-button" disabled={busy}>Verify and enable</button></form></>}</section></div><div className="security-practices"><ShieldCheck/><div><b>Security recommendation</b><p>Register at least one passkey and enable TOTP. Keep recovery methods current. Never share a one-time code or passkey prompt with anyone.</p></div></div></>}
function OrganizerView(){
  const [events,setEvents]=useState<any[]>([]); const [challenges,setChallenges]=useState<any[]>([]); const [loading,setLoading]=useState(false); const [error,setError]=useState(''); const [success,setSuccess]=useState('');
  const [eventTitle,setEventTitle]=useState(''); const [eventSlug,setEventSlug]=useState(''); const [eventSummary,setEventSummary]=useState('');
  const [challengeTitle,setChallengeTitle]=useState(''); const [challengeSlug,setChallengeSlug]=useState(''); const [category,setCategory]=useState('PQC'); const [difficulty,setDifficulty]=useState('HARD'); const [points,setPoints]=useState(1000); const [description,setDescription]=useState(''); const [challengeFlag,setChallengeFlag]=useState('');
  const [attachEvent,setAttachEvent]=useState(''); const [attachChallenge,setAttachChallenge]=useState(''); const [flagChallenge,setFlagChallenge]=useState(''); const [flagValue,setFlagValue]=useState('');
  const reload=useCallback(async()=>{setLoading(true);try{const q=await graphQL<any>(`query Organizer { organizerEvents { id slug title status } challengeCatalogue { id slug title category difficulty points flagConfigured } }`);setEvents(q.organizerEvents||[]);setChallenges(q.challengeCatalogue||[]);if(!attachEvent&&q.organizerEvents?.length)setAttachEvent(q.organizerEvents[0].slug);if(!attachChallenge&&q.challengeCatalogue?.length)setAttachChallenge(q.challengeCatalogue[0].slug);if(!flagChallenge&&q.challengeCatalogue?.length)setFlagChallenge(q.challengeCatalogue[0].slug);}catch(e:any){setError(e.message);}finally{setLoading(false);}},[attachEvent,attachChallenge,flagChallenge]);
  useEffect(()=>{reload();},[]);
  async function act(query:string,variables:any,msg:string){setError('');setSuccess('');setLoading(true);try{await graphQL(query,variables);setSuccess(msg);await reload();}catch(e:any){setError(e.message);}finally{setLoading(false);}}
  async function createEvent(e:FormEvent){e.preventDefault();await act(`mutation($slug:String!,$title:String!,$summary:String){createEvent(slug:$slug,title:$title,summary:$summary){id slug}}`,{slug:eventSlug,title:eventTitle,summary:eventSummary},'Event created as draft.');setEventTitle('');setEventSlug('');setEventSummary('');}
  async function createChallenge(e:FormEvent){e.preventDefault();await act(`mutation($slug:String!,$title:String!,$category:String!,$difficulty:String!,$points:Int!,$description:String!,$flag:String!){createChallenge(slug:$slug,title:$title,category:$category,difficulty:$difficulty,points:$points,description:$description,flag:$flag){id slug}}`,{slug:challengeSlug,title:challengeTitle,category,difficulty,points:Number(points),description,flag:challengeFlag},'Challenge created. Flag digest stored server-side.');setChallengeTitle('');setChallengeSlug('');setDescription('');setChallengeFlag('');}
  async function configureFlag(e:FormEvent){e.preventDefault();await act(`mutation($challengeSlug:String!,$flag:String!){setChallengeFlag(challengeSlug:$challengeSlug,flag:$flag){id slug flagConfigured}}`,{challengeSlug:flagChallenge,flag:flagValue},'Challenge flag configured; only its keyed digest is stored.');setFlagValue('');}
  async function attach(e:FormEvent){e.preventDefault();await act(`mutation($eventSlug:String!,$challengeSlug:String!,$required:Boolean!){attachChallenge(eventSlug:$eventSlug,challengeSlug:$challengeSlug,required:$required){id slug}}`,{eventSlug:attachEvent,challengeSlug:attachChallenge,required:true},'Challenge attached to event as required.');}
  async function status(slug:string,next:string){await act(`mutation($eventSlug:String!,$status:String!){setEventStatus(eventSlug:$eventSlug,status:$status){id status}}`,{eventSlug:slug,status:next},`Event moved to ${next}.`);}
  return <><PageHeader eyebrow="ORGANIZER CONTROL PLANE" title="Organizer studio" sub="Create competitions, configure challenge flags and manage event lifecycle. All mutations require the platform-admin Cognito group."/><div className="inline-alert warn">Only trusted platform administrators should use this area. Flags are accepted over HTTPS and stored as HMAC digests; plaintext flags are not retrievable after saving.</div>{error&&<div className="inline-alert error">{error}</div>}{success&&<div className="inline-alert success">{success}</div>}<div className="admin-grid"><section className="panel"><div className="eyebrow">01 / EVENT MANAGEMENT</div><h2>Create an event</h2><form className="admin-form" onSubmit={createEvent}><label>Event name<input value={eventTitle} onChange={e=>setEventTitle(e.target.value)} required/></label><label>Event slug<input value={eventSlug} onChange={e=>setEventSlug(e.target.value)} pattern="[a-z0-9-]+" required placeholder="pqc-research-sprint"/></label><label>Event summary<textarea value={eventSummary} onChange={e=>setEventSummary(e.target.value)} required rows={3}/></label><button className="primary-button" disabled={loading}>Create draft event <ArrowRight size={16}/></button></form></section><section className="panel"><div className="eyebrow">02 / CHALLENGE AUTHORING</div><h2>Create a challenge</h2><form className="admin-form" onSubmit={createChallenge}><label>Challenge title<input value={challengeTitle} onChange={e=>setChallengeTitle(e.target.value)} required/></label><label>Slug<input value={challengeSlug} onChange={e=>setChallengeSlug(e.target.value)} pattern="[a-z0-9-]+" required/></label><div className="field-row"><label>Category<select value={category} onChange={e=>setCategory(e.target.value)}><option>PQC</option><option>WEB</option><option>PWN</option><option>REVERSE</option><option>CRYPTO</option><option>CLOUD</option><option>FORENSICS</option><option>AI</option></select></label><label>Difficulty<select value={difficulty} onChange={e=>setDifficulty(e.target.value)}><option>HARD</option><option>INSANE</option><option>RESEARCH</option><option>MEDIUM</option></select></label><label>Points<input type="number" min="1" max="10000" value={points} onChange={e=>setPoints(Number(e.target.value))}/></label></div><label>Description<textarea value={description} onChange={e=>setDescription(e.target.value)} rows={3} required/></label><label>Correct flag<input value={challengeFlag} onChange={e=>setChallengeFlag(e.target.value)} minLength={12} maxLength={256} required autoComplete="off"/></label><button className="primary-button" disabled={loading}>Create challenge <ArrowRight size={16}/></button></form></section><section className="panel"><div className="eyebrow">03 / EVENT ASSEMBLY</div><h2>Attach a required challenge</h2><form className="admin-form" onSubmit={attach}><label>Event<select value={attachEvent} onChange={e=>setAttachEvent(e.target.value)} required>{events.map(e=><option key={e.id} value={e.slug}>{e.title} · {e.status}</option>)}</select></label><label>Challenge<select value={attachChallenge} onChange={e=>setAttachChallenge(e.target.value)} required>{challenges.map(c=><option key={c.id} value={c.slug}>{c.title}</option>)}</select></label><button className="primary-button" disabled={loading||!events.length||!challenges.length}>Attach as required <ArrowRight size={16}/></button></form></section><section className="panel"><div className="eyebrow">04 / FLAG ROTATION</div><h2>Set or rotate challenge flag</h2><form className="admin-form" onSubmit={configureFlag}><label>Challenge<select value={flagChallenge} onChange={e=>setFlagChallenge(e.target.value)}>{challenges.map(c=><option key={c.id} value={c.slug}>{c.title} · {c.flagConfigured?'configured':'missing flag'}</option>)}</select></label><label>New correct flag<input value={flagValue} onChange={e=>setFlagValue(e.target.value)} minLength={12} maxLength={256} required autoComplete="off"/></label><button className="secondary-button" disabled={loading||!challenges.length}>Save keyed flag digest</button></form></section></div><section className="panel organizer-lifecycle"><div className="panel-head"><div><div className="eyebrow">05 / EVENT LIFECYCLE</div><h2>Published competitions</h2></div><button className="subtle-button" onClick={reload}><RefreshCw size={14}/> Refresh</button></div>{events.length?events.map(e=><div className="organizer-event" key={e.id}><span><b>{e.title}</b><small>{e.slug}</small></span><span className={`event-status ${e.status}`}>{e.status}</span>{e.status==='draft'&&<button className="secondary-button" onClick={()=>status(e.slug,'registration')} disabled={loading}>Open registration</button>}{e.status==='registration'&&<button className="secondary-button" onClick={()=>status(e.slug,'live')} disabled={loading}>Go live</button>}{e.status==='live'&&<button className="danger-button" onClick={()=>status(e.slug,'ended')} disabled={loading}>End event</button>}</div>):<Empty text="No events found. Create the first competition above."/>}</section><section className="panel"><div className="panel-head"><div><div className="eyebrow">06 / CHALLENGE CATALOGUE</div><h2>Challenge readiness</h2></div></div>{challenges.map(c=><div className="organizer-event" key={c.id}><span><b>{c.title}</b><small>{c.category} · {c.difficulty} · {c.points} points</small></span><span className={`event-status ${c.flagConfigured?'active':'pending'}`}>{c.flagConfigured?'Flag configured':'Flag required'}</span></div>)}</section></>;
}

function TeamsView({team,busy,inviteCode,onCreate,onJoin}:any){const [name,setName]=useState('');const [invite,setInvite]=useState('');return <><PageHeader eyebrow="COLLABORATION" title="Research teams" sub="Create a squad or join an existing team with a private invitation code."/>{team?<section className="panel team-panel"><div className="team-title"><span className="team-emblem"><Users size={25}/></span><div><h2>{team.name}</h2><small>{team.memberCount} / 6 members · {team.isOwner?'Team owner':'Member'}</small></div></div><p className="muted">Your team membership is active. Team aggregate scoring and team-based event brackets require the next competition-engine release; current leaderboard points are individual.</p>{inviteCode&&<div className="invite-code-card"><span>ONE-TIME DISPLAY · SAVE PRIVATELY</span><b>{inviteCode}</b><button className="secondary-button" onClick={()=>navigator.clipboard?.writeText(inviteCode)}>Copy invitation code</button></div>}</section>:<div className="team-create-grid"><section className="panel"><div className="security-feature-icon"><Users/></div><h2>Create a team</h2><p className="muted">Start a team and privately invite up to five other competitors.</p><form className="admin-form" onSubmit={e=>{e.preventDefault();onCreate(name);}}><label>Team name<input value={name} onChange={e=>setName(e.target.value)} minLength={3} maxLength={32} required placeholder="Arisksec Research Group"/></label><button className="primary-button" disabled={busy}>Create team <ArrowRight size={16}/></button></form></section><section className="panel"><div className="security-feature-icon"><KeyRound/></div><h2>Join a team</h2><p className="muted">Enter an invitation code from your team owner.</p><form className="admin-form" onSubmit={e=>{e.preventDefault();onJoin(invite);}}><label>Private invitation code<input value={invite} onChange={e=>setInvite(e.target.value)} minLength={12} maxLength={80} required autoComplete="off" placeholder="ARISK-…"/></label><button className="secondary-button" disabled={busy}>Join team <ArrowRight size={16}/></button></form></section></div>}</>}

function ProfileView({user,data,onLogout}:any){return <><PageHeader eyebrow="ACCOUNT" title="Your profile" sub="Your competitor identity and verified platform progress."/><section className="panel profile-panel"><div className="profile-hero"><span className="profile-avatar">{user.handle.slice(0,1).toUpperCase()}</span><div><h2>{user.handle}</h2><p>{user.email}</p><span className="event-status active">{user.role||'COMPETITOR'}</span></div></div><div className="profile-stats"><div><small>POINTS</small><b>{data?.points||0}</b></div><div><small>SOLVES</small><b>{data?.solves||0}</b></div><div><small>GLOBAL RANK</small><b>{data?.rank?`#${data.rank}`:'—'}</b></div></div><button className="danger-button logout-wide" onClick={onLogout}><LogOut size={16}/> Sign out everywhere</button></section></>}
