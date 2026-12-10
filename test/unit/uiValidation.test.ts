import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';

const rootDir = path.resolve(__dirname, '../../..');
const EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/u;

test('panel UI files and rules contain zero emojis', () => {
  const filesToCheck = [
    path.join(rootDir, 'rules', 'errors.json'),
    path.join(rootDir, 'src', 'ui', 'webviewHtml.ts'),
    path.join(rootDir, 'src', 'ui', 'webviewScript.ts'),
    path.join(rootDir, 'src', 'ui', 'shefixViewProvider.ts'),
  ];

  for (const file of filesToCheck) {
    const content = fs.readFileSync(file, 'utf8');
    assert.equal(EMOJI_RE.test(content), false, `Found disallowed emoji character in ${file}`);
  }
});

test('local mermaid bundle is copied into dist/media/mermaid.min.js without CDN URLs', () => {
  const htmlFile = fs.readFileSync(path.join(rootDir, 'src', 'ui', 'webviewHtml.ts'), 'utf8');
  assert.equal(/https?:\/\/.*mermaid/i.test(htmlFile), false, 'Mermaid must not load from CDN');
  const mermaidBundle = path.join(rootDir, 'dist', 'media', 'mermaid.min.js');
  assert.ok(fs.existsSync(mermaidBundle), 'Expected dist/media/mermaid.min.js to exist after build');
});
