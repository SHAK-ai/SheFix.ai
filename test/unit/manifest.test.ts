import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';

const rootDir = path.resolve(__dirname, '../../..');

test('manifest contributes a native secondary-sidebar view and keyboard focus command', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8')) as {
    name: string;
    version: string;
    publisher: string;
    contributes: {
      viewsContainers: { secondarySidebar: Array<{ id: string; icon: string }> };
      views: Record<string, Array<{ id: string; type: string }>>;
      commands: Array<{ command: string; title: string }>;
      keybindings: Array<{ command: string; key: string }>;
    };
  };
  assert.equal(`${manifest.publisher}.${manifest.name}`, 'SHAK.shefix-ai');
  assert.equal(manifest.version, '0.4.0');
  assert.ok(manifest.contributes.viewsContainers.secondarySidebar.some((v) => v.id === 'shefixContainer'));
  assert.deepEqual(manifest.contributes.views.shefixContainer, [
    { type: 'webview', id: 'shefix.guideView', name: 'SheFix.ai' },
  ]);
  assert.ok(manifest.contributes.commands.some((c) => c.command === 'shefix.focusView'));
  assert.ok(manifest.contributes.keybindings.some((k) => k.command === 'shefix.focusView'));
});
