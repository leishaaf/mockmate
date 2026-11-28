import type { ReactNode } from 'react';
import { useAuth } from 'react-oidc-context';
import { Link } from 'react-router-dom';
import { config } from '../config';

export function signOut(auth: ReturnType<typeof useAuth>) {
  const logoutUri = window.location.origin; // must exactly match a Cognito "Allowed sign-out URL"
  auth.removeUser().finally(() => {
    // Ends the Cognito session too, so the next sign-in shows the login page.
    window.location.href = `${config.cognitoDomain}/logout?client_id=${config.cognitoClientId}&logout_uri=${encodeURIComponent(logoutUri)}`;
  });
}

export function Layout({ children }: { children: ReactNode }) {
  const auth = useAuth();
  const name = auth.user?.profile.name ?? auth.user?.profile.email;
  return (
    <div className="min-h-screen">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-3">
          <Link to="/" className="text-lg font-semibold text-indigo-700">
            MockMate
          </Link>
          <div className="flex items-center gap-3 text-sm">
            {name && <span className="hidden text-slate-500 sm:inline">{name}</span>}
            <button onClick={() => signOut(auth)} className="rounded-md border border-slate-300 px-3 py-1.5 hover:bg-slate-100">
              Sign out
            </button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-4xl px-4 py-8">{children}</main>
    </div>
  );
}

export function ErrorBanner({ message }: { message: string | null }) {
  if (!message) return null;
  return <div className="mb-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{message}</div>;
}

export function InfoBanner({ message }: { message: string | null }) {
  if (!message) return null;
  return <div className="mb-4 rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">{message}</div>;
}
