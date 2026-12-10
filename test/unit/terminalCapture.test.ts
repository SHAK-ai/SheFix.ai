import test from 'node:test';
import assert from 'node:assert/strict';
import { executionSignature, hasShellIntegration, isFailedExitCode, isFailureCandidate } from '../../src/capture/terminalCapturePolicy';
import { buildUnmatchedLowConfidenceGuide, validateRunnableCommand } from '../../src/llm/schema';

test('failed exit-code semantics only analyze known non-zero exits', () => {
  assert.equal(isFailedExitCode(1), true);
  assert.equal(isFailedExitCode(127), true);
  assert.equal(isFailedExitCode(0), false);
  assert.equal(isFailedExitCode(undefined), false);
});

test('successful commands do not produce a failure decision', () => {
  assert.equal(isFailedExitCode(0), false);
});

test('unknown exit codes are only treated as failures when output has an error marker', () => {
  assert.equal(isFailureCandidate(undefined, 'The command failed with EADDRINUSE'), true);
  assert.equal(isFailureCandidate(undefined, 'ordinary output'), false);
  assert.equal(isFailureCandidate(undefined, ''), false);
});

test('end-event command text wins when the start event had an empty command', () => {
  const signature = executionSignature('', 1, 'error');
  const endSignature = executionSignature('npm run dev', 1, 'error');
  assert.notEqual(signature, endSignature);
});

test('duplicate terminal end events have a stable signature', () => {
  const first = executionSignature('npm test', 1, 'Error: failed');
  const duplicate = executionSignature('npm test', 1, 'Error: failed');
  const different = executionSignature('npm test', 1, 'Error: different');
  assert.equal(first, duplicate);
  assert.notEqual(first, different);
});

test('missing shell integration is reported accurately', () => {
  assert.equal(hasShellIntegration([{ shellIntegration: undefined }, {}]), false);
  assert.equal(hasShellIntegration([{ shellIntegration: {} }]), true);
});

test('PowerShell failures remain diagnosable through deterministic rules', () => {
  const guide = buildUnmatchedLowConfidenceGuide(
    {
      command: 'Get-Thing',
      exitCode: 1,
      rawOutput: "The term 'Get-Thing' is not recognized as the name of a cmdlet",
      sanitizedOutput: "The term 'Get-Thing' is not recognized as the name of a cmdlet",
      os: 'win32',
      shell: 'PowerShell',
      timestamp: Date.now(),
    },
    'Get-Thing',
    "The term 'Get-Thing' is not recognized as the name of a cmdlet",
    0,
    'no LLM API key is stored'
  );
  assert.equal(guide.confidence, 'low');
  assert.match(guide.whyItHappened, /no LLM API key/i);
});

test('risky commands require the explicit remediation confirmation path', () => {
  const risky = validateRunnableCommand('git reset --hard HEAD');
  assert.equal(risky.risky, true);
  assert.equal(risky.allowlisted, true);

  const injection = validateRunnableCommand('git status | Remove-Item -Recurse -Force .');
  assert.equal(injection.allowlisted, false);
});
