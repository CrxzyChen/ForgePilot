import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { envelopeClient } from './r17-envelope-mcp-client.mjs';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';

const stage = process.argv[2];
assert(['baseline', 'candidate'].includes(stage));
const hash = path => createHash('sha256').update(readFileSync(path)).digest('hex');
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const contractPath = 'docs/testing/R17-CHANGE-READ-ONCE-v1.json';
const contract = read(contractPath);
assert.equal(hash(contract.sourceBefore.path), contract.sourceBefore.sha256);
if (stage === 'baseline') assert.equal(hash(contract.target), contract.sourceBefore.sha256);
const parent = resolve('artifacts/engine-functional/r17-change-read-once');
mkdirSync(parent, { recursive: true });
const out = mkdtempSync(join(parent, stage + '-'));
const fixturePath = 'artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';
const seed = read(fixturePath).presets.find(p => p.preset === '2d');
for (const [p, h] of Object.entries(seed.sourceHashes)) assert.equal(hash(join(seed.root, p)), h);
const root = join(out, 'project'); cpSync(seed.root, root, { recursive: true });
const log = join(out, 'reads.jsonl'); writeFileSync(log, '');
const transcript = join(out, 'wire.jsonl'); writeFileSync(transcript, '');
const observer = resolve('scripts/engine/r17-change-read-observer.mjs');
const deps = await build({entryPoints:['studio/server/engine-mcp-server.ts','studio/workspace/compute-service-host.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
const inputs = [process.argv[1], observer, contractPath, fixturePath, process.execPath, 'package-lock.json', ...Object.keys(deps.metafile.inputs)];
const hashes = Object.fromEntries(inputs.map(p => [resolve(p), hash(p)]));
const client = envelopeClient(root, transcript, {env:{
  NODE_OPTIONS: [process.env.NODE_OPTIONS ?? '', '--import=' + pathToFileURL(observer).href].join(' ').trim(),
  AIGAME_R17_READ_OBSERVER_PROJECT: root, AIGAME_R17_READ_OBSERVER_LOG: log,
  AIGAME_COMPUTE_SERVICE_DIRECTORY: join(out, 'owned-service'),
}});
const cases = [], observations = [];
const count = () => readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).length;
async function call(name, args, code) {
  const before = count(), reply = await client.call(name, args), value = reply.result.structuredContent;
  observations.push({name, args: {id: args.id}, reads: count()-before, bytes: reply.bytes});
  assert(reply.bytes <= 262144);
  assert.equal(Boolean(reply.result.isError), Boolean(code), JSON.stringify(value));
  if (code) assert.equal(value.code, code);
  return value;
}
async function check(id, run) {
  try { await run(); cases.push({id,status:'PASS'}); }
  catch (e) { cases.push({id,status:'FAIL',error:String(e.stack ?? e)}); }
}
const propose = (path,content) => call('change.propose',{summary:'Neutral read-once workload',operations:[{command:'project.file.create',input:{path,content}}]});
const before = workspaceFingerprint(root);
try {
  const small = await propose('notes/small.txt','neutral content\n');
  const large = await propose('notes/large.txt','a'.repeat(120000));
  const durable = join(root,'.aigame/local/changes',small.id.replace(':','_')+'.json');
  const publicRecord = () => {
    const {approvedFiles:_approvedFiles,originalFiles:_originalFiles,...value} = read(durable);
    return value;
  };
  await check('inline-exact-durable-dto',async()=>assert.deepEqual(await call('change.read',{id:small.id}),publicRecord()));
  await check('inline-single-durable-read',async()=>{
    await call('change.read',{id:small.id}); assert.equal(observations.at(-1).reads,1);
  });
  await check('same-process-external-record-update',async()=>{
    const old=readFileSync(durable); const changed=read(durable); changed.summary='Externally updated review label';
    writeFileSync(durable,JSON.stringify(changed));
    try { assert.deepEqual(await call('change.read',{id:small.id}),publicRecord()); }
    finally { writeFileSync(durable,old); }
  });
  /** @type {Array<[string, Record<string, unknown>]>} */
  const invalidInputs = [
    ['small-extra-field',{id:small.id,authority:'injected'}],
    ['large-extra-field',{id:large.id,authority:'injected'}],
    ['empty-id',{id:''}], ['whitespace-id',{id:'   '}], ['numeric-id',{id:2}], ['missing-id',{}],
  ];
  for (const [label,args] of invalidInputs) await check(label+'-rejected-before-read',async()=>{
    await call('change.read',args,'CHANGESET_ARGUMENT_INVALID');assert.equal(observations.at(-1).reads,0);
  });
  await check('paged-review-retains-incomplete-proof-rejection',async()=>{
    const manifest=await call('change.read',{id:large.id});
    assert.equal(manifest.version,'changeset-review/2');assert.equal(manifest.approvalGranted,false);
    assert(manifest.delivery.pageCount>1);
    await call('change.review_complete',{id:large.id,proposalHash:large.proposalHash,session:manifest.delivery.session,snapshotHash:manifest.delivery.snapshotHash},'REVIEW_DELIVERY_INCOMPLETE');
    await call('change.apply',{id:large.id,proposalHash:large.proposalHash},'CHANGESET_REVIEW_REQUIRED');
    await call('change.review_cancel',{session:manifest.delivery.session});
  });
  await check('reads-and-rejected-review-do-not-mutate-source',async()=>assert.equal(workspaceFingerprint(root),before));
} finally { await client.close(); }
const changedInputs=Object.entries(hashes).filter(([p,h])=>hash(p)!==h).map(([p])=>p);
const result={identity:contract.identity,stage,status:cases.every(c=>c.status==='PASS')&&!changedInputs.length?'PASS_WORK_AND_PROTOCOL':'FAIL_WORK_OR_PROTOCOL',cases,observations,changedInputs,hashes,
 artifacts:[log,transcript].map(path=>({path,sha256:hash(path)})),qualification:'NOT_RUN',formalAdmission:false};
writeFileSync(join(out,'result.json'),JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify({path:join(out,'result.json'),status:result.status,cases:cases.map(c=>({id:c.id,status:c.status})),observations}));
process.exitCode=result.status==='PASS_WORK_AND_PROTOCOL'?0:1;
