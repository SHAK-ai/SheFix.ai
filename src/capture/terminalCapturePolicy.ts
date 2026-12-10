export function isFailedExitCode(exitCode: number | undefined): boolean {
  return exitCode !== undefined && exitCode !== 0;
}

export function isFailureCandidate(exitCode: number | undefined, sanitizedOutput: string): boolean {
  if (exitCode !== undefined) {
    return exitCode !== 0;
  }
  if (!sanitizedOutput.trim()) {
    return false;
  }
  return /\b(?:error|failed|failure|fatal|exception|not recognized|command not found|permission denied|eaddrinuse|traceback)\b/i.test(sanitizedOutput);
}

export function hasShellIntegration(terminals: ReadonlyArray<{ shellIntegration?: unknown }>): boolean {
  return terminals.some((terminal) => Boolean(terminal.shellIntegration));
}

export function executionSignature(command: string, exitCode: number | undefined, output: string): string {
  return `${command.trim()}\u0000${exitCode === undefined ? 'unknown' : exitCode}\u0000${output.slice(-2000)}`;
}
