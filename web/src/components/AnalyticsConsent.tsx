import { useEffect, useState } from 'react';
import { disableAnalytics, enableAnalytics, readAnalyticsConsent, saveAnalyticsConsent, trackPageView, type AnalyticsConsentChoice } from '../lib/analytics';

export default function AnalyticsConsent({ publicPage = false }: { publicPage?: boolean }) {
  const [choice, setChoice] = useState<AnalyticsConsentChoice | null>(() => readAnalyticsConsent());
  const [open, setOpen] = useState(() => readAnalyticsConsent() === null);

  useEffect(() => {
    // Do not load GTM on authenticated dashboard routes even when the visitor
    // previously consented. GTM containers can contain automatic page-view
    // tags, so suppressing only our explicit page_view event is insufficient.
    if (choice === 'granted' && publicPage) {
      enableAnalytics();
      trackPageView(window.location.pathname || '/', document.title);
    } else {
      disableAnalytics();
    }
  }, [choice, publicPage]);


  function choose(next: AnalyticsConsentChoice) {
    saveAnalyticsConsent(next);
    setChoice(next);
    setOpen(false);
  }

  return <div className="analytics-consent" aria-live="polite">
    {!open && <button className="analytics-settings" type="button" onClick={() => setOpen(true)}>Cookie settings</button>}
    {open && <section className="analytics-consent-panel" aria-label="Analytics cookie preferences">
      <div className="analytics-consent-copy">
        <strong>Privacy choices</strong>
        <p>We load the site's Google Tag Manager containers only after you accept optional analytics. They may run analytics tags configured by the site owner. Authentication and security cookies remain separate and essential. Rejecting keeps the containers from loading on future visits; after prior acceptance, the site also updates consent to denied for the current page.</p>
        <a href="/privacy.html">Read the privacy notice</a>
      </div>
      <div className="analytics-consent-actions">
        <button type="button" className="analytics-accept" onClick={() => choose('granted')}>Accept analytics</button>
        <button type="button" className="analytics-reject" onClick={() => choose('denied')}>Reject optional</button>
        {choice && <button type="button" className="analytics-close" onClick={() => setOpen(false)}>Close</button>}
      </div>
    </section>}
  </div>;
}
