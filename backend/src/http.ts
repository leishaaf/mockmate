// Response helpers with CORS.
import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';

function allowedOrigins(): string[] {
  return (process.env.ALLOWED_ORIGIN ?? 'https://leishaaf.live')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
}

function header(event: APIGatewayProxyEvent, name: string): string | undefined {
  const h = event.headers ?? {};
  const key = Object.keys(h).find((k) => k.toLowerCase() === name.toLowerCase());
  return key ? h[key] ?? undefined : undefined;
}

export function corsHeaders(event: APIGatewayProxyEvent): Record<string, string> {
  const origins = allowedOrigins();
  const origin = header(event, 'origin');
  return {
    'Access-Control-Allow-Origin': origin && origins.includes(origin) ? origin : origins[0],
    'Access-Control-Allow-Headers': 'Authorization,Content-Type',
    'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS',
    Vary: 'Origin',
  };
}

export function json(event: APIGatewayProxyEvent, status: number, body: unknown): APIGatewayProxyResult {
  return {
    statusCode: status,
    headers: { 'Content-Type': 'application/json', ...corsHeaders(event) },
    body: body === undefined ? '' : JSON.stringify(body),
  };
}

/** Real visitor IP: Cloudflare puts it in CF-Connecting-IP. */
export function clientIp(event: APIGatewayProxyEvent): string | undefined {
  return header(event, 'cf-connecting-ip') ?? event.requestContext?.identity?.sourceIp;
}

export function parseBody(event: APIGatewayProxyEvent): Record<string, unknown> {
  if (!event.body) return {};
  const raw = event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}
