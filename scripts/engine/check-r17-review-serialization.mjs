import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { envelopeClient } from './r17-envelope-mcp-client.mjs';
import { McpChangeReview } from '../../studio/server/mcp-change-review.ts';
import { mcpJsonResult, mcpResponseBytes, REVIEW_ENVELOPE_BYTES } from '../../studio/server/mcp-review-page.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';

const stage=process.argv[2];assert(['baseline','candidate'].includes(stage));
const hash=p=>createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const contractPath='docs/testing/R17-REVIEW-SERIALIZATION-v1.json',contract=read(contractPath);
for(const ref of contract.sourcesBefore){assert.equal(hash(ref.path),ref.sha256);if(stage==='baseline')assert.equal(hash(ref.target),ref.sha256);}
const out=fs.mkdtempSync(resolve('artifacts/engine-functional/r17-review-serialization/'+stage+'-'));
const old=contract.sourcesBefore.find(r=>r.path.endsWith('mcp-change-review.ts'));
const oraclePath=join(out,'oracle.mjs');
await build({stdin:{contents:fs.readFileSync(old.path,'utf8'),loader:'ts',resolveDir:resolve('studio/server')},bundle:true,platform:'node',format:'esm',packages:'external',outfile:oraclePath,logLevel:'silent'});
const {McpChangeReview:Original}=await import(pathToFileURL(oraclePath).href);
const fixturePath='artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';
const seed=read(fixturePath).presets.find(p=>p.preset==='2d');
for(const[p,h]of Object.entries(seed.sourceHashes))assert.equal(hash(join(seed.root,p)),h);
const root=join(out,'project');fs.cpSync(seed.root,root,{recursive:true});
const transcript=join(out,'wire.jsonl'),log=join(out,'stringify.jsonl');fs.writeFileSync(transcript,'');fs.writeFileSync(log,'');
const observer=resolve('scripts/engine/r17-review-stringify-observer.mjs');
const deps=await build({entryPoints:[process.argv[1],'studio/server/engine-mcp-server.ts','studio/workspace/compute-service-host.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
const inputs=[process.argv[1],observer,contractPath,fixturePath,process.execPath,'package-lock.json',...contract.sourcesBefore.map(r=>r.path),...Object.keys(deps.metafile.inputs)];
const hashes=Object.fromEntries(inputs.map(p=>[resolve(p),hash(p)]));
const client=envelopeClient(root,transcript,{env:{NODE_OPTIONS:[process.env.NODE_OPTIONS??'','--import='+pathToFileURL(observer).href].join(' ').trim(),AIGAME_R17_STRINGIFY_PROJECT:root,AIGAME_R17_STRINGIFY_LOG:log,AIGAME_COMPUTE_SERVICE_DIRECTORY:join(out,'compute')}});
const lines=p=>fs.readFileSync(p,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
const cases=[],work=[],controller=new AbortController();
const reviews=[Original,McpChangeReview].map(Type=>new Type(undefined,controller.signal,'unused-unit-inspector'));
async function check(id,run){try{await run();cases.push({id,status:'PASS'});}catch(e){cases.push({id,status:'FAIL',error:String(e.stack??e)});}}
async function call(name,args,id){const r=await client.call(name,args,id);assert(r.bytes<=REVIEW_ENVELOPE_BYTES);return r;}
const before=workspaceFingerprint(root);
try{
 const proposal=await call('change.propose',{summary:'Neutral serialization workload',operations:[{command:'project.file.create',input:{path:'notes/read.txt',content:'Unicode中😀\\"\n'.repeat(128)}}]});
 assert.equal(proposal.result.isError,false);const id=proposal.result.structuredContent.id;
 let small;
 await check('inline-exact-wire-and-both-representations',async()=>{
  const response=await call('change.read',{id},'request:中\\"');assert.equal(response.result.isError,false);small=response.result.structuredContent;
  assert.deepEqual(JSON.parse(response.result.content[0].text),small);
  const last=fs.readFileSync(transcript,'utf8').trimEnd().split('\n').at(-1)+'\n';
  assert.equal(last,JSON.stringify({jsonrpc:'2.0',id:'request:中\\"',result:mcpJsonResult(small)})+'\n');assert.equal(Buffer.byteLength(last),response.bytes);
 });
 await check('inline-avoids-redundant-body-and-frame-stringify',async()=>{
  const start=lines(log).length;await call('change.read',{id},'work');const rows=lines(log).slice(start).filter(r=>r.changeId===id);
  const counts={body:rows.filter(r=>r.kind==='body').length,frame:rows.filter(r=>r.kind==='frame').length};work.push(counts);
  assert.deepEqual(counts,{body:2,frame:2});
 });
 await check('requires-independent-oracle-unicode-and-size-boundaries',async()=>{
  let comparisons=0;
  for(const unit of ['x','中','😀','"','\\','\u0001','\ud800','\udc00'])for(const size of [0,1,8192,32768,65536,131072]){
   const value={...small,summary:unit.repeat(size)};const before=JSON.stringify(value);
   assert.equal(reviews[1].requires(value),reviews[0].requires(value));assert.equal(JSON.stringify(value),before);comparisons++;
  }
  work.push({boundaryComparisons:comparisons});
 });
 await check('requires-inclusive-limit-and-next-byte',async()=>{
  // ASCII adds two wire bytes. An escaped lone surrogate flips the parity,
  // allowing the exact limit and limit+1 to be checked without changing IDs.
  let exact=false,oneOver=false;
  for(const prefix of ['', '\ud800']){
   const base={...small,summary:prefix};const empty=mcpResponseBytes(0,mcpJsonResult(base));
   const n=Math.floor((REVIEW_ENVELOPE_BYTES-empty)/2);const low={...base,summary:prefix+'a'.repeat(n)},high={...base,summary:prefix+'a'.repeat(n+1)};
   assert(mcpResponseBytes(0,mcpJsonResult(low))<=REVIEW_ENVELOPE_BYTES);assert(mcpResponseBytes(0,mcpJsonResult(high))>REVIEW_ENVELOPE_BYTES);
   exact ||= mcpResponseBytes(0,mcpJsonResult(low))===REVIEW_ENVELOPE_BYTES;
   oneOver ||= mcpResponseBytes(0,mcpJsonResult(high))===REVIEW_ENVELOPE_BYTES+1;
   assert.equal(reviews[1].requires(low),false);assert.equal(reviews[1].requires(low),reviews[0].requires(low));assert.equal(reviews[1].requires(high),true);
  }
  assert(exact&&oneOver);
 });
 await check('binary-and-omitted-text-still-require-review',async()=>{
  for(const file of [{...small.files[0],path:'asset.png'},{...small.files[0],afterText:null}]){
   const value={...small,files:[file]};assert.equal(reviews[1].requires(value),true);assert.equal(reviews[0].requires(value),true);
  }
 });
 await check('actual-inline-exact-frame-and-one-byte-over-rejection',async()=>{
  const path=join(root,'.aigame/local/changes',id.replace(':','_')+'.json');const bytes=fs.readFileSync(path),stored=JSON.parse(bytes);
  let selected;
  for(const prefix of ['', '\ud800']){
   const base={...small,summary:prefix},empty=mcpResponseBytes(0,mcpJsonResult(base));
   const value={...base,summary:prefix+'a'.repeat(Math.floor((REVIEW_ENVELOPE_BYTES-empty)/2))};
   if(mcpResponseBytes(0,mcpJsonResult(value))===REVIEW_ENVELOPE_BYTES)selected=value;
  }
  assert(selected);
  fs.writeFileSync(path,JSON.stringify({...stored,summary:selected.summary}));
  try{
   const exact=await call('change.read',{id},0);assert.equal(exact.result.isError,false);assert.equal(exact.bytes,REVIEW_ENVELOPE_BYTES);assert.deepEqual(exact.result.structuredContent,selected);
   // Valid numeric ID10 is exactly one byte longer than ID0 in the envelope.
   const overflow=await call('change.read',{id},10);assert.equal(overflow.result.isError,true);assert.equal(overflow.result.structuredContent.code,'REVIEW_DELIVERY_ENVELOPE');
  }finally{fs.writeFileSync(path,bytes);}
 });
 await check('invalid-fields-and-metadata-remain-rejected',async()=>{
  const response=await call('change.read',{id,authority:'injected'},'invalid');assert.equal(response.result.structuredContent.code,'CHANGESET_ARGUMENT_INVALID');
  await assert.rejects(client.call('change.read',{id},'i'.repeat(262144)),/Invalid request identity or progress token/);
 });
 await check('no-source-or-approval-write',async()=>{
  assert.equal(workspaceFingerprint(root),before);const response=await call('change.read',{id},'final');assert.equal(response.result.structuredContent.approval,null);
 });
}finally{controller.abort();await client.close();}
const changedInputs=Object.entries(hashes).filter(([p,h])=>hash(p)!==h).map(([p])=>p);
const result={identity:contract.identity,stage,status:cases.every(c=>c.status==='PASS')&&!changedInputs.length?'PASS_REVIEW_SERIALIZATION_WORK_AND_PARITY':'FAIL_REVIEW_SERIALIZATION_WORK_OR_PARITY',cases,work,hashes,changedInputs,artifacts:[transcript,log].map(path=>({path,sha256:hash(path)})),qualification:'NOT_RUN',formalAdmission:false};
const path=join(out,'result.json');fs.writeFileSync(path,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({path,status:result.status,cases:cases.map(c=>({id:c.id,status:c.status})),failures:cases.filter(c=>c.status!=='PASS'),work}));process.exitCode=result.status==='PASS_REVIEW_SERIALIZATION_WORK_AND_PARITY'?0:1;
