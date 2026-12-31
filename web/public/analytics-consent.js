/* Consent-gated Google Tag Manager for the standalone public information pages. */
(() => {
  'use strict';

  const CONSENT_KEY = 'ctfarisksec.analytics-consent.v2';
  const CONTAINER_IDS = ['GTM-NFGJ9G48', 'GTM-MDVCNT8W'];
  let installed = false;

  window.dataLayer = window.dataLayer || [];
  window.gtag = window.gtag || function gtag() { window.dataLayer.push(arguments); };
  window.gtag('consent', 'default', {
    analytics_storage: 'denied',
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
    functionality_storage: 'granted',
    security_storage: 'granted',
    wait_for_update: 500
  });

  function consentChoice() {
    try {
      const value = window.localStorage.getItem(CONSENT_KEY);
      return value === 'granted' || value === 'denied' ? value : null;
    } catch (_error) {
      return null;
    }
  }

  function saveChoice(value) {
    try { window.localStorage.setItem(CONSENT_KEY, value); } catch (_error) { /* Use this-page memory only. */ }
  }

  function updateConsent(granted) {
    window.gtag('consent', 'update', {
      analytics_storage: granted ? 'granted' : 'denied',
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied'
    });
  }

  function startTags() {
    if (installed) return;
    updateConsent(true);
    window.gtag('js', new Date());
    CONTAINER_IDS.forEach((id) => {
      if (document.querySelector('script[data-gtm-container="' + id + '"]')) return;
      window.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js', 'gtm.containerId': id });
      const script = document.createElement('script');
      script.async = true;
      script.dataset.gtmContainer = id;
      script.src = 'https://www.googletagmanager.com/gtm.js?id=' + encodeURIComponent(id);
      script.referrerPolicy = 'strict-origin-when-cross-origin';
      document.head.appendChild(script);
    });
    installed = true;
    window.gtag('event', 'page_view', {
      page_title: document.title,
      page_path: window.location.pathname,
      page_location: window.location.origin + window.location.pathname
    });
  }

  function makeButton(label, className, callback) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.className = className;
    button.addEventListener('click', callback);
    return button;
  }

  function ensureSettingsButton() {
    const existing = document.getElementById('ctf-analytics-settings');
    if (existing) {
      existing.style.display = 'block';
      return;
    }
    const button = document.createElement('button');
    button.id = 'ctf-analytics-settings';
    button.type = 'button';
    button.textContent = 'Cookie settings';
    button.setAttribute('aria-label', 'Change analytics cookie settings');
    button.style.cssText = 'position:fixed;z-index:2147482999;right:16px;bottom:16px;border:1px solid #50775d;border-radius:10px;padding:9px 12px;background:#14231a;color:#edf7ef;font:13px system-ui,sans-serif;cursor:pointer;box-shadow:0 5px 18px #0008;';
    button.addEventListener('click', showConsentPanel);
    document.body.appendChild(button);
  }

  function showConsentPanel() {
    if (document.getElementById('ctf-analytics-consent')) return;
    const panel = document.createElement('section');
    panel.id = 'ctf-analytics-consent';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Analytics cookie preferences');
    panel.setAttribute('aria-live', 'polite');
    panel.style.cssText = 'position:fixed;z-index:2147483000;left:16px;right:16px;bottom:16px;max-width:760px;margin:auto;padding:18px;border:1px solid #50775d;border-radius:14px;background:#14231a;color:#edf7ef;box-shadow:0 12px 40px #0009;font:14px/1.5 system-ui,sans-serif;';

    const title = document.createElement('strong');
    title.textContent = 'Privacy choices';
    const message = document.createElement('p');
    message.textContent = 'Optional Google Tag Manager analytics loads only if you accept. Advertising storage and ad personalization remain disabled. Read the privacy notice for details.';
    message.style.margin = '8px 0 12px';
    const privacy = document.createElement('a');
    privacy.href = '/privacy.html';
    privacy.textContent = 'Privacy notice';
    privacy.style.color = '#a7efbb';
    privacy.style.marginRight = '14px';
    const actions = document.createElement('div');
    actions.style.cssText = 'display:flex;gap:10px;flex-wrap:wrap;margin-top:12px;';
    const accept = makeButton('Accept analytics', 'analytics-accept', () => {
      saveChoice('granted');
      panel.remove();
      startTags();
      ensureSettingsButton();
    });
    const reject = makeButton('Reject optional', 'analytics-reject', () => {
      saveChoice('denied');
      updateConsent(false);
      panel.remove();
      ensureSettingsButton();
    });
    [accept, reject].forEach((button) => {
      button.style.cssText = 'border:1px solid #50775d;border-radius:9px;padding:9px 13px;background:#203b2a;color:#edf7ef;font:inherit;cursor:pointer;';
    });
    actions.append(accept, reject);
    panel.append(title, message, privacy, actions);
    document.body.appendChild(panel);
    const settings = document.getElementById('ctf-analytics-settings');
    if (settings) settings.style.display = 'none';
  }

  function initializeConsentUI() {
    ensureSettingsButton();
    const existing = consentChoice();
    if (existing === 'granted') startTags();
    else if (existing !== 'denied') showConsentPanel();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initializeConsentUI, { once: true });
  else initializeConsentUI();
})();
