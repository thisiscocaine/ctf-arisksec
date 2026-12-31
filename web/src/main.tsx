
import React from 'react';
import ReactDOM from 'react-dom/client';

import { Amplify } from 'aws-amplify';
import { cognitoUserPoolsTokenProvider } from 'aws-amplify/auth/cognito';
import { sessionStorage } from 'aws-amplify/utils';

import { config } from './config';
import App from './App';
import './styles.css';

// Configure Cognito only when both required identifiers are available.
if (config.userPoolId && config.userPoolClientId) {
  Amplify.configure({
    Auth: {
      Cognito: {
        userPoolId: config.userPoolId,
        userPoolClientId: config.userPoolClientId,
        loginWith: {
          email: true,
        },
      },
    },
  });

  // Use Amplify's asynchronous sessionStorage adapter.
  // Cognito tokens are scoped to the current browser tab.
  cognitoUserPoolsTokenProvider.setKeyValueStorage(sessionStorage);
}

// Ensure the application root exists before mounting React.
const rootElement = document.getElementById('root');

if (!rootElement) {
  throw new Error('Application root element "#root" was not found.');
}

ReactDOM.createRoot(rootElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
