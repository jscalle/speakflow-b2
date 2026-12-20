import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

type HeaderEntry = { key: string; value: string };
type HeaderBlock = { source: string; headers: HeaderEntry[] };

function loadHeaders(): Map<string, string> {
  const raw = readFileSync(new URL('../../../vercel.json', import.meta.url), 'utf8');
  const config = JSON.parse(raw) as { headers?: HeaderBlock[] };
  const block = config.headers?.find((h) => h.source === '/(.*)');
  assert.ok(block, 'vercel.json must define a headers block for /(.*)');
  return new Map(block.headers.map((h) => [h.key, h.value]));
}

test('vercel.json sets baseline security headers for all routes', () => {
  const headers = loadHeaders();
  assert.equal(headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(headers.get('X-Frame-Options'), 'DENY');
  assert.equal(headers.get('Referrer-Policy'), 'strict-origin-when-cross-origin');
  assert.equal(
    headers.get('Permissions-Policy'),
    'microphone=(self), camera=(), geolocation=(), payment=(), usb=()'
  );
  assert.ok(headers.has('Content-Security-Policy'));
});

test('vercel.json CSP is strict', () => {
  const csp = loadHeaders().get('Content-Security-Policy') ?? '';
  assert.ok(csp.includes("default-src 'self'"));
  assert.ok(csp.includes("script-src 'self'"));
  assert.ok(csp.includes("object-src 'none'"));
  assert.ok(csp.includes("frame-ancestors 'none'"));
  assert.ok(csp.includes("connect-src 'self'"));
  assert.ok(csp.includes('upgrade-insecure-requests'));
  assert.ok(!csp.includes('unsafe-eval'));
});
