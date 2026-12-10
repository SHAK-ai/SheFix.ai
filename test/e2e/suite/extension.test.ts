import * as assert from 'node:assert/strict';
import * as vscode from 'vscode';
import type { SheFixApi } from '../../../src/extension';

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function run(): Promise<void> {
  const ext = vscode.extensions.getExtension<SheFixApi>('SHAK.shefix-ai');
  assert.ok(ext, 'SheFix.ai extension should be installed in Extension Development Host');
  const api = await ext.activate();
  assert.ok(api, 'SheFix.ai activate() should return API');

  // Enable offlineRulesOnly in test host so first-run opt-in dialog never blocks E2E
  await vscode.workspace.getConfiguration('shefix').update('offlineRulesOnly', true, vscode.ConfigurationTarget.Global);

  // 1. Verify GH013 push protection + secret redaction + right panel opening
  const fakeSecret = 'sk-proj-fakeTestSecret1234567890ABCDEF';
  const gh013Guide = await api.analyzeCaptured({
    command: `OPENAI_API_KEY=${fakeSecret} git push`,
    exitCode: 1,
    rawOutput: `remote: error: GH013: Repository rule violations found.\nremote: - Push cannot contain secrets (${fakeSecret})`,
    sanitizedOutput: `remote: error: GH013: Repository rule violations found.\nremote: - Push cannot contain secrets (${fakeSecret})`,
    os: 'win32',
    shell: 'pwsh',
    timestamp: Date.now(),
  });
  assert.equal(gh013Guide.id, 'gh013-push-protection');
  assert.equal(gh013Guide.steps.length, 5);
  assert.ok(!gh013Guide.command.includes(fakeSecret), 'Secret must be redacted from command');
  assert.ok(!gh013Guide.outputTail.includes(fakeSecret), 'Secret must be redacted from outputTail');
  assert.ok((gh013Guide.redactedItemsCount ?? 0) >= 2);
  assert.ok(gh013Guide.flowchartMermaid?.includes('Is it pushed?'));

  // 2. Verify mistyped command, missing module, busy port
  const typoGuide = await api.analyzeCaptured({
    command: 'gti status',
    exitCode: 127,
    rawOutput: "bash: gti: command not found",
    sanitizedOutput: "bash: gti: command not found",
    os: 'linux',
    shell: 'bash',
    timestamp: Date.now(),
  });
  assert.equal(typoGuide.id, 'shell-command-not-found');
  assert.equal(typoGuide.confidence, 'high');

  const pyMissingGuide = await api.analyzeCaptured({
    command: 'python app.py',
    exitCode: 1,
    rawOutput: "ModuleNotFoundError: No module named 'fastapi'",
    sanitizedOutput: "ModuleNotFoundError: No module named 'fastapi'",
    os: 'win32',
    shell: 'pwsh',
    timestamp: Date.now(),
  });
  assert.equal(pyMissingGuide.id, 'python-module-not-found');

  const portBusyGuide = await api.analyzeCaptured({
    command: 'npm run dev',
    exitCode: 1,
    rawOutput: 'Error: listen EADDRINUSE: address already in use :::3000',
    sanitizedOutput: 'Error: listen EADDRINUSE: address already in use :::3000',
    os: 'win32',
    shell: 'pwsh',
    timestamp: Date.now(),
  });
  assert.equal(portBusyGuide.id, 'port-already-in-use');

  // 3. Verify unknown error produces low-confidence labelled result instead of a guess
  const unknownGuide = await api.analyzeCaptured({
    command: 'mystery-tool --run',
    exitCode: 9,
    rawOutput: 'Unprecedented proprietary subsystem fault 0x99FA',
    sanitizedOutput: 'Unprecedented proprietary subsystem fault 0x99FA',
    os: 'win32',
    shell: 'pwsh',
    timestamp: Date.now(),
  });
  assert.equal(unknownGuide.id, 'unmatched-low-confidence');
  assert.equal(unknownGuide.confidence, 'low');

  // 4. Verify live terminal shell-integration capture in Extension Development Host
  const terminal = vscode.window.createTerminal('SheFix.ai E2E Test');
  terminal.show(true);

  let ready = api.isShellIntegrationAvailable();
  for (let i = 0; i < 40 && !ready; i++) {
    await delay(250);
    ready = Boolean(terminal.shellIntegration) || api.isShellIntegrationAvailable();
  }

  if (terminal.shellIntegration) {
    console.log('[SheFix.ai E2E] Shell integration available; exercising automatic failure capture.');
    terminal.shellIntegration.executeCommand('node -e "console.error(\'EADDRINUSE\'); process.exit(1)"');
    for (let i = 0; i < 60; i++) {
      const captured = api.getLastCaptured();
      const latest = api.getLatestGuide();
      if (captured && captured.exitCode !== 0 && latest?.id === 'port-already-in-use') {
        assert.ok(captured.sanitizedOutput.includes('EADDRINUSE'));
        console.log('[SheFix.ai E2E] Automatic failure capture produced the port guide.');
        terminal.shellIntegration.executeCommand('node -e "process.exit(0)"');
        for (let successWait = 0; successWait < 40; successWait++) {
          await delay(250);
          const last = api.getLastCaptured();
          if (last && last.exitCodeKnown !== false && last.exitCode === 0) {
            assert.equal(api.getLatestGuide()?.id, 'port-already-in-use', 'successful commands must not replace the failure guide');
            break;
          }
        }
        terminal.dispose();
        return;
      }
      await delay(250);
    }
    terminal.dispose();
    assert.fail('Expected live terminal failure to trigger capture + port-already-in-use guide');
  } else {
    console.log('[SheFix.ai E2E] Shell integration unavailable; verified command registration fallback.');
    const commands = await vscode.commands.getCommands(true);
    assert.ok(commands.includes('shefix.analyzeLastCommand'));
    assert.ok(commands.includes('shefix.openPanel'));
    assert.ok(commands.includes('shefix.setApiKey'));
    assert.ok(commands.includes('shefix.clearApiKey'));
    terminal.dispose();
  }
}
