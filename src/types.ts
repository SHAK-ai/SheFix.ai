export type Severity = 'critical' | 'high' | 'medium' | 'low';
export type Confidence = 'high' | 'medium' | 'low';

export interface FixStep {
  title: string;
  explanation: string;
  command?: string;
  risky?: boolean;
  riskWarning?: string;
  saferAlternative?: string;
}

export interface SourceLink {
  label: string;
  url: string;
}

export interface FixGuide {
  id: string;
  source: 'rule' | 'llm' | 'notice';
  summary: string;
  severity: Severity;
  confidence: Confidence;
  whyItHappened: string;
  whyItMatters: string;
  steps: FixStep[];
  flowchartMermaid?: string;
  verifyCommand: string;
  sources: SourceLink[];
  learnMore: string;
  command: string;
  exitCode: number;
  exitCodeKnown?: boolean;
  shell: string;
  os: string;
  cwd?: string;
  outputTail: string;
  aiGenerated?: boolean;
  redactedItemsCount?: number;
}

export interface CapturedExecution {
  command: string;
  exitCode: number;
  exitCodeKnown?: boolean;
  rawOutput: string;
  sanitizedOutput: string;
  cwd?: string;
  os: string;
  shell: string;
  timestamp: number;
}

export interface SheFixPalSession {
  conversationId: string;
  conversationUrl: string;
  roomUrl?: string;
}
