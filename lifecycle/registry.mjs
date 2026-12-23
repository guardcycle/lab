import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync, writeFileSync} from 'node:fs';

const [command,digest,observed] = process.argv.slice(2);
const origin = 'http://127.0.0.1:5000';
const repo = '/v2/demo/worker';
const media = 'application/vnd.oci.image.manifest.v1+json';
const path = repo+'/manifests/'+digest;

function hex(id) {
  assert.match(id,/^sha256:[a-f0-9]{64}$/);
  return id.slice(7);
}

async function request(path,status,method='GET',body,type='application/octet-stream') {
  const url = new URL(path,origin);
  assert.equal(url.origin,origin);
  const response = await fetch(url,{method,body,redirect:'error',signal:AbortSignal.timeout(15000),
    headers:{Accept:media,'Content-Type':type}});
  assert.equal(response.status,status,method+' '+url.pathname+' '+response.status);
  return response;
}

function verify(bytes,id) {
  assert.equal(createHash('sha256').update(bytes).digest('hex'),hex(id));
  return bytes;
}

function local(id) {
  return verify(readFileSync('/out/blobs/sha256/'+hex(id)),id);
}

async function remote(path,id) {
  const response = await request(path,200);
  assert.equal(response.headers.get('docker-content-digest'),id);
  return verify(Buffer.from(await response.arrayBuffer()),id);
}

assert.ok(['publish','pull','observe'].includes(command));
hex(digest);
if (command === 'publish') {
  // The container can start before the registry listens. Retry only the readiness probe.
  for (let attempt = 0; ; attempt++) {
    try {
      const ready = await request('/v2/',200);
      await ready.body?.cancel();
      break;
    } catch (error) {
      if (error.cause?.code !== 'ECONNREFUSED' || attempt >= 50) throw error;
      await delay(100);
    }
  }
  const bytes = local(digest);
  const {config,layers} = JSON.parse(bytes);
  for (const item of [config,...layers]) {
    const data = local(item.digest);
    assert.equal(data.length,item.size);
    const start = await request(repo+'/blobs/uploads/',202,'POST');
    const upload = new URL(start.headers.get('location'),origin);
    upload.searchParams.set('digest',item.digest);
    await request(upload,201,'PUT',data);
  }
  await request(path,201,'PUT',bytes,media);
}

// Read the manifest back by digest, including after publication.
const {config,layers} = JSON.parse(await remote(path,digest));
if (command === 'pull') {
  // Stream only the verified Docker archive to stdout.
  const name = item => hex(item.digest);
  for (const item of [config,...layers]) {
    const data = await remote(repo+'/blobs/'+item.digest,item.digest);
    assert.equal(data.length,item.size);
    writeFileSync(name(item),data);
  }
  writeFileSync('manifest.json',JSON.stringify([{Config:name(config),RepoTags:null,Layers:layers.map(name)}]));
  execFileSync('tar',['-cf','-','manifest.json',name(config),...layers.map(name)],{stdio:'inherit'});
} else if (command === 'observe') {
  assert.equal(observed,config.digest);
  console.log(digest);
}
