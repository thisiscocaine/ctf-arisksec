import { config } from '../config';

export type AnalyticsConsentChoice = 'granted' | 'denied';
const CONSENT_KEY = 'ctfarisksec.analytics-consent.v2';
let initialized = false;
let lastPageViewKey = '';
let lastPageViewAt = 0;

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
    [key: string]: unknown;
  }
}

function validContainerIds(): string[] {
  return [...new Set(config.gtmContainerIds)].filter((id) => /^GTM-[A-Z0-9]{6,12}$/.test(id));
}

export function readAnalyticsConsent(): AnalyticsConsentChoice | null {
  try {
    const value = window.localStorage.getItem(CONSENT_KEY);
    return value === 'granted' || value === 'denied' ? value : null;
  } catch {
    return null;
  }
}

export function saveAnalyticsConsent(choice: AnalyticsConsentChoice): void {
  try {
    window.localStorage.setItem(CONSENT_KEY, choice);
  } catch {
    // Storage may be disabled; the current tab still applies the in-memory choice.
  }
}

function ensureDataLayer(): void {
  window.dataLayer = window.dataLayer || [];
  if (!window.gtag) {
    window.gtag = (...args: unknown[]) => { window.dataLayer?.push(args); };
  }
}

function installTagManager(): void {
  if (initialized) return;
  const ids = validContainerIds();
  if (!ids.length) return;

  ensureDataLayer();
  window.gtag?.('js', new Date());

  // Both supplied containers use the same single global dataLayer. Never
  // overwrite it or install the same container twice.
  for (const id of ids) {
    if (document.querySelector(`script[data-gtm-container="${id}"]`)) continue;
    window.dataLayer?.push({ 'gtm.start': Date.now(), event: 'gtm.js', 'gtm.containerId': id });
    const script = document.createElement('script');
    script.async = true;
    script.dataset.gtmContainer = id;
    script.src = `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(id)}`;
    script.referrerPolicy = 'strict-origin-when-cross-origin';
    document.head.appendChild(script);
  }
  initialized = true;
}

export function enableAnalytics(): void {
  if (validContainerIds().length === 0) return;
  ensureDataLayer();
  // Queue consent approval before GTM's initialization event so no tag can
  // fire on container startup while the default-denied state is still active.
  window.gtag?.('consent', 'update', {
    analytics_storage: 'granted',
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied'
  });
  installTagManager();
}

export function disableAnalytics(): void {
  if (initialized) {
    window.gtag?.('consent', 'update', {
      analytics_storage: 'denied',
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied'
    });
  }
  // No container is downloaded before consent. After consent is revoked,
  // Consent Mode is updated; each GTM container must also use consent-aware
  // tags and must not contain custom HTML that bypasses consent.
}

// Establish a default-denied consent state before any third-party tag can
// be downloaded. GTM itself is not requested until explicit acceptance.
ensureDataLayer();
window.gtag?.('consent', 'default', {
  analytics_storage: 'denied',
  ad_storage: 'denied',
  ad_user_data: 'denied',
  ad_personalization: 'denied',
  functionality_storage: 'granted',
  security_storage: 'granted',
  wait_for_update: 500
});

export function trackPageView(path: string, title: string): void {
  if (readAnalyticsConsent() !== 'granted' || !initialized) return;
  // Authenticated dashboard paths and query data are intentionally not sent.
  const key = `${path}|${title}`;
  const now = Date.now();
  // The App shell and consent component can both observe the first public
  // render. Suppress only an immediate duplicate, not a later revisit.
  if (key === lastPageViewKey && now - lastPageViewAt < 1500) return;
  lastPageViewKey = key;
  lastPageViewAt = now;
  window.gtag?.('event', 'page_view', {
    page_title: title,
    page_path: path,
    page_location: `${window.location.origin}${path}`
  });
}
