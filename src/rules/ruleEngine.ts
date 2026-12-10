import * as fs from 'node:fs';
import * as path from 'node:path';
import { CapturedExecution, FixGuide, FixStep, Severity, SourceLink } from '../types';

export interface RuleMatcher {
  commandRegex?: string;
  outputRegex?: string[];
  anyOutputRegex?: string[];
  exitCodes?: number[];
}

export interface RuleDefinition {
  id: string;
  title: string;
  category: 'git' | 'package-manager' | 'runtime' | 'config';
  severity: Severity;
  priority: number;
  matchers: RuleMatcher;
  whyItHappened: string;
  whyItMatters: string;
  steps: FixStep[];
  flowchartMermaid?: string;
  verifyCommand: string;
  sources: SourceLink[];
  learnMore: string;
}

export interface RuleMatchResult {
  rule: RuleDefinition;
  confidence: 'high' | 'medium';
  guide: FixGuide;
}

interface CompiledRule {
  rule: RuleDefinition;
  commandRe?: RegExp;
  allOutputRes: RegExp[];
  anyOutputRes: RegExp[];
}

export class RuleEngine {
  private readonly compiled: CompiledRule[];

  constructor(rules: RuleDefinition[]) {
    const sorted = [...rules].sort((a, b) => b.priority - a.priority);
    this.compiled = sorted.map((rule) => ({
      rule,
      commandRe: rule.matchers.commandRegex ? new RegExp(rule.matchers.commandRegex, 'i') : undefined,
      allOutputRes: (rule.matchers.outputRegex ?? []).map((p) => new RegExp(p, 'im')),
      anyOutputRes: (rule.matchers.anyOutputRegex ?? []).map((p) => new RegExp(p, 'im')),
    }));
  }

  public static loadFromFile(jsonPath: string): RuleEngine {
    const raw = fs.readFileSync(jsonPath, 'utf8');
    const parsed = JSON.parse(raw) as { rules: RuleDefinition[] };
    if (!Array.isArray(parsed.rules)) {
      throw new Error(`Invalid rules knowledge base at ${jsonPath}`);
    }
    return new RuleEngine(parsed.rules);
  }

  public static resolveDefaultRulesPath(extensionRoot: string): string {
    const candidates = [
      path.join(extensionRoot, 'rules', 'errors.json'),
      path.resolve(extensionRoot, '..', 'rules', 'errors.json'),
    ];
    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) {
        return candidate;
      }
    }
    return candidates[0];
  }

  public getRuleCount(): number {
    return this.compiled.length;
  }

  public getRules(): RuleDefinition[] {
    return this.compiled.map((c) => c.rule);
  }

  public match(captured: CapturedExecution): RuleMatchResult | undefined {
    const output = captured.sanitizedOutput || captured.rawOutput || '';
    const command = captured.command || '';

    for (const entry of this.compiled) {
      const { rule, commandRe, allOutputRes, anyOutputRes } = entry;

      if (rule.matchers.exitCodes && rule.matchers.exitCodes.length > 0) {
        if (!rule.matchers.exitCodes.includes(captured.exitCode)) {
          continue;
        }
      }

      if (commandRe && command && !commandRe.test(command)) {
        continue;
      }

      let allMatch = true;
      for (const re of allOutputRes) {
        if (!re.test(output)) {
          allMatch = false;
          break;
        }
      }
      if (!allMatch) {
        continue;
      }

      let anyMatch = anyOutputRes.length === 0;
      let capturedMatch: RegExpMatchArray | null = null;
      for (const re of anyOutputRes) {
        const m = output.match(re);
        if (m) {
          anyMatch = true;
          capturedMatch = m;
          break;
        }
      }
      if (!anyMatch) {
        continue;
      }

      const confidence: 'high' | 'medium' =
        allOutputRes.length > 0 || anyOutputRes.length > 0 ? 'high' : 'medium';

      const summary = interpolateMatch(rule.title, capturedMatch);
      const shouldIncludeFlowchart =
        Boolean(rule.flowchartMermaid) &&
        (rule.steps.length > 3 || rule.id === 'gh013-push-protection' || Boolean(rule.flowchartMermaid));

      const guide: FixGuide = {
        id: rule.id,
        source: 'rule',
        summary,
        severity: rule.severity,
        confidence,
        whyItHappened: rule.whyItHappened,
        whyItMatters: rule.whyItMatters,
        steps: rule.steps,
        flowchartMermaid: shouldIncludeFlowchart ? rule.flowchartMermaid : undefined,
        verifyCommand: rule.verifyCommand,
        sources: rule.sources,
        learnMore: rule.learnMore,
        command: captured.command,
        exitCode: captured.exitCode,
        exitCodeKnown: captured.exitCodeKnown ?? true,
        shell: captured.shell,
        os: captured.os,
        cwd: captured.cwd,
        outputTail: output,
        aiGenerated: false,
      };

      return { rule, confidence, guide };
    }

    return undefined;
  }
}

function interpolateMatch(template: string, match: RegExpMatchArray | null): string {
  if (!match) {
    return template.replace(/\{match\d+\}/g, '').trim();
  }
  return template.replace(/\{match(\d+)\}/g, (_full, idxStr: string) => {
    const idx = Number(idxStr);
    return match[idx] ? match[idx].trim() : '';
  });
}
