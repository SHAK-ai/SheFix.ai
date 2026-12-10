import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../../api/tavus/conversation';
import interruptHandler from '../../api/tavus/interrupt';

type JsonResponse = { statusCode: number; body: Record<string, unknown> };

function response(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

test('backend returns a typed graceful 402 response after validating PAL and Face', async () => {
  const oldFetch = globalThis.fetch;
  const oldKey = process.env.TAVUS_API_KEY;
  const oldPal = process.env.TAVUS_PAL_ID;
  const oldFace = process.env.TAVUS_FACE_ID;
  process.env.TAVUS_API_KEY = 'test-key';
  process.env.TAVUS_PAL_ID = 'p6840003177e';
  process.env.TAVUS_FACE_ID = 'r4b03c679d42';
  const calls: string[] = [];
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    calls.push(`${init?.method ?? 'GET'} ${url}`);
    if (url.endsWith('/pals/p6840003177e')) {
      return response(200, { pal_id: 'p6840003177e', default_face_id: 'r4b03c679d42' });
    }
    if (url.endsWith('/faces/r4b03c679d42')) {
      return response(200, { face_id: 'r4b03c679d42' });
    }
    if (url.endsWith('/conversations')) {
      return response(402, { error: 'The user is out of conversational credits' });
    }
    throw new Error(`Unexpected Tavus URL: ${url}`);
  };

  const result: JsonResponse = { statusCode: 200, body: {} };
  const res = {
    status(code: number) {
      result.statusCode = code;
      return this;
    },
    json(body: unknown) {
      result.body = body as Record<string, unknown>;
    },
    end() {},
  };
  try {
    await handler({ method: 'POST', body: { palId: 'p6840003177e', error: { summary: 'test', steps: [] } } }, res);
  } finally {
    globalThis.fetch = oldFetch;
    if (oldKey === undefined) delete process.env.TAVUS_API_KEY; else process.env.TAVUS_API_KEY = oldKey;
    if (oldPal === undefined) delete process.env.TAVUS_PAL_ID; else process.env.TAVUS_PAL_ID = oldPal;
    if (oldFace === undefined) delete process.env.TAVUS_FACE_ID; else process.env.TAVUS_FACE_ID = oldFace;
  }
  assert.equal(result.statusCode, 402);
  assert.equal(result.body.code, 'TAVUS_CREDITS_EXHAUSTED');
  assert.match(String(result.body.error), /conversational credits/i);
  assert.deepEqual(calls.slice(0, 2), [
    'GET https://tavusapi.com/v2/pals/p6840003177e',
    'GET https://tavusapi.com/v2/faces/r4b03c679d42',
  ]);
});

test('backend cleans up Tavus-normalized SheFix room names and retries once', async () => {
  const oldFetch = globalThis.fetch;
  const oldKey = process.env.TAVUS_API_KEY;
  const oldPal = process.env.TAVUS_PAL_ID;
  const oldFace = process.env.TAVUS_FACE_ID;
  process.env.TAVUS_API_KEY = 'test-key';
  process.env.TAVUS_PAL_ID = 'p6840003177e';
  process.env.TAVUS_FACE_ID = 'r4b03c679d42';
  const calls: string[] = [];
  let createAttempts = 0;
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    calls.push(`${method} ${url}`);
    if (url.endsWith('/pals/p6840003177e')) {
      return response(200, { pal_id: 'p6840003177e', default_face_id: 'r4b03c679d42' });
    }
    if (url.endsWith('/faces/r4b03c679d42')) {
      return response(200, { face_id: 'r4b03c679d42' });
    }
    if (url.endsWith('/conversations') && method === 'POST') {
      createAttempts += 1;
      return createAttempts === 1
        ? response(400, { error: 'User has reached maximum concurrent conversations' })
        : response(200, { conversation_id: 'new-room-1', conversation_url: 'https://tavus.daily.co/c123456' });
    }
    if (url.endsWith('/conversations?status=active&limit=100')) {
      return response(200, { data: [
        { conversation_id: 'stale-shefix-room', conversation_name: 'SheFix ai terminal rescue' },
        { conversation_id: 'other-app-room', conversation_name: 'Other App conversation' },
      ] });
    }
    if (url.endsWith('/conversations/stale-shefix-room/end') && method === 'POST') {
      return response(200, { ok: true });
    }
    throw new Error(`Unexpected Tavus URL: ${method} ${url}`);
  };

  const result: JsonResponse = { statusCode: 200, body: {} };
  const res = {
    status(code: number) {
      result.statusCode = code;
      return this;
    },
    json(body: unknown) {
      result.body = body as Record<string, unknown>;
    },
    end() {},
  };
  try {
    await handler({ method: 'POST', body: { palId: 'p6840003177e', error: { summary: 'test', steps: [] } } }, res);
  } finally {
    globalThis.fetch = oldFetch;
    if (oldKey === undefined) delete process.env.TAVUS_API_KEY; else process.env.TAVUS_API_KEY = oldKey;
    if (oldPal === undefined) delete process.env.TAVUS_PAL_ID; else process.env.TAVUS_PAL_ID = oldPal;
    if (oldFace === undefined) delete process.env.TAVUS_FACE_ID; else process.env.TAVUS_FACE_ID = oldFace;
  }
  assert.equal(result.statusCode, 200);
  assert.equal(result.body.conversationId, 'new-room-1');
  assert.equal(createAttempts, 2);
  assert.ok(calls.includes('POST https://tavusapi.com/v2/conversations/stale-shefix-room/end'));
  assert.ok(!calls.some((call) => call.includes('other-app-room/end')));
});

test('interrupt endpoint stops speaking and ends the Tavus room', async () => {
  const oldFetch = globalThis.fetch;
  const oldKey = process.env.TAVUS_API_KEY;
  process.env.TAVUS_API_KEY = 'test-key';
  const calls: string[] = [];
  globalThis.fetch = async (input, init) => {
    calls.push(`${init?.method ?? 'GET'} ${String(input)}`);
    return response(200, { ok: true });
  };
  const result: JsonResponse = { statusCode: 200, body: {} };
  const res = {
    status(code: number) {
      result.statusCode = code;
      return this;
    },
    json(body: unknown) {
      result.body = body as Record<string, unknown>;
    },
  };
  try {
    await interruptHandler({ method: 'POST', body: { conversationId: 'c123456' } }, res);
  } finally {
    globalThis.fetch = oldFetch;
    if (oldKey === undefined) delete process.env.TAVUS_API_KEY; else process.env.TAVUS_API_KEY = oldKey;
  }
  assert.equal(result.statusCode, 200);
  assert.equal(result.body.ended, true);
  assert.deepEqual(calls, [
    'POST https://tavusapi.com/v2/conversations/c123456/send-app-message',
    'POST https://tavusapi.com/v2/conversations/c123456/end',
  ]);
});
