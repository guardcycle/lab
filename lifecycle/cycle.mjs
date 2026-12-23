import assert from 'node:assert/strict';
import {generateKeyPairSync,createPublicKey} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {inventoryReport,verifyDelivery} from '/engine/delivery.mjs';
import {evaluateFleet,planUpdate} from '/engine/fleet.mjs';
import {signRelease,verifyRelease} from '/engine/promotion.mjs';
import {digest} from '/engine/report.mjs';
import {reviewPolicy} from '/engine/review.mjs';
import {buildImage,readParent} from './image.mjs';
import {reviewExample} from './review.mjs';

const read = name => JSON.parse(readFileSync('/out/'+name+'.json','utf8'));
const save = (name,value) => writeFileSync('/out/'+name+'.json',JSON.stringify(value),{flag:'wx'});
const stages = ['initial','partial','lost','rollback','final'];
const versions = ['base','candidate'];

// A deliberately small release policy. Require the exact application inventory
// and reject a known affected version. No OS or third-party vulnerability feed.
function statement({build,review,admission,inventory,expected}) {
  assert.equal(admission.decision,'pass');
  assert.equal(review.decision,'pass');
  assert.equal(review.subject.head,build.revision);
  assert.equal(inventory.decision,'pass');
  const actual = inventory.components.map(c => c.type+'/'+c.name+'@'+c.version).sort();
  assert.deepEqual(actual,expected);
  const deny = ['pypi/supervisor@4.2.3'];
  const matches = actual.filter(c => deny.includes(c));
  assert.deepEqual(matches,[]);
  return {origin:'trusted-build',producer:'example-builder',build,
    review_digest:digest({admission,review}),sbom_digest:digest(inventory),
    scan_digest:digest({actual,matches}),policy_digest:digest({deny,expected,policy:review.policy})};
}

async function prepare(parentRef,variant) {
  assert.ok(versions.includes(variant));
  const parent = readParent();
  const prior = variant === 'candidate' ? verified('base') : undefined;
  if (prior) {
    const [incident] = read('initial').services;
    assert.equal(incident.exposed,10);
    assert.equal(incident.fixed_version,'4.2.5');
  }
  const {review,admission,lock,supervisor,revision,repository} = await reviewExample(prior?.build.revision);
  if (!prior) {
    assert.equal(supervisor,'4.2.4');
    assert.ok(review.findings.some(f => f.component === 'npm:demo-leaf@1.0.0' && f.decision === 'pass'),
      'The first deployment must come from the admitted dependency change');
  } else {
    assert.equal(review.subject.base,prior.build.revision);
    assert.equal(review.checked,0);
    assert.equal(supervisor,'4.2.5');
  }
  const {publicKey,privateKey} = generateKeyPairSync('ed25519');
  writeFileSync('/out/'+variant+'.pem',publicKey.export({format:'pem',type:'spki'}),{flag:'wx'});
  const {build,components} = buildImage({parent,variant,lock,supervisor,revision,repository});
  build.parent = parentRef;
  const inventory = inventoryReport({build,components,source:'application-layer'});
  const expected = Object.entries(JSON.parse(lock).packages).filter(([path]) => path)
    .map(([path,pkg]) => 'npm/'+path.split('/')[1]+'@'+pkg.version);
  expected.push('pypi/supervisor@'+supervisor);
  const release = {build,review,admission,inventory,expected:expected.sort()};
  save(variant,{...release,envelope:signRelease(statement(release),privateKey)});
  console.log('Signed',variant,revision,build.platform,build.digest);
}

function verified(variant) {
  assert.ok(versions.includes(variant));
  const release = read(variant);
  const publicKey = createPublicKey(readFileSync('/out/'+variant+'.pem'));
  assert.equal(verifyRelease(release.envelope,statement(release),publicKey).decision,'pass');
  return release;
}

function observe(stage) {
  const i = stages.indexOf(stage);
  assert.ok(i >= 0);
  const previous = i ? read(stages[i-1]) : undefined;
  const releases = i ? versions.map(verified) : [verified('base')];
  const [base] = releases;
  const {build,review,inventory} = releases.at(-1);
  const replicas = Array.from({length:10},(_,i) => String(i+1));
  const service = {name:'queue',role:'worker',owner:'operations',profile:'default',platform:build.platform,
    replicas,base:'workers',desired:build.digest,rollback:base.build.digest};
  const rows = readFileSync(0,'utf8').trim().split('\n');
  assert.equal(rows.length,stage === 'lost' ? 9 : 10);
  const ids = new Set();
  const observations = rows.map((line,index) => {
    const [id,config,running] = line.split(' ');
    assert.match(id,/^[a-f0-9]{64}$/);
    ids.add(id);
    assert.equal(running,'true');
    const actual = releases.find(r => r.build.config_digest === config);
    assert.ok(actual);
    return {service:service.name,role:service.role,replica:replicas[index],platform:actual.build.platform,
      digest:actual.build.digest,healthy:true};
  });
  assert.equal(ids.size,rows.length);
  const subject = {...review.subject,head:build.revision};
  const deliveries = replicas.map(replica => verifyDelivery({build,review,inventory,
    observation:observations.find(o => o.replica === replica),
    expected:{subject,policyDigest:reviewPolicy({}).digest,
      target:{service:service.name,role:service.role,platform:service.platform,replica}}}));
  const count = deliveries.filter(r => r.status === 'verified').length;
  assert.equal(count,[10,9,9,8,10][i]);

  // A new advisory the next day, with the original build still running.
  const advisory = {id:'DEMO-1',type:'pypi',name:'supervisor',affected:['4.2.4'],fixed_version:'4.2.5',
    published_at:'2026-03-14T09:00:00Z',updated_at:'2026-03-14T10:00:00Z'};
  const result = evaluateFleet({services:[service],observations,advisory,previous,
    inventories:releases.map(r => r.inventory),now:Date.parse(advisory.updated_at)+i*3600000});
  const [row] = result.services;
  assert.equal(row.exposed,[10,1,0,2,0][i]);
  assert.equal(row.unknown,stage === 'lost' ? 1 : 0);
  assert.equal(row.status,stage === 'final' ? 'resolved' : 'open');
  if (stage === 'initial') {
    assert.equal(result.analyses,1);
    const plan = planUpdate({changed:'supervisor',parents:{workers:['supervisor'],supervisor:['base'],php:['base']},
      services:[service,{name:'web',role:'fpm',base:'php'},{name:'timer',role:'cron',base:'base'}],
      available:[base.build.digest]});
    assert.deepEqual(plan.proposals.map(p => p.role),['worker']);
    console.log('One analysis for ten replicas. Owner:',row.owner,'Update workers only to supervisor',row.fixed_version);
  }
  save(stage,{services:result.services,notifications:result.notifications});
  console.log(stage,row.status,'verified',count,'exposed',row.exposed,'unknown',row.unknown,row.coverage);
}

const [command,value] = process.argv.slice(2);
if (command === 'prepare') await prepare(value,process.argv[4]);
else if (command === 'verify') console.log(verified(value).build.digest);
else if (command === 'phase') observe(value);
else throw Error('Expected prepare, verify or phase');
