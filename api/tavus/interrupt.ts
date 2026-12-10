type RequestLike = { method?: string; body?: unknown };
type ResponseLike = {
  status: (code: number) => ResponseLike;
  json: (body: unknown) => void;
};

export default async function handler(req: RequestLike, res: ResponseLike): Promise<void> {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'POST required' });
    return;
  }
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const conversationId = typeof body.conversationId === 'string' ? body.conversationId.trim() : '';
  const apiKey = process.env.TAVUS_API_KEY?.trim();
  if (!apiKey || !conversationId || !/^[A-Za-z0-9_-]{3,128}$/.test(conversationId)) {
    res.status(400).json({ error: 'Valid conversationId and backend Tavus configuration are required.' });
    return;
  }
  try {
    const response = await fetch(`https://tavusapi.com/v2/conversations/${encodeURIComponent(conversationId)}/send-app-message`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey },
      body: JSON.stringify({
        message_type: 'conversation',
        event_type: 'conversation.interrupt',
        properties: {},
      }),
    });
    if (!response.ok) {
      res.status(response.status).json({ error: 'Tavus could not interrupt the Pal.' });
      return;
    }
    const endResponse = await fetch(`https://tavusapi.com/v2/conversations/${encodeURIComponent(conversationId)}/end`, {
      method: 'POST',
      headers: { 'x-api-key': apiKey },
    });
    if (!endResponse.ok && endResponse.status !== 400) {
      res.status(endResponse.status).json({ error: 'Tavus interrupted the Pal but could not end the room cleanly.' });
      return;
    }
    res.status(200).json({ ok: true, ended: endResponse.ok });
  } catch {
    res.status(502).json({ error: 'The SheFix.ai backend could not reach Tavus.' });
  }
}
