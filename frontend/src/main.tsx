import React from 'react';
import ReactDOM from 'react-dom/client';
import { AuthProvider } from 'react-oidc-context';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { config } from './config';
import './index.css';

// Cognito managed login, authorization code flow with PKCE (no client secret in the browser).
const oidcConfig = {
  authority: config.cognitoAuthority,
  client_id: config.cognitoClientId,
  redirect_uri: window.location.origin, // must exactly match a Cognito "Allowed callback URL" (no trailing slash)
  post_logout_redirect_uri: window.location.origin,
  response_type: 'code',
  scope: 'openid email',
  // Remove ?code=...&state=... from the address bar after sign-in.
  onSigninCallback: () => window.history.replaceState({}, document.title, window.location.pathname),
};

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AuthProvider {...oidcConfig}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </AuthProvider>
  </React.StrictMode>,
);
