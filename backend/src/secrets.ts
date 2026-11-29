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
        const parsed = JSON.parse(out.SecretString ?? '{}') as Record<string, string | undefined>;
        // Accept either key name for the Gemini key.
        const llmKey = parsed.LLM_API_KEY ?? parsed.GEMINI_API_KEY;
        if (!parsed.TURNSTILE_SECRET || !llmKey) {
          throw new Error('mockmate/app secret must contain TURNSTILE_SECRET and LLM_API_KEY (or GEMINI_API_KEY)');
        }
        return { TURNSTILE_SECRET: parsed.TURNSTILE_SECRET, LLM_API_KEY: llmKey };
      })
      .catch((err) => {
        cached = undefined; // retry on the next request
        throw err;
      });
  }
  return cached;
}
