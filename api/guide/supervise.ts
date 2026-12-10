type RequestLike = { method?: string; body?: unknown };
type ResponseLike = { status(code: number): ResponseLike; json(body: unknown): void };

const clean = (value: unknown, max: number): string => typeof value === 'string' ? value.slice(0, max) : '';
const windows = new Map<string, { started: number; count: number }>();
const safeUrl = (value: unknown): boolean => {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && [
      'git-scm.com', 'docs.github.com', 'cli.github.com', 'docs.npmjs.com', 'nodejs.org',
      'docs.python.org', 'pip.pypa.io', 'docs.docker.com', 'code.visualstudio.com',
    ].some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`));
  } catch { return false; }
};

export default async function handler(req: RequestLike, res: ResponseLike): Promise<void> {
  if (req.method !== 'POST') { res.status(405).json({ error: 'POST required' }); return; }
  const headers = (req as RequestLike & { headers?: Record<string, string | string[] | undefined> }).headers ?? {};
  const forwarded = headers['x-forwarded-for'];
  const client = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0]?.trim() || 'unknown';
  const now = Date.now();
  if (windows.size > 5000) for (const [key, value] of windows) if (now - value.started >= 60_000) windows.delete(key);
  const current = windows.get(client);
  if (current && now - current.started < 60_000 && current.count >= 12) { res.status(429).json({ code: 'SUPERVISOR_RATE_LIMIT', error: 'Too many guide requests. Wait one minute and retry.' }); return; }
  if (!current || now - current.started >= 60_000) windows.set(client, { started: now, count: 1 });
  else current.count += 1;
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) { res.status(503).json({ code: 'SUPERVISOR_NOT_CONFIGURED', error: 'The guide supervisor is not configured.' }); return; }
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const draft = clean(body.copilotDraft, 12000);
  const command = clean(body.command, 2000);
  const output = clean(body.output, 6000);
  if (!draft || !command) { res.status(400).json({ error: 'A Copilot draft and command are required.' }); return; }
  const prompt = `Act as SheFix.ai's safety supervisor. Review Copilot's draft against the redacted terminal evidence. Return ONLY JSON with fields summary, severity (critical/high/medium/low), confidence (high/medium/low), whyItHappened, whyItMatters, steps (1-3 objects with title, explanation, optional command, risky, riskWarning, saferAlternative), verifyCommand, sources (array of label/url), learnMore. Explain for a complete beginner in plain, short sentences. Never invent flags or destructive commands. If uncertain, say so and give safe inspection steps. All URLs must be official documentation URLs.\nCOMMAND: ${command}\nOUTPUT: ${output}\nCOPILOT DRAFT: ${draft}`;
  try {
    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST', headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model: process.env.GROQ_MODEL?.trim() || 'openai/gpt-oss-120b', temperature: 0.1, response_format: { type: 'json_object' }, messages: [{ role: 'user', content: prompt }] }),
      signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) { res.status(502).json({ code: 'SUPERVISOR_UPSTREAM_ERROR', error: `The guide supervisor returned HTTP ${response.status}.` }); return; }
    const payload = await response.json() as { choices?: Array<{ message?: { content?: unknown } }> };
    const content = clean(payload.choices?.[0]?.message?.content, 16000);
    const guide = JSON.parse(content) as Record<string, unknown>;
    if (typeof guide.summary !== 'string' || !Array.isArray(guide.steps) || guide.steps.length < 1 || guide.steps.length > 3 || !Array.isArray(guide.sources)) throw new Error('invalid shape');
    const steps = guide.steps.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object')).slice(0, 3).map((step) => ({
      title: clean(step.title, 160), explanation: clean(step.explanation, 800),
      ...(typeof step.command === 'string' ? { command: clean(step.command, 500) } : {}),
      risky: step.risky === true, ...(step.risky === true ? { riskWarning: clean(step.riskWarning, 400), saferAlternative: clean(step.saferAlternative, 400) } : {}),
    }));
    const sources = guide.sources.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object')).slice(0, 5).filter((item) => safeUrl(item.url)).map((item) => ({ label: clean(item.label, 120), url: clean(item.url, 500) }));
    res.status(200).json({ guide: { ...guide, summary: clean(guide.summary, 400), steps, sources } });
  } catch {
    res.status(502).json({ code: 'SUPERVISOR_INVALID_RESPONSE', error: 'The supervisor could not return a safe structured guide.' });
  }
}
