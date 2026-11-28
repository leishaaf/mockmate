import { useAuth } from 'react-oidc-context';
import { Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import Dashboard from './pages/Dashboard';
import InterviewRoom from './pages/InterviewRoom';
import Landing from './pages/Landing';
import NewInterview from './pages/NewInterview';
import Results from './pages/Results';

export default function App() {
  const auth = useAuth();

  if (auth.isLoading) {
    return <div className="grid min-h-screen place-items-center text-slate-500">Loading…</div>;
  }
  if (auth.error) {
    return (
      <div className="grid min-h-screen place-items-center px-4 text-center">
        <div>
          <p className="mb-4 text-red-700">Sign-in error: {auth.error.message}</p>
          <button className="rounded-md bg-indigo-600 px-4 py-2 text-white" onClick={() => auth.signinRedirect()}>
            Try again
          </button>
        </div>
      </div>
    );
  }
  if (!auth.isAuthenticated) return <Landing />;

  return (
    <Layout>
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/new" element={<NewInterview />} />
        <Route path="/interview/:id" element={<InterviewRoom />} />
        <Route path="/results/:id" element={<Results />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
}
