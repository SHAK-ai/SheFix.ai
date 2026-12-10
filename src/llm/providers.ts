import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { CapturedExecution, FixGuide } from '../types';
import { buildUserPrompt, SanitizedLlmPayload, SYSTEM_PROMPT } from './prompts';
import { buildFixGuideFromLlm, validateLlmResponse } from './schema';

const execFileAsync = promisify(execFile);

export type LlmProviderKind = 'openai' | 'anthropic';

export interface LlmConfig {
  provider: LlmProviderKind;
  model: string;
  baseUrl: string;
  apiKey: string;
  timeoutMs?: number;
}

export interface LlmClient {
  complete(systemPrompt: string, userPrompt: string): Promise<string>;
}

export class OpenAICompatibleClient implements LlmClient {
  constructor(private readonly config: LlmConfig) {}

  public async complete(systemPrompt: string, userPrompt: string): Promise<string> {
    const base = this.config.baseUrl.replace(/\/+$/, '');
    const url = base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.config.timeoutMs ?? 20000);

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.config.apiKey}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: this.config.model,
          temperature: 0.1,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(`OpenAI-compatible API error ${res.status}: ${errText.slice(0, 300)}`);
      }

      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = data.choices?.[0]?.message?.content;
      if (!content) {
        throw new Error('OpenAI-compatible API returned empty content.');
      }
      return content;
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new Error(`LLM analysis timed out after ${this.config.timeoutMs ?? 20000} ms.`);
      }
      throw err;
    } finally {
      clearTimeout(timeout);
    }
  }
}

export class AnthropicClient implements LlmClient {
  constructor(private readonly config: LlmConfig) {}

  public async complete(systemPrompt: string, userPrompt: string): Promise<string> {
    const base = this.config.baseUrl.replace(/\/+$/, '');
    const effectiveBase = base === 'https://api.openai.com/v1' ? 'https://api.anthropic.com' : base;
    const url = effectiveBase.endsWith('/v1/messages') ? effectiveBase : `${effectiveBase}/v1/messages`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.config.timeoutMs ?? 20000);

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': this.config.apiKey,
          'anthropic-version': '2023-06-01',
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: this.config.model,
          max_tokens: 1400,
          temperature: 0.1,
          system: systemPrompt,
          messages: [{ role: 'user', content: userPrompt }],
        }),
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(`Anthropic API error ${res.status}: ${errText.slice(0, 300)}`);
      }

      const data = (await res.json()) as {
        content?: Array<{ type?: string; text?: string }>;
      };
      const textBlock = data.content?.find((c) => c.type === 'text')?.text;
      if (!textBlock) {
        throw new Error('Anthropic API returned empty content.');
      }
      return textBlock;
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new Error(`LLM analysis timed out after ${this.config.timeoutMs ?? 20000} ms.`);
      }
      throw err;
    } finally {
      clearTimeout(timeout);
    }
  }
}

export function createLlmClient(config: LlmConfig): LlmClient {
  return config.provider === 'anthropic'
    ? new AnthropicClient(config)
    : new OpenAICompatibleClient(config);
}

let cachedToolVersions: Record<string, string> | undefined;

export async function detectToolVersions(): Promise<Record<string, string>> {
  if (cachedToolVersions) {
    return cachedToolVersions;
  }
  const versions: Record<string, string> = { node: process.version };
  const probes: Array<[string, string, string[]]> = [
    ['git', 'git', ['--version']],
    ['npm', process.platform === 'win32' ? 'npm.cmd' : 'npm', ['--version']],
    ['python', 'python', ['--version']],
  ];

  await Promise.all(
    probes.map(async ([key, bin, args]) => {
      try {
        const { stdout, stderr } = await execFileAsync(bin, args, { timeout: 1500 });
        const line = (stdout || stderr).trim().split(/\r?\n/)[0];
        if (line) {
          versions[key] = line;
        }
      } catch {
        // Tool not installed; omit silently.
      }
    })
  );

  cachedToolVersions = versions;
  return versions;
}

export async function generateValidatedLlmGuide(
  client: LlmClient,
  captured: CapturedExecution,
  redactedCommand: string,
  redactedOutput: string,
  redactedCount: number,
  toolVersions: Record<string, string>,
  maxAttempts = 2
): Promise<FixGuide> {
  const payload: SanitizedLlmPayload = {
    command: redactedCommand,
    exitCode: captured.exitCode,
    os: captured.os,
    shell: captured.shell,
    toolVersions,
    sanitizedOutput: redactedOutput,
  };

  let userPrompt = buildUserPrompt(payload);
  let lastError: Error | undefined;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const rawResponse = await client.complete(SYSTEM_PROMPT, userPrompt);
    try {
      const validated = validateLlmResponse(rawResponse);
      return buildFixGuideFromLlm(validated, captured, redactedCommand, redactedOutput, redactedCount);
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      userPrompt = `${buildUserPrompt(payload)}\n\nPrevious response failed schema validation (${lastError.message}). Return ONLY valid JSON matching the exact schema.`;
    }
  }

  throw lastError ?? new Error('LLM failed schema validation.');
}
