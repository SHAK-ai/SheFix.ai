export type TavusFailureKind =
  | 'credits'
  | 'credentials'
  | 'pal'
  | 'face'
  | 'concurrency'
  | 'rate-limit'
  | 'provider'
  | 'network'
  | 'unknown';

export interface TavusFailureDetails {
  status?: number;
  kind: TavusFailureKind;
  retryable: boolean;
  userMessage: string;
}

export class TavusClientError extends Error {
  public readonly status?: number;
  public readonly kind: TavusFailureKind;
  public readonly retryable: boolean;
  public readonly userMessage: string;

  constructor(message: string, details: TavusFailureDetails) {
    super(message);
    this.name = 'TavusClientError';
    this.status = details.status;
    this.kind = details.kind;
    this.retryable = details.retryable;
    this.userMessage = details.userMessage;
  }
}

function lower(value: string): string {
  return value.toLowerCase();
}

export function classifyTavusFailure(status: number | undefined, body: string): TavusFailureDetails {
  const message = lower(body);
  if (status === 402 || /out of conversational credits|conversational credits|insufficient credits/.test(message)) {
    return {
      status,
      kind: 'credits',
      retryable: false,
      userMessage: 'Live SHAK Pal is unavailable because the Tavus conversation allowance is exhausted. Your fix guide is still available.',
    };
  }
  if (status === 401 || status === 403 || /invalid access token|unauthorized|forbidden/.test(message)) {
    return {
      status,
      kind: 'credentials',
      retryable: false,
      userMessage: 'Tavus rejected the API key. Check that the production key is valid and belongs to the configured PAL account.',
    };
  }
  if (status === 404 || /invalid persona_id|invalid pal|pal not found/.test(message)) {
    return {
      status,
      kind: 'pal',
      retryable: false,
      userMessage: 'Tavus could not find the configured PAL. Check the PAL ID and account pairing.',
    };
  }
  if (/face.*not found|invalid face|face_id/.test(message)) {
    return {
      status,
      kind: 'face',
      retryable: false,
      userMessage: 'Tavus rejected the configured Face. The Face ID must exist in the same Tavus account as the PAL.',
    };
  }
  if (status === 409 || /maximum concurrent|concurrent conversations|concurrency limit/.test(message)) {
    return {
      status,
      kind: 'concurrency',
      retryable: true,
      userMessage: 'Tavus still reports an active conversation. SheFix.ai tried to close its previous room; wait a few seconds, then retry the terminal command.',
    };
  }
  if (status === 429 || /rate limit|too many requests/.test(message)) {
    return {
      status,
      kind: 'rate-limit',
      retryable: true,
      userMessage: 'Tavus is rate-limiting new calls. Wait a moment and run the failed terminal command again.',
    };
  }
  if (status !== undefined && status >= 500) {
    return {
      status,
      kind: 'provider',
      retryable: true,
      userMessage: 'Tavus is temporarily unavailable. Your fix guide is still available; retry the command shortly.',
    };
  }
  return {
    status,
    kind: 'unknown',
    retryable: false,
    userMessage: 'The live SHAK Pal could not join. Your fix guide is still available.',
  };
}

export function isSafeHttpsUrl(value: string, allowedHosts: ReadonlySet<string>): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && allowedHosts.has(url.hostname);
  } catch {
    return false;
  }
}

export function isValidTavusResourceId(value: string): boolean {
  return /^[A-Za-z][A-Za-z0-9_-]{5,127}$/.test(value);
}
