import * as vscode from 'vscode';
import { FixGuide, SheFixPalSession } from '../types';
import { buildWebviewHtml } from './webviewHtml';

export class SheFixViewProvider implements vscode.WebviewViewProvider {
  public static readonly viewType = 'shefix.guideView';

  private view: vscode.WebviewView | undefined;
  private latestGuide: FixGuide | undefined;
  private latestPal: SheFixPalSession | undefined;
  private shellIntegrationAvailable = true;

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly onAnalyzeLastCommand: () => Promise<void>,
    private readonly onRunCommand?: (command: string) => Promise<void>,
    private readonly onStopPal?: (conversationId: string) => Promise<void>
  ) {}

  public resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.view = webviewView;
    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [
        vscode.Uri.joinPath(this.extensionUri, 'dist', 'media'),
        vscode.Uri.joinPath(this.extensionUri, 'media'),
      ],
    };

    webviewView.webview.html = buildWebviewHtml(webviewView.webview, this.extensionUri);

    webviewView.webview.onDidReceiveMessage(async (msg: { type?: string; text?: string; url?: string }) => {
      switch (msg.type) {
        case 'ready':
          this.postShellStatus();
          if (this.latestGuide) {
            void this.view?.webview.postMessage({ type: 'showGuide', guide: this.latestGuide });
          }
          if (this.latestPal) {
            void this.view?.webview.postMessage({ type: 'showPal', session: this.latestPal });
          }
          break;
        case 'copy':
          if (typeof msg.text === 'string' && msg.text.length > 0) {
            await vscode.env.clipboard.writeText(msg.text);
            void vscode.window.setStatusBarMessage('SheFix.ai: Copied command to clipboard', 2000);
          }
          break;
        case 'openUrl':
          if (typeof msg.url === 'string' && /^https?:\/\//i.test(msg.url)) {
            await vscode.env.openExternal(vscode.Uri.parse(msg.url));
          }
          break;
        case 'analyzeLast':
          await this.onAnalyzeLastCommand();
          break;
        case 'runCommand':
          if (typeof msg.text === 'string' && msg.text.trim() && msg.text.length <= 2000) {
            await this.onRunCommand?.(msg.text);
          }
          break;
        case 'stopPal':
        case 'palLeft':
          if (typeof msg.text === 'string' && msg.text.length <= 128) {
            this.latestPal = undefined;
            await this.onStopPal?.(msg.text);
          }
          break;
      }
    });

    webviewView.onDidDispose(() => {
      const conversationId = this.latestPal?.conversationId;
      this.latestPal = undefined;
      this.view = undefined;
      if (conversationId) {
        void this.onStopPal?.(conversationId);
      }
    });
  }

  public async showLoading(command: string, autoOpen: boolean): Promise<void> {
    void this.clearPal();
    if (autoOpen) {
      await vscode.commands.executeCommand('shefix.guideView.focus');
      this.view?.show?.(true);
    }
    await this.view?.webview.postMessage({ type: 'loading', command });
  }

  public async showGuide(guide: FixGuide, autoOpen: boolean): Promise<void> {
    this.latestGuide = guide;
    if (autoOpen) {
      await vscode.commands.executeCommand('shefix.guideView.focus');
      this.view?.show?.(true);
    }
    await this.view?.webview.postMessage({ type: 'showGuide', guide });
  }

  public async showPal(session: SheFixPalSession): Promise<void> {
    this.latestPal = session;
    await this.view?.webview.postMessage({ type: 'showPal', session });
  }

  public async showPalUnavailable(message: string): Promise<void> {
    this.latestPal = undefined;
    await this.view?.webview.postMessage({ type: 'palUnavailable', message });
  }

  private async clearPal(): Promise<void> {
    const conversationId = this.latestPal?.conversationId;
    this.latestPal = undefined;
    await this.view?.webview.postMessage({ type: 'clearPal' });
    if (conversationId) {
      await this.onStopPal?.(conversationId);
    }
  }

  public setShellIntegrationAvailable(available: boolean): void {
    this.shellIntegrationAvailable = available;
    this.postShellStatus();
  }

  public getLatestGuide(): FixGuide | undefined {
    return this.latestGuide;
  }

  private postShellStatus(): void {
    void this.view?.webview.postMessage({
      type: 'shellIntegrationStatus',
      available: this.shellIntegrationAvailable,
    });
  }
}
