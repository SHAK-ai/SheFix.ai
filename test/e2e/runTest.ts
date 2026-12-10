import * as fs from 'node:fs';
import * as path from 'node:path';
import { runTests } from '@vscode/test-electron';

async function main(): Promise<void> {
  const extensionDevelopmentPath = path.resolve(__dirname, '../../../');
  const extensionTestsPath = path.resolve(__dirname, './suite/index.js');

  const localCodeCandidates = [
    path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Microsoft VS Code', 'Code.exe'),
    'C:\\Program Files\\Microsoft VS Code\\Code.exe',
  ];
  const vscodeExecutablePath = localCodeCandidates.find((p) => p && fs.existsSync(p));

  // The Codex/VS Code extension host can export this flag for its own child
  // processes. It must not leak into the Electron test host or Code.exe runs
  // as plain Node and rejects every VS Code CLI option.
  const inheritedElectronRunAsNode = process.env.ELECTRON_RUN_AS_NODE;
  delete process.env.ELECTRON_RUN_AS_NODE;
  try {
    await runTests({
      extensionDevelopmentPath,
      extensionTestsPath,
      ...(vscodeExecutablePath ? { vscodeExecutablePath } : {}),
      // The E2E suite creates its own terminal and is workspace-independent.
      launchArgs: ['--disable-extensions'],
    });
  } finally {
    if (inheritedElectronRunAsNode !== undefined) {
      process.env.ELECTRON_RUN_AS_NODE = inheritedElectronRunAsNode;
    }
  }
}

main().catch((err) => {
  console.error('Failed to run E2E tests:', err);
  process.exit(1);
});
