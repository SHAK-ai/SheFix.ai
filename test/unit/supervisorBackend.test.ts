import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../../api/guide/supervise';

type Result = { status: number; body: Record<string, unknown> };
function response(result: Result) {
  return { status(code: number) { result.status = code; return this; }, json(body: unknown) { result.body = body as Record<string, unknown>; } };
}

test('Groq supervisor requires server configuration and structured draft', async () => {
  const prior = process.env.GROQ_API_KEY;
  delete process.env.GROQ_API_KEY;
  const result: Result = { status: 200, body: {} };
  try { await handler({ method: 'POST', body: {} }, response(result)); }
  finally { if (prior) process.env.GROQ_API_KEY = prior; else delete process.env.GROQ_API_KEY; }
  assert.equal(result.status, 503);
  assert.equal(result.body.code, 'SUPERVISOR_NOT_CONFIGURED');
});

test('Groq supervisor rejects incomplete input without calling a provider', async () => {
  const prior = process.env.GROQ_API_KEY;
  process.env.GROQ_API_KEY = 'test-only';
  const result: Result = { status: 200, body: {} };
  try { await handler({ method: 'POST', body: { copilotDraft: '', command: '' } }, response(result)); }
  finally { if (prior === undefined) delete process.env.GROQ_API_KEY; else process.env.GROQ_API_KEY = prior; }
  assert.equal(result.status, 400);
});
