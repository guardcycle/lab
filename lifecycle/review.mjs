import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {reviewChange} from '/engine/change.mjs';
import {checkAdmission} from '/engine/promotion.mjs';
import {digest,policyFor} from '/engine/report.mjs';

const repository = 'example/queue';
const lockfile = 'package-lock.json';
const workflow = '.github/workflows/check.yml';
const path = '.guardcycle/review.json';
const pin = 'guardcycle/actions@c5e13a87571c0ae1e4ba6385de3de457a3d97b1697c7eaca01cc1673e25e9841';
const plan = {hours:72,locks:[lockfile],ci:{required:[workflow,pin],external:{[pin]:readFileSync('/action.yml','utf8')}}};
const policy = policyFor({plan_digest:digest(plan),minimum_age_hours:72,catalogPath:'.guardcycle/releases.json',
  sources_digest:digest({publicPackages:undefined,privatePackages:{}})});
const git = (...args) => execFileSync('git',args,{encoding:'utf8'});
const writeWorkflow = ref => writeFileSync(workflow,
  'on: pull_request\npermissions:\n  contents: read\njobs:\n  review:\n    runs-on: ubuntu-24.04\n    steps:\n      - uses: '+ref+'\n        with:\n          lockfile: package-lock.json\n');
function commit(message) {
  git('add','--all');
  git('-c','user.name=Demo','-c','user.email=demo@example.invalid','commit','-qm',message);
  return git('rev-parse','HEAD').trim();
}

// Simulated provider receipt. Only the trusted driver supplies it.
function admit(base,head,report) {
  const expected = {subject:{kind:'pull_request',repository,base,head,path},
    policyDigest:policy.digest,app:'example-provider',check:'review'};
  const receipt = {repository,revision:head,app:expected.app,check:expected.check,required:true,conclusion:'success'};
  const admission = checkAdmission(report,expected,receipt);
  assert.equal(admission.decision,'pass');
  return {repository,revision:head,review:report.reviews[0],admission,
    lock:git('show',head+':'+lockfile),supervisor:git('show',head+':supervisor.version')};
}

export async function reviewExample(current) {
  if (current) {
    process.chdir('/out/queue');
    const base = git('rev-parse','HEAD').trim();
    assert.equal(base,current);
    const date = '2026-03-14T10:15:00Z';
    process.env.GIT_AUTHOR_DATE = process.env.GIT_COMMITTER_DATE = date;
    writeFileSync('supervisor.version','4.2.5');
    const head = commit('Update Supervisor for the affected worker');
    assert.equal(git('diff','--name-only',base,head).trim(),'supervisor.version');
    const patch = await reviewChange({repository,base,head,now:Date.parse(date)});
    return admit(base,head,patch);
  }
  mkdirSync('/out/queue');
  process.chdir('/out/queue');
  git('init','-q');
  mkdirSync('.guardcycle');
  mkdirSync('.github/workflows',{recursive:true});
  writeFileSync('.guardcycle/releases.json',readFileSync('/fixtures/releases.json'));
  writeFileSync(path,JSON.stringify(plan));
  writeWorkflow(pin);
  writeFileSync(lockfile,readFileSync('/fixtures/base/package-lock.json'));
  writeFileSync('supervisor.version','4.2.4');
  const base = commit('Set the initial policy and installed version');
  const recent = Date.parse('2026-03-10T12:00:00Z');
  writeFileSync(lockfile,readFileSync('/fixtures/candidate/package-lock.json'));
  writeWorkflow('guardcycle/actions@main');
  writeFileSync(path,JSON.stringify({...plan,hours:1}));
  const proposed = commit('Update the worker, workflow and policy');
  const first = await reviewChange({repository,base,head:proposed,now:recent});
  const young = r => r.findings.some(f => f.component === 'npm:demo-leaf@1.0.0' && f.scope === 'transitive' &&
    f.rule === 'minimum-release-age' && f.decision === 'block' && f.remaining_seconds === 70*3600);
  const mutable = r => r.findings.some(f => f.rule === 'ci-mutable-reference' && f.decision === 'block');
  assert.ok(young(first) && mutable(first));
  console.log('Blocked: mutable action and recent demo-leaf. The proposed one-hour policy has no effect.');
  writeWorkflow(pin);
  writeFileSync(path,JSON.stringify(plan));
  const head = commit('Pin the action and keep the original policy');
  const waiting = await reviewChange({repository,base,head,now:recent});
  assert.ok(young(waiting) && !mutable(waiting));
  const approved = await reviewChange({repository,base,head,now:recent+70*3600000});
  console.log('Pinned action. Still blocked for 70 hours. Rechecking the same commit at 72 hours.');

  return admit(base,head,approved);
}
