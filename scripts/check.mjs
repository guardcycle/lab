import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const cases = {
  npm: ['javascript/npm', 'package-lock.json', 'npm:demo-leaf@1.0.0'],
  composer: ['php/composer', 'composer.lock', 'composer:demo/tool@v1.1.0'],
};
const [repo = '../actions', filter] = process.argv.slice(2);
if (filter && !Object.hasOwn(cases, filter)) throw new Error('Unknown scenario');
// Synthetic fixture names must never leave the harness.
globalThis.fetch = () => { throw Error('Live requests disabled in the lab'); };
const {review,reviewWithRegistries} = await import(pathToFileURL(resolve(repo, 'src/review.mjs')));
const rows = [];
for (const name of filter ? [filter] : Object.keys(cases)) {
  const [folder, filename, component] = cases[name];
  const data = file => JSON.parse(readFileSync(new URL('../projects/' + folder + '/' + file, import.meta.url), 'utf8'));
  const before = data('base/' + filename);
  const after = data('candidate/' + filename);
  const catalog = data('releases.json');
  const missing = {...catalog};
  delete missing[component];
  const mismatch = structuredClone(catalog);
  mismatch[component].url = 'https://other.example.invalid/artifact';
  const noon = Date.parse('2026-03-10T12:00:00Z');
  const boundary = Date.parse('2026-03-13T10:00:00Z');

  for (const [scenario, evidence, now, expected, rule] of [
    ['fresh', catalog, noon, 'block', 'minimum-release-age'],
    ['boundary', catalog, boundary, 'pass', 'minimum-release-age'],
    ['missing', missing, noon, 'incomplete', 'missing-evidence'],
    ['changed-origin', mismatch, boundary, 'block', 'artifact-mismatch'],
  ]) {
    const report = review({before,after,catalog:evidence,now});
    const finding = report.findings.find(item => item.component === component);
    const label = name + '/' + scenario;
    assert.ok(finding, label + ': expected component missing');
    assert.equal(report.decision, expected, label);
    assert.equal(report.coverage, expected === 'incomplete' ? 'incomplete' : 'complete', label);
    assert.equal(finding.decision, expected, label);
    assert.equal(finding.rule, rule, label);
    assert.equal(report.checked, name === 'npm' ? 2 : 1, label);
    if (name === 'npm') assert.deepEqual(finding.chain, ['demo-parent', 'demo-leaf']);
    if (scenario === 'fresh') assert.equal(finding.remaining_seconds, 70 * 3600, label);
    rows.push({scenario:label, ...finding});
  }

  const mixed = structuredClone(after);
  const npm = name === 'npm';
  if (npm) {
    const leaf = mixed.packages['node_modules/demo-leaf'];
    leaf.resolved = 'https://registry.npmjs.org/demo-leaf/-/demo-leaf-1.0.0.tgz';
    mixed.packages['node_modules/demo-private'] = {...leaf,
      resolved:'https://registry.npmjs.org/demo-private/-/demo-private-1.0.0.tgz'};
  } else {
    mixed.packages.push({...mixed.packages[0],name:'demo/private'});
  }
  const calls = [];
  const report = await reviewWithRegistries({before,after:mixed,catalog:missing,now:noon,
    publicPackages:data('public-packages.json'),fetchImpl:async endpoint => {
      calls.push(endpoint);
      return Response.json(data('metadata.json'));
    }});
  assert.deepEqual(calls,[npm ? 'https://registry.npmjs.org/demo-leaf'
    : 'https://repo.packagist.org/p2/demo/tool.json']);
  const approved = report.findings.find(f => f.component === component);
  const local = report.findings.find(f => f.component === (npm
    ? 'npm:demo-private@1.0.0' : 'composer:demo/private@v1.1.0'));
  assert.equal(approved.decision,'block');
  assert.equal(approved.rule,'minimum-release-age');
  assert.equal(approved.remaining_seconds,252000);
  assert.equal(local.rule,'missing-evidence');
  assert.equal(local.decision,'incomplete');
  assert.equal(report.decision,'block');
  assert.equal(report.coverage,'incomplete');
  rows.push({scenario:name+'/mixed',...approved,coverage:report.coverage,
    private_rule:local.rule,requests:calls.length});
}
console.log(JSON.stringify(rows, null, 2));
