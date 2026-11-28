-- MockMate database schema
-- Aurora PostgreSQL Serverless v2, database "mockmate" (run in the RDS query editor)

CREATE TABLE users (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cognito_sub  text UNIQUE NOT NULL,
  email        text,
  name         text,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE resumes (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  s3_key          text NOT NULL,
  file_name       text,
  extracted_text  text,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE interviews (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  resume_id      uuid REFERENCES resumes(id) ON DELETE SET NULL,
  company        text NOT NULL,
  role           text NOT NULL,
  job_posting    text NOT NULL,
  status         text NOT NULL DEFAULT 'in_progress'
                 CHECK (status IN ('in_progress', 'completed')),
  overall_score  numeric(3,1),
  summary        text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  completed_at   timestamptz
);

CREATE TABLE questions (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  interview_id        uuid NOT NULL REFERENCES interviews(id) ON DELETE CASCADE,
  position            int  NOT NULL,
  category            text NOT NULL
                      CHECK (category IN ('intro', 'behavioral', 'technical', 'design')),
  text                text NOT NULL,
  is_followup         boolean NOT NULL DEFAULT false,
  parent_question_id  uuid REFERENCES questions(id) ON DELETE CASCADE,
  source              text NOT NULL DEFAULT 'ai' CHECK (source IN ('ai', 'fallback')),
  created_at          timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE answers (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  question_id       uuid UNIQUE NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  transcript        text NOT NULL,
  duration_seconds  int,
  created_at        timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE feedback (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  answer_id      uuid UNIQUE NOT NULL REFERENCES answers(id) ON DELETE CASCADE,
  score          int CHECK (score BETWEEN 1 AND 10),
  structure      int CHECK (structure BETWEEN 1 AND 10),
  relevance      int CHECK (relevance BETWEEN 1 AND 10),
  specificity    int CHECK (specificity BETWEEN 1 AND 10),
  strengths      text,
  improvements   text,
  sample_answer  text,
  created_at     timestamptz NOT NULL DEFAULT now()
);

-- Used when the AI is unavailable: interviews pull questions from here (questions.source = 'fallback')
CREATE TABLE fallback_questions (
  id        serial PRIMARY KEY,
  category  text NOT NULL CHECK (category IN ('intro', 'behavioral', 'technical', 'design')),
  text      text NOT NULL
);

CREATE INDEX idx_interviews_user      ON interviews (user_id, created_at DESC);
CREATE INDEX idx_questions_interview  ON questions (interview_id, position);
CREATE INDEX idx_resumes_user         ON resumes (user_id, created_at DESC);

INSERT INTO fallback_questions (category, text) VALUES
('intro',      'Walk me through your background and why you are interested in this role.'),
('intro',      'What do you know about our company, and why do you want to work here?'),
('behavioral', 'Tell me about a time you had to meet a tight deadline. What did you do?'),
('behavioral', 'Describe a time you disagreed with a teammate. How did you resolve it?'),
('behavioral', 'Tell me about a project you are most proud of and your specific contribution.'),
('behavioral', 'Describe a time you failed or made a mistake. What did you learn?'),
('technical',  'Pick a project on your resume and explain a key technical decision you made and its trade-offs.'),
('technical',  'How would you debug a web application that suddenly became slow in production?'),
('technical',  'Explain the difference between SQL and NoSQL databases and when you would choose each.'),
('design',     'How would you design a URL shortening service that handles millions of requests per day?'),
('design',     'How would you design a notification system that sends emails and push notifications to users?'),
('design',     'How would you design a system to upload, store, and process user files securely?');
