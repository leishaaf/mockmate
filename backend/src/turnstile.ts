// Server-side verification of Cloudflare Turnstile tokens.
import { getAppSecrets } from './secrets.js';
import { HttpError, log, metric } from './util.js';

interface SiteverifyResponse {
  success: boolean;
  hostname?: string;
  'error-codes'?: string[];
}

export async function verifyTurnstile(token: unknown, remoteIp?: string): Promise<void> {
  if (typeof token !== 'string' || token.length === 0) {
    throw new HttpError(400, 'TURNSTILE_REQUIRED', 'Please complete the human verification.');
  }
  const { TURNSTILE_SECRET } = await getAppSecrets();
  const body = new URLSearchParams({ secret: TURNSTILE_SECRET, response: token });
  if (remoteIp) body.set('remoteip', remoteIp);

  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body });
  const data = (await res.json()) as SiteverifyResponse;

  const allowedHosts = (process.env.TURNSTILE_HOSTNAMES ?? 'leishaaf.live,localhost').split(',').map((h) => h.trim());
  const hostOk = !data.hostname || allowedHosts.includes(data.hostname);

  if (!data.success || !hostOk) {
    metric('TurnstileRejected', 1, 'Count');
    log('warn', 'turnstile rejected', { errors: data['error-codes'], hostname: data.hostname });
    throw new HttpError(403, 'TURNSTILE_FAILED', 'Human verification failed. Please try again.');
  }
  metric('TurnstileVerified', 1, 'Count');
  log('info', 'turnstile verified', { hostname: data.hostname });
}
