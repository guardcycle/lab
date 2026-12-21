import test from 'node:test';
import {strict as assert} from 'node:assert';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {readFileSync} from 'node:fs';

const script = fileURLToPath(new URL('../scripts/check.mjs', import.meta.url));
const root = process.env.GUARDCYCLE_ACTIONS ?? '../actions';

for (const ecosystem of ['npm','composer']) {
  test(ecosystem + ' must exercise a real block, pass and incomplete decision', () => {
    const run = spawnSync(process.execPath,[script, root, ecosystem],{encoding:'utf8'});
    assert.equal(run.status,0,run.stderr);
    const rows = JSON.parse(run.stdout);
    assert.deepEqual(rows.map(row => row.decision), ['block','pass','incomplete','block']);
    assert.equal(rows[0].remaining_seconds, 252000);
    assert.equal(rows[0].eligible_at, '2026-03-13T10:00:00.000Z');
    assert.equal(rows[0].scope, ecosystem === 'npm' ? 'transitive' : 'runtime');
    assert.equal(rows[2].rule, 'missing-evidence');
    assert.equal(rows[3].rule, 'artifact-mismatch');
  });
}

test('typos cannot silently skip all fixtures', () => {
  const result = spawnSync(process.execPath,[script,root,'unknown'],{encoding:'utf8'});
  assert.notEqual(result.status,0);
  assert.match(result.stderr,/Unknown scenario/);
});

test('the consumer and direct cooldown action target the same immutable commit', () => {
  const workflow = readFileSync(new URL('../.github/workflows/consumer.yml', import.meta.url),'utf8');
  const pin = workflow.match(/uses: guardcycle\/actions\/dependency-cooldown@([0-9a-f]{40,64})\b/)?.[1];
  assert.ok(pin && [40,64].includes(pin.length));
  assert.ok(workflow.includes('ref: ' + pin));
});
