import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useApi, type Question } from '../api';
import { ErrorBanner, InfoBanner } from '../components/Layout';
import {
  getVoiceSpeed,
  playInterviewerAudio,
  setVoiceSpeed,
  SPEED_OPTIONS,
  stopInterviewerAudio,
  useSpeechRecognition,
} from '../speech';

type Phase = 'loading' | 'ready' | 'speaking' | 'waiting' | 'listening' | 'submitting' | 'finishing';

const categoryLabel: Record<Question['category'], string> = {
  intro: 'Introduction',
  behavioral: 'Behavioral',
  technical: 'Technical',
  design: 'System design',
};

export default function InterviewRoom() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const [info, setInfo] = useState<string | null>(null);
  const onWaking = useCallback(() => setInfo('Waking up the database…'), []);
  const api = useApi(onWaking);
  const speech = useSpeechRecognition();

  const [phase, setPhase] = useState<Phase>('loading');
  const [question, setQuestion] = useState<Question | null>(null);
  const [total, setTotal] = useState(5);
  const [company, setCompany] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [typing, setTyping] = useState(false);
  const [typedAnswer, setTypedAnswer] = useState('');
  const answerStartedAt = useRef<number>(0);
  const [speed, setSpeed] = useState(getVoiceSpeed());

  // Load the interview and find the current question.
  useEffect(() => {
    api
      .getInterview(id)
      .then((iv) => {
        if (iv.status === 'completed' || !iv.currentQuestion) return navigate(`/results/${id}`, { replace: true });
        setQuestion(iv.currentQuestion);
        setTotal(iv.totalQuestions);
        setCompany(iv.company);
        setPhase('ready');
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setInfo(null));
    return () => stopInterviewerAudio();
  }, [api, id, navigate]);

  const ask = useCallback(
    async (q: Question) => {
      setPhase('speaking');
      let audio: string | null = null;
      try {
        audio = (await api.speech(q.text)).audio;
      } catch {
        audio = null; // fall back to the browser's built-in voice
      }
      await playInterviewerAudio(audio, q.text);
      setPhase('waiting');
    },
    [api],
  );

  function startAnswering() {
    setError(null);
    answerStartedAt.current = Date.now();
    if (typing) return setPhase('listening');
    speech.start();
    setPhase('listening');
  }

  async function finishAnswer() {
    if (!question) return;
    if (!typing) speech.stop();
    const transcript = (typing ? typedAnswer : speech.transcript).trim();
    if (transcript.length < 3) {
      setError(typing ? 'Type an answer first.' : "We didn't catch an answer. Try again, or switch to typing.");
      setPhase('waiting');
      return;
    }
    setPhase('submitting');
    try {
      const seconds = Math.round((Date.now() - answerStartedAt.current) / 1000);
      const res = await api.submitAnswer(id, question.id, transcript, seconds);
      setTypedAnswer('');
      speech.setTranscript('');
      if (res.done || !res.nextQuestion) {
        setPhase('finishing');
        await api.completeInterview(id);
        navigate(`/results/${id}`);
        return;
      }
      setQuestion(res.nextQuestion);
      await ask(res.nextQuestion);
    } catch (e) {
      setError((e as Error).message);
      setPhase('waiting');
    } finally {
      setInfo(null);
    }
  }

  if (phase === 'loading') {
    return (
      <div className="text-slate-500">
        <InfoBanner message={info} />
        <ErrorBanner message={error} />
        {!error && 'Loading interview…'}
      </div>
    );
  }

  const shownText = typing ? typedAnswer : speech.transcript;

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-4 flex items-center justify-between text-sm">
        <Link to="/" className="text-indigo-700 hover:underline">
          ← Back to dashboard
        </Link>
        <span className="text-slate-500">Answers are saved. Continue any time.</span>
      </div>
      <InfoBanner message={info} />
      <ErrorBanner message={error ?? speech.error} />

      <div className="mb-4 flex items-center justify-between text-sm text-slate-500">
        <span>
          {company} · Question {question?.position} of {total}
        </span>
        <span className="flex gap-2">
          {question && <span className="rounded-full bg-slate-100 px-2 py-0.5">{categoryLabel[question.category]}</span>}
          {question?.isFollowup && <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-indigo-700">Follow-up</span>}
        </span>
      </div>
      <div className="mb-6 h-1.5 overflow-hidden rounded-full bg-slate-200">
        <div className="h-full bg-indigo-600 transition-all" style={{ width: `${(((question?.position ?? 1) - 1) / total) * 100}%` }} />
      </div>

      <section className="mb-6 rounded-xl border border-slate-200 bg-white p-6">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-medium text-indigo-700">
            <span className={`inline-block h-2.5 w-2.5 rounded-full ${phase === 'speaking' ? 'animate-pulse bg-indigo-600' : 'bg-slate-300'}`} />
            Interviewer {phase === 'speaking' && '· speaking'}
          </div>
          <div className="flex items-center gap-1 text-xs" role="group" aria-label="Interviewer speaking speed">
            <span className="mr-1 text-slate-500">Speed</span>
            {SPEED_OPTIONS.map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={speed === s}
                onClick={() => {
                  setVoiceSpeed(s);
                  setSpeed(s);
                }}
                className={`rounded-md px-2 py-1 ${speed === s ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`}
              >
                {s}×
              </button>
            ))}
          </div>
        </div>
        <p className="text-xl leading-relaxed">{phase === 'ready' ? 'Ready when you are.' : question?.text}</p>
        {phase === 'waiting' && question && (
          <button onClick={() => ask(question)} className="mt-3 text-sm text-indigo-700 hover:underline">
            Replay question
          </button>
        )}
      </section>

      {phase === 'ready' && (
        <div className="text-center">
          <p className="mb-4 text-slate-600">The interviewer will speak each question. Answer out loud; we transcribe as you talk.</p>
          <button
            onClick={() => question && ask(question)}
            className="rounded-lg bg-indigo-600 px-6 py-3 text-lg font-medium text-white hover:bg-indigo-700"
          >
            Begin interview
          </button>
        </div>
      )}

      {(phase === 'waiting' || phase === 'listening' || phase === 'submitting' || phase === 'finishing') && (
        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="mb-3 text-sm font-medium text-slate-600">Your answer</div>
          {typing ? (
            <textarea
              className="mb-4 h-40 w-full rounded-md border border-slate-300 p-3 focus:border-indigo-500 focus:outline-none"
              value={typedAnswer}
              onChange={(e) => {
                setTypedAnswer(e.target.value);
                setError(null);
              }}
              placeholder="Type your answer"
              disabled={phase === 'submitting' || phase === 'finishing'}
            />
          ) : (
            <div className="mb-4 min-h-[120px] rounded-md bg-slate-50 p-3 text-slate-800">
              {shownText || <span className="text-slate-400">{phase === 'listening' ? 'Listening…' : 'Press the mic and answer out loud.'}</span>}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            {phase === 'waiting' && (
              <button
                onClick={startAnswering}
                className="flex items-center gap-2 rounded-full bg-red-600 px-5 py-3 font-medium text-white hover:bg-red-700"
              >
                <span aria-hidden>●</span> {typing ? 'Start answer' : 'Start answering'}
              </button>
            )}
            {phase === 'listening' && (
              <button onClick={finishAnswer} className={`rounded-full bg-slate-900 px-5 py-3 font-medium text-white ${typing ? '' : 'recording'}`}>
                Done answering
              </button>
            )}
            {phase === 'submitting' && <span className="text-slate-600">Evaluating your answer…</span>}
            {phase === 'finishing' && <span className="text-slate-600">Scoring your interview…</span>}

            {phase === 'waiting' && (
              <button onClick={() => setTyping((t) => !t)} className="ml-auto text-sm text-slate-500 hover:underline">
                {typing ? 'Use microphone instead' : 'Type instead'}
              </button>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
