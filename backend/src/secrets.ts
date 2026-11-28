// Reads the app secret (Turnstile secret + Gemini key) once per Lambda container.
import { GetSecretValueCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager';

const client = new SecretsManagerClient({});

export interface AppSecrets {
  TURNSTILE_SECRET: string;
  LLM_API_KEY: string;
}

let cached: Promise<AppSecrets> | undefined;

export function getAppSecrets(): Promise<AppSecrets> {
  if (!cached) {
    cached = client
      .send(new GetSecretValueCommand({ SecretId: process.env.APP_SECRET_ARN }))
      .then((out) => {
        const parsed = JSON.parse(out.SecretString ?? '{}') as Partial<AppSecrets>;
        if (!parsed.TURNSTILE_SECRET || !parsed.LLM_API_KEY) {
          throw new Error('mockmate/app secret must contain TURNSTILE_SECRET and LLM_API_KEY');
        }
        return parsed as AppSecrets;
      })
      .catch((err) => {
        cached = undefined; // retry on the next request
        throw err;
      });
  }
  return cached;
}
