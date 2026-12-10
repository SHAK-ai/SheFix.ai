import test from 'node:test';
import assert from 'node:assert/strict';
import { capOutputTail, sanitizeTerminalOutput, stripAnsi } from '../../src/capture/sanitizer';

test('stripAnsi removes CSI color codes and OSC shell integration markers', () => {
  const raw = '\x1b]633;A\x07\x1b[31mError:\x1b[0m something failed\r\nline 2\x1b]633;D;1\x07';
  const cleaned = stripAnsi(raw);
  assert.equal(cleaned, 'Error: something failed\nline 2');
});

test('stripAnsi handles carriage-return progress overwrites', () => {
  const raw = 'Downloading 10%\rDownloading 50%\rDownloading 100%\nDone';
  assert.equal(stripAnsi(raw), 'Downloading 100%\nDone');
});

test('capOutputTail keeps relevant tail within maxChars', () => {
  const lines = Array.from({ length: 100 }, (_, i) => `line-${i}`).join('\n');
  const capped = capOutputTail(lines, 50);
  assert.ok(capped.length <= 50);
  assert.ok(capped.endsWith('line-99'));
});

test('sanitizeTerminalOutput strips ANSI and caps output', () => {
  const raw = '\x1b[33mwarn\x1b[0m\n' + 'x'.repeat(200) + '\n\x1b[31mERR_CODE\x1b[0m';
  const result = sanitizeTerminalOutput(raw, 40);
  assert.ok(!result.includes('\x1b'));
  assert.ok(result.includes('ERR_CODE'));
});
