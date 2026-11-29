import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { uploadToS3, useApi, type SavedResume } from '../api';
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

  // "Practice again": /new?from=<interviewId> prefills the form from an earlier interview.
  const [params] = useSearchParams();
  const fromId = params.get('from');
  const [sameQuestions, setSameQuestions] = useState(true);
  const [loadingPrevious, setLoadingPrevious] = useState(Boolean(fromId));

  useEffect(() => {
    if (!fromId) return;
    api
      .getInterview(fromId)
      .then((iv) => {
        setCompany(iv.company);
        setRole(iv.role);
        setJobPosting(iv.jobPosting);
        if (iv.resumeId) {
          const earlier: SavedResume = { id: iv.resumeId, fileName: iv.resumeFileName, createdAt: null, characters: 0 };
          setSavedResumes((list) => (list.some((r) => r.id === earlier.id) ? list : [earlier, ...list]));
          setChoice(earlier.id);
        }
      })
      .catch(() => setError('Could not load your earlier interview. You can still fill in the form.'))
      .finally(() => {
        setLoadingPrevious(false);
        setStatus(null);
      });
  }, [api, fromId]);
  const repeating = Boolean(fromId && !loadingPrevious);

  // Saved resumes: pick one from before instead of uploading again. `choice` is a resume id or 'new'.
  const [savedResumes, setSavedResumes] = useState<SavedResume[]>([]);
  const [loadingResumes, setLoadingResumes] = useState(true);
  const [choice, setChoice] = useState<string | null>(null);
  useEffect(() => {
    api
      .listResumes()
      .then(({ resumes }) =>
        setSavedResumes((list) => [...list.filter((r) => !resumes.some((x) => x.id === r.id)), ...resumes]),
      )
      .catch(() => undefined) // not fatal: the user can still upload a file
      .finally(() => setLoadingResumes(false));
  }, [api]);
  const selected = choice ?? savedResumes[0]?.id ?? 'new';
  const reuseId = selected === 'new' ? null : selected;

  function validate(): string | null {
    if (!reuseId && !file) return 'Upload your resume (PDF) or pick a saved one.';
    if (!reuseId && file && file.type !== 'application/pdf') return 'Your resume must be a PDF.';
    if (!reuseId && file && file.size > MAX_BYTES) return 'Your resume must be 5 MB or smaller.';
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
      let resumeId = reuseId ?? '';
      if (!reuseId && file) {
        setStatus('Uploading your resume securely…');
        const { uploadUrl, key } = await api.createUploadUrl();
        await uploadToS3(uploadUrl, file);

        setStatus('Reading your resume…');
        resumeId = (await api.saveResume(key, file.name)).resumeId;
      }

      const repeatOf = fromId && sameQuestions ? fromId : undefined;
      setStatus(repeatOf ? 'Setting up the same questions…' : 'Writing questions tailored to you and this job…');
      const { interviewId } = await api.createInterview({ resumeId, company, role, jobPosting, turnstileToken: token!, repeatOf });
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
      <h1 className="mb-1 text-2xl font-semibold">{fromId ? 'Practice again' : 'New mock interview'}</h1>
      <p className="mb-6 text-slate-600">5 spoken questions tailored to your resume and this job. About 10 minutes.</p>
      {loadingPrevious && <p className="mb-4 text-slate-500">Loading your earlier interview…</p>}

      <ErrorBanner message={error} />
      <InfoBanner message={busy ? status : null} />

      <form onSubmit={onSubmit} className="space-y-5 rounded-xl border border-slate-200 bg-white p-6">
        {repeating && (
          <fieldset className="rounded-lg bg-indigo-50 p-4">
            <legend className="sr-only">Which questions</legend>
            <label className="mb-2 flex items-start gap-2">
              <input type="radio" name="mode" className="mt-1" checked={sameQuestions} onChange={() => setSameQuestions(true)} />
              <span>
                <span className="font-medium">Same 5 questions</span>
                <span className="block text-sm text-slate-600">Answer them again and compare your scores.</span>
              </span>
            </label>
            <label className="flex items-start gap-2">
              <input type="radio" name="mode" className="mt-1" checked={!sameQuestions} onChange={() => setSameQuestions(false)} />
              <span>
                <span className="font-medium">New questions, same job</span>
                <span className="block text-sm text-slate-600">Fresh questions from your resume and this posting.</span>
              </span>
            </label>
          </fieldset>
        )}
        <fieldset>
          <legend className="mb-1 block font-medium">Resume</legend>
          {loadingResumes && savedResumes.length === 0 && <p className="text-sm text-slate-500">Checking for saved resumes…</p>}
          {savedResumes.length > 0 && (
            <div className="mb-2 space-y-2">
              {savedResumes.map((r) => (
                <label
                  key={r.id}
                  className={`flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 ${
                    selected === r.id ? 'border-indigo-500 bg-indigo-50' : 'border-slate-200'
                  }`}
                >
                  <input type="radio" name="resume" checked={selected === r.id} onChange={() => setChoice(r.id)} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{r.fileName ?? 'Saved resume'}</span>
                    {r.createdAt && (
                      <span className="block text-sm text-slate-500">
                        Uploaded {new Date(r.createdAt).toLocaleDateString(undefined, { dateStyle: 'medium' })}
                      </span>
                    )}
                  </span>
                </label>
              ))}
              <label
                className={`flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 ${
                  selected === 'new' ? 'border-indigo-500 bg-indigo-50' : 'border-slate-200'
                }`}
              >
                <input type="radio" name="resume" checked={selected === 'new'} onChange={() => setChoice('new')} />
                <span className="font-medium">Upload a new resume</span>
              </label>
            </div>
          )}
          {selected === 'new' && (
            <div>
              <label className="mb-1 block text-sm text-slate-600" htmlFor="resume">
                PDF, max 5 MB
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
          )}
        </fieldset>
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
          disabled={busy || loadingPrevious}
          className="w-full rounded-lg bg-indigo-600 px-4 py-3 font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
        >
          {busy ? 'Preparing your interview…' : 'Start interview'}
        </button>
      </form>
    </div>
  );
}
