// Lambda entry point: one function, one small router, behind API Gateway (REST, Lambda proxy integration).
import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { clientIp, json, parseBody } from './http.js';
import {
  completeInterview,
  createInterview,
  deleteInterview,
  createResumeUploadUrl,
  getInterview,
  listInterviews,
  listResumes,
  saveResume,
  speech,
  submitAnswer,
  upsertUser,
  type Caller,
} from './routes.js';
import { HttpError, log, metric } from './util.js';

export const handler = async (event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> => {
  const start = Date.now();
  const route = `${event.httpMethod} ${event.resource}`;
  const requestId = event.requestContext?.requestId;

  if (event.httpMethod === 'OPTIONS') return json(event, 204, undefined);

  try {
    // API Gateway's Cognito authorizer already validated the JWT; we just read its claims.
    const claims = (event.requestContext?.authorizer?.claims ?? {}) as Record<string, string>;
    if (!claims.sub) throw new HttpError(401, 'UNAUTHORIZED', 'Sign in required');

    const caller: Caller = { userId: await upsertUser(claims), ip: clientIp(event) };
    const body = parseBody(event);
    const id = event.pathParameters?.id ?? '';

    let status = 200;
    let result: unknown;
    switch (route) {
      case 'POST /resumes/upload-url':
        result = await createResumeUploadUrl(caller);
        break;
      case 'GET /resumes':
        result = await listResumes(caller);
        break;
      case 'POST /resumes':
        result = await saveResume(caller, body);
        status = 201;
        break;
      case 'POST /interviews':
        result = await createInterview(caller, body);
        status = 201;
        break;
      case 'GET /interviews':
        result = await listInterviews(caller);
        break;
      case 'GET /interviews/{id}':
        result = await getInterview(caller, id);
        break;
      case 'DELETE /interviews/{id}':
        await deleteInterview(caller, id);
        status = 204;
        break;
      case 'POST /interviews/{id}/answers':
        result = await submitAnswer(caller, id, body);
        status = 201;
        break;
      case 'POST /interviews/{id}/complete':
        result = await completeInterview(caller, id);
        break;
      case 'POST /speech':
        result = await speech(body);
        break;
      default:
        throw new HttpError(404, 'NOT_FOUND', `No route for ${route}`);
    }

    log('info', 'request ok', { route, status, ms: Date.now() - start, requestId });
    metric('RequestLatency', Date.now() - start, 'Milliseconds', { Route: route });
    return json(event, status, result);
  } catch (err) {
    if (err instanceof HttpError) {
      log('warn', 'request rejected', { route, status: err.status, code: err.code, requestId });
      return json(event, err.status, { error: err.code, message: err.message });
    }
    metric('UnhandledErrors', 1, 'Count', { Route: route });
    log('error', 'request failed', { route, requestId, error: String(err), stack: (err as Error)?.stack });
    return json(event, 500, { error: 'INTERNAL', message: 'Something went wrong. Please try again.' });
  }
};
