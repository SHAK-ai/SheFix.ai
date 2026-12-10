import { CapturedExecution, Confidence, FixGuide, FixStep, Severity, SourceLink } from '../types';

export interface LlmRawStep {
  title: string;
  explanation: string;
  command?: string;
  risky?: boolean;
  riskWarning?: string;
  saferAlternative?: string;
}

export interface LlmRawGuide {
  summary: string;
  severity: Severity;
  confidence: Confidence;
  whyItHappened: string;
  whyItMatters: string;
  steps: LlmRawStep[];
  flowchartMermaid?: string;
  verifyCommand: string;
  sources: SourceLink[];
  learnMore: string;
}

const VALID_SEVERITIES = new Set<Severity>(['critical', 'high', 'medium', 'low']);
const VALID_CONFIDENCES = new Set<Confidence>(['high', 'medium', 'low']);

/**
 * Allowlist of standard developer CLIs and common subcommands/flags.
 * Commands outside this allowlist or with unrecognized suspicious flags
 * reduce confidence and display a verification note.
 */
const ALLOWED_CLIS = new Set([
  'git',
  'gh',
  'npm',
  'npx',
  'pnpm',
  'yarn',
  'node',
  'tsc',
  'python',
  'python3',
  'pip',
  'pip3',
  'pipx',
  'uv',
  'docker',
  'ssh',
  'ssh-add',
  'ssh-keygen',
  'gitleaks',
  'pre-commit',
  'ls',
  'pwd',
  'cd',
  'cp',
  'echo',
  'which',
  'where.exe',
  'whoami',
  'chmod',
  'cat',
  'mkdir',
  'env',
  'export',
  'set',
  'lsof',
  'netstat',
  'ss',
  'kill',
  'tasklist',
  'Set-ExecutionPolicy',
  'Get-Process',
  'Get-ChildItem',
  'source',
  'bash',
  'sh',
  'pwsh',
  'powershell',
]);

const KNOWN_FLAGS_BY_CLI: Record<string, Set<string>> = {
  node: new Set(['-e', '--eval', '-p', '--print', '--version', '-v', '--max-old-space-size']),
  git: new Set([
    '-a', '--all', '-A', '-m', '--amend', '--no-edit', '--rebase', '--continue', '--abort',
    '--soft', '--hard', '--mixed', '--force', '-f', '--force-with-lease', '-u', '--set-upstream',
    '--global', '--add', '--short', '-sb', '-v', '--stat', '--check', '--dry-run', '--show-current',
    '--show-toplevel', '-c', '-n', '-p', '--verbose', '--invert-paths',
  ]),
  npm: new Set([
    'install', 'i', 'ci', 'run', 'test', 'init', '-y', '--legacy-peer-deps', '--depth=0',
    '--all', '--global', '-g', 'ls', 'update', 'cache', 'verify', 'config', 'get', 'set', 'list',
    'ping', 'whoami', 'pkg',
  ]),
  pip: new Set(['install', 'list', 'show', 'index', '--upgrade', '-r', '-m', '--version']),
  python: new Set(['-m', '-c', '--version', '--help']),
  python3: new Set(['-m', '-c', '--version', '--help']),
};

interface DestructivePattern {
  re: RegExp;
  warning: string;
  saferAlternative: string;
}

const DESTRUCTIVE_PATTERNS: DestructivePattern[] = [
  {
    re: /\brm\s+(-[a-zA-Z]*r[a-zA-Z]*f|-[a-zA-Z]*f[a-zA-Z]*r|--recursive\s+--force|--force\s+--recursive)\b/i,
    warning: 'Recursive forced deletion (rm -rf) permanently removes files without confirmation.',
    saferAlternative: 'List the target paths first with ls, or move them to a backup folder instead of rm -rf.',
  },
  {
    re: /\bgit\s+push\b[^\n]*\s(--force|-f)\b(?!-with-lease)/i,
    warning: 'git push --force overwrites remote history and can discard collaborators\' commits.',
    saferAlternative: 'Use git pull --rebase first, or git push --force-with-lease only after verifying remote state.',
  },
  {
    re: /\bgit\s+reset\s+--hard\b/i,
    warning: 'git reset --hard permanently discards uncommitted changes in your working tree and index.',
    saferAlternative: 'Run git stash push -m "backup" or git reset --soft HEAD~1 to keep your edits safely.',
  },
  {
    re: /\bgit\s+filter-branch\b/i,
    warning: 'git filter-branch is slow, error-prone, and rewrites all commit SHAs across repository history.',
    saferAlternative: 'Prefer git filter-repo (or git commit --amend if the commit is unpushed).',
  },
  {
    re: /\bgit\s+clean\s+-[a-zA-Z]*f[a-zA-Z]*d/i,
    warning: 'git clean -fd permanently deletes untracked files and directories.',
    saferAlternative: 'Run git clean -nd first (dry run) or git stash push -u to inspect/save untracked files.',
  },
  {
    re: /\bchmod\s+777\b/i,
    warning: 'chmod 777 grants world-writable permissions to every local user.',
    saferAlternative: 'Grant only the required user permission, e.g., chmod u+x <file>.',
  },
  {
    re: /\bRemove-Item\b[^\n]*-Recurse[^\n]*-Force/i,
    warning: 'Remove-Item -Recurse -Force permanently deletes directories without confirmation.',
    saferAlternative: 'Preview targets with Get-ChildItem or Remove-Item -WhatIf first.',
  },
];

export interface CommandSafetyReport {
  risky: boolean;
  riskWarning?: string;
  saferAlternative?: string;
  allowlisted: boolean;
  unrecognizedFlags: string[];
}

/**
 * Validate a command before SheFix.ai offers to send it to an integrated terminal.
 * This intentionally rejects shell expansion/redirection syntax. The user can
 * still copy any suggestion, but only a narrow, inspectable command shape may
 * be executed by the extension.
 */
export function validateRunnableCommand(command: string): CommandSafetyReport {
  const trimmed = command.trim();
  const report = inspectCommandSafety(trimmed);
  const unsafeShellSyntax = /[\r\n`<>|]|\$\(|(^|\s)&($|\s)/.test(trimmed);
  if (unsafeShellSyntax) {
    return {
      ...report,
      allowlisted: false,
      unrecognizedFlags: [...report.unrecognizedFlags, 'shell expansion/redirection syntax'],
    };
  }
  return report;
}

export function inspectCommandSafety(command: string): CommandSafetyReport {
  const trimmed = command.trim();
  let risky = false;
  let riskWarning: string | undefined;
  let saferAlternative: string | undefined;

  for (const pattern of DESTRUCTIVE_PATTERNS) {
    if (pattern.re.test(trimmed)) {
      risky = true;
      riskWarning = pattern.warning;
      saferAlternative = pattern.saferAlternative;
      break;
    }
  }

  // Split chained segments (&&, ;, ||) to inspect primary binaries
  const segments = trimmed.split(/\s*(?:&&|\|\||;)\s*/).filter(Boolean);
  let allowlisted = segments.length > 0;
  const unrecognizedFlags: string[] = [];

  for (const seg of segments) {
    const tokens = seg.trim().split(/\s+/);
    // Skip leading env assignments like PORT=3001
    let idx = 0;
    while (idx < tokens.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[idx])) {
      idx += 1;
    }
    const bin = tokens[idx];
    if (!bin || !ALLOWED_CLIS.has(bin)) {
      allowlisted = false;
      continue;
    }
    const knownFlags = KNOWN_FLAGS_BY_CLI[bin];
    if (knownFlags) {
      for (let t = idx + 1; t < tokens.length; t++) {
        const tok = tokens[t];
        if (tok.startsWith('-') && !knownFlags.has(tok.split('=')[0])) {
          unrecognizedFlags.push(`${bin} ${tok}`);
        }
      }
    }
  }

  return { risky, riskWarning, saferAlternative, allowlisted, unrecognizedFlags };
}

export function extractJsonObject(rawText: string): string {
  const trimmed = rawText.trim();
  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fencedMatch) {
    return fencedMatch[1].trim();
  }
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

export function validateLlmResponse(rawText: string): LlmRawGuide {
  const jsonText = extractJsonObject(rawText);
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch (err) {
    throw new Error(`Invalid JSON from LLM: ${String(err)}`);
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('LLM response must be a JSON object.');
  }

  const obj = parsed as Record<string, unknown>;

  if (typeof obj.summary !== 'string' || !obj.summary.trim()) {
    throw new Error('LLM response missing non-empty "summary".');
  }
  if (!VALID_SEVERITIES.has(obj.severity as Severity)) {
    throw new Error('LLM response has invalid "severity".');
  }
  if (!VALID_CONFIDENCES.has(obj.confidence as Confidence)) {
    throw new Error('LLM response has invalid "confidence".');
  }
  if (typeof obj.whyItHappened !== 'string' || !obj.whyItHappened.trim()) {
    throw new Error('LLM response missing "whyItHappened".');
  }
  if (typeof obj.whyItMatters !== 'string' || !obj.whyItMatters.trim()) {
    throw new Error('LLM response missing "whyItMatters".');
  }
  if (!Array.isArray(obj.steps) || obj.steps.length === 0) {
    throw new Error('LLM response must include at least one step.');
  }
  if (typeof obj.verifyCommand !== 'string' || !obj.verifyCommand.trim()) {
    throw new Error('LLM response missing "verifyCommand".');
  }
  if (!Array.isArray(obj.sources)) {
    throw new Error('LLM response must include "sources" array.');
  }
  if (typeof obj.learnMore !== 'string' || !obj.learnMore.trim()) {
    throw new Error('LLM response missing "learnMore".');
  }

  const steps: LlmRawStep[] = obj.steps.map((rawStep, i) => {
    if (!rawStep || typeof rawStep !== 'object') {
      throw new Error(`Step ${i + 1} must be an object.`);
    }
    const s = rawStep as Record<string, unknown>;
    if (typeof s.title !== 'string' || !s.title.trim()) {
      throw new Error(`Step ${i + 1} missing title.`);
    }
    if (typeof s.explanation !== 'string' || !s.explanation.trim()) {
      throw new Error(`Step ${i + 1} missing explanation.`);
    }
    return {
      title: s.title.trim(),
      explanation: s.explanation.trim(),
      command: typeof s.command === 'string' && s.command.trim() ? s.command.trim() : undefined,
      risky: Boolean(s.risky),
      riskWarning: typeof s.riskWarning === 'string' ? s.riskWarning.trim() : undefined,
      saferAlternative: typeof s.saferAlternative === 'string' ? s.saferAlternative.trim() : undefined,
    };
  });

  const sources: SourceLink[] = obj.sources.map((rawSrc, i) => {
    if (!rawSrc || typeof rawSrc !== 'object') {
      throw new Error(`Source ${i + 1} must be an object.`);
    }
    const src = rawSrc as Record<string, unknown>;
    if (typeof src.label !== 'string' || typeof src.url !== 'string' || !/^https?:\/\//i.test(src.url)) {
      throw new Error(`Source ${i + 1} must have label and valid http(s) url.`);
    }
    return { label: src.label.trim(), url: src.url.trim() };
  });

  if (obj.confidence !== 'low' && sources.length === 0) {
    throw new Error('Non-low confidence LLM response must cite at least one official source.');
  }

  const flowchartMermaid =
    typeof obj.flowchartMermaid === 'string' && obj.flowchartMermaid.trim()
      ? obj.flowchartMermaid.trim()
      : undefined;

  return {
    summary: obj.summary.trim(),
    severity: obj.severity as Severity,
    confidence: obj.confidence as Confidence,
    whyItHappened: obj.whyItHappened.trim(),
    whyItMatters: obj.whyItMatters.trim(),
    steps,
    flowchartMermaid,
    verifyCommand: obj.verifyCommand.trim(),
    sources,
    learnMore: obj.learnMore.trim(),
  };
}

export function buildFixGuideFromLlm(
  validated: LlmRawGuide,
  captured: CapturedExecution,
  redactedCommand: string,
  redactedOutput: string,
  redactedCount: number
): FixGuide {
  let downgradeConfidence = false;

  const steps: FixStep[] = validated.steps.map((s) => {
    if (!s.command) {
      return s;
    }
    const safety = inspectCommandSafety(s.command);
    if (!safety.allowlisted || safety.unrecognizedFlags.length > 0) {
      downgradeConfidence = true;
    }
    const risky = Boolean(s.risky || safety.risky);
    return {
      ...s,
      risky,
      riskWarning: safety.riskWarning ?? s.riskWarning,
      saferAlternative: safety.saferAlternative ?? s.saferAlternative,
    };
  });

  const confidence: Confidence = downgradeConfidence && validated.confidence === 'high'
    ? 'medium'
    : validated.confidence;

  const hasBranches = Boolean(validated.flowchartMermaid && validated.flowchartMermaid.includes('{'));
  const flowchartMermaid =
    validated.flowchartMermaid && (steps.length > 3 || hasBranches)
      ? validated.flowchartMermaid
      : undefined;

  return {
    id: 'llm-fallback',
    source: 'llm',
    summary: validated.summary,
    severity: validated.severity,
    confidence,
    whyItHappened: validated.whyItHappened,
    whyItMatters: validated.whyItMatters,
    steps,
    flowchartMermaid,
    verifyCommand: validated.verifyCommand,
    sources: validated.sources,
    learnMore: validated.learnMore,
    command: redactedCommand,
    exitCode: captured.exitCode,
    exitCodeKnown: captured.exitCodeKnown ?? true,
    shell: captured.shell,
    os: captured.os,
    cwd: captured.cwd,
    outputTail: redactedOutput,
    aiGenerated: true,
    redactedItemsCount: redactedCount,
  };
}

export function buildUnmatchedLowConfidenceGuide(
  captured: CapturedExecution,
  redactedCommand: string,
  redactedOutput: string,
  redactedCount: number,
  reason: string
): FixGuide {
  return {
    id: 'unmatched-low-confidence',
    source: 'notice',
    summary: `Unrecognized terminal error (exit code ${captured.exitCode})`,
    severity: 'medium',
    confidence: 'low',
    whyItHappened: `No built-in SheFix.ai rule matched this error output, and ${reason}. Rather than guessing an unverified fix, SheFix.ai recommends inspecting the exact error lines below.`,
    whyItMatters:
      'Running unverified or guessed commands on an unfamiliar error can mask the root cause or modify project state unnecessarily.',
    steps: [
      {
        title: 'Inspect the first error line in the captured output',
        explanation:
          'Look for the earliest stack frame, file path, or exit message in the sanitized output tail rather than downstream cascade messages.',
        risky: false,
      },
      {
        title: 'Check tool help or verbose/debug flags from official docs',
        explanation:
          'Re-run the failing tool with --help or its documented verbose flag to gather exact diagnostic context.',
        command: redactedCommand ? `${redactedCommand.split(/\s+/)[0]} --help` : 'echo "Inspect command --help"',
        risky: false,
      },
      {
        title: 'Optionally enable LLM fallback in Settings or run SheFix.ai: Set LLM API Key',
        explanation:
          'If you want SheFix.ai to analyze unmatched errors via OpenAI-compatible or Anthropic models (with secrets redacted locally first), disable offlineRulesOnly and configure an API key.',
        risky: false,
      },
    ],
    verifyCommand: redactedCommand || 'echo "Re-run original command after fix"',
    sources: [
      {
        label: 'VS Code Docs: Integrated Terminal',
        url: 'https://code.visualstudio.com/docs/terminal/basics',
      },
    ],
    learnMore:
      'Deterministic rules eliminate guesswork for common failures; for rare errors, reading the earliest root error line and official CLI --help documentation is the safest diagnostic habit.',
    command: redactedCommand,
    exitCode: captured.exitCode,
    exitCodeKnown: captured.exitCodeKnown ?? true,
    shell: captured.shell,
    os: captured.os,
    cwd: captured.cwd,
    outputTail: redactedOutput,
    aiGenerated: false,
    redactedItemsCount: redactedCount,
  };
}
