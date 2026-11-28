// Public configuration (safe to ship to the browser). Values come from .env at build time.
function required(name: string, value: string | undefined): string {
  if (!value) throw new Error(`Missing ${name} in .env`);
  return value.replace(/\/$/, '');
}

export const config = {
  apiUrl: required('VITE_API_URL', import.meta.env.VITE_API_URL),
  cognitoAuthority: required('VITE_COGNITO_AUTHORITY', import.meta.env.VITE_COGNITO_AUTHORITY),
  cognitoClientId: required('VITE_COGNITO_CLIENT_ID', import.meta.env.VITE_COGNITO_CLIENT_ID),
  cognitoDomain: required('VITE_COGNITO_DOMAIN', import.meta.env.VITE_COGNITO_DOMAIN),
  turnstileSiteKey: required('VITE_TURNSTILE_SITE_KEY', import.meta.env.VITE_TURNSTILE_SITE_KEY),
};
