import { useCallback, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { uploadToS3, useApi } from '../api';
import { ErrorBanner, InfoBanner } from '../components/Layout';
import { Turnstile, type TurnstileHandle } from '../components/Turnstile';

const MAX_BYTES = 5 * 1024 * 1024;

export default function NewInterview() {
  const navigate = useNavigate();
  const [status, setStatus] = useState<string | null>(null);
  const onWaking = useCallback(() => setStatus('Waking up the database…'), []);
  const api = useApi(onWaking);
  const turnstile = useRef<TurnstileHandle>(null);

  const [file, setFile] = useState<File | null>(null);
  const [company, setCompany] = useState('');
  const [role, setRole] = useState('');
  const [jobPosting, setJobPosting] = useState('');
  const [token, setToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function validate(): string | null {
    if (!file) return 'Upload your resume (PDF).';
    if (file.type !== 'application/pdf') return 'Your resume must be a PDF.';
    if (file.size > MAX_BYTES) return 'Your resume must be 5 MB or smaller.';
    if (!company.trim()) return 'Enter the company name.';
    if (!role.trim()) return 'Enter the role.';
    if (jobPosting.trim().length < 50) return 'Paste the full job posting (at least a few sentences).';
    if (!token) return 'Please complete the human verification.';
    return null;
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const problem = validate();
    if (problem) return setError(problem);
    setError(null);
    setBusy(true);
    try {
      setStatus('Uploading your resume securely…');
      const { uploadUrl, key } = await api.createUploadUrl();
      await uploadToS3(uploadUrl, file!);

      setStatus('Reading your resume…');
      const { resumeId } = await api.saveResume(key, file!.name);

      setStatus('Writing questions tailored to you and this job…');
      const { interviewId } = await api.createInterview({ resumeId, company, role, jobPosting, turnstileToken: token! });
      navigate(`/interview/${interviewId}`);
    } catch (err) {
      setError((err as Error).message);
      setStatus(null);
      turnstile.current?.reset(); // Turnstile tokens are single-use
    } finally {
      setBusy(false);
    }
  }

  const input = 'w-full rounded-md border border-slate-300 px-3 py-2 focus:border-indigo-500 focus:outline-none';

  return (
    <div className="mx-auto max-w-2xl">
      <Link to="/" className="mb-4 inline-block text-sm text-indigo-700 hover:underline">
        ← Back to dashboard
      </Link>
      <h1 className="mb-1 text-2xl font-semibold">New mock interview</h1>
      <p className="mb-6 text-slate-600">5 spoken questions tailored to your resume and this job. About 10 minutes.</p>

      <ErrorBanner message={error} />
      <InfoBanner message={busy ? status : null} />

      <form onSubmit={onSubmit} className="space-y-5 rounded-xl border border-slate-200 bg-white p-6">
        <div>
          <label className="mb-1 block font-medium" htmlFor="resume">
            Resume (PDF, max 5 MB)
          </label>
          <input
            id="resume"
            type="file"
            accept="application/pdf"
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null);
              setError(null);
            }}
            className="block w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-indigo-50 file:px-3 file:py-2 file:text-indigo-700"
          />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block font-medium" htmlFor="company">
              Company
            </label>
            <input id="company" className={input} value={company} onChange={(e) => setCompany(e.target.value)} placeholder="Stripe" />
          </div>
          <div>
            <label className="mb-1 block font-medium" htmlFor="role">
              Role
            </label>
            <input id="role" className={input} value={role} onChange={(e) => setRole(e.target.value)} placeholder="Software Engineer Intern" />
          </div>
        </div>
        <div>
          <label className="mb-1 block font-medium" htmlFor="posting">
            Job posting
          </label>
          <textarea
            id="posting"
            className={`${input} h-48`}
            value={jobPosting}
            onChange={(e) => setJobPosting(e.target.value)}
            placeholder="Paste the full job description here"
          />
        </div>
        <Turnstile ref={turnstile} onToken={setToken} />
        <button
          type="submit"
          disabled={busy}
          className="w-full rounded-lg bg-indigo-600 px-4 py-3 font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
        >
          {busy ? 'Preparing your interview…' : 'Start interview'}
        </button>
      </form>
    </div>
  );
}
