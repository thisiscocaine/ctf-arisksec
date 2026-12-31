export const config = {
  apiBase: (import.meta.env.VITE_API_BASE as string | undefined)?.replace(/\/$/, '') || 'https://api.sagarpanthi.com.np',
  region: import.meta.env.VITE_AWS_REGION || 'us-west-2',
  userPoolId: import.meta.env.VITE_COGNITO_USER_POOL_ID || '',
  userPoolClientId: import.meta.env.VITE_COGNITO_CLIENT_ID || '',
  issuerName: 'CTF-arisksec',
  version: '2.1.0',
  publicSiteUrl: (import.meta.env.VITE_PUBLIC_SITE_URL as string | undefined)?.replace(/\/$/, '') || 'https://www.sagarpanthi.com.np',
  gtmContainerIds: ['GTM-NFGJ9G48', 'GTM-MDVCNT8W'] as const
};
export const isAuthConfigured = Boolean(config.userPoolId && config.userPoolClientId);
