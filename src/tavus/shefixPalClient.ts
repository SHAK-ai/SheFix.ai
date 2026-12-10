import { FixGuide, SheFixPalSession } from '../types';
import { classifyTavusFailure, isSafeHttpsUrl, isValidTavusResourceId, TavusClientError } from './tavusErrors';

export interface SheFixPalClientConfig {
  backendUrl: string;
  palId: string;
}

export class SheFixPalClient {
  constructor(private readonly config: SheFixPalClientConfig) {}

  public async start(guide: FixGuide): Promise<SheFixPalSession> {
    const backendUrl = this.config.backendUrl.replace(/\/+$/, '');
    if (!isSafeHttpsUrl(backendUrl, new Set(['shefix-ai.vercel.app']))) {
      throw new TavusClientError('SheFix.ai backend URL is not an allowed HTTPS origin.', {
        kind: 'credentials',
        retryable: false,
        userMessage: 'SheFix.ai has an unsafe backend URL configured. Use the official HTTPS production URL.',
      });
    }
    if (!isValidTavusResourceId(this.config.palId)) {
      throw new TavusClientError('The configured Tavus PAL ID is malformed.', {
        kind: 'pal',
        retryable: false,
        userMessage: 'The configured Tavus PAL ID is malformed. Check SheFix.ai settings.',
      });
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    let response: Response;
    try {
      response = await fetch(`${backendUrl}/api/tavus/conversation`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          palId: this.config.palId,
          error: {
            command: guide.command,
            exitCode: guide.exitCode,
            summary: guide.summary,
            rootCause: guide.whyItHappened,
            steps: guide.steps.slice(0, 3).map((step) => ({
              title: step.title,
              explanation: step.explanation,
              command: step.command,
              risky: step.risky,
            })),
          },
          speakingStyle: 'Roman Urdu and English mix; frank, concise, lightly roasting, helpful, beginner-safe.',
        }),
      });
    } catch (err) {
      const message = err instanceof DOMException && err.name === 'AbortError'
        ? 'The SheFix.ai backend timed out while starting the Pal.'
        : 'The SheFix.ai backend could not be reached.';
      throw new TavusClientError(message, {
        kind: 'network',
        retryable: true,
        userMessage: 'SheFix.ai could not reach its Pal backend. Your fix guide is still available; retry shortly.',
      });
    } finally {
      clearTimeout(timeout);
    }

    if (!response.ok) {
      const body = await response.text().catch(() => '');
      const details = classifyTavusFailure(response.status, body);
      throw new TavusClientError(`SheFix.ai backend returned ${response.status}.`, details);
    }

    const data = (await response.json()) as Partial<SheFixPalSession>;
    if (!data.conversationId || !data.conversationUrl) {
      throw new TavusClientError('SheFix.ai backend returned an incomplete Tavus session.', {
        kind: 'provider',
        retryable: true,
        userMessage: 'Tavus returned an incomplete call session. Retry the terminal command.',
      });
    }
    if (!isSafeHttpsUrl(data.conversationUrl, new Set(['tavus.daily.co']))) {
      throw new TavusClientError('SheFix.ai backend returned an unsafe Tavus conversation URL.', {
        kind: 'provider',
        retryable: false,
        userMessage: 'Tavus returned an unsafe call URL, so SheFix.ai refused to join it.',
      });
    }
    if (data.roomUrl && !isSafeHttpsUrl(data.roomUrl, new Set(['maker.tavus.io']))) {
      throw new TavusClientError('SheFix.ai backend returned an unsafe Tavus room URL.', {
        kind: 'provider',
        retryable: false,
        userMessage: 'Tavus returned an unsafe room URL, so SheFix.ai refused to open it.',
      });
    }

    return {
      conversationId: data.conversationId,
      conversationUrl: data.conversationUrl,
      roomUrl: data.roomUrl,
    };
  }

  public async stop(conversationId: string): Promise<void> {
    const backendUrl = this.config.backendUrl.replace(/\/+$/, '');
    if (!isSafeHttpsUrl(backendUrl, new Set(['shefix-ai.vercel.app'])) || !conversationId) {
      return;
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    try {
      const response = await fetch(`${backendUrl}/api/tavus/interrupt`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({ conversationId }),
      });
      if (!response.ok) {
        throw new Error(`SheFix.ai could not stop the Pal (${response.status}).`);
      }
    } finally {
      clearTimeout(timeout);
    }
  }
}
