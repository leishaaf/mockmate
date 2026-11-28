// Gemini integration: question generation, answer grading + follow-up decision, summary.
import { GoogleGenAI, Type, type Schema } from '@google/genai';
import { getAppSecrets } from './secrets.js';
import { log, metric, sleep, withTimeout } from './util.js';

let clientPromise: Promise<GoogleGenAI> | undefined;

function getClient(): Promise<GoogleGenAI> {
  if (!clientPromise) {
    clientPromise = getAppSecrets().then((s) => new GoogleGenAI({ apiKey: s.LLM_API_KEY }));
  }
  return clientPromise;
}

/** Calls Gemini and parses a JSON response. Retries once with backoff, 10s timeout per attempt. */
async function generateJson<T>(operation: string, prompt: string, schema: Schema, temperature: number): Promise<T> {
  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  let lastError: unknown;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const start = Date.now();
    try {
      const ai = await getClient();
      const res = await withTimeout(
        ai.models.generateContent({
          model,
          contents: prompt,
          config: { responseMimeType: 'application/json', responseSchema: schema, temperature },
        }),
        10000,
        `gemini ${operation}`,
      );
      metric('GeminiLatency', Date.now() - start, 'Milliseconds', { Operation: operation });
      return JSON.parse(res.text ?? '') as T;
    } catch (err) {
      lastError = err;
      metric('GeminiErrors', 1, 'Count', { Operation: operation });
      log('warn', 'gemini call failed', { operation, attempt, error: String(err) });
      if (attempt < 2) await sleep(800);
    }
  }
  throw lastError;
}

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}…` : text);

// ---------- 1. Generate tailored questions ----------

export type Category = 'intro' | 'behavioral' | 'technical' | 'design';
export interface GeneratedQuestion {
  category: Category;
  text: string;
}

export const QUESTION_PLAN: Category[] = ['intro', 'behavioral', 'behavioral', 'technical', 'design'];

const questionsSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    questions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          category: { type: Type.STRING, enum: ['intro', 'behavioral', 'technical', 'design'] },
          text: { type: Type.STRING },
        },
        required: ['category', 'text'],
      },
    },
  },
  required: ['questions'],
};

export async function generateQuestions(input: {
  company: string;
  role: string;
  jobPosting: string;
  resume: string;
}): Promise<GeneratedQuestion[]> {
  const prompt = `You are a senior interviewer at ${input.company} hiring for the role "${input.role}".
Write exactly 5 spoken interview questions in this order:
1. intro: why this candidate fits ${input.company} and this role
2. behavioral: tied to the company's likely values or the job posting
3. behavioral: tied to a specific experience on the candidate's resume
4. technical: a concept from a skill required in the job posting
5. design: a scenario or system design question relevant to this role

Rules:
- Connect the candidate's resume to the job posting. Mention specific projects, companies or skills from the resume where natural.
- Each question must be one or two sentences, conversational, meant to be read aloud. No bullet points, no numbering.
- Do not ask for illegal or personal information.

JOB POSTING:
${clip(input.jobPosting, 6000)}

CANDIDATE RESUME:
${clip(input.resume, 8000)}`;

  const out = await generateJson<{ questions: GeneratedQuestion[] }>('generate_questions', prompt, questionsSchema, 0.8);
  const questions = (out.questions ?? []).filter((q) => q?.text?.trim());
  if (questions.length < 5) throw new Error(`Gemini returned ${questions.length} questions`);
  return QUESTION_PLAN.map((category, i) => ({ category, text: questions[i].text.trim() }));
}

// ---------- 2. Grade an answer and decide on a follow-up ----------

export interface Evaluation {
  score: number;
  structure: number;
  relevance: number;
  specificity: number;
  strengths: string;
  improvements: string;
  sample_answer: string;
  needs_followup: boolean;
  followup_question: string;
}

const evaluationSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    score: { type: Type.INTEGER, description: 'Overall 1-10' },
    structure: { type: Type.INTEGER, description: '1-10. STAR for behavioral, logical flow for technical/design' },
    relevance: { type: Type.INTEGER, description: '1-10. Did it answer the question asked' },
    specificity: { type: Type.INTEGER, description: '1-10. Concrete details, numbers, own contribution' },
    strengths: { type: Type.STRING },
    improvements: { type: Type.STRING },
    sample_answer: { type: Type.STRING },
    needs_followup: { type: Type.BOOLEAN },
    followup_question: { type: Type.STRING },
  },
  required: [
    'score',
    'structure',
    'relevance',
    'specificity',
    'strengths',
    'improvements',
    'sample_answer',
    'needs_followup',
    'followup_question',
  ],
};

const clamp = (n: unknown) => Math.min(10, Math.max(1, Math.round(Number(n) || 1)));

export async function evaluateAnswer(input: {
  company: string;
  role: string;
  category: string;
  question: string;
  answer: string;
  isFollowup: boolean;
  resume: string;
  jobPosting: string;
}): Promise<Evaluation> {
  const prompt = `You are an experienced interviewer at ${input.company} for the role "${input.role}".
Grade the candidate's spoken answer (transcribed by speech recognition, so ignore filler words and small transcription errors).

Rubric (each 1-10):
- structure: ${input.category === 'behavioral' || input.category === 'intro' ? 'STAR format (Situation, Task, Action, Result)' : 'clear, logical reasoning and trade-offs'}
- relevance: answers the actual question
- specificity: concrete details, metrics, and the candidate's own contribution
- score: overall quality

Write "strengths" and "improvements" as 1-2 short sentences each, addressed to the candidate as "you".
Write "sample_answer" as a strong 3-5 sentence answer this candidate could give, using their resume.

Follow-up rule: ${
    input.isFollowup
      ? 'This answer is already a follow-up. Set needs_followup to false and followup_question to "".'
      : 'If the answer is vague, misses their personal contribution, or skips an obvious trade-off, set needs_followup to true and write ONE short, natural follow-up question a real interviewer would ask. Otherwise set needs_followup to false and followup_question to "".'
  }

QUESTION (${input.category}): ${input.question}

CANDIDATE ANSWER: ${clip(input.answer, 4000)}

RESUME (context): ${clip(input.resume, 3000)}

JOB POSTING (context): ${clip(input.jobPosting, 2000)}`;

  const out = await generateJson<Evaluation>('evaluate_answer', prompt, evaluationSchema, 0.3);
  return {
    ...out,
    score: clamp(out.score),
    structure: clamp(out.structure),
    relevance: clamp(out.relevance),
    specificity: clamp(out.specificity),
    needs_followup: !input.isFollowup && Boolean(out.needs_followup) && Boolean(out.followup_question?.trim()),
    followup_question: (out.followup_question ?? '').trim(),
  };
}

// ---------- 3. Overall summary ----------

const summarySchema: Schema = {
  type: Type.OBJECT,
  properties: { summary: { type: Type.STRING } },
  required: ['summary'],
};

export async function summarizeInterview(input: {
  company: string;
  role: string;
  overallScore: number;
  items: { question: string; score: number | null; improvements: string | null }[];
}): Promise<string> {
  const prompt = `Summarize this mock interview for the candidate in 3-4 sentences, addressed as "you".
Mention their strongest area, their biggest improvement area, and one concrete thing to practice before a real ${input.role} interview at ${input.company}.
Overall score: ${input.overallScore}/10.
${input.items.map((i, n) => `Q${n + 1}: ${i.question}\nScore: ${i.score ?? 'n/a'}\nImprovement: ${i.improvements ?? 'n/a'}`).join('\n\n')}`;
  const out = await generateJson<{ summary: string }>('summarize', prompt, summarySchema, 0.4);
  return out.summary.trim();
}
