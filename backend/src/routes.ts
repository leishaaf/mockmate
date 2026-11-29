// Route handlers for the MockMate REST API.
import { randomUUID } from 'node:crypto';
import { evaluateAnswer, generateQuestions, QUESTION_PLAN, summarizeInterview, type Category } from './ai.js';
import { isoUtc, one, p, query } from './db.js';
import { synthesize } from './speech.js';
import { createUploadUrl, extractResumeText } from './storage.js';
import { verifyTurnstile } from './turnstile.js';
import { HttpError, log, metric, requireString, requireUuid } from './util.js';

export interface Caller {
  userId: string;
  ip?: string;
}

interface QuestionRow {
  id: string;
  position: number;
  category: Category;
  text: string;
  is_followup: boolean;
  parent_question_id: string | null;
  source: 'ai' | 'fallback';
}

interface InterviewRow {
  id: string;
  user_id: string;
  resume_id: string | null;
  company: string;
  role: string;
  job_posting: string;
  status: 'in_progress' | 'completed';
  overall_score: string | number | null;
  summary: string | null;
  created_at: string;
  completed_at: string | null;
}

const toQuestion = (q: QuestionRow) => ({
  id: q.id,
  position: q.position,
  category: q.category,
  text: q.text,
  isFollowup: q.is_followup,
  source: q.source,
});

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

// ---------- users ----------

/** Creates the user row on first request (keyed by the Cognito "sub"), returns our user id. */
export async function upsertUser(claims: Record<string, string>): Promise<string> {
  const row = await one<{ id: string }>(
    `INSERT INTO users (cognito_sub, email, name)
     VALUES (:sub, :email, :name)
     ON CONFLICT (cognito_sub) DO UPDATE SET email = EXCLUDED.email, name = COALESCE(EXCLUDED.name, users.name)
     RETURNING id`,
    [p('sub', claims.sub), p('email', claims.email ?? null), p('name', claims.name ?? null)],
  );
  return row!.id;
}

async function loadInterview(caller: Caller, id: string): Promise<InterviewRow> {
  const interview = await one<InterviewRow>(
    `SELECT * FROM interviews WHERE id = :id AND user_id = :userId`,
    [p('id', id, 'UUID'), p('userId', caller.userId, 'UUID')],
  );
  if (!interview) throw new HttpError(404, 'NOT_FOUND', 'Interview not found');
  return interview;
}

async function nextUnansweredQuestion(interviewId: string): Promise<QuestionRow | undefined> {
  return one<QuestionRow>(
    `SELECT q.* FROM questions q
     LEFT JOIN answers a ON a.question_id = q.id
     WHERE q.interview_id = :id AND a.id IS NULL
     ORDER BY q.position, q.created_at
     LIMIT 1`,
    [p('id', interviewId, 'UUID')],
  );
}

async function resumeText(resumeId: string | null): Promise<string> {
  if (!resumeId) return '';
  const r = await one<{ extracted_text: string | null }>(`SELECT extracted_text FROM resumes WHERE id = :id`, [
    p('id', resumeId, 'UUID'),
  ]);
  return r?.extracted_text ?? '';
}

// ---------- POST /resumes/upload-url ----------

export async function createResumeUploadUrl(caller: Caller) {
  const key = `users/${caller.userId}/${randomUUID()}.pdf`;
  const uploadUrl = await createUploadUrl(key);
  return { uploadUrl, key, expiresInSeconds: 300 };
}

// ---------- POST /resumes ----------

export async function saveResume(caller: Caller, body: Record<string, unknown>) {
  const key = requireString(body.key, 'key', 300);
  const fileName = typeof body.fileName === 'string' ? body.fileName.slice(0, 200) : null;
  // Users may only register files under their own folder.
  if (!key.startsWith(`users/${caller.userId}/`)) throw new HttpError(403, 'FORBIDDEN', 'Not your upload');

  const text = await extractResumeText(key);
  const row = await one<{ id: string }>(
    `INSERT INTO resumes (user_id, s3_key, file_name, extracted_text)
     VALUES (:userId, :key, :fileName, :text) RETURNING id`,
    [p('userId', caller.userId, 'UUID'), p('key', key), p('fileName', fileName), p('text', text)],
  );
  log('info', 'resume saved', { resumeId: row!.id, chars: text.length });
  return { resumeId: row!.id, characters: text.length, preview: text.slice(0, 300) };
}

// ---------- GET /resumes ----------
// The caller's saved resumes so a new interview can reuse one without uploading again.
// The extracted text lives in Aurora, so a resume stays usable after its PDF expires from S3.
// One row per file name (the most recent upload of it), newest first.

export async function listResumes(caller: Caller) {
  const rows = await query<{ id: string; file_name: string | null; created_at: string; chars: number | string }>(
    `SELECT id, file_name, created_at, chars FROM (
       SELECT DISTINCT ON (coalesce(file_name, id::text)) id, file_name, created_at, length(extracted_text) AS chars
       FROM resumes
       WHERE user_id = :userId AND extracted_text IS NOT NULL AND length(extracted_text) > 0
       ORDER BY coalesce(file_name, id::text), created_at DESC
     ) latest
     ORDER BY created_at DESC LIMIT 10`,
    [p('userId', caller.userId, 'UUID')],
  );
  return {
    resumes: rows.map((r) => ({
      id: r.id,
      fileName: r.file_name,
      createdAt: isoUtc(r.created_at),
      characters: Number(r.chars),
    })),
  };
}

// ---------- POST /interviews ----------

async function fallbackQuestions(): Promise<{ category: Category; text: string }[]> {
  const rows = await query<{ category: Category; text: string }>(
    `SELECT category, text FROM fallback_questions ORDER BY random()`,
  );
  const used = new Set<string>();
  return QUESTION_PLAN.map((category) => {
    const pick = rows.find((r) => r.category === category && !used.has(r.text));
    if (!pick) throw new Error(`No fallback question for ${category}`);
    used.add(pick.text);
    return pick;
  });
}

export async function createInterview(caller: Caller, body: Record<string, unknown>) {
  await verifyTurnstile(body.turnstileToken, caller.ip);

  const company = requireString(body.company, 'Company', 120);
  const role = requireString(body.role, 'Role', 120);
  const jobPosting = requireString(body.jobPosting, 'Job posting', 20000);
  const resumeId = requireUuid(body.resumeId, 'resumeId');

  const owned = await one(`SELECT id FROM resumes WHERE id = :id AND user_id = :userId`, [
    p('id', resumeId, 'UUID'),
    p('userId', caller.userId, 'UUID'),
  ]);
  if (!owned) throw new HttpError(404, 'NOT_FOUND', 'Resume not found');
  const resume = await resumeText(resumeId);

  // "Practice again" with the same questions: copy the main questions (not follow-ups) of an earlier interview.
  const repeatOf = body.repeatOf ? requireUuid(body.repeatOf, 'repeatOf') : null;

  let source: 'ai' | 'fallback' = 'ai';
  let questions: { category: Category; text: string }[];
  if (repeatOf) {
    const previous = await loadInterview(caller, repeatOf); // also checks the caller owns it
    const rows = await query<{ category: Category; text: string; source: 'ai' | 'fallback' }>(
      `SELECT category, text, source FROM questions
       WHERE interview_id = :id AND NOT is_followup ORDER BY position`,
      [p('id', previous.id, 'UUID')],
    );
    if (rows.length === 0) throw new HttpError(400, 'NOTHING_TO_REPEAT', 'That interview has no questions to repeat');
    questions = rows.map(({ category, text }) => ({ category, text }));
    source = rows[0].source;
    metric('InterviewsRepeated', 1, 'Count');
  } else {
    // Resilience: if Gemini fails after retries, use the fallback question bank so the interview still works.
    try {
      questions = await generateQuestions({ company, role, jobPosting, resume });
    } catch (err) {
      source = 'fallback';
      metric('FallbackUsed', 1, 'Count', { Operation: 'generate_questions' });
      log('error', 'question generation failed, using fallback bank', { error: String(err) });
      questions = await fallbackQuestions();
    }
  }

  const interview = await one<{ id: string }>(
    `INSERT INTO interviews (user_id, resume_id, company, role, job_posting)
     VALUES (:userId, :resumeId, :company, :role, :jobPosting) RETURNING id`,
    [
      p('userId', caller.userId, 'UUID'),
      p('resumeId', resumeId, 'UUID'),
      p('company', company),
      p('role', role),
      p('jobPosting', jobPosting),
    ],
  );
  const interviewId = interview!.id;

  const values = questions.map((_, i) => `(:iid, ${i + 1}, :c${i}, :t${i}, :src)`).join(', ');
  await query(`INSERT INTO questions (interview_id, position, category, text, source) VALUES ${values}`, [
    p('iid', interviewId, 'UUID'),
    p('src', source),
    ...questions.flatMap((q, i) => [p(`c${i}`, q.category), p(`t${i}`, q.text)]),
  ]);

  metric('InterviewsStarted', 1, 'Count');
  log('info', 'interview created', { interviewId, source, repeatOf });
  const first = await nextUnansweredQuestion(interviewId);
  return { interviewId, source, totalQuestions: questions.length, question: first ? toQuestion(first) : null };
}

// ---------- GET /interviews ----------

export async function listInterviews(caller: Caller) {
  const rows = await query<InterviewRow>(
    `SELECT id, company, role, status, overall_score, created_at, completed_at
     FROM interviews WHERE user_id = :userId ORDER BY created_at DESC LIMIT 50`,
    [p('userId', caller.userId, 'UUID')],
  );
  return {
    interviews: rows.map((r) => ({
      id: r.id,
      company: r.company,
      role: r.role,
      status: r.status,
      overallScore: num(r.overall_score),
      createdAt: isoUtc(r.created_at),
      completedAt: isoUtc(r.completed_at),
    })),
  };
}

// ---------- DELETE /interviews/{id} ----------

export async function deleteInterview(caller: Caller, id: string) {
  const interview = await loadInterview(caller, requireUuid(id, 'id')); // 404 unless the caller owns it
  // Foreign keys cascade: questions, answers and feedback are removed with the interview.
  await query(`DELETE FROM interviews WHERE id = :id AND user_id = :userId`, [
    p('id', interview.id, 'UUID'),
    p('userId', caller.userId, 'UUID'),
  ]);
  metric('InterviewsDeleted', 1, 'Count');
  log('info', 'interview deleted', { interviewId: interview.id });
}

// ---------- GET /interviews/{id} ----------

export async function getInterview(caller: Caller, id: string) {
  const interview = await loadInterview(caller, requireUuid(id, 'id'));
  const rows = await query<
    QuestionRow & {
      transcript: string | null;
      score: number | null;
      structure: number | null;
      relevance: number | null;
      specificity: number | null;
      strengths: string | null;
      improvements: string | null;
      sample_answer: string | null;
    }
  >(
    `SELECT q.id, q.position, q.category, q.text, q.is_followup, q.parent_question_id, q.source,
            a.transcript, f.score, f.structure, f.relevance, f.specificity,
            f.strengths, f.improvements, f.sample_answer
     FROM questions q
     LEFT JOIN answers a  ON a.question_id = q.id
     LEFT JOIN feedback f ON f.answer_id = a.id
     WHERE q.interview_id = :id
     ORDER BY q.position, q.created_at`,
    [p('id', interview.id, 'UUID')],
  );
  const current = await nextUnansweredQuestion(interview.id);
  const resume = interview.resume_id
    ? await one<{ file_name: string | null }>(`SELECT file_name FROM resumes WHERE id = :id`, [p('id', interview.resume_id, 'UUID')])
    : undefined;
  return {
    id: interview.id,
    company: interview.company,
    role: interview.role,
    jobPosting: interview.job_posting,
    resumeId: resume ? interview.resume_id : null,
    resumeFileName: resume?.file_name ?? null,
    status: interview.status,
    overallScore: num(interview.overall_score),
    summary: interview.summary,
    createdAt: isoUtc(interview.created_at),
    totalQuestions: QUESTION_PLAN.length,
    currentQuestion: current ? toQuestion(current) : null,
    questions: rows.map((r) => ({
      ...toQuestion(r),
      answer: r.transcript,
      feedback:
        r.score === null
          ? null
          : {
              score: r.score,
              structure: r.structure,
              relevance: r.relevance,
              specificity: r.specificity,
              strengths: r.strengths,
              improvements: r.improvements,
              sampleAnswer: r.sample_answer,
            },
    })),
  };
}

// ---------- POST /interviews/{id}/answers ----------

export async function submitAnswer(caller: Caller, id: string, body: Record<string, unknown>) {
  const interview = await loadInterview(caller, requireUuid(id, 'id'));
  if (interview.status === 'completed') throw new HttpError(409, 'COMPLETED', 'This interview is already finished');

  const questionId = requireUuid(body.questionId, 'questionId');
  const transcript = requireString(body.transcript, 'Answer', 8000);
  const duration = Number.isFinite(Number(body.durationSeconds)) ? Math.round(Number(body.durationSeconds)) : null;

  const current = await nextUnansweredQuestion(interview.id);
  if (!current || current.id !== questionId) {
    throw new HttpError(409, 'OUT_OF_ORDER', 'That is not the current question');
  }

  const answer = await one<{ id: string }>(
    `INSERT INTO answers (question_id, transcript, duration_seconds) VALUES (:qid, :t, :d) RETURNING id`,
    [p('qid', questionId, 'UUID'), p('t', transcript), p('d', duration)],
  );

  // Grade now (not at the end) so every request stays well under API Gateway's 29-second limit.
  let followup: string | null = null;
  let graded = false;
  try {
    const evaluation = await evaluateAnswer({
      company: interview.company,
      role: interview.role,
      category: current.category,
      question: current.text,
      answer: transcript,
      isFollowup: current.is_followup,
      resume: await resumeText(interview.resume_id),
      jobPosting: interview.job_posting,
    });
    await query(
      `INSERT INTO feedback (answer_id, score, structure, relevance, specificity, strengths, improvements, sample_answer)
       VALUES (:aid, :score, :structure, :relevance, :specificity, :strengths, :improvements, :sample)`,
      [
        p('aid', answer!.id, 'UUID'),
        p('score', evaluation.score),
        p('structure', evaluation.structure),
        p('relevance', evaluation.relevance),
        p('specificity', evaluation.specificity),
        p('strengths', evaluation.strengths),
        p('improvements', evaluation.improvements),
        p('sample', evaluation.sample_answer),
      ],
    );
    graded = true;
    if (evaluation.needs_followup) followup = evaluation.followup_question;
  } catch (err) {
    // Resilience: the answer is saved even if grading fails; the interview continues without a follow-up.
    metric('FallbackUsed', 1, 'Count', { Operation: 'evaluate_answer' });
    log('error', 'grading failed, continuing without feedback', { error: String(err) });
  }

  if (followup) {
    await query(
      `INSERT INTO questions (interview_id, position, category, text, is_followup, parent_question_id)
       VALUES (:iid, :pos, :cat, :text, true, :parent)`,
      [
        p('iid', interview.id, 'UUID'),
        p('pos', current.position),
        p('cat', current.category),
        p('text', followup),
        p('parent', current.id, 'UUID'),
      ],
    );
    metric('FollowupsAsked', 1, 'Count');
  }

  const next = await nextUnansweredQuestion(interview.id);
  return { graded, done: !next, nextQuestion: next ? toQuestion(next) : null };
}

// ---------- POST /interviews/{id}/complete ----------

export async function completeInterview(caller: Caller, id: string) {
  const interview = await loadInterview(caller, requireUuid(id, 'id'));
  if (interview.status !== 'completed') {
    const pending = await nextUnansweredQuestion(interview.id);
    if (pending) throw new HttpError(409, 'NOT_FINISHED', 'Answer all questions first');

    const items = await query<{ question: string; score: number | null; improvements: string | null }>(
      `SELECT q.text AS question, f.score, f.improvements
       FROM questions q JOIN answers a ON a.question_id = q.id LEFT JOIN feedback f ON f.answer_id = a.id
       WHERE q.interview_id = :id ORDER BY q.position, q.created_at`,
      [p('id', interview.id, 'UUID')],
    );
    const scores = items.map((i) => i.score).filter((s): s is number => s !== null);
    const overall = scores.length ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10 : null;

    let summary: string;
    try {
      summary = await summarizeInterview({
        company: interview.company,
        role: interview.role,
        overallScore: overall ?? 0,
        items,
      });
    } catch (err) {
      metric('FallbackUsed', 1, 'Count', { Operation: 'summarize' });
      log('error', 'summary failed, using default', { error: String(err) });
      summary = 'Your interview is saved. Review the feedback on each answer below to see what to practice next.';
    }

    await query(
      `UPDATE interviews SET status = 'completed', overall_score = :score, summary = :summary, completed_at = now()
       WHERE id = :id`,
      [p('score', overall, 'DECIMAL'), p('summary', summary), p('id', interview.id, 'UUID')],
    );
    metric('InterviewsCompleted', 1, 'Count');
  }
  return getInterview(caller, interview.id);
}

// ---------- POST /speech ----------

export async function speech(body: Record<string, unknown>) {
  const text = requireString(body.text, 'text', 1500);
  return { audio: await synthesize(text), format: 'mp3' };
}
