import test from 'node:test';
import assert from 'node:assert/strict';
import * as path from 'node:path';
import { RuleEngine } from '../../src/rules/ruleEngine';
import { redactSecrets, shannonEntropy } from '../../src/security/redactor';

test('redacts API keys, GitHub tokens, AWS keys, and JWTs', () => {
  const raw = [
    'OPENAI_API_KEY=sk-proj-abc123DEF456ghi789JKL012mno345PQR',
    'token=ghp_1234567890abcdefABCDEF1234567890abcd',
    'aws=AKIAIOSFODNN7EXAMPLE',
    'jwt=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U',
  ].join('\n');

  const { redactedText, redactedCount } = redactSecrets(raw);
  assert.ok(redactedCount >= 4);
  assert.ok(!redactedText.includes('sk-proj-'));
  assert.ok(!redactedText.includes('ghp_1234'));
  assert.ok(!redactedText.includes('AKIAIOSFODNN7EXAMPLE'));
  assert.ok(!redactedText.includes('eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9'));
});

test('redacts PEM private keys and URL embedded credentials', () => {
  const raw = `-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEAtestkeydata\n-----END RSA PRIVATE KEY-----\nhttps://alice:s3cr3tPass@github.com/org/repo.git`;
  const { redactedText, redactedCount } = redactSecrets(raw);
  assert.equal(redactedCount, 2);
  assert.ok(!redactedText.includes('MIIEowIBAAKCAQEAtestkeydata'));
  assert.ok(!redactedText.includes('s3cr3tPass'));
  assert.ok(redactedText.includes('[REDACTED_PRIVATE_KEY]'));
  assert.ok(redactedText.includes('https://[REDACTED_CREDENTIALS]@github.com/org/repo.git'));
});

test('redacts .env values, emails, and home paths while preserving git@github.com SSH remotes', () => {
  const raw = [
    'PORT_SECRET=super_value_123',
    'STRIPE_WEBHOOK=whsec_something_else',
    'user email: dev.person@company.io',
    'git@github.com: Permission denied (publickey).',
    'C:\\Users\\Alice\\projects\\app\\index.js',
    '/Users/bob/code/server.ts',
    '/home/charlie/repo/.env',
  ].join('\n');

  const { redactedText } = redactSecrets(raw);
  assert.ok(!redactedText.includes('super_value_123'));
  assert.ok(!redactedText.includes('whsec_something_else'));
  assert.ok(!redactedText.includes('dev.person@company.io'));
  assert.ok(redactedText.includes('[REDACTED_EMAIL]'));
  assert.ok(redactedText.includes('git@github.com: Permission denied (publickey).'));
  assert.ok(!redactedText.includes('Alice'));
  assert.ok(!redactedText.includes('bob'));
  assert.ok(!redactedText.includes('charlie'));
  assert.ok(redactedText.includes('~\\projects\\app\\index.js'));
});

test('uses Shannon entropy to redact unknown high-entropy tokens without redacting git SHAs', () => {
  const unknownSecret = 'xK9mPq2vR7wL4nZ8tB5yF3jC6hG1dS';
  const gitSha = '1a2b3c4d5e6f7890abcdef1234567890abcdef12';
  assert.ok(shannonEntropy(unknownSecret) >= 3.7);

  const { redactedText } = redactSecrets(`Failed with token ${unknownSecret} at commit ${gitSha}`);
  assert.ok(!redactedText.includes(unknownSecret));
  assert.ok(redactedText.includes('[REDACTED_HIGH_ENTROPY]'));
  assert.ok(redactedText.includes(gitSha));
});

test('redacts secrets passed as CLI flags and cookies', () => {
  const raw = '--api-key "super-secret-value" --token=another-secret\nCookie: session=abc123; refresh=def456';
  const { redactedText, redactedCount } = redactSecrets(raw);
  assert.ok(redactedCount >= 3);
  assert.ok(!redactedText.includes('super-secret-value'));
  assert.ok(!redactedText.includes('another-secret'));
  assert.ok(!redactedText.includes('session=abc123'));
  assert.ok(redactedText.includes('[REDACTED_COOKIE]'));
});

test('GH013 output with embedded secret still matches GH013 rule after secret redaction', () => {
  const engine = RuleEngine.loadFromFile(path.resolve(__dirname, '../../../rules/errors.json'));
  const raw = `remote: error: GH013: Repository rule violations found for refs/heads/main.\nremote: - Push cannot contain secrets (sk-proj-abc123DEF456ghi789JKL012mno345PQR)`;
  const { redactedText, redactedCount } = redactSecrets(raw);
  assert.ok(redactedCount >= 1);
  assert.ok(!redactedText.includes('sk-proj-'));
  const match = engine.match({
    command: 'git push',
    exitCode: 1,
    rawOutput: redactedText,
    sanitizedOutput: redactedText,
    os: 'win32',
    shell: 'pwsh',
    timestamp: 0,
  });
  assert.ok(match);
  assert.equal(match.rule.id, 'gh013-push-protection');
});
