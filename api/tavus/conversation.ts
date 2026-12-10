type RequestLike = { method?: string; body?: unknown };
type ResponseLike = {
  status: (code: number) => ResponseLike;
  json: (body: unknown) => void;
  end: () => void;
};

const DEFAULT_PAL_ID = 'p6840003177e';

function text(value: unknown, max = 8000): string {
  return typeof value === 'string' ? value.slice(0, max) : '';
}

function isTavusId(value: string): boolean {
  return /^[A-Za-z][A-Za-z0-9_-]{5,127}$/.test(value);
}

function normalizeConversationName(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function safeUpstreamMessage(result: { raw: string; data: Record<string, unknown> }, fallback: string): string {
  const message = text(result.data.error || result.data.message, 500) || result.raw.slice(0, 500) || fallback;
  return message
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[redacted-token]')
    .replace(/(?:x-api-key|api[_-]?key)\s*[:=]\s*[^\s,}]+/gi, '[redacted-api-key]');
}

function logEvent(event: string, fields: Record<string, string | number | boolean | undefined>): void {
  console.info(JSON.stringify({
    timestamp: new Date().toISOString(),
    component: 'shefix.tavus',
    event,
    ...fields,
  }));
}

async function responseData(response: Response): Promise<{ raw: string; data: Record<string, unknown> }> {
  const raw = await response.text().catch(() => '');
  try {
    const parsed = JSON.parse(raw) as unknown;
    return { raw, data: parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : {} };
  } catch {
    return { raw, data: {} };
  }
}

function isConcurrencyLimit(response: Response, result: { raw: string; data: Record<string, unknown> }): boolean {
  const message = safeUpstreamMessage(result, '');
  return (response.status === 400 || response.status === 409 || response.status === 429)
    && /maximum concurrent conversation|concurrent conversations|concurrency limit/i.test(message);
}

async function endSheFixActiveConversations(apiKey: string): Promise<number> {
  const listResponse = await fetch('https://tavusapi.com/v2/conversations?status=active&limit=100', {
    headers: { 'x-api-key': apiKey },
  });
  if (!listResponse.ok) {
    return 0;
  }
  const result = await responseData(listResponse);
  const conversations = Array.isArray(result.data.data) ? result.data.data : [];
  let ended = 0;
  for (const item of conversations) {
    const conversation = item && typeof item === 'object' ? item as Record<string, unknown> : {};
    const conversationName = text(conversation.conversation_name, 200);
    if (normalizeConversationName(conversationName) !== normalizeConversationName('SheFix.ai terminal rescue')) {
      continue;
    }
    const conversationId = text(conversation.conversation_id, 128);
    if (!conversationId) {
      continue;
    }
    const endResponse = await fetch(`https://tavusapi.com/v2/conversations/${encodeURIComponent(conversationId)}/end`, {
      method: 'POST',
      headers: { 'x-api-key': apiKey },
    });
    if (endResponse.ok) {
      ended += 1;
    }
  }
  return ended;
}

async function validateTavusResource(
  apiKey: string,
  resource: 'pals' | 'faces',
  id: string,
  requestId: string
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; status: number; error: string; code: string }> {
  const response = await fetch(`https://tavusapi.com/v2/${resource}/${encodeURIComponent(id)}`, {
    headers: { 'x-api-key': apiKey },
  }).catch(() => undefined);
  if (!response) {
    return { ok: false, status: 502, code: 'TAVUS_NETWORK_ERROR', error: 'The SheFix.ai backend could not reach Tavus.' };
  }
  const result = await responseData(response);
  if (!response.ok) {
    logEvent('resource.invalid', { requestId, resource, status: response.status });
    const code = response.status === 401 || response.status === 403
      ? 'TAVUS_AUTH_INVALID'
      : resource === 'pals' ? 'TAVUS_PAL_INVALID' : 'TAVUS_FACE_INVALID';
    return {
      ok: false,
      status: response.status,
      code,
      error: safeUpstreamMessage(result, `Tavus rejected the configured ${resource.slice(0, -1)}.`),
    };
  }
  return { ok: true, data: result.data };
}

export default async function handler(req: RequestLike, res: ResponseLike): Promise<void> {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'POST required' });
    return;
  }

  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const error = (body.error && typeof body.error === 'object' ? body.error : {}) as Record<string, unknown>;
  const steps = Array.isArray(error.steps) ? error.steps.slice(0, 3) : [];
  const requestId = Math.random().toString(36).slice(2, 10);
  const apiKey = process.env.TAVUS_API_KEY?.trim();
  if (!apiKey) {
    logEvent('config.missing', { requestId, variable: 'TAVUS_API_KEY' });
    res.status(503).json({ code: 'TAVUS_CONFIG_MISSING', error: 'TAVUS_API_KEY is not configured on the SheFix.ai backend.' });
    return;
  }

  const configuredPalId = process.env.TAVUS_PAL_ID?.trim();
  const requestedPalId = text(body.palId, 128).trim();
  const palId = configuredPalId || requestedPalId || DEFAULT_PAL_ID;
  if (!isTavusId(palId)) {
    res.status(400).json({ code: 'TAVUS_PAL_INVALID', error: 'TAVUS_PAL_ID is malformed. Configure a real Tavus PAL ID in Vercel Production.' });
    return;
  }
  if (configuredPalId && requestedPalId && configuredPalId !== requestedPalId) {
    logEvent('config.client_pal_mismatch', { requestId });
  }
  const palResult = await validateTavusResource(apiKey, 'pals', palId, requestId);
  if (!palResult.ok) {
    res.status(palResult.status).json({ code: palResult.code, error: palResult.error });
    return;
  }
  const faceId = process.env.TAVUS_FACE_ID?.trim() || text(palResult.data.default_face_id || palResult.data.face_id, 128).trim();
  if (!faceId) {
    res.status(400).json({ code: 'TAVUS_FACE_MISSING', error: 'This Tavus PAL has no default Face ID. Add TAVUS_FACE_ID in Vercel Production.' });
    return;
  }
  if (!isTavusId(faceId)) {
    res.status(400).json({ code: 'TAVUS_FACE_INVALID', error: 'TAVUS_FACE_ID is malformed. Configure a real Tavus Face ID in Vercel Production.' });
    return;
  }
  const faceResult = await validateTavusResource(apiKey, 'faces', faceId, requestId);
  if (!faceResult.ok) {
    res.status(faceResult.status).json({ code: faceResult.code, error: faceResult.error });
    return;
  }
  logEvent('conversation.requested', { requestId, palId, faceId });
  const context = [
    'You are SHAK Pal inside SheFix.ai.',
    'Speak in a natural Roman Urdu and English mix.',
    'Be frank, lightly roast the mistake, but never insult the beginner.',
    'Explain the terminal error first, then give at most three precise beginner-safe steps.',
    'Do not read captions or show a transcript. Keep the spoken explanation concise.',
    `Failed command: ${text(error.command, 2000)}`,
    `Exit code: ${text(error.exitCode, 32)}`,
    `Error summary: ${text(error.summary, 1000)}`,
    `Root cause: ${text(error.rootCause, 2400)}`,
    `Steps: ${JSON.stringify(steps).slice(0, 6000)}`,
  ].join('\n');

  const payload: Record<string, unknown> = {
    pal_id: palId,
    conversation_name: 'SheFix.ai terminal rescue',
    conversational_context: context,
    custom_greeting: 'Assalam o Alaikum. Terminal ne phir drama kiya? Chalo, isko seedha fix karte hain.',
    max_participants: 2,
    require_auth: false,
  };
  payload.face_id = faceId;

  try {
    const createConversation = (): Promise<Response> => fetch('https://tavusapi.com/v2/conversations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey },
      body: JSON.stringify(payload),
    });
    let response = await createConversation();
    let result = await responseData(response);
    if (!response.ok && isConcurrencyLimit(response, result)) {
      // Free Tavus plans can allow only one active conversation. Clean up an
      // abandoned room from a previous terminal error, then retry once.
      const ended = await endSheFixActiveConversations(apiKey);
      logEvent('conversation.cleanup', { requestId, ended });
      response = await createConversation();
      result = await responseData(response);
    }
    const data = result.data;
    if (!response.ok) {
      const code = response.status === 402
        ? 'TAVUS_CREDITS_EXHAUSTED'
        : response.status === 401 || response.status === 403
          ? 'TAVUS_AUTH_INVALID'
          : isConcurrencyLimit(response, result)
            ? 'TAVUS_CONCURRENCY_LIMIT'
            : response.status >= 500
              ? 'TAVUS_PROVIDER_ERROR'
              : 'TAVUS_CONVERSATION_FAILED';
      logEvent('conversation.failed', { requestId, status: response.status, code });
      res.status(response.status).json({ code, error: safeUpstreamMessage(result, 'Tavus conversation failed.') });
      return;
    }
    logEvent('conversation.created', { requestId, conversationId: text(data.conversation_id, 128) });
    res.status(200).json({
      conversationId: text(data.conversation_id, 128),
      roomUrl: text(data.room_url, 2000),
      conversationUrl: text(data.conversation_url, 2000),
    });
  } catch {
    res.status(502).json({ error: 'The SheFix.ai backend could not reach Tavus.' });
  }
}
