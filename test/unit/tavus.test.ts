import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyTavusFailure, isSafeHttpsUrl, isValidTavusResourceId } from '../../src/tavus/tavusErrors';

test('classifies Tavus credits exhaustion as non-retryable while preserving the fix guide', () => {
  const failure = classifyTavusFailure(402, '{"error":"The user is out of conversational credits"}');
  assert.equal(failure.kind, 'credits');
  assert.equal(failure.retryable, false);
  assert.match(failure.userMessage, /allowance/i);
});

test('classifies Tavus configuration and transient failures', () => {
  assert.equal(classifyTavusFailure(401, 'Invalid access token').kind, 'credentials');
  assert.equal(classifyTavusFailure(404, 'Invalid persona_id').kind, 'pal');
  assert.equal(classifyTavusFailure(429, 'rate limit').kind, 'rate-limit');
  assert.equal(classifyTavusFailure(503, 'upstream').retryable, true);
});

test('accepts only the expected HTTPS backend and Tavus call hosts', () => {
  assert.equal(isSafeHttpsUrl('https://tavus.daily.co/c123456', new Set(['tavus.daily.co'])), true);
  assert.equal(isSafeHttpsUrl('https://maker.tavus.io/room/c123456', new Set(['tavus.daily.co'])), false);
  assert.equal(isSafeHttpsUrl('http://tavus.daily.co/c123456', new Set(['tavus.daily.co'])), false);
});

test('validates resource IDs without accepting tokens or arbitrary URLs', () => {
  assert.equal(isValidTavusResourceId('p6840003177e'), true);
  assert.equal(isValidTavusResourceId('r4b03c679d42'), true);
  assert.equal(isValidTavusResourceId('eyJhbGciOiJIUzI1NiJ9.token.value'), false);
  assert.equal(isValidTavusResourceId('https://example.com'), false);
});
