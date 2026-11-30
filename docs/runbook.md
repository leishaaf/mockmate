# MockMate runbook

MockMate has two alarms. If either one goes off, you get an email from the SNS topic `mockmate-alerts`.
Everything is in the **Ohio (us-east-2)** region.

---

## Alarm 1: `mockmate-500s`

**What it means:** the app sent an error (500) back to a user at least once in the last 5 minutes.
The code caught the problem and showed the user "Something went wrong," so the app is still running.

**How to fix it**

1. **Check the site.** Open https://leishaaf.live and sign in. Does the dashboard load?
2. **Find the error.** Go to CloudWatch → Log groups → `/aws/lambda/mockmate-api`, open the latest log stream, and search for `"level":"error"`. The `error` field says what broke.
3. **Match it to a fix:**

| The error says | What happened | Fix |
|---|---|---|
| `AccessDenied` | The Lambda lost a permission | Add the permission back to the Lambda's IAM role |
| `DatabaseResuming` | The database was asleep and took too long to wake up | Wait a minute and try again. It usually fixes itself. |
| `Secrets Manager` / `TURNSTILE_SECRET` | A secret was renamed or deleted | Put the secret `mockmate/app` back with the right keys |
| A SQL error, like `does not exist` | The database is missing a table or column | Run the missing part of `db/schema.sql` |

4. **Did something just change?** If you deployed or edited a setting right before the alarm, undo that change first.
5. **Confirm it's fixed.** Start an interview and answer one question. The alarm goes back to **OK** within about 5 minutes.

---

## Alarm 2: `mockmate-lambda-errors`

**What it means:** the backend code **crashed** at least once in the last 5 minutes.
This is more serious than alarm 1: the request didn't finish at all.

**How to fix it**

1. **Check the site.** Open https://leishaaf.live and sign in.
2. **Find the crash.** In the same log group, search for `Task timed out`, `out of memory` or `Runtime.`.
3. **Match it to a fix:**

| The log says | What happened | Fix |
|---|---|---|
| `Task timed out after 30 seconds` | Something was too slow (usually Gemini or the database waking up) | Open the X-Ray trace for that request to see which part was slow. Retry once the service recovers. |
| `out of memory` | A file was too big for the Lambda's memory | Raise the memory in Lambda → Configuration → General |
| `Cannot find module` / `ImportModuleError` | A broken deploy | Deploy the last version that worked (steps below) |

**Deploy the last version that worked**

```bash
git log --oneline -5
git checkout <last-good-commit> -- backend
npm --prefix backend run deploy
git checkout main -- backend
```

4. **Confirm it's fixed.** Start an interview and answer one question. The alarm goes back to **OK** within about 5 minutes.
