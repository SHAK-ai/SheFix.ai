import * as os from 'node:os';
import * as vscode from 'vscode';
import { CapturedExecution } from '../types';
import { sanitizeTerminalOutput } from './sanitizer';
import { executionSignature, hasShellIntegration, isFailureCandidate } from './terminalCapturePolicy';

interface InFlightCapture {
  command: string;
  cwd?: string;
  shell: string;
  buffer: string;
  done: Promise<void>;
}

const MAX_RAW_BUFFER_CHARS = 65536;

export class TerminalCaptureService implements vscode.Disposable {
  private readonly disposables: vscode.Disposable[] = [];
  private readonly inFlight = new WeakMap<vscode.TerminalShellExecution, InFlightCapture>();
  private readonly completedExecutions = new WeakSet<vscode.TerminalShellExecution>();
  private readonly recentSignatures = new Map<string, number>();
  private lastFailed: CapturedExecution | undefined;
  private lastExecuted: CapturedExecution | undefined;
  private shellIntegrationSeen = false;

  constructor(
    private readonly outputChannel: vscode.OutputChannel,
    private readonly getMaxOutputChars: () => number,
    private readonly onCommandFailed: (captured: CapturedExecution) => void | Promise<void>,
    private readonly onShellIntegrationStatus?: (available: boolean) => void
  ) {
    this.checkExistingTerminals();

    this.disposables.push(
      vscode.window.onDidOpenTerminal((terminal) => {
        if (terminal.shellIntegration) {
          this.markShellIntegrationAvailable();
        }
      }),
      vscode.window.onDidChangeTerminalShellIntegration((event) => {
        if (event.shellIntegration) {
          this.markShellIntegrationAvailable();
        }
      }),
      vscode.window.onDidStartTerminalShellExecution((event) => {
        this.markShellIntegrationAvailable();
        this.handleExecutionStart(event);
      }),
      vscode.window.onDidEndTerminalShellExecution((event) => {
        void this.handleExecutionEnd(event);
      })
    );
  }

  public isShellIntegrationAvailable(): boolean {
    if (this.shellIntegrationSeen) {
      return true;
    }
    return hasShellIntegration(vscode.window.terminals);
  }

  public getLastCaptured(): CapturedExecution | undefined {
    return this.lastExecuted ?? this.lastFailed;
  }

  private checkExistingTerminals(): void {
    if (hasShellIntegration(vscode.window.terminals)) {
      this.markShellIntegrationAvailable();
    }
  }

  private markShellIntegrationAvailable(): void {
    if (!this.shellIntegrationSeen) {
      this.shellIntegrationSeen = true;
      this.onShellIntegrationStatus?.(true);
    }
  }

  private handleExecutionStart(event: vscode.TerminalShellExecutionStartEvent): void {
    const execution = event.execution;
    const command = execution.commandLine.value.trim();
    const cwd = execution.cwd?.fsPath ?? event.terminal.shellIntegration?.cwd?.fsPath;
    const shell = this.detectShellName(event.terminal);

    const record: InFlightCapture = {
      command,
      cwd,
      shell,
      buffer: '',
      done: Promise.resolve(),
    };

    record.done = (async () => {
      try {
        const stream = execution.read();
        for await (const chunk of stream) {
          record.buffer += chunk;
          if (record.buffer.length > MAX_RAW_BUFFER_CHARS) {
            record.buffer = record.buffer.slice(-MAX_RAW_BUFFER_CHARS);
          }
        }
      } catch (err) {
        this.outputChannel.appendLine(`[SheFix.ai] Error reading terminal execution stream: ${String(err)}`);
      }
    })();

    this.inFlight.set(execution, record);
  }

  private async handleExecutionEnd(event: vscode.TerminalShellExecutionEndEvent): Promise<void> {
    if (this.completedExecutions.has(event.execution)) {
      this.outputChannel.appendLine('[SheFix.ai] Ignoring duplicate terminal execution end event.');
      return;
    }
    this.completedExecutions.add(event.execution);

    const exitCode = event.exitCode;
    const record = this.inFlight.get(event.execution);
    this.inFlight.delete(event.execution);
    if (record) {
      // A shell execution should close its stream at the end event. Keep a bounded
      // wait so a disposed terminal cannot hold the extension hostage.
      await Promise.race([record.done, new Promise((resolve) => setTimeout(resolve, 1000))]);
    }

    const command = record?.command || event.execution.commandLine.value.trim();
    const rawOutput = record?.buffer ?? '';
    const maxChars = this.getMaxOutputChars();
    const sanitizedOutput = sanitizeTerminalOutput(rawOutput, maxChars);

    const captured: CapturedExecution = {
      command,
      exitCode: exitCode ?? 0,
      exitCodeKnown: exitCode !== undefined,
      rawOutput,
      sanitizedOutput,
      cwd: record?.cwd ?? event.execution.cwd?.fsPath,
      os: `${os.platform()} ${os.release()}`,
      shell: record?.shell ?? this.detectShellName(event.terminal),
      timestamp: Date.now(),
    };

    this.lastExecuted = captured;

    // Ignore successful commands. If a shell fails to report an exit code, only
    // continue when the captured output contains an explicit error marker.
    if (!isFailureCandidate(exitCode, sanitizedOutput)) {
      return;
    }

    const signature = executionSignature(captured.command, exitCode, captured.sanitizedOutput);
    const previous = this.recentSignatures.get(signature);
    const now = Date.now();
    this.recentSignatures.set(signature, now);
    for (const [key, seenAt] of this.recentSignatures) {
      if (now - seenAt > 5000) {
        this.recentSignatures.delete(key);
      }
    }
    if (previous !== undefined && now - previous < 5000) {
      this.outputChannel.appendLine('[SheFix.ai] Ignoring duplicate terminal failure signature.');
      return;
    }

    this.lastFailed = captured;
    this.outputChannel.appendLine(
      `[SheFix.ai] Captured failed command: "${captured.command}" | exit=${captured.exitCodeKnown === false ? 'unknown' : captured.exitCode} | shell=${captured.shell} | cwd=${captured.cwd ?? 'unknown'}`
    );
    if (captured.sanitizedOutput) {
      this.outputChannel.appendLine(`[SheFix.ai] Output tail (${captured.sanitizedOutput.length} chars):\n${captured.sanitizedOutput}\n---`);
    }

    await this.onCommandFailed(captured);
  }

  private detectShellName(terminal: vscode.Terminal): string {
    const creationOpts = terminal.creationOptions as vscode.TerminalOptions | undefined;
    if (creationOpts?.shellPath) {
      return creationOpts.shellPath;
    }
    return terminal.name || process.env.SHELL || process.env.ComSpec || 'unknown';
  }

  public dispose(): void {
    while (this.disposables.length) {
      this.disposables.pop()?.dispose();
    }
  }
}
