export interface RedactionResult {
  redactedText: string;
  redactedCount: number;
}

const PRIVATE_KEY_RE =
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g;

const KNOWN_SECRET_PATTERNS: Array<{ re: RegExp; replacement: string }> = [
  // OpenAI / Anthropic style keys
  { re: /\bsk-(?:proj-|ant-[a-z0-9-]+-)?[A-Za-z0-9_-]{20,}\b/g, replacement: '[REDACTED_API_KEY]' },
  // GitHub tokens
  { re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g, replacement: '[REDACTED_TOKEN]' },
  { re: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, replacement: '[REDACTED_TOKEN]' },
  // AWS access key IDs
  { re: /\bAKIA[0-9A-Z]{16}\b/g, replacement: '[REDACTED_AWS_KEY]' },
  // Google API keys
  { re: /\bAIza[0-9A-Za-z_-]{30,}\b/g, replacement: '[REDACTED_API_KEY]' },
  // Slack tokens
  { re: /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/g, replacement: '[REDACTED_TOKEN]' },
  // Stripe keys
  { re: /\b(?:sk|rk)_(?:live|test)_[0-9A-Za-z]{16,}\b/g, replacement: '[REDACTED_API_KEY]' },
  // NPM / PyPI tokens
  { re: /\bnpm_[A-Za-z0-9]{20,}\b/g, replacement: '[REDACTED_TOKEN]' },
  { re: /\bpypi-[A-Za-z0-9_-]{20,}\b/g, replacement: '[REDACTED_TOKEN]' },
  // JWTs
  { re: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, replacement: '[REDACTED_JWT]' },
  // Authorization headers
  { re: /(\bAuthorization\s*:\s*(?:Bearer|Basic|Token)\s+)[^\s"']+/gi, replacement: '$1[REDACTED_TOKEN]' },
  // Credentials embedded in URLs (https://user:pass@host)
  { re: /(https?:\/\/)[^/\s:@]+:[^/\s@]+@/gi, replacement: '$1[REDACTED_CREDENTIALS]@' },
  // Sensitive URL query params
  {
    re: /([?&](?:token|api_key|apikey|key|secret|password|sig|access_token)=)[^&\s"']+/gi,
    replacement: '$1[REDACTED_SECRET]',
  },
];

// Sensitive key-value assignments (env vars, YAML/JSON-like logs, CLI flags)
const SENSITIVE_KV_RE =
  /((?:^|[\s"'`])(?:--)?[A-Za-z0-9_.-]*(?:SECRET|TOKEN|PASSWORD|PASSWD|PWD|API_KEY|APIKEY|PRIVATE_KEY|ACCESS_KEY|AUTH|CREDENTIAL|DATABASE_URL|CONNECTION_STRING)[A-Za-z0-9_.-]*\s*(?:=|:)\s*)(?:"[^"\n]*"|'[^'\n]*'|[^\s"'`]+)/gim;

// Secrets passed as a separate CLI argument (for example: --api-key value).
const CLI_SECRET_RE =
  /((?:^|\s)--?(?:api[-_]?key|token|secret|password|passwd|pwd|auth|credential)(?:=|\s+))(?:"[^"]*"|'[^']*'|[^\s"']+)/gi;

// Cookies and common session headers printed by verbose HTTP clients.
const COOKIE_RE =
  /((?:^|\s)(?:cookie|set-cookie)\s*:\s*)([^\n]+)/gi;

// Uppercase .env style assignment (e.g., MY_APP_VAR=some_value)
const ENV_ASSIGNMENT_RE = /^([A-Z][A-Z0-9_]{2,}=)(.+)$/gm;

// Emails, excluding SSH git remotes like git@github.com:org/repo
const EMAIL_RE = /\b(?!git@)[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b(?!:)/g;

// Home directory paths across Windows, macOS, and Linux
const WIN_HOME_RE = /[A-Za-z]:\\Users\\[^\\\s"':]+/g;
const MAC_HOME_RE = /\/Users\/[^/\s"':]+/g;
const LINUX_HOME_RE = /\/home\/[^/\s"':]+/g;

export function shannonEntropy(input: string): number {
  if (!input) {
    return 0;
  }
  const counts = new Map<string, number>();
  for (const ch of input) {
    counts.set(ch, (counts.get(ch) ?? 0) + 1);
  }
  let entropy = 0;
  const len = input.length;
  for (const count of counts.values()) {
    const p = count / len;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}

function isLikelyHighEntropySecret(token: string): boolean {
  if (token.length < 20) {
    return false;
  }
  if (token.startsWith('[REDACTED')) {
    return false;
  }
  // Ignore file paths, URLs, and pure hex (e.g. git commit SHAs / sha256 hashes)
  if (token.includes('/') || token.includes('\\') || /^https?:/i.test(token)) {
    return false;
  }
  if (/^[0-9a-fA-F]+$/.test(token)) {
    return false;
  }

  let classes = 0;
  if (/[a-z]/.test(token)) classes += 1;
  if (/[A-Z]/.test(token)) classes += 1;
  if (/[0-9]/.test(token)) classes += 1;
  if (/[_\-+=.]/.test(token)) classes += 1;

  if (classes < 3) {
    return false;
  }
  return shannonEntropy(token) >= 3.7;
}

export function redactSecrets(input: string): RedactionResult {
  if (!input) {
    return { redactedText: '', redactedCount: 0 };
  }

  let text = input;
  let count = 0;

  const replaceWithCount = (re: RegExp, replacement: string | ((...args: string[]) => string)): void => {
    text = text.replace(re, (...args) => {
      const full = args[0];
      if (full.includes('[REDACTED')) {
        return full;
      }
      count += 1;
      return typeof replacement === 'function' ? replacement(...args) : replacement;
    });
  };

  replaceWithCount(PRIVATE_KEY_RE, '[REDACTED_PRIVATE_KEY]');

  for (const { re, replacement } of KNOWN_SECRET_PATTERNS) {
    text = text.replace(re, (...args) => {
      const full = args[0];
      if (full.includes('[REDACTED')) {
        return full;
      }
      count += 1;
      if (replacement.includes('$1') && args[1] !== undefined) {
        return replacement.replace('$1', args[1]);
      }
      return replacement;
    });
  }

  text = text.replace(SENSITIVE_KV_RE, (full, prefix: string) => {
    if (full.includes('[REDACTED')) {
      return full;
    }
    count += 1;
    return `${prefix}[REDACTED_SECRET]`;
  });

  text = text.replace(CLI_SECRET_RE, (full, prefix: string) => {
    if (full.includes('[REDACTED')) {
      return full;
    }
    count += 1;
    return `${prefix}[REDACTED_SECRET]`;
  });

  text = text.replace(COOKIE_RE, (full, prefix: string) => {
    if (full.includes('[REDACTED')) {
      return full;
    }
    count += 1;
    return `${prefix}[REDACTED_COOKIE]`;
  });

  text = text.replace(ENV_ASSIGNMENT_RE, (full, prefix: string, value: string) => {
    const trimmed = value.trim();
    if (!trimmed || trimmed.startsWith('[REDACTED')) {
      return full;
    }
    count += 1;
    return `${prefix}[REDACTED_ENV_VALUE]`;
  });

  replaceWithCount(EMAIL_RE, '[REDACTED_EMAIL]');
  replaceWithCount(WIN_HOME_RE, '~');
  replaceWithCount(MAC_HOME_RE, '~');
  replaceWithCount(LINUX_HOME_RE, '~');

  // Entropy pass on remaining standalone tokens
  text = text.replace(/\b[A-Za-z0-9_+=.-]{20,}\b/g, (token) => {
    if (isLikelyHighEntropySecret(token)) {
      count += 1;
      return '[REDACTED_HIGH_ENTROPY]';
    }
    return token;
  });

  return { redactedText: text, redactedCount: count };
}
