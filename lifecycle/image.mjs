import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdirSync, mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {gzipSync, gunzipSync} from 'node:zlib';

const hash = data => 'sha256:' + createHash('sha256').update(data).digest('hex');
const json = value => Buffer.from(JSON.stringify(value));

// Only feed this function docker image save from the pinned Alpine image.
export function readParent() {
  const dir = mkdtempSync('/tmp/alpine-');
  execFileSync('tar',['-xf','-'],{cwd:dir,stdio:['inherit','ignore','inherit']});
  const read = path => readFileSync(dir+'/'+path);
  const entries = JSON.parse(read('manifest.json'));
  assert.equal(entries.length,1);
  const [{Config,Layers}] = entries;
  const image = JSON.parse(read(Config));
  assert.equal(image.os,'linux');
  assert.ok(['amd64','arm64'].includes(image.architecture));
  assert.equal(Layers.length,1);
  const layer = read(Layers[0]);
  const root = layer[0] === 0x1f ? gunzipSync(layer) : layer;
  assert.deepEqual(image.rootfs.diff_ids,[hash(root)]);
  return {image,root};
}

function blob(type,bytes) {
  const digest = hash(bytes);
  writeFileSync('/out/blobs/sha256/'+digest.slice(7),bytes);
  return {mediaType:'application/vnd.oci.image.'+type,digest,size:bytes.length};
}

// Package synthetic metadata only. Never fetch, install or run the samples.
function bundle(variant,lock,supervisor) {
  const cwd = mkdtempSync('/tmp/bundle-');
  const files = new Map([['variant',variant+'\n']]);
  for (const [path,pkg] of Object.entries(JSON.parse(lock).packages)) {
    if (!path) continue;
    assert.match(path,/^node_modules\/demo-(parent|leaf)$/);
    files.set(path+'/package.json',json({name:path.split('/')[1],version:pkg.version}));
  }
  files.set('supervisor-'+supervisor+'.dist-info/METADATA',
    'Metadata-Version: 2.1\nName: supervisor\nVersion: '+supervisor+'\n\n');
  let checksums = '';
  for (const [name,data] of files) {
    const path = cwd+'/app/'+name;
    mkdirSync(path.slice(0,path.lastIndexOf('/')),{recursive:true});
    writeFileSync(path,data);
    checksums += hash(data).slice(7)+'  '+name+'\n';
  }
  writeFileSync(cwd+'/app/checksums',checksums);
  return execFileSync('tar',['--sort=name','--format=ustar','--mtime=@0','--owner=0','--group=0',
    '--numeric-owner','--mode=u=rwX,go=rX','-cf','-','app'],{cwd,env:{LC_ALL:'C'}});
}

// Read back the shipped layer. The lock alone cannot establish what was bundled.
function inventory(layer) {
  const tar = (...args) => execFileSync('tar',args,{input:layer,encoding:'utf8'});
  const components = [];
  for (const path of tar('-tf','-').trim().split('\n')) {
    if (path.endsWith('/package.json')) {
      const {name,version} = JSON.parse(tar('-xOf','-',path));
      components.push({type:'npm',name,version});
    } else if (path.endsWith('/METADATA')) {
      const text = tar('-xOf','-',path);
      components.push({type:'pypi',name:/^Name: (.+)$/m.exec(text)[1],version:/^Version: (.+)$/m.exec(text)[1]});
    }
  }
  return components;
}

export function buildImage({parent,variant,lock,supervisor,revision,repository}) {
  assert.ok(['base','candidate'].includes(variant));
  assert.ok(['4.2.4','4.2.5'].includes(supervisor));
  const artifact = bundle(variant,lock,supervisor);
  const image = structuredClone(parent.image);
  image.rootfs.diff_ids.push(hash(artifact));
  image.history.push({created_by:'COPY synthetic metadata /app'});
  image.config = {User:'65534:65534',WorkingDir:'/app',Env:['PATH=/bin:/usr/bin'],
    Cmd:['/bin/sh','-ec','while :; do sleep 60; done'],
    Labels:{'org.opencontainers.image.revision':revision}};
  mkdirSync('/out/blobs/sha256',{recursive:true});
  const config = blob('config.v1+json',json(image));
  const layers = [parent.root,artifact].map(bytes => blob('layer.v1.tar+gzip',gzipSync(bytes)));
  const manifest = blob('manifest.v1+json',json({schemaVersion:2,
    mediaType:'application/vnd.oci.image.manifest.v1+json',config,layers}));
  const build = {revision,repository,digest:manifest.digest,config_digest:config.digest,
    platform:image.os+'/'+image.architecture,artifact_digest:hash(artifact)};
  return {build,components:inventory(gunzipSync(readFileSync('/out/blobs/sha256/'+layers[1].digest.slice(7))))};
}
