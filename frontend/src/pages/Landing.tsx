import { useAuth } from 'react-oidc-context';

const steps = [
  { title: 'Upload your resume', body: 'Plus the job posting you are applying for.' },
  { title: 'Interview out loud', body: 'An AI interviewer asks tailored questions and follows up like a real one.' },
  { title: 'Get scored feedback', body: 'Structure, relevance and specificity, with a stronger sample answer.' },
];

export default function Landing() {
  const auth = useAuth();
  return (
    <div className="min-h-screen bg-gradient-to-b from-indigo-50 to-white">
      <div className="mx-auto max-w-4xl px-4 py-20 text-center">
        <p className="mb-3 text-sm font-medium tracking-wide text-indigo-700 uppercase">MockMate</p>
        <h1 className="mb-4 text-4xl font-bold sm:text-5xl">Practice the interview before the interview.</h1>
        <p className="mx-auto mb-8 max-w-2xl text-lg text-slate-600">
          Voice mock interviews tailored to your resume and the exact job posting, with instant, rubric-based feedback.
        </p>
        <button
          onClick={() => auth.signinRedirect()}
          className="rounded-lg bg-indigo-600 px-6 py-3 text-lg font-medium text-white shadow hover:bg-indigo-700"
        >
          Sign in to start
        </button>
        <p className="mt-3 text-sm text-slate-500">Email and password, or continue with Google.</p>

        <div className="mt-16 grid gap-4 text-left sm:grid-cols-3">
          {steps.map((s, i) => (
            <div key={s.title} className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="mb-2 text-sm font-semibold text-indigo-700">Step {i + 1}</div>
              <div className="mb-1 font-medium">{s.title}</div>
              <div className="text-sm text-slate-600">{s.body}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
