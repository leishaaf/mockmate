# MockMate

AI voice mock interviews tailored to your resume and the job posting.

```
mockmate/
├── backend/    Lambda (TypeScript, bundled with esbuild into dist/index.mjs)
├── frontend/   React + Vite SPA (deployed to the S3 bucket leishaaf.live)
├── db/         schema.sql: Aurora PostgreSQL tables + fallback question bank
└── docs/       Setup notes for the AWS + Cloudflare infrastructure (created in the consoles)
```

## Backend (Lambda `mockmate-api`, us-east-2)

| File | What it does |
|---|---|
| `src/index.ts` | Lambda handler + router for the 8 REST routes |
| `src/routes.ts` | Route logic: resumes, interviews, answers, completion, speech |
| `src/ai.ts` | Gemini prompts: generate questions, grade + follow-up, summary (retry + timeout) |
| `src/db.ts` | Aurora via RDS Data API, retries while the database wakes from pause |
| `src/storage.ts` | Presigned S3 upload URLs + PDF text extraction |
| `src/turnstile.ts` | Server-side Cloudflare Turnstile verification |
| `src/speech.ts` | Amazon Polly interviewer voice |
| `src/util.ts` | Structured logs + CloudWatch custom metrics (namespace `MockMate`) |

Lambda environment variables:

| Key | Value |
|---|---|
| `DB_CLUSTER_ARN` | Aurora cluster ARN |
| `DB_SECRET_ARN` | RDS-managed secret ARN |
| `DB_NAME` | `mockmate` |
| `RESUMES_BUCKET` | `leishaaf-resumes` |
| `APP_SECRET_ARN` | `mockmate/app` secret ARN (keys `TURNSTILE_SECRET`, `LLM_API_KEY`) |
| `ALLOWED_ORIGIN` | `https://leishaaf.live,http://localhost:5173` |
| `GEMINI_MODEL` | Gemini Flash model name |
| `TURNSTILE_HOSTNAMES` | optional, default `leishaaf.live,localhost` |

Deploy (needs the AWS CLI configured):

```bash
cd backend
npm install
npm run deploy
```

## Frontend

```bash
cd frontend
cp .env.example .env      # then put your Turnstile site key in .env
npm install
npm run dev               # http://localhost:5173
npm run deploy            # build + upload to s3://leishaaf.live, then purge the Cloudflare cache
```

## REST API (API Gateway → Lambda proxy, Cognito authorizer on every route)

| Method | Path | Purpose |
|---|---|---|
| POST | `/resumes/upload-url` | Presigned S3 PUT URL (5 minutes) |
| POST | `/resumes` | Extract resume text, save it |
| POST | `/interviews` | Verify Turnstile, generate 5 tailored questions (fallback bank if Gemini fails) |
| GET | `/interviews` | Your interviews + scores |
| GET | `/interviews/{id}` | One interview with answers and feedback |
| POST | `/interviews/{id}/answers` | Save answer, grade it, maybe ask one follow-up |
| POST | `/interviews/{id}/complete` | Overall score + summary |
| POST | `/speech` | Polly MP3 (base64) of the interviewer's line |
