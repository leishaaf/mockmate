# MockMate on-call runbook

Two CloudWatch alarms notify the SNS topic `mockmate-alerts` (email). Region: **us-east-2 (Ohio)**.

| Alarm | Metric | Fires when |
|---|---|---|
| `mockmate-500s` | `AWS/ApiGateway` `5XXError`, ApiName `mockmate-api` | Sum ≥ 1 in 5 min |
| `mockmate-lambda-errors` | `AWS/Lambda` `Errors`, FunctionName `mockmate-api` | Sum ≥ 1 in 5 min |

**How the two differ.** The handler in `backend/src/index.ts` catches errors it doesn't expect and returns a clean `500 INTERNAL`.
Those show up as **API 5XXError** (and the custom `MockMate/UnhandledErrors` metric), but **not** as Lambda `Errors`.
Lambda `Errors` only counts invocations that crash outright: a **timeout (30 s)**, **out of memory (512 MB)**, or a failure while the code loads (init).
So:

- **Only `mockmate-500s`:** a bug or a dependency failure inside a request (database, S3, Secrets Manager). Go to section A.
- **Both alarms:** the function is crashing or timing out. Go to section B.
- **5XXError but no Lambda logs at all:** API Gateway itself or its integration failed. Go to section C.

---

## 0. First 5 minutes (every alert)

1. **Acknowledge.** Note the alarm name and the time in the email (UTC).
2. **Is the site working right now?** Open https://leishaaf.live, sign in, load the dashboard.
3. **How bad is it?** Open the CloudWatch dashboard `MockMate` and compare the **error rate %** with **requests/min**.
   One error in a quiet period is a different situation from a sustained rate.
4. **Did anything just change?** Check for a recent deploy (Lambda → mockmate-api → *Last modified*; `git log -3`), a config edit (environment variables), or a console change (API Gateway, Cognito).
   A change made just before the alert is the most likely cause.

## 1. Find the failing requests

**CloudWatch → Logs Insights → log group `/aws/lambda/mockmate-api`**, time range covering the alert:

```
fields @timestamp, route, error, requestId
| filter level = "error" or @message like /Task timed out|Runtime\.|out of memory/
| sort @timestamp desc
| limit 50
```

Errors by route:

```
filter level = "error"
| stats count(*) as errors by route
| sort errors desc
```

Then open **X-Ray → Traces** filtered to `fault = true` to see which downstream call (RDS Data API, S3, Secrets Manager, Polly) failed or was slow.

---

## A. `mockmate-500s` only: errors inside a request

| Log `error` contains | Likely cause | Fix |
|---|---|---|
| `AccessDenied` / `not authorized to perform` | IAM role missing a permission after a change | Restore the policy on the Lambda execution role (least-privilege policy in `docs/setup-guide.md`, Phase 6) |
| `DatabaseResumingException` after retries, or `Communications link failure` | Aurora took longer to wake up than the retries allow | Usually clears by itself in about 30 s. If it keeps happening, raise `maxAttempts` in `backend/src/db.ts` or the minimum ACU |
| `ResourceNotFoundException` (Secrets Manager) / `must contain TURNSTILE_SECRET` | Secret renamed, deleted, or keys changed | Restore `mockmate/app` with keys `TURNSTILE_SECRET` and `LLM_API_KEY` (or `GEMINI_API_KEY`) |
| `relation ... does not exist` / SQL error | Schema drift | Compare against `db/schema.sql`; apply the missing change |
| `NoSuchKey` (S3) | Resume PDF expired (30-day rule) or wrong key | Expected for old uploads; the extracted text in Aurora is still used |

Gemini failures should **not** cause 5xx: they fall back to the question bank (`MockMate/FallbackUsed`).
If FallbackUsed is going up, check the Gemini key and quota, and the `GEMINI_MODEL` environment variable (expected: `gemini-3.1-flash-lite`).

## B. Both alarms: the function is crashing

| Log line | Cause | Fix |
|---|---|---|
| `Task timed out after 30.00 seconds` | A slow dependency (Gemini, Aurora waking up) | Check X-Ray for the slow segment; confirm the per-call timeouts in the code; raise the Lambda timeout only as a stopgap |
| `Runtime exited ... out of memory` | Large PDF, or a memory leak | Raise memory (Configuration → General); check the 5 MB upload limit still applies |
| `Runtime.ImportModuleError` / `Cannot find module` | Bad build or zip | **Roll back** (below) |
| `Runtime.HandlerNotFound` | Handler setting changed | Configuration → Runtime settings → handler `index.handler` |

**Roll back a bad deploy**

```bash
git log --oneline -5
git checkout <last-good-commit> -- backend
npm --prefix backend run deploy
git checkout main -- backend
```

## C. 5XXError with no Lambda logs

- **API Gateway → mockmate-api → Stages → prod**: was the API redeployed with a broken integration?
  Every method must use **Lambda proxy integration**. Check the integration's Lambda permission (resource policy) still exists.
- `Execution failed due to configuration error` in API Gateway execution logs: an integration or permission problem. Redeploy the stage after fixing it.

---

## Resolve and follow up

1. Confirm both alarms are back to **OK** and the error rate on the dashboard is 0.
2. Test once end to end: start an interview, answer one question.
3. Write a short note: time detected, root cause, fix, and how to prevent it (an alarm, a test, a retry).

## Not covered by these alarms (by design)

- **429s**: Cloudflare rate limiting or API Gateway throttling (10 rps, burst 20). Expected under abuse; check Cloudflare → Security → Events.
- **4xx**: client errors (401 when not signed in, 400 for bad input). These are watched on the dashboard, not alarmed.
