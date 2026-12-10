import * as vscode from 'vscode';
import { TerminalCaptureService } from './capture/terminalCapture';
import { createLlmClient, detectToolVersions, generateValidatedLlmGuide, LlmProviderKind } from './llm/providers';
import { buildFixGuideFromLlm, buildUnmatchedLowConfidenceGuide, validateLlmResponse, validateRunnableCommand } from './llm/schema';
import { SheFixPalClient } from './tavus/shefixPalClient';
import { TavusClientError } from './tavus/tavusErrors';
import { RuleEngine } from './rules/ruleEngine';
import { redactSecrets } from './security/redactor';
import { StructuredLogger } from './observability/logger';
import { CapturedExecution, FixGuide } from './types';
import { SheFixViewProvider } from './ui/shefixViewProvider';

const SECRET_API_KEY = 'shefix.llmApiKey';
const CONSENT_STATE_KEY = 'shefix.llmConsent';
const FIRST_RUN_KEY = 'shefix.firstRunComplete';
const DEFAULT_PAL_ID = 'p6840003177e';

type ConsentChoice = 'accepted' | 'offline';

export interface SheFixApi {
  getLastCaptured: () => CapturedExecution | undefined;
  getLatestGuide: () => FixGuide | undefined;
  isShellIntegrationAvailable: () => boolean;
  analyzeCaptured: (captured: CapturedExecution) => Promise<FixGuide>;
}

export function activate(context: vscode.ExtensionContext): SheFixApi {
  const outputChannel = vscode.window.createOutputChannel('SheFix.ai');
  context.subscriptions.push(outputChannel);
  const logger = new StructuredLogger(outputChannel);

  const rulesPath = RuleEngine.resolveDefaultRulesPath(context.extensionPath);
  const ruleEngine = RuleEngine.loadFromFile(rulesPath);
  outputChannel.appendLine(`[SheFix.ai] Loaded ${ruleEngine.getRuleCount()} deterministic rules.`);

  let captureService: TerminalCaptureService;

  const getConfig = () => vscode.workspace.getConfiguration('shefix');
  const getAutoReveal = (): boolean => {
    const cfg = getConfig();
    const configured = cfg.inspect<boolean>('autoReveal');
    if (configured?.workspaceValue !== undefined || configured?.globalValue !== undefined) {
      return cfg.get<boolean>('autoReveal', true);
    }
    return cfg.get<boolean>('autoOpen', true);
  };

  const viewProvider = new SheFixViewProvider(context.extensionUri, async () => {
    await analyzeLastCommand();
  }, async (command) => {
    await runSuggestedCommand(command);
  }, async (conversationId) => {
    await stopPal(conversationId);
  });

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(SheFixViewProvider.viewType, viewProvider, {
      webviewOptions: { retainContextWhenHidden: true },
    })
  );

  let optInPromptInFlight = false;

  function createPalClient(): SheFixPalClient {
    return new SheFixPalClient({
      backendUrl: getConfig().get<string>('backendUrl', ''),
      palId: getConfig().get<string>('tavus.palId', DEFAULT_PAL_ID),
    });
  }

  async function startPal(guide: FixGuide): Promise<void> {
    const cfg = getConfig();
    if (!cfg.get<boolean>('tavus.enabled', true)) {
      return;
    }
    if (!cfg.get<string>('backendUrl', '').trim()) {
      await viewProvider.showPalUnavailable('Connect the SheFix.ai backend to stream SHAK’s Pal.');
      return;
    }
    try {
      logger.info('pal.start', { palId: getConfig().get<string>('tavus.palId', DEFAULT_PAL_ID) });
      const session = await createPalClient().start(guide);
      await viewProvider.showPal(session);
      logger.info('pal.started', { conversationId: session.conversationId });
    } catch (err) {
      if (err instanceof TavusClientError) {
        logger.warn('pal.unavailable', { kind: err.kind, status: err.status, retryable: err.retryable });
        await viewProvider.showPalUnavailable(err.userMessage);
        return;
      }
      logger.error('pal.unavailable', { kind: 'unknown' });
      await viewProvider.showPalUnavailable('The live SHAK Pal could not join. Your fix guide is still available.');
    }
  }

  async function stopPal(conversationId: string): Promise<void> {
    try {
      await createPalClient().stop(conversationId);
      logger.info('pal.stopped', { conversationId });
    } catch (err) {
      logger.warn('pal.stop_failed', { conversationId });
    }
  }

  async function publishGuide(guide: FixGuide, autoOpen: boolean): Promise<void> {
    await viewProvider.showGuide(guide, autoOpen);
    void startPal(guide);
  }

  async function runSuggestedCommand(command: string): Promise<void> {
    const trimmed = command.trim();
    const safety = validateRunnableCommand(trimmed);
    if (!trimmed || trimmed.length > 2000 || !safety.allowlisted || safety.unrecognizedFlags.length > 0) {
      void vscode.window.showErrorMessage(
        'SheFix.ai blocked this command because its executable, flags, or shell syntax could not be validated. Copy it and review it manually.'
      );
      return;
    }

    const warning = safety.risky
      ? `Risky command: ${safety.riskWarning ?? 'This command may permanently change files or remote history.'}\n\n${trimmed}`
      : `Run this command in the integrated terminal?\n\n${trimmed}`;
    const choice = await vscode.window.showWarningMessage(warning, { modal: true }, 'Run Command');
    if (choice !== 'Run Command') {
      return;
    }

    const terminal = vscode.window.activeTerminal ?? vscode.window.createTerminal('SheFix.ai Remediation');
    terminal.show(false);
    terminal.sendText(trimmed, true);
    outputChannel.appendLine(`[SheFix.ai] User approved suggested command (${safety.risky ? 'risky' : 'validated'}).`);
  }

  async function ensureOptInForLlm(): Promise<boolean> {
    const cfg = getConfig();
    if (cfg.get<boolean>('offlineRulesOnly', false)) {
      return false;
    }

    const saved = context.globalState.get<ConsentChoice>(CONSENT_STATE_KEY);
    if (saved === 'accepted') {
      return true;
    }
    if (saved === 'offline' || optInPromptInFlight) {
      return false;
    }

    optInPromptInFlight = true;
    try {
      const choice = await vscode.window.showInformationMessage(
        'SheFix.ai handles common errors offline with built-in rules. For unmatched errors, SheFix.ai can send ONLY your redacted command, redacted error output tail, OS/shell, and tool versions to your configured LLM (keys, tokens, emails, and home paths are redacted first).',
        'Enable AI Fallback',
        'Configure API Key',
        'Offline Rules Only'
      );

      if (choice === 'Enable AI Fallback') {
        await context.globalState.update(CONSENT_STATE_KEY, 'accepted');
        return true;
      }

      if (choice === 'Offline Rules Only') {
        await context.globalState.update(CONSENT_STATE_KEY, 'offline');
        await cfg.update('offlineRulesOnly', true, vscode.ConfigurationTarget.Global);
      }
      if (choice === 'Configure API Key') {
        await vscode.commands.executeCommand('shefix.setApiKey');
        return Boolean(await context.secrets.get(SECRET_API_KEY));
      }
      return false;
    } finally {
      optInPromptInFlight = false;
    }
  }

  async function analyzeCaptured(captured: CapturedExecution): Promise<FixGuide> {
    const autoOpen = getAutoReveal();
    // Always redact secrets BEFORE panel display or any network call.
    const cmdRedaction = redactSecrets(captured.command);
    const outRedaction = redactSecrets(captured.sanitizedOutput || captured.rawOutput);
    const totalRedacted = cmdRedaction.redactedCount + outRedaction.redactedCount;

    const redactedExecution: CapturedExecution = {
      ...captured,
      command: cmdRedaction.redactedText,
      rawOutput: outRedaction.redactedText,
      sanitizedOutput: outRedaction.redactedText,
    };

    // Reveal immediately so deterministic matching and optional network analysis
    // never leave the user staring at an unrelated view after a failure. The
    // loading message is already redacted because it is user-visible webview data.
    await viewProvider.showLoading(redactedExecution.command, autoOpen);

    // Layer 1: Deterministic Rule Engine
    const ruleMatch = ruleEngine.match(redactedExecution);
    if (ruleMatch) {
      const guide: FixGuide = {
        ...ruleMatch.guide,
        command: redactedExecution.command,
        outputTail: redactedExecution.sanitizedOutput,
        redactedItemsCount: totalRedacted,
      };
      outputChannel.appendLine(`[SheFix.ai] Matched rule "${ruleMatch.rule.id}" (${guide.confidence})`);
      logger.info('guide.ready', { source: 'rule', ruleId: ruleMatch.rule.id, confidence: guide.confidence });
      await publishGuide(guide, autoOpen);
      return guide;
    }

    // Layer 2: Schema-validated LLM Fallback (opt-in + API key required)
    const cfg = getConfig();
    const offlineOnly = cfg.get<boolean>('offlineRulesOnly', false);
    const privacyAllowsLlm = cfg.get<boolean>('privacy.sendRedactedContext', true);
    if (offlineOnly || !privacyAllowsLlm) {
      const fallback = buildUnmatchedLowConfidenceGuide(
        captured,
        redactedExecution.command,
        redactedExecution.sanitizedOutput,
        totalRedacted,
        offlineOnly ? 'offline rules-only mode is enabled' : 'privacy settings disallow sending redacted context to an LLM'
      );
      await publishGuide(fallback, autoOpen);
      return fallback;
    }

    const savedConsent = context.globalState.get<ConsentChoice>(CONSENT_STATE_KEY);
    if (savedConsent !== 'accepted') {
      if (!savedConsent) {
        void ensureOptInForLlm();
      }
      const fallback = buildUnmatchedLowConfidenceGuide(
        captured,
        redactedExecution.command,
        redactedExecution.sanitizedOutput,
        totalRedacted,
        'AI fallback opt-in has not been enabled'
      );
      await publishGuide(fallback, autoOpen);
      return fallback;
    }

    // Use VS Code's supported Copilot model API for the first diagnostic draft.
    // Copilot's own consent prompt is issued by VS Code; the Groq supervisor
    // receives only the redacted evidence and the generated draft.
    try {
      const [copilot] = await vscode.lm.selectChatModels({ vendor: 'copilot' });
      if (copilot) {
        const prompt = `Diagnose this terminal failure for a complete beginner. Return ONLY a JSON object with summary, severity, confidence, whyItHappened, whyItMatters, steps (1-3 with title, explanation and optional exact safe command), verifyCommand, sources (official documentation URLs), and learnMore. Never guess flags or suggest destructive actions. If uncertain, state what to inspect.\nCommand: ${redactedExecution.command}\nExit code: ${redactedExecution.exitCode}\nShell/OS: ${redactedExecution.shell}/${redactedExecution.os}\nRedacted output:\n${redactedExecution.sanitizedOutput}`;
        const response = await copilot.sendRequest([vscode.LanguageModelChatMessage.User(prompt)], {}, new vscode.CancellationTokenSource().token);
        let draft = '';
        for await (const part of response.text) draft += part;
        const supervisorResponse = await fetch('https://shefix-ai.vercel.app/api/guide/supervise', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ copilotDraft: draft, command: redactedExecution.command, output: redactedExecution.sanitizedOutput }),
          signal: AbortSignal.timeout(25000),
        });
        if (!supervisorResponse.ok) throw new Error(`Groq supervisor unavailable (HTTP ${supervisorResponse.status})`);
        const supervised = await supervisorResponse.json() as { guide?: unknown };
        const validated = validateLlmResponse(JSON.stringify(supervised.guide));
        const guide = buildFixGuideFromLlm(validated, captured, redactedExecution.command, redactedExecution.sanitizedOutput, totalRedacted);
        logger.info('guide.ready', { source: 'copilot+groq-supervisor', confidence: guide.confidence });
        await publishGuide(guide, autoOpen);
        return guide;
      }
    } catch (err) {
      const reason = err instanceof Error ? err.message.slice(0, 240) : 'Copilot or supervisor unavailable';
      outputChannel.appendLine(`[SheFix.ai] Copilot supervisor path unavailable: ${reason}`);
    }

    const apiKey = await context.secrets.get(SECRET_API_KEY);
    if (!apiKey) {
      const fallback = buildUnmatchedLowConfidenceGuide(
        captured,
        redactedExecution.command,
        redactedExecution.sanitizedOutput,
        totalRedacted,
        'no LLM API key is stored (run "SheFix.ai: Set LLM API Key")'
      );
      await publishGuide(fallback, autoOpen);
      return fallback;
    }

    try {
      const provider = cfg.get<LlmProviderKind>('llm.provider', 'openai');
      const model = cfg.get<string>('llm.model', 'gpt-4o-mini');
      const baseUrl = cfg.get<string>('llm.baseUrl', 'https://api.openai.com/v1');
      const timeoutMs = cfg.get<number>('llm.analysisTimeoutMs', 20000);
      const client = createLlmClient({ provider, model, baseUrl, apiKey, timeoutMs });
      const toolVersions = await detectToolVersions();

      const llmGuide = await generateValidatedLlmGuide(
        client,
        captured,
        redactedExecution.command,
        redactedExecution.sanitizedOutput,
        totalRedacted,
        toolVersions
      );
      outputChannel.appendLine(`[SheFix.ai] LLM fallback produced guide (${llmGuide.confidence})`);
      logger.info('guide.ready', { source: 'llm', confidence: llmGuide.confidence });
      await publishGuide(llmGuide, autoOpen);
      return llmGuide;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      outputChannel.appendLine(`[SheFix.ai] LLM fallback failed: ${message}`);
      const fallback = buildUnmatchedLowConfidenceGuide(
        captured,
        redactedExecution.command,
        redactedExecution.sanitizedOutput,
        totalRedacted,
        `LLM analysis failed (${message})`
      );
      await publishGuide(fallback, autoOpen);
      return fallback;
    }
  }

  async function analyzeLastCommand(): Promise<void> {
    const last = captureService.getLastCaptured();
    if (last && last.exitCodeKnown !== false && last.exitCode !== 0) {
      await analyzeCaptured(last);
      return;
    }
    if (!captureService.isShellIntegrationAvailable()) {
      viewProvider.setShellIntegrationAvailable(false);
      await vscode.commands.executeCommand('shefix.guideView.focus');
      void vscode.window.showInformationMessage(
        'SheFix.ai: Terminal shell integration is unavailable. Ensure "terminal.integrated.shellIntegration.enabled" is true.'
      );
    } else if (!last) {
      void vscode.window.showInformationMessage('SheFix.ai: No captured terminal command yet.');
    } else {
      void vscode.window.showInformationMessage('SheFix.ai: The last terminal command completed successfully; there is no failure to analyze.');
    }
  }

  captureService = new TerminalCaptureService(
    outputChannel,
    () => getConfig().get<number>('maxOutputChars', 8000),
    async (captured) => {
      if (!getConfig().get<boolean>('autoDetect', true)) {
        outputChannel.appendLine('[SheFix.ai] Automatic terminal detection is disabled in settings.');
        return;
      }
      await analyzeCaptured(captured);
    },
    (available) => {
      viewProvider.setShellIntegrationAvailable(available);
      outputChannel.appendLine(`[SheFix.ai] Terminal shell integration active: ${available}`);
    }
  );
  context.subscriptions.push(captureService);
  viewProvider.setShellIntegrationAvailable(captureService.isShellIntegrationAvailable());

  context.subscriptions.push(
    vscode.commands.registerCommand('shefix.analyzeLastCommand', analyzeLastCommand),
    vscode.commands.registerCommand('shefix.openPanel', async () => {
      await vscode.commands.executeCommand('shefix.guideView.focus');
    }),
    vscode.commands.registerCommand('shefix.focusView', async () => {
      await vscode.commands.executeCommand('shefix.guideView.focus');
    }),
    vscode.commands.registerCommand('shefix.setApiKey', async () => {
      const value = await vscode.window.showInputBox({
        title: 'SheFix.ai: Set LLM API Key',
        prompt: 'Stored securely in VS Code SecretStorage (never saved to settings.json).',
        password: true,
        ignoreFocusOut: true,
      });
      if (value && value.trim()) {
        await context.secrets.store(SECRET_API_KEY, value.trim());
        await context.globalState.update(CONSENT_STATE_KEY, 'accepted');
        void vscode.window.showInformationMessage('SheFix.ai: LLM API key saved in SecretStorage.');
      }
    }),
    vscode.commands.registerCommand('shefix.clearApiKey', async () => {
      await context.secrets.delete(SECRET_API_KEY);
      void vscode.window.showInformationMessage('SheFix.ai: LLM API key removed from SecretStorage.');
    })
  );

  // Prompt once on first run. Deterministic troubleshooting is always available;
  // this only controls optional sanitized LLM fallback.
  if (!context.globalState.get<boolean>(FIRST_RUN_KEY) && !context.globalState.get<ConsentChoice>(CONSENT_STATE_KEY)) {
    void context.globalState.update(FIRST_RUN_KEY, true);
    void ensureOptInForLlm();
  }

  outputChannel.appendLine('[SheFix.ai] Extension activated.');

  return {
    getLastCaptured: () => captureService.getLastCaptured(),
    getLatestGuide: () => viewProvider.getLatestGuide(),
    isShellIntegrationAvailable: () => captureService.isShellIntegrationAvailable(),
    analyzeCaptured,
  };
}

export function deactivate(): void {
  // Disposables are cleaned up via context.subscriptions.
}
