// Typed client for the MockMate REST API. Sends the Cognito ID token on every request.
import { useMemo } from 'react';
import { useAuth } from 'react-oidc-context';
import { config } from './config';

export type Category = 'intro' | 'behavioral' | 'technical' | 'design';

export interface Question {
  id: string;
  position: number;
  category: Category;
  text: string;
  isFollowup: boolean;
  source: 'ai' | 'fallback';
}

export interface Feedback {
  score: number;
  structure: number;
  relevance: number;
  specificity: number;
  strengths: string;
  improvements: string;
  sampleAnswer: string;
}

export interface SavedResume {
  id: string;
  fileName: string | null;
  createdAt: string | null;
  characters: number;
}

export interface InterviewSummary {
  id: string;
  company: string;
  role: string;
  status: 'in_progress' | 'completed';
  overallScore: number | null;
  createdAt: string;
  completedAt: string | null;
}

export interface InterviewDetail {
  id: string;
  company: string;
  role: string;
  status: 'in_progress' | 'completed';
  overallScore: number | null;
  summary: string | null;
  createdAt: string;
  jobPosting: string;
  resumeId: string | null;
  resumeFileName: string | null;
  totalQuestions: number;
  currentQuestion: Question | null;
  questions: (Question & { answer: string | null; feedback: Feedback | null })[];
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function request<T>(token: string | undefined, method: string, path: string, body?: unknown, onWaking?: () => void): Promise<T> {
  for (let attempt = 0; attempt < 3; attempt++) {
    let res: Response;
    try {
      res = await fetch(`${config.apiUrl}${path}`, {
        method,
        headers: { Authorization: token ?? '', 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new ApiError(0, 'NETWORK', 'Could not reach the server. Check your connection.');
    }
    const data = res.status === 204 ? null : await res.json().catch(() => null);
    if (res.ok) return data as T;

    // Aurora scales to zero; the API tells us when it's waking up, so wait and retry.
    if (res.status === 503 && data?.error === 'DB_WAKING' && attempt < 2) {
      onWaking?.();
      await sleep(5000);
      continue;
    }
    if (res.status === 429) throw new ApiError(429, 'RATE_LIMITED', 'Too many requests. Please wait a few seconds.');
    throw new ApiError(res.status, data?.error ?? 'ERROR', data?.message ?? `Request failed (${res.status})`);
  }
  throw new ApiError(503, 'DB_WAKING', 'The database is still waking up. Please try again.');
}

export function useApi(onWaking?: () => void) {
  const auth = useAuth();
  const token = auth.user?.id_token;
  return useMemo(
    () => ({
      listInterviews: () => request<{ interviews: InterviewSummary[] }>(token, 'GET', '/interviews', undefined, onWaking),
      getInterview: (id: string) => request<InterviewDetail>(token, 'GET', `/interviews/${id}`, undefined, onWaking),
      deleteInterview: (id: string) => request<null>(token, 'DELETE', `/interviews/${id}`, undefined, onWaking),
      listResumes: () => request<{ resumes: SavedResume[] }>(token, 'GET', '/resumes', undefined, onWaking),
      createUploadUrl: () =>
        request<{ uploadUrl: string; key: string }>(token, 'POST', '/resumes/upload-url', {}, onWaking),
      saveResume: (key: string, fileName: string) =>
        request<{ resumeId: string; characters: number; preview: string }>(token, 'POST', '/resumes', { key, fileName }, onWaking),
      createInterview: (input: {
        resumeId: string;
        company: string;
        role: string;
        jobPosting: string;
        turnstileToken: string;
        repeatOf?: string;
      }) =>
        request<{ interviewId: string; source: 'ai' | 'fallback'; question: Question | null }>(token, 'POST', '/interviews', input, onWaking),
      submitAnswer: (id: string, questionId: string, transcript: string, durationSeconds: number) =>
        request<{ graded: boolean; done: boolean; nextQuestion: Question | null }>(
          token,
          'POST',
          `/interviews/${id}/answers`,
          { questionId, transcript, durationSeconds },
          onWaking,
        ),
      completeInterview: (id: string) => request<InterviewDetail>(token, 'POST', `/interviews/${id}/complete`, {}, onWaking),
      speech: (text: string) => request<{ audio: string }>(token, 'POST', '/speech', { text }, onWaking),
    }),
    [token, onWaking],
  );
}

/** Uploads the PDF straight to S3 using the presigned URL (the file never passes through Lambda). */
export async function uploadToS3(uploadUrl: string, file: File): Promise<void> {
  const res = await fetch(uploadUrl, { method: 'PUT', headers: { 'Content-Type': 'application/pdf' }, body: file });
  if (!res.ok) throw new ApiError(res.status, 'UPLOAD_FAILED', 'Resume upload failed. Please try again.');
}
