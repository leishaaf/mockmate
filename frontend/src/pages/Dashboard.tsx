import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useApi, type InterviewSummary } from '../api';
import { ErrorBanner, InfoBanner } from '../components/Layout';

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

export default function Dashboard() {
  const [waking, setWaking] = useState(false);
  const onWaking = useCallback(() => setWaking(true), []);
  const api = useApi(onWaking);
  const [interviews, setInterviews] = useState<InterviewSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);

  async function remove(i: InterviewSummary) {
    if (!window.confirm(`Delete "${i.role} · ${i.company}" and all its answers and feedback? This can't be undone.`)) return;
    setDeleting(i.id);
    setError(null);
    try {
      await api.deleteInterview(i.id);
      setInterviews((list) => list?.filter((x) => x.id !== i.id) ?? null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setDeleting(null);
    }
  }

  useEffect(() => {
    api
      .listInterviews()
      .then((r) => setInterviews(r.interviews))
      .catch((e: Error) => setError(e.message))
      .finally(() => setWaking(false));
  }, [api]);

  const chartData = (interviews ?? [])
    .filter((i) => i.status === 'completed' && i.overallScore !== null)
    .reverse()
    .map((i) => ({ date: fmtDate(i.createdAt), score: i.overallScore, label: `${i.company} · ${i.role}` }));

  return (
    <div>
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Your interviews</h1>
        <Link to="/new" className="rounded-lg bg-indigo-600 px-4 py-2 font-medium text-white hover:bg-indigo-700">
          Start new interview
        </Link>
      </div>

      <InfoBanner message={waking ? 'Waking up the database… this takes a few seconds after a quiet period.' : null} />
      <ErrorBanner message={error} />

      {chartData.length > 0 && (
        <section className="mb-8 rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="mb-3 font-medium">Score over time</h2>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData} margin={{ top: 5, right: 10, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="date" fontSize={12} />
                <YAxis domain={[0, 10]} fontSize={12} />
                <Tooltip formatter={(v) => [`${v}/10`, 'Score']} labelFormatter={(_, p) => p?.[0]?.payload?.label ?? ''} />
                <Line type="monotone" dataKey="score" stroke="#4f46e5" strokeWidth={2} dot={{ r: 4 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}

      {interviews === null && !error && <p className="text-slate-500">Loading…</p>}
      {interviews?.length === 0 && (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-slate-600">
          No interviews yet. Start your first one to see your progress here.
        </div>
      )}

      <ul className="space-y-3">
        {interviews?.map((i) => (
          <li key={i.id} className="flex items-stretch gap-2">
            <Link
              to={i.status === 'completed' ? `/results/${i.id}` : `/interview/${i.id}`}
              className="flex flex-1 items-center justify-between rounded-xl border border-slate-200 bg-white p-4 hover:border-indigo-300"
            >
              <div>
                <div className="font-medium">
                  {i.role} · {i.company}
                </div>
                <div className="text-sm text-slate-500">{fmtDate(i.createdAt)}</div>
              </div>
              {i.status === 'completed' ? (
                <span className="rounded-full bg-indigo-50 px-3 py-1 text-sm font-semibold text-indigo-700">
                  {i.overallScore ?? '–'}/10
                </span>
              ) : (
                <span className="rounded-full bg-amber-50 px-3 py-1 text-sm font-medium text-amber-800">In progress</span>
              )}
            </Link>
            {i.status !== 'completed' && (
              <Link
                to={`/interview/${i.id}`}
                aria-label={`Continue interview: ${i.role} at ${i.company}`}
                className="flex w-36 items-center justify-center rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-amber-800 hover:border-amber-300 hover:bg-amber-50"
              >
                Continue
              </Link>
            )}
            {i.status === 'completed' && (
              <Link
                to={`/new?from=${i.id}`}
                aria-label={`Practice again: ${i.role} at ${i.company}`}
                className="flex w-36 items-center justify-center rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-indigo-700 hover:border-indigo-300 hover:bg-indigo-50"
              >
                Practice again
              </Link>
            )}
            <button
              type="button"
              onClick={() => remove(i)}
              disabled={deleting === i.id}
              aria-label={`Delete interview: ${i.role} at ${i.company}`}
              title="Delete interview"
              className="flex w-11 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-400 hover:border-red-300 hover:bg-red-50 hover:text-red-600 disabled:opacity-50"
            >
              <svg aria-hidden viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6" />
              </svg>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
