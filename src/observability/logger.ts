import * as vscode from 'vscode';

export type LogFields = Record<string, string | number | boolean | undefined>;

/** Emits machine-readable, non-secret extension diagnostics to the VS Code output channel. */
export class StructuredLogger {
  constructor(private readonly channel: vscode.OutputChannel) {}

  public info(event: string, fields: LogFields = {}): void {
    this.write('info', event, fields);
  }

  public warn(event: string, fields: LogFields = {}): void {
    this.write('warn', event, fields);
  }

  public error(event: string, fields: LogFields = {}): void {
    this.write('error', event, fields);
  }

  private write(level: 'info' | 'warn' | 'error', event: string, fields: LogFields): void {
    this.channel.appendLine(JSON.stringify({
      timestamp: new Date().toISOString(),
      component: 'SheFix.ai',
      level,
      event,
      ...fields,
    }));
  }
}
