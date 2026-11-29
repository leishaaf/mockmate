import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useApi, type InterviewDetail } from '../api';
import { ErrorBanner, InfoBanner } from '../components/Layout';

function ScorePill({ label, value }: { label: string; value: number | null | undefined }) {
  return (
    <div className="rounded-lg bg-slate-50 px-3 py-2 text-center">
      <div className="text-xs text-slate-500">{label}</div>
      <div className="font-semibold">{value ?? '–'}/10</div>
    </div>
  );
}

export default function Results() {
  const { id = '' } = useParams();
  const [info, setInfo] = useState<string | null>(null);
  const onWaking = useCallback(() => setInfo('Waking up the database…'), []);
  const api = useApi(onWaking);
  const [data, setData] = useState<InterviewDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getInterview(id)
      .then((iv) => (iv.status !== 'completed' && !iv.currentQuestion ? api.completeInterview(id) : iv))
      .then(setData)
      .catch((e: Error) => setError(e.message))
      .finally(() => setInfo(null));
  }, [api, id]);

  if (!data) {
    return (
      <div>
        <InfoBanner message={info} />
        <ErrorBanner message={error} />
        {!error && <p className="text-slate-500">Loading results…</p>}
      </div>
    );
  }

  const usedFallback = data.questions.some((q) => q.source === 'fallback');

  return (
    <div>
      <Link to="/" className="mb-4 inline-block text-sm text-indigo-700 hover:underline">
        ← Back to dashboard
      </Link>
      <section className="mb-8 rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold">
              {data.role} · {data.company}
            </h1>
            <p className="text-sm text-slate-500">{new Date(data.createdAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</p>
          </div>
          <div className="rounded-xl bg-indigo-600 px-5 py-3 text-center text-white">
            <div className="text-xs uppercase opacity-80">Overall</div>
            <div className="text-3xl font-bold">{data.overallScore ?? '–'}/10</div>
          </div>
        </div>
        {data.summary && <p className="mt-4 leading-relaxed text-slate-700">{data.summary}</p>}
        <Link
          to={`/new?from=${data.id}`}
          className="mt-4 inline-block rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
        >
          Practice again
        </Link>
        {usedFallback && (
          <p className="mt-3 text-sm text-amber-800">
            The AI question generator was unavailable, so this interview used our standard question bank.
          </p>
        )}
      </section>

      <ol className="space-y-4">
        {data.questions.map((q) => (
          <li key={q.id} className={`rounded-xl border border-slate-200 bg-white p-5 ${q.isFollowup ? 'ml-6 border-l-4 border-l-indigo-300' : ''}`}>
            <div className="mb-1 text-xs font-medium text-indigo-700 uppercase">
              {q.isFollowup ? 'Follow-up' : `Question ${q.position} · ${q.category}`}
            </div>
            <p className="mb-3 font-medium">{q.text}</p>
            <div className="mb-3 rounded-md bg-slate-50 p-3 text-sm text-slate-700">
              <span className="font-medium">Your answer: </span>
              {q.answer ?? <em>Not answered</em>}
            </div>
            {q.feedback ? (
              <>
                <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <ScorePill label="Score" value={q.feedback.score} />
                  <ScorePill label="Structure" value={q.feedback.structure} />
                  <ScorePill label="Relevance" value={q.feedback.relevance} />
                  <ScorePill label="Specificity" value={q.feedback.specificity} />
                </div>
                <p className="mb-1 text-sm">
                  <span className="font-medium text-green-700">Strengths: </span>
                  {q.feedback.strengths}
                </p>
                <p className="mb-2 text-sm">
                  <span className="font-medium text-amber-700">Improve: </span>
                  {q.feedback.improvements}
                </p>
                <details className="text-sm">
                  <summary className="cursor-pointer text-indigo-700">See a stronger sample answer</summary>
                  <p className="mt-2 text-slate-700">{q.feedback.sampleAnswer}</p>
                </details>
              </>
            ) : (
              q.answer && <p className="text-sm text-slate-500">Feedback was unavailable for this answer.</p>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}
