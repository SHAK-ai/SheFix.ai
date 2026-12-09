# Fixora by SHAK

**Understand. Fix. Learn.**

Fixora detects failed integrated-terminal commands and presents a step-by-step fix guide in a native right-side panel (Secondary Side Bar). Run a command, let it fail, and Fixora reveals the guide automatically.

## Scope

Fixora focuses on terminal command errors:

- Git and GitHub, including GH013 push-protection secret detection, merge conflicts, SSH/HTTPS auth, detached HEAD, and hooks
- npm, pnpm, yarn, pip, Python virtual environments, Node.js, TypeScript, Docker, ports, permissions, PATH, and environment variables

Fixora is not a code generator or linter. It never auto-runs a remediation. Every Run button sends a validated command through an explicit confirmation dialog; risky commands are visibly flagged. Copy remains available for commands that Fixora cannot safely validate.

## How it works

1. **Native terminal capture** uses `onDidStartTerminalShellExecution`, `onDidEndTerminalShellExecution`, and `execution.read()`. ANSI/OSC control sequences are removed, output is capped, successful and unknown-exit executions are ignored, and duplicate end events/signatures are suppressed.
2. **Layer 1 deterministic rules** provide 34 curated offline solutions for common Git/GitHub, package-manager, Python, Node, TypeScript, Docker, and configuration failures.
3. **Layer 2 schema-validated LLM fallback** is optional and only runs for unmatched errors after user opt-in and API-key configuration.
4. **Safe remediation** validates executable names, flags, and shell syntax before offering Run. Destructive commands are flagged and require confirmation; arbitrary generated shell is never executed automatically.
5. **Privacy** redacts API keys, tokens, credentials, private keys, emails, home paths, `.env` values, and high-entropy secrets before webview display or any network request. API keys are stored only in VS Code SecretStorage.
6. **Native panel UI** is registered in `viewsContainers.secondarySidebar` as `fixora.guideView`, uses the Fixora SVG icon, follows VS Code theme variables, and bundles Mermaid locally without a CDN.

## Native layout and shell requirements

Fixora uses the officially supported `secondarySidebar` contribution point. This places the view on the right in current VS Code versions while leaving Explorer, Source Control, Copilot, and Codex views intact. VS Code controls the exact column layout; users can move or reset the Secondary Side Bar through normal view-layout controls.

Automatic detection requires VS Code terminal shell integration. Keep `terminal.integrated.shellIntegration.enabled` enabled. PowerShell, CMD, Git Bash, and compatible shells are supported when VS Code can inject shell integration. If integration is unavailable, deterministic rules and **Analyze Last Command** remain available, but automatic command-boundary observation is not possible.

## Setup, build, test, and package

```bash
npm install
npm run typecheck
npm run build
npm run test:build
npm test
npm run test:e2e
npm run package
```

## Configuration

- `fixora.autoDetect` (`boolean`, default `true`): enable automatic failed-command analysis.
- `fixora.autoReveal` (`boolean`, default `true`): reveal and focus Fixora when a failure is detected.
- `fixora.autoOpen` (`boolean`, default `true`): legacy alias used when `autoReveal` has not been explicitly configured.
- `fixora.offlineRulesOnly` (`boolean`, default `false`): use only deterministic rules and never call an LLM.
- `fixora.maxOutputChars` (`number`, default `8000`): maximum captured output tail.
- `fixora.llm.provider` (`"openai" | "anthropic"`, default `"openai"`): optional fallback provider.
- `fixora.llm.model` (`string`, default `"gpt-4o-mini"`): optional fallback model.
- `fixora.llm.baseUrl` (`string`, default `"https://api.openai.com/v1"`): OpenAI-compatible or Anthropic endpoint.
- `fixora.llm.analysisTimeoutMs` (`number`, default `20000`): optional fallback timeout.
- `fixora.privacy.sendRedactedContext` (`boolean`, default `true`): allow optional LLM fallback to send locally redacted context.

The first-run prompt explains the optional LLM disclosure. Deterministic troubleshooting works without an API key or Google Cloud billing. Use **Fixora: Set LLM API Key** to store a key in SecretStorage; it is never written to `settings.json` or the webview.

## Commands

- `Fixora: Analyze Last Command` (`fixora.analyzeLastCommand`)
- `Fixora: Open Fix Guide Panel` (`fixora.openPanel`)
- `Fixora: Focus on Fix Guide View` (`fixora.focusView`, `Ctrl+Alt+F` / `Cmd+Alt+F`)
- `Fixora: Set LLM API Key` (`fixora.setApiKey`)
- `Fixora: Clear LLM API Key` (`fixora.clearApiKey`)

## Install and verify the VSIX

```bash
code --install-extension fixora-0.2.0.vsix
```

After installation, reload VS Code, click the Fixora icon, open an integrated terminal, and run:

```bash
node -e "console.error('EADDRINUSE'); process.exit(1)"
```

Fixora should reveal the right-side view, show **Analyzing** immediately, and then render the deterministic port-conflict guide. A successful command such as `node -e "process.exit(0)"` must not trigger a new guide. Suggested commands can be copied or explicitly approved through their Run button.
