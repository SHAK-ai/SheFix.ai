import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFixGuideFromLlm,
  inspectCommandSafety,
  validateLlmResponse,
} from '../../src/llm/schema';
import { generateValidatedLlmGuide, LlmClient } from '../../src/llm/providers';
import { CapturedExecution } from '../../src/types';

const sampleExecution: CapturedExecution = {
  command: 'custom-cli --deploy',
  exitCode: 1,
  rawOutput: 'error: unknown failure',
  sanitizedOutput: 'error: unknown failure',
  os: 'linux 6.8',
  shell: 'bash',
  timestamp: 1000,
};

const validJson = JSON.stringify({
  summary: 'Custom CLI failed during deploy',
  severity: 'medium',
  confidence: 'high',
  whyItHappened: 'The deployment configuration file was missing or invalid.',
  whyItMatters: 'Deployments cannot proceed without a valid target configuration.',
  steps: [
    {
      title: 'Check git status',
      explanation: 'Verify repository state before retrying.',
      command: 'git status',
      risky: false,
    },
  ],
  verifyCommand: 'git status',
  sources: [{ label: 'Git Docs', url: 'https://git-scm.com/docs/git-status' }],
  learnMore: 'Always verify repository state before running deployment scripts.',
});

test('validateLlmResponse accepts valid structured JSON and rejects invalid schema', () => {
  const parsed = validateLlmResponse(validJson);
  assert.equal(parsed.summary, 'Custom CLI failed during deploy');
  assert.equal(parsed.confidence, 'high');

  assert.throws(() => validateLlmResponse('not json at all'), /Invalid JSON/);
  assert.throws(
    () =>
      validateLlmResponse(
        JSON.stringify({
          summary: 'Missing sources',
          severity: 'high',
          confidence: 'high',
          whyItHappened: 'Reason',
          whyItMatters: 'Impact',
          steps: [{ title: 'Step', explanation: 'Do it' }],
          verifyCommand: 'echo ok',
          sources: [],
          learnMore: 'Note',
        })
      ),
    /official source/
  );
});

test('inspectCommandSafety flags destructive commands and provides safer alternatives', () => {
  const rmCheck = inspectCommandSafety('rm -rf ./dist');
  assert.equal(rmCheck.risky, true);
  assert.ok(rmCheck.riskWarning);
  assert.ok(rmCheck.saferAlternative);

  const forcePush = inspectCommandSafety('git push --force origin main');
  assert.equal(forcePush.risky, true);
  assert.ok(forcePush.saferAlternative?.includes('--force-with-lease'));

  const hardReset = inspectCommandSafety('git reset --hard HEAD~1');
  assert.equal(hardReset.risky, true);
  assert.ok(hardReset.saferAlternative?.includes('stash'));

  const safeCmd = inspectCommandSafety('git status -sb');
  assert.equal(safeCmd.risky, false);
  assert.equal(safeCmd.allowlisted, true);
});

test('buildFixGuideFromLlm downgrades confidence when unknown CLI or flags appear', () => {
  const validated = validateLlmResponse(
    JSON.stringify({
      summary: 'Unknown tool fix',
      severity: 'medium',
      confidence: 'high',
      whyItHappened: 'Configuration mismatch.',
      whyItMatters: 'Stops build.',
      steps: [
        {
          title: 'Run invented flag',
          explanation: 'Test unknown CLI.',
          command: 'totally-made-up-cli --magic-flag',
          risky: false,
        },
      ],
      verifyCommand: 'echo ok',
      sources: [{ label: 'Docs', url: 'https://example.com/docs' }],
      learnMore: 'Check docs.',
    })
  );

  const guide = buildFixGuideFromLlm(validated, sampleExecution, 'custom-cli', 'err', 0);
  assert.equal(guide.confidence, 'medium');
  assert.equal(guide.aiGenerated, true);
});

test('generateValidatedLlmGuide retries once on invalid JSON output and succeeds on second attempt', async () => {
  let calls = 0;
  const flakyClient: LlmClient = {
    async complete() {
      calls += 1;
      if (calls === 1) {
        return '{"summary": "incomplete"';
      }
      return validJson;
    },
  };

  const guide = await generateValidatedLlmGuide(
    flakyClient,
    sampleExecution,
    'custom-cli --deploy',
    'error: unknown failure',
    0,
    { node: 'v24.0.0' }
  );
  assert.equal(calls, 2);
  assert.equal(guide.aiGenerated, true);
  assert.equal(guide.summary, 'Custom CLI failed during deploy');
});
