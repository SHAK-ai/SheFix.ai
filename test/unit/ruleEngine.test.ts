import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { RuleEngine } from '../../src/rules/ruleEngine';
import { CapturedExecution } from '../../src/types';

const rootDir = path.resolve(__dirname, '../../..');
const rulesPath = path.join(rootDir, 'rules', 'errors.json');
const fixturesDir = path.join(rootDir, 'fixtures');

function makeExecution(command: string, output: string, exitCode = 1): CapturedExecution {
  return {
    command,
    exitCode,
    rawOutput: output,
    sanitizedOutput: output,
    os: 'win32 10.0.22631',
    shell: 'pwsh',
    timestamp: Date.now(),
  };
}

test('knowledge base has at least 30 valid rules and a fixture for every rule', () => {
  const engine = RuleEngine.loadFromFile(rulesPath);
  const rules = engine.getRules();
  assert.ok(rules.length >= 30, `Expected >= 30 rules, got ${rules.length}`);

  for (const rule of rules) {
    assert.ok(rule.id, 'Rule id required');
    assert.ok(rule.title, `${rule.id}: title required`);
    assert.ok(rule.whyItHappened, `${rule.id}: whyItHappened required`);
    assert.ok(rule.whyItMatters, `${rule.id}: whyItMatters required`);
    assert.ok(rule.steps.length > 0, `${rule.id}: steps required`);
    assert.ok(rule.verifyCommand, `${rule.id}: verifyCommand required`);
    assert.ok(rule.sources.length > 0, `${rule.id}: sources required`);
    assert.ok(rule.learnMore, `${rule.id}: learnMore required`);

    const fixturePath = path.join(fixturesDir, `${rule.id}.txt`);
    assert.ok(fs.existsSync(fixturePath), `Missing fixture for rule ${rule.id} at ${fixturePath}`);

    const fixtureOutput = fs.readFileSync(fixturePath, 'utf8');
    const matched = engine.match(makeExecution('test-cmd', fixtureOutput));
    assert.ok(matched, `Fixture for ${rule.id} did not match any rule`);
    assert.equal(matched.rule.id, rule.id, `Fixture ${rule.id} matched wrong rule ${matched.rule.id}`);
    assert.equal(matched.confidence, 'high');
  }
});

test('GH013 rule follows exact 5-step secret remediation order and includes Mermaid flowchart', () => {
  const engine = RuleEngine.loadFromFile(rulesPath);
  const gh013Output = fs.readFileSync(path.join(fixturesDir, 'gh013-push-protection.txt'), 'utf8');
  const match = engine.match(makeExecution('git push', gh013Output));
  assert.ok(match);
  assert.equal(match.rule.id, 'gh013-push-protection');
  assert.equal(match.guide.severity, 'critical');
  assert.equal(match.guide.steps.length, 5);
  assert.match(match.guide.steps[0].title, /revoke|rotate/i);
  assert.match(match.guide.steps[1].explanation, /\.env/);
  assert.match(match.guide.steps[1].explanation, /\.gitignore/);
  assert.match(match.guide.steps[1].explanation, /\.env\.example/);
  assert.match(match.guide.steps[2].explanation, /filter-repo/i);
  assert.equal(match.guide.steps[2].risky, true);
  assert.match(match.guide.steps[3].title, /push/i);
  assert.match(match.guide.steps[4].title, /pre-commit|scanner/i);
  assert.ok(match.guide.flowchartMermaid?.includes('Is it pushed?'));
  assert.ok(match.guide.flowchartMermaid?.includes('Is it in older commits?'));
});

test('unknown error returns undefined so Layer 2 LLM fallback handles it', () => {
  const engine = RuleEngine.loadFromFile(rulesPath);
  const match = engine.match(makeExecution('my-custom-tool --run', 'Quantum flux capacitor misaligned at sector 9'));
  assert.equal(match, undefined);
});

test('PowerShell CommandNotFoundException matches shell-command-not-found', () => {
  const engine = RuleEngine.loadFromFile(rulesPath);
  const psOutput = [
    'At line:1 char:1',
    '+ hey',
    '+ ~~~',
    '    + CategoryInfo          : ObjectNotFound: (hey:String) [], CommandNotFoundException',
    '    + FullyQualifiedErrorId : CommandNotFoundException',
  ].join('\n');
  const match = engine.match(makeExecution('hey', psOutput));
  assert.ok(match);
  assert.equal(match.rule.id, 'shell-command-not-found');
});
