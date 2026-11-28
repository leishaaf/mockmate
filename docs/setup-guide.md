# MockMate: Full Setup Guide

**Domain:** `leishaaf.live` · **AWS account:** Proof of Concept (`937837179595`) · **Region:** `us-east-2` (Ohio), used for everything

> Before creating anything in AWS, check that the top-right corner of the console says **Ohio**.
> If a tutorial or AI answer says `us-east-1`, change it to `us-east-2`.

| # | Phase | Who | Time |
|---|---|---|---|
| 0 | IAM / account security | You | Done |
| 1 | S3 site bucket + Cloudflare | You | In progress |
| 2 | Cognito + Google sign-in | You | ~1 hr |
| 3 | Aurora PostgreSQL database + schema | You | ~1 hr |
| 4 | Resumes bucket | You | 15 min |
| 5 | AI API key + Turnstile + secrets | You | 20 min |
| 6 | Lambda IAM role | You | 15 min |
| 7 | Lambda function | You (code from Claude) | 20 min |
| 8 | API Gateway + `api.leishaaf.live` | You | ~1.5 hrs |
| 9 | Cloudflare WAF + rate limiting | You | 15 min |
| 10 | Deploy the frontend | You | 10 min |
| 11 | Demo-day checklist | You | n/a |

Keep a notes file open. Several steps say **SAVE**: copy that value into your notes, because later steps need it.

---

## Phase 1: S3 site bucket + Cloudflare

You've already created the bucket `leishaaf.live` (us-east-2, Block Public Access off, ACLs disabled, versioning on, SSE-S3).

### 1.1 Static website hosting
S3 → `leishaaf.live` → **Properties** → **Static website hosting** → Edit
- Enable → Host a static website
- Index document: `index.html`
- Error document: `index.html` (so React page routes work on refresh)
- **SAVE** the endpoint: `leishaaf.live.s3-website.us-east-2.amazonaws.com`

### 1.2 Bucket policy (Cloudflare IPs only)
**Permissions → Bucket policy → Edit**:
```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "AllowCloudflareOnly",
      "Effect": "Allow",
      "Principal": "*",
      "Action": "s3:GetObject",
      "Resource": "arn:aws:s3:::leishaaf.live/*",
      "Condition": {
        "IpAddress": {
          "aws:SourceIp": [
            "173.245.48.0/20", "103.21.244.0/22", "103.22.200.0/22",
            "103.31.4.0/22", "141.101.64.0/18", "108.162.192.0/18",
            "190.93.240.0/20", "188.114.96.0/20", "197.234.240.0/22",
            "198.41.128.0/17", "162.158.0.0/15", "104.16.0.0/13",
            "104.24.0.0/14", "172.64.0.0/13", "131.0.72.0/22",
            "2400:cb00::/32", "2606:4700::/32", "2803:f800::/32",
            "2405:b500::/32", "2405:8100::/32", "2a06:98c0::/29",
            "2c0f:f248::/32"
          ]
        }
      }
    }
  ]
}
```
Compare the list against https://www.cloudflare.com/ips/ before you present.
If saving fails with a public-access error: S3 → **Block Public Access settings for this account** → Edit → uncheck → save, then try again.

### 1.3 Test page
Upload an `index.html` containing `<h1>MockMate coming soon</h1>`.

### 1.4 Cloudflare DNS
Cloudflare → `leishaaf.live` → **DNS → Records**
- Delete any old `A`/`AAAA`/`CNAME` records for `@`
- Add: **CNAME** · Name `@` · Target `leishaaf.live.s3-website.us-east-2.amazonaws.com` · **Proxied (orange cloud)**
- Optional: **CNAME** `www` → `leishaaf.live`, Proxied, plus **Rules → Redirect Rules**: `www.leishaaf.live/*` → `https://leishaaf.live/${1}` (301)

### 1.5 Cloudflare SSL
- **SSL/TLS → Overview → Flexible.** S3 website hosting only speaks HTTP; the API gets *Full (strict)* in Phase 8.
- **SSL/TLS → Edge Certificates:** Always Use HTTPS **On** · Minimum TLS **1.2** · Automatic HTTPS Rewrites **On**

### 1.6 Test
- `http://leishaaf.live` → redirects to **https** and shows the page
- `http://leishaaf.live.s3-website.us-east-2.amazonaws.com` → **403 Forbidden** (proves nobody can go around Cloudflare). **Screenshot both.**

---

## Phase 2: Cognito (email/password + Google)

### 2.1 User pool
**Cognito → User pools → Create user pool**
- Application type: **Single-page application (SPA)** · App name: `mockmate-web`
- Sign-in identifiers: **Email**
- Self-registration: **enabled**
- Required attributes: `email` (add `name` if you want)
- Return URL: `http://localhost:5173/`
- Create

Then in the pool:
- **Authentication → Sign-in → MFA:** Optional, Authenticator apps
- **Authentication → Sign-up:** Cognito-assisted verification by **email** on
- **Branding → Domain:** use a Cognito prefix domain, for example `mockmate-auth` → **SAVE** `mockmate-auth.auth.us-east-2.amazoncognito.com`
- **Branding → Managed login:** create a style (colors and logo)
- Pricing tier: **Essentials** or **Lite** (not Plus)
- **SAVE:** User pool ID (`us-east-2_XXXX`) and App client ID

### 2.2 Google OAuth client (console.cloud.google.com)
1. New project `MockMate`
2. **OAuth consent screen / Google Auth Platform:** External · scopes `openid email profile` · add **test users** (every Google account you'll demo with) *or* **Publish app**
3. **Credentials → Create OAuth client ID → Web application**
   - Authorized JavaScript origins: `https://mockmate-auth.auth.us-east-2.amazoncognito.com`
   - Authorized redirect URIs: `https://mockmate-auth.auth.us-east-2.amazoncognito.com/oauth2/idpresponse`
   - **SAVE** the Client ID and Client secret

### 2.3 Add Google to Cognito
Pool → **Authentication → Social and external providers → Add identity provider → Google**
- Client ID and secret from 2.2 · Scopes `openid email profile`
- Attribute mapping: `email` ← `email`, `name` ← `name`, `email_verified` ← `email_verified`

### 2.4 App client login settings
**App clients → `mockmate-web` → Login pages → Edit**
- Callback URLs: `http://localhost:5173/` and `https://leishaaf.live/`
- Sign-out URLs: the same two
- Identity providers: **Cognito user pool** + **Google**
- Grant type: **Authorization code grant** only
- Scopes: `openid`, `email`, `profile`
- Confirm: **no client secret** (correct for an SPA)

### 2.5 Test
App client → **View login page**: sign up with email (you get a verification code), then try **Continue with Google**. You should see two users under **Users**.

---

## Phase 3: Database (Aurora PostgreSQL Serverless v2 + Data API)

Why: Lambda talks to the database over HTTPS through the **Data API**, so there's no VPC, no NAT Gateway (about $32/month), and no connection pooling to manage. The database **pauses when idle** (min capacity 0), so it costs almost nothing between work sessions.

**RDS → Create database**
- **Standard create** → **Aurora (PostgreSQL Compatible)**
- Engine version: newest **16.x or 17.x** (scale-to-zero needs 16.3+ / 15.7+)
- Template: **Dev/Test**
- DB cluster identifier: `mockmate-db`
- Master username: `postgres`
- Credentials management: **Managed in AWS Secrets Manager** (the Data API needs this secret)
- Cluster storage: **Aurora Standard**
- Instance configuration: **Serverless v2** · Min **0** ACU · Max **1** ACU
- Availability: **Don't create an Aurora Replica**
- Connectivity: default VPC · **Public access: No** (the Data API doesn't need it)
- **RDS Data API: Enable**
- Monitoring: defaults (turn off anything that says extra cost)
- Additional configuration: Initial database name **`mockmate`** · backup retention 1 day · auto-pause after **300 seconds** of inactivity if offered
- Create (about 10 minutes)

**SAVE:**
- Cluster ARN: `arn:aws:rds:us-east-2:937837179595:cluster:mockmate-db`
- Secret ARN: RDS → `mockmate-db` → **Configuration** → Master credentials ARN (`arn:aws:secretsmanager:us-east-2:...:secret:rds!cluster-...`)

### 3.1 Create the tables
RDS → **Query editor** → choose `mockmate-db` · **Connect with a Secrets Manager ARN** (paste the secret ARN) · database `mockmate` → run:

```sql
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

CREATE INDEX idx_interviews_user ON interviews (user_id, created_at DESC);
CREATE INDEX idx_questions_interview ON questions (interview_id, position);
CREATE INDEX idx_resumes_user ON resumes (user_id, created_at DESC);
```

Check it worked: `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public';` should list 6 tables.

**Demo tip:** if the database is paused, the first query takes about 15 seconds while it wakes up. Run any query about 1 minute before you present.

---

## Phase 4: Resumes bucket (private)

**S3 → Create bucket**
- Name: `leishaaf-resumes-937837179595` (must be unique worldwide) · Region **us-east-2** · Global namespace
- **Block all public access: ON** (leave it checked)
- ACLs disabled · Encryption SSE-S3 · Versioning off
- **SAVE** the bucket name

**Permissions → CORS → Edit:**
```json
[
  {
    "AllowedOrigins": ["https://leishaaf.live", "http://localhost:5173"],
    "AllowedMethods": ["PUT"],
    "AllowedHeaders": ["*"],
    "MaxAgeSeconds": 3000
  }
]
```

**Management → Create lifecycle rule:** name `delete-old-resumes` · apply to all objects · **Expire current versions after 30 days**. It's a nice privacy point for the demo.

How uploads work: Lambda creates a **presigned PUT URL** (valid 5 minutes) → the browser uploads the PDF **straight to S3** → Lambda reads it and extracts the text.

---

## Phase 5: AI API key, Turnstile, app secrets

### 5.1 AI API key
Pick one provider and use a **fast, cheap model**:
- **Google Gemini** (aistudio.google.com → Get API key). Has a free tier. On the free tier, Google may use your inputs to improve its products, which matters because you're sending resumes. Mention it as a trade-off, or use the paid tier.
- **Anthropic Claude** (console.anthropic.com → API keys) with the Haiku model. Costs pennies, and API data isn't used for training by default.

### 5.2 Turnstile
Cloudflare dashboard → **Turnstile → Add widget**
- Name `mockmate` · Hostnames: `leishaaf.live`, `localhost` · Mode **Managed**
- **SAVE** the Site key (public, goes in the frontend) and the Secret key (private)

### 5.3 Store secrets
**Secrets Manager → Store a new secret → Other type of secret**
- Key/value pairs:
  - `LLM_API_KEY` = your AI key
  - `TURNSTILE_SECRET` = the Turnstile secret key
- Name: `mockmate/app`
- **SAVE** the secret ARN

> Never put these in the frontend code or in GitHub.

---

## Phase 6: Lambda IAM role (least privilege)

**IAM → Roles → Create role**
- Trusted entity: **AWS service → Lambda**
- Attach the managed policy **`AWSLambdaBasicExecutionRole`** (CloudWatch logs)
- Name: `mockmate-lambda-role` → Create

Then open the role → **Add permissions → Create inline policy → JSON**. Replace the 3 placeholders:
```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "DataApiOnMyCluster",
      "Effect": "Allow",
      "Action": [
        "rds-data:ExecuteStatement",
        "rds-data:BatchExecuteStatement",
        "rds-data:BeginTransaction",
        "rds-data:CommitTransaction",
        "rds-data:RollbackTransaction"
      ],
      "Resource": "arn:aws:rds:us-east-2:937837179595:cluster:mockmate-db"
    },
    {
      "Sid": "ReadOnlyMySecrets",
      "Effect": "Allow",
      "Action": "secretsmanager:GetSecretValue",
      "Resource": [
        "<DB_SECRET_ARN from Phase 3>",
        "arn:aws:secretsmanager:us-east-2:937837179595:secret:mockmate/app-*"
      ]
    },
    {
      "Sid": "ResumesBucketObjectsOnly",
      "Effect": "Allow",
      "Action": ["s3:PutObject", "s3:GetObject"],
      "Resource": "arn:aws:s3:::<RESUMES_BUCKET_NAME>/*"
    },
    {
      "Sid": "InterviewerVoice",
      "Effect": "Allow",
      "Action": "polly:SynthesizeSpeech",
      "Resource": "*"
    }
  ]
}
```
Name it `mockmate-least-privilege`. **Show this in the demo.** Every permission is limited to one specific resource.

---

## Phase 7: Lambda function

**Lambda → Create function → Author from scratch**
- Name `mockmate-api` · Runtime: latest **Node.js** LTS · Architecture **arm64** (cheaper)
- Execution role: **Use an existing role → `mockmate-lambda-role`**

**Configuration → General:** Memory **512 MB** · Timeout **30 sec**

**Configuration → Environment variables:**

| Key | Value |
|---|---|
| `DB_CLUSTER_ARN` | cluster ARN (Phase 3) |
| `DB_SECRET_ARN` | DB secret ARN (Phase 3) |
| `DB_NAME` | `mockmate` |
| `RESUMES_BUCKET` | resumes bucket name (Phase 4) |
| `APP_SECRET_ARN` | `mockmate/app` secret ARN (Phase 5) |
| `ALLOWED_ORIGIN` | `https://leishaaf.live` |

**Monitoring → Turn on X-Ray tracing** (optional, free tier).

The code comes from the repo. Deploy it with:
```bash
npm run build && cd dist && zip -r ../lambda.zip . && cd ..
aws lambda update-function-code --function-name mockmate-api --zip-file fileb://lambda.zip
```

> **Design note (API Gateway has a 29-second timeout):** each answer is graded **when it's submitted** (in the same AI call that decides on a follow-up), so `/complete` only adds up the saved scores and stays fast. Worth mentioning in Q&A.

---

## Phase 8: API Gateway (REST) + `api.leishaaf.live`

### 8.1 Create the API
**API Gateway → Create API → REST API → Build**
- Name `mockmate-api` · Endpoint type **Regional**

### 8.2 Cognito authorizer
**Authorizers → Create authorizer**
- Name `cognito` · Type **Cognito** · User pool from Phase 2 · Token source **`Authorization`**

### 8.3 Routes
Create these resources and methods. For **each method**: Integration **Lambda function** · **Lambda proxy integration ON** · function `mockmate-api` · **Method request → Authorization: `cognito`**

| Method | Path | Purpose |
|---|---|---|
| POST | `/resumes/upload-url` | Get a presigned S3 upload URL |
| POST | `/resumes` | Confirm upload → extract text → save |
| POST | `/interviews` | Turnstile check → generate tailored questions |
| GET | `/interviews` | Dashboard list + score history |
| GET | `/interviews/{id}` | One interview with results |
| POST | `/interviews/{id}/answers` | Save answer → grade → follow-up or next question |
| POST | `/interviews/{id}/complete` | Final score + summary |
| POST | `/speech` | Polly turns question text into audio |

### 8.4 CORS
- Select each resource → **Enable CORS** → origin `https://leishaaf.live` (add `http://localhost:5173` while developing), methods as above, headers `Authorization,Content-Type`
- **Gateway responses → DEFAULT 4XX and DEFAULT 5XX → add header** `Access-Control-Allow-Origin: 'https://leishaaf.live'` (so a 401 isn't reported as a confusing CORS error)

### 8.5 Deploy + throttling
- **Deploy API → New stage `prod`**
- Stage `prod` → **Throttling:** rate **10** requests/sec, burst **20** (protects your AI bill)

### 8.6 Custom domain `api.leishaaf.live`
1. **Certificate Manager (us-east-2!) → Request public certificate** → `api.leishaaf.live` → **DNS validation**
   → copy the CNAME it gives into **Cloudflare DNS** as **DNS only (grey cloud)** → wait for **Issued**
2. **API Gateway → Custom domain names → Create** → `api.leishaaf.live` · **Regional** · choose the certificate
   → **API mappings → Configure** → API `mockmate-api`, stage `prod`, path empty
   → **SAVE** the "API Gateway domain name" (`d-xxxx.execute-api.us-east-2.amazonaws.com`)
3. **Cloudflare DNS:** **CNAME** `api` → `d-xxxx.execute-api.us-east-2.amazonaws.com` · **Proxied (orange)**
4. **Cloudflare → Rules → Configuration Rules → Create:** when Hostname equals `api.leishaaf.live` → **SSL: Full (strict)**.
   *Required:* the site uses Flexible, but API Gateway only accepts HTTPS.

### 8.7 Test
```bash
curl -i https://api.leishaaf.live/interviews
```
You should get **401 Unauthorized**, which proves the authorizer works. Screenshot it for the demo.

Optional hardening for the security slide: API settings → **disable the default execute-api endpoint**, so the API can *only* be reached through `api.leishaaf.live` (through Cloudflare).

---

## Phase 9: Cloudflare WAF + DDoS evidence

- **Security → WAF → Rate limiting rules → Create**
  - If Hostname equals `api.leishaaf.live` → **20 requests per 10 seconds per IP** → **Block** for 10 seconds
- **Security → WAF → Custom rules** (optional): block requests to `api.leishaaf.live` whose method isn't GET/POST/OPTIONS
- **Security → DDoS:** HTTP DDoS protection is **on automatically**. Screenshot the managed ruleset page for the demo.
- **Security → Events:** shows blocked requests. Trigger the rate limit before your presentation so there's something to show.

---

## Phase 10: Deploy the frontend
```bash
npm run build
aws s3 sync dist/ s3://leishaaf.live --delete
```
Then **Cloudflare → Caching → Configuration → Purge Everything** (or purge `index.html`) so visitors get the new version.

---

## Phase 11: Demo-day checklist (you must show everything yourself, since he won't ask)

**Before you present**
- [ ] Wake the database (run a query about 1 minute before)
- [ ] Do one practice interview so everything is warm
- [ ] Use **Chrome**, mic tested, headset if possible
- [ ] Sign out of everything in the app
- [ ] Silent backup recording ready (no audio, narrate live)
- [ ] Console tabs open: Cognito, API Gateway, Lambda, RDS query editor, S3, IAM role, Cloudflare

**Live app (about 2.5 minutes)**
- [ ] `http://leishaaf.live` → redirects to **https**
- [ ] Sign up with **email + password** (verification code)
- [ ] Sign out → **Continue with Google**
- [ ] Upload resume + paste job posting → Turnstile → start interview
- [ ] Answer **one question by voice** → follow-up appears → results + dashboard chart

**Console evidence (about 2 minutes)**
- [ ] **S3:** site bucket (website hosting + Cloudflare-only policy) · resumes bucket (Block Public Access on, lifecycle rule)
- [ ] S3 website URL directly → **403**
- [ ] **Cognito:** user pool · Users (email user + `google_...` user) · Google provider · authorization code grant
- [ ] **API Gateway:** REST routes · Cognito authorizer · `curl` → **401**
- [ ] **Lambda:** function + `mockmate-lambda-role` least-privilege policy
- [ ] **RDS:** Aurora cluster (Serverless v2, Data API) · query editor `SELECT * FROM interviews ...`
- [ ] **Cloudflare:** DNS (orange clouds) · SSL settings · WAF rate rule · Turnstile widget · DDoS page
- [ ] **CloudWatch:** Lambda logs from your demo run

**Q&A answers to prepare**
- Why authorization code + PKCE instead of implicit
- Why the Data API (no VPC, no NAT, no connection pooling) and the cost of cold resume (~15 sec)
- Lambda cold starts (small bundle, arm64, Node)
- Flexible SSL trade-off on the S3 hop; Full (strict) on the API
- Cloudflare-only bucket policy (`aws:SourceIp`)
- SCP explicit deny > AdministratorAccess (why you're in us-east-2)
- Scaling limits: AI API rate limits, Aurora max capacity, API Gateway 29-second timeout
- Cost at scale: Lambda/API Gateway per request, Aurora per ACU-hour, AI per token
